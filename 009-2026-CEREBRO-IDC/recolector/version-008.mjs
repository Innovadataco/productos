/**
 * La version de 008 y la hora en que cambio (monitor-5, `proyectos[].version`), a partir de la consulta de salud (`salud-008.mjs`).
 * Guarda en `<estado>/version-008.json` = `{formato, version, desde_ms}` (modo 600, escritura atomica; apertura sin seguir enlaces, solo archivo
 * regular, de a lo sumo `TOPE_BYTES`):
 * - la PRIMERA observacion es una linea base, no un despliegue: `desde_ms` es `null` y `desplegadoMs` tambien; SALVO que la fila [008] del
 *   TABLERO diga «en produccion <hex>» y ese hex sea prefijo de la version vista: entonces `desde_ms` es la hora que da esa celda (`confirmacion`,
 *   solo en la linea base: primera observacion o misma version con `desde_ms` null; un cambio real manda con la hora de la corrida). Nunca la version;
 * - cuando la version observada cambia (incluso a una anterior), `desde_ms` es la hora de la corrida en que se vio el cambio;
 * - un archivo danado, de otro formato o con otra forma es una nueva linea base;
 * - un `desde_ms` guardado POSTERIOR a la hora de la corrida no se acepta (nueva linea base): una hora futura daria «hace 0 min» para siempre;
 * - si la consulta falla NO hay dato (no se afirma una version que no se acaba de ver) y lo guardado queda intacto;
 * - si el guardado falla, la ultima decision se conserva en memoria (mientras el residente viva) y se reintenta en cada corrida: la hora del
 *   cambio no se vuelve a sellar con la de cada intento. Con un cambio de version nuevo, se decide de nuevo desde la memoria.
 * Devuelve `{version, desplegadoMs}` (la forma de `derivarMonitor({..., version008})`) o `null`. Nunca lanza. Solo se guarda la version corta
 * y una hora: ni la URL, ni el host, ni el estado de la consulta.
 */
import { abrirRegular } from './lectura.mjs';
import { escribirAtomico } from './atomico.mjs';
import { congelar } from './resultado.mjs';
import { RE_VERSION_CORTA } from '../sitio/esquema/monitor-esquema.mjs';

export const ARCHIVO_VERSION_008 = 'version-008.json';
export const FORMATO_VERSION_008 = 1;
/** La unica huella de una escritura que fallo (sin ruta ni version). */
export const AVISO_VERSION_008 = 'aviso: version 008 no guardada';
const TOPE_BYTES = 1024;
const MODO = 0o600;
const RE_HEX_TABLERO = /^[0-9a-f]{7,12}$/;
const CLAVES = Object.freeze(['desde_ms', 'formato', 'version']);

const esObjeto = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
/** `ahoraMs` es la hora de la corrida: un instante posterior no es una hora de despliegue posible. */
const esHora = (v, ahoraMs) => v === null || (Number.isSafeInteger(v) && v >= 0 && v <= ahoraMs);

/** @returns {{version: string, desde_ms: number|null}|null} lo guardado si tiene EXACTAMENTE la forma esperada */
function formaGuardada(o, ahoraMs) {
  const ok = esObjeto(o) && Object.keys(o).sort().join() === CLAVES.join() && o.formato === FORMATO_VERSION_008
    && typeof o.version === 'string' && RE_VERSION_CORTA.test(o.version) && esHora(o.desde_ms, ahoraMs);
  return ok ? { version: o.version, desde_ms: o.desde_ms } : null;
}

/** @returns {Promise<{version: string, desde_ms: number|null}|null>} `null` si no hay archivo, no es regular, pasa del tope o no tiene la forma */
async function leerGuardado(dir, ahoraMs) {
  const abierto = await abrirRegular(`${dir}/${ARCHIVO_VERSION_008}`);
  if (!abierto.ok) return null;
  const { manejador } = abierto.valor;
  try {
    const buffer = Buffer.alloc(TOPE_BYTES + 1);
    const { bytesRead } = await manejador.read(buffer, 0, TOPE_BYTES + 1, 0);
    return bytesRead > TOPE_BYTES ? null : formaGuardada(JSON.parse(buffer.toString('utf8', 0, bytesRead)), ahoraMs);
  } catch {
    return null;
  } finally {
    await manejador.close().catch(() => {});
  }
}

/**
 * La hora del TABLERO que confirma la linea base (dato interno): solo si su hex es prefijo de la version que dio la salud, es una hora
 * valida y no es posterior a la corrida. Si no, `null`. No es fuente de la version.
 * @returns {number|null}
 */
function horaConfirmada(confirmacion, observada, ahoraMs) {
  const c = confirmacion;
  const ok = esObjeto(c) && typeof c.hex === 'string' && RE_HEX_TABLERO.test(c.hex) && observada.startsWith(c.hex) && Number.isSafeInteger(c.desdeMs) && c.desdeMs >= 0 && c.desdeMs <= ahoraMs;
  return ok ? c.desdeMs : null;
}

/**
 * Lo que queda guardado tras observar `observada` en `ahoraMs` (puro).
 * @param {{version: string, desde_ms: number|null}|null} guardado
 * @param {string} observada version corta valida
 * @param {number} ahoraMs
 * @param {{hex: string, desdeMs: number|null}|null} [confirmacion] lo que dice el TABLERO de [008] (solo para la linea base)
 * @returns {Readonly<{version: string, desde_ms: number|null, cambio: boolean}>} `cambio`: hay que escribir
 */
export function decidirVersion008(guardado, observada, ahoraMs, confirmacion = null) {
  if (guardado === null) return congelar({ version: observada, desde_ms: horaConfirmada(confirmacion, observada, ahoraMs), cambio: true });
  if (guardado.version === observada) {
    const desde = guardado.desde_ms ?? horaConfirmada(confirmacion, observada, ahoraMs);
    return congelar({ version: observada, desde_ms: desde, cambio: desde !== guardado.desde_ms });
  }
  return congelar({ version: observada, desde_ms: ahoraMs, cambio: true });
}

/** @returns {Promise<boolean>} se pudo guardar */
async function guardar(dir, { version, desde_ms: desde }) {
  const contenido = `${JSON.stringify({ formato: FORMATO_VERSION_008, version, desde_ms: desde })}\n`;
  const r = await escribirAtomico({ dir, nombre: ARCHIVO_VERSION_008, contenido, modo: MODO });
  return r.ok === true;
}

function avisar(registrar, linea) {
  try { registrar(linea); } catch { /* un aviso que falla no corta */ }
}

/**
 * @param {{dir: string, salud: {leer: (ahoraMs: number) => Promise<{ok: boolean, valor?: {version: string}}>}, registrar?: (linea: string) => void}} datos
 *   `dir` es `--estado`; `salud` es `crearSalud008(...)` (o una falsa)
 * @returns {Readonly<{leer: (ahoraMs: number) => Promise<Readonly<{version: string, desplegadoMs: number|null}>|null>}>}
 */
export function crearVersion008({ dir, salud, registrar = () => {} }) {
  /** La ultima decision que NO se pudo guardar (null si lo ultimo se guardo): manda sobre el archivo, que quedo atras. */
  let sinGuardar = null;
  async function leerObservada(ahoraMs, confirmacion) {
    if (!Number.isSafeInteger(ahoraMs) || ahoraMs < 0) return null;
    const r = await salud.leer(ahoraMs);
    const observada = r?.ok === true && typeof r.valor?.version === 'string' ? r.valor.version : null;
    if (observada === null || !RE_VERSION_CORTA.test(observada)) return null;
    const previo = sinGuardar === null ? await leerGuardado(dir, ahoraMs) : sinGuardar.desde_ms !== null && sinGuardar.desde_ms > ahoraMs ? { ...sinGuardar, desde_ms: null } : sinGuardar; // un reloj que retrocede no deja la hora en el futuro (B-D4)
    const decidido = decidirVersion008(previo, observada, ahoraMs, confirmacion);
    if (decidido.cambio || sinGuardar !== null) {
      const guardado = await guardar(dir, decidido);
      sinGuardar = guardado ? null : { version: decidido.version, desde_ms: decidido.desde_ms };
      if (!guardado) avisar(registrar, AVISO_VERSION_008);
    }
    return congelar({ version: decidido.version, desplegadoMs: decidido.desde_ms });
  }
  return Object.freeze({
    async leer(ahoraMs, confirmacion = null) {
      try {
        return await leerObservada(ahoraMs, confirmacion);
      } catch {
        return null;
      }
    },
  });
}
