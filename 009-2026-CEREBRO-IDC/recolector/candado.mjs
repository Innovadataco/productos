/**
 * Candado del residente: port del de `scripts/recolectar.sh`. Es la carpeta `<estado>/recolector.candado`
 * (mkdir atomico) con el pid del dueno en `pid`. El residente lo tiene toda su vida y le hace `utimes` en
 * cada latido (si no, el script lo daria por vencido a los 300 s); con un `recolectar.sh` vivo ESPERA y
 * reintenta, sin salir.
 *
 * Un candado se da por vencido si su dueno ya no existe (`process.kill(pid, 0)` da ESRCH) o si es mas
 * viejo que el tope de una corrida mas el margen (el pid pudo reutilizarse). Se retira con un rename
 * atomico a un nombre unico, y se compara el pid de lo movido con el dueno que se vio vencido: si cambio,
 * otro arranque ya lo reclamo y se devuelve a su sitio. Solo se libera si el pid es el propio.
 * Nunca lleva rutas ni pids en sus resultados: son `{ok}` o un codigo de lista cerrada
 * (`OCUPADO`, `ESTADO`, `PERDIDO`, `UTIMES`, `AJENO`).
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { TOPE_CORRIDA_MS, MARGEN_CANDADO_MS, ESPERA_CANDADO_MS, SEGUNDO_MS } from './constantes.mjs';
import { ok, falla } from './resultado.mjs';

/** Linea fija que se escribe una vez cuando el candado lo tiene un `recolectar.sh` vivo. */
export const AVISO_CANDADO_OCUPADO = 'aviso: candado ocupado por otra corrida, esperando';

const NOMBRE_CANDADO = 'recolector.candado';
const MODO_CANDADO = 0o700;
const RE_PID = /^[0-9]{1,10}$/;

/** `kill -0`: ESRCH es que no existe; EPERM es un proceso de otro usuario, que sigue vivo. */
function procesoVivo(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err?.code !== 'ESRCH';
  }
}

const dormirReal = (ms) => new Promise((resolver) => { setTimeout(resolver, ms); });

/** @returns {number|null} el pid del candado, o `null` si falta, no es un entero positivo o trae basura */
function leerPid(ruta) {
  try {
    const texto = fs.readFileSync(path.join(ruta, 'pid'), 'utf8').trim();
    return RE_PID.test(texto) && Number(texto) > 0 ? Number(texto) : null;
  } catch {
    return null;
  }
}

/**
 * @param {{
 *   estado: string, pid?: number, reloj?: () => number, vivo?: (pid: number) => boolean,
 *   dormir?: (ms: number) => Promise<void>, topeMs?: number, margenMs?: number
 * }} datos
 */
export function crearCandado({
  estado, pid = process.pid, reloj = Date.now, vivo = procesoVivo, dormir = dormirReal,
  topeMs = TOPE_CORRIDA_MS, margenMs = MARGEN_CANDADO_MS,
}) {
  const ruta = path.join(estado, NOMBRE_CANDADO);
  const vencimientoSegundos = Math.floor((topeMs + margenMs) / SEGUNDO_MS);

  /** Edad en segundos enteros (como el script); `null` si no se puede medir. */
  function edadSegundos() {
    try {
      return Math.floor((reloj() - fs.statSync(ruta).mtimeMs) / SEGUNDO_MS);
    } catch {
      return null;
    }
  }

  const esViejo = () => { const edad = edadSegundos(); return edad !== null && edad > vencimientoSegundos; };

  /** @returns {'TOMADO'|'EXISTE'|'ESTADO'} */
  function crear() {
    try {
      fs.mkdirSync(ruta, { mode: MODO_CANDADO });
    } catch (err) {
      return err?.code === 'EEXIST' ? 'EXISTE' : 'ESTADO';
    }
    try {
      fs.writeFileSync(path.join(ruta, 'pid'), `${pid}\n`);
    } catch {
      fs.rmSync(ruta, { recursive: true, force: true });
      return 'ESTADO';
    }
    return 'TOMADO';
  }

  /** @returns {Promise<{vencido: boolean, dueno: number|null}>} el dueno que se vio, para reclamar solo a ese */
  async function juzgar() {
    let dueno = leerPid(ruta);
    if (dueno === null) {
      // Sin pid legible: quiza otra corrida lo esta creando; se espera un segundo y se relee.
      await dormir(SEGUNDO_MS);
      dueno = leerPid(ruta);
    }
    if (esViejo()) return { vencido: true, dueno };
    // El pid propio guardado en el candado es de una vida anterior (pid reutilizado tras un reinicio): es mio.
    return { vencido: dueno === null || dueno === pid || !vivo(dueno), dueno };
  }

  /** Retira el candado vencido (rename atomico a un nombre unico) y toma uno nuevo. */
  function reclamar(dueno) {
    // Sin pid legible solo se reclama si ya es mas viejo que el vencimiento: crearlo tarda milisegundos.
    if (dueno === null && !esViejo()) return false;
    const unico = `${ruta}.vencido.${pid}.${crypto.randomBytes(4).toString('hex')}`;
    try {
      fs.renameSync(ruta, unico);
    } catch {
      return false;
    }
    if (leerPid(unico) !== dueno) {
      // Se movio un candado nuevo y vivo: se devuelve a su sitio y no se toma.
      try {
        fs.renameSync(unico, ruta);
      } catch {
        fs.rmSync(unico, { recursive: true, force: true });
      }
      return false;
    }
    fs.rmSync(unico, { recursive: true, force: true });
    return crear() === 'TOMADO';
  }

  const esMio = () => leerPid(ruta) === pid;

  async function tomar() {
    const creado = crear();
    if (creado === 'TOMADO') return ok(true);
    if (creado === 'ESTADO') return falla('ESTADO');
    const { vencido, dueno } = await juzgar();
    return vencido && reclamar(dueno) ? ok(true) : falla('OCUPADO');
  }

  /** Reintenta cada `ESPERA_CANDADO_MS` mientras este ocupado; avisa una sola vez. Termina al tomarlo o con otra falla. */
  async function tomarConEspera({ avisar } = {}) {
    let avisado = false;
    for (;;) {
      const r = await tomar();
      if (r.ok || r.codigo !== 'OCUPADO') return r;
      if (!avisado) {
        avisado = true;
        try {
          avisar?.(AVISO_CANDADO_OCUPADO);
        } catch {
          // un aviso que falla no impide esperar
        }
      }
      await dormir(ESPERA_CANDADO_MS);
    }
  }

  function renovar() {
    if (!esMio()) return falla('PERDIDO');
    try {
      const ahora = new Date(reloj());
      fs.utimesSync(ruta, ahora, ahora);
      return ok(true);
    } catch {
      return falla('UTIMES');
    }
  }

  function liberar() {
    if (!esMio()) return falla('AJENO');
    fs.rmSync(ruta, { recursive: true, force: true });
    return ok(true);
  }

  return Object.freeze({ tomar, tomarConEspera, renovar, liberar, esMio });
}
