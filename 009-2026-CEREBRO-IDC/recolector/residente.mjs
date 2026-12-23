/**
 * Recolector RESIDENTE de Cerebro IDC: un solo proceso que vive y mantiene `foto.json` al dia. Reutiliza sin
 * duplicar lo de `principal.mjs`: la misma `leerConfig(argv)` (mismas opciones), el mismo validador, las
 * mismas `dependenciasReales` (una sola vez) y la MISMA `recolectar` (misma compuerta, esquema cerrado,
 * mascaras y entrega atomica modo 600). Lo suyo es CUANDO corre: la vigilancia del disco (`vigilancia.mjs`)
 * marca sucia una fuente y dispara el bucle (`bucle.mjs`); la memoria por fuente (`memoria-fuentes.mjs`)
 * evita releer lo que no cambio; el latido (60 s) lo relee todo.
 *
 * Avisos de las fuentes: por un guardian (`guardian-avisos.mjs`): cada linea fija, una vez por `AVISO_REPETIR_MS`.
 * Candado: el mismo de `scripts/recolectar.sh` (`candado.mjs`), toda su vida; con un `recolectar.sh` vivo
 * espera y reintenta cada 5 s sin salir. Avisos: solo lineas fijas por stderr, nunca un valor ni una ruta.
 *
 * Salidas: 0 al cerrar por SIGTERM/SIGINT/SIGHUP (cierra vigilantes y temporizadores, espera la corrida en
 * curso hasta 10 s, libera su candado); 1 por una excepcion no atrapada, por una corrida que pasa
 * `TOPE_CORRIDA_MS` o por haber perdido el candado; 20 por CONFIG invalida o sin carpeta de estado; 32 si el
 * validador no carga. Lanzamiento: `node recolector/residente.mjs --odin <ruta> ... (las opciones de principal.mjs)`.
 */
import fs, { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { leerConfig, SALIDAS } from './config.mjs';
import { recolectar as recolectarReal, dependenciasReales } from './recolectar.mjs';
import { crearGit } from './git.mjs';
import { AVISO_SIN_NOMBRE } from './nombre-dueno.mjs';
import { crearCandado } from './candado.mjs';
import { crearMemoriaFuentes } from './memoria-fuentes.mjs';
import { crearBucle, crearEntregaPorContenido } from './bucle.mjs';
import { crearGuardianAvisos } from './guardian-avisos.mjs';
import { crearVigilancia } from './vigilancia.mjs';
import { inicioDiaBogota } from './tiempo.mjs';
import { crearContadorTokens } from './tokens.mjs';
import { TOPE_CORRIDA_MS, ESPERA_CIERRE_MS, LATIDO_FOTO_MS } from './constantes.mjs';

const SENALES = Object.freeze(['SIGTERM', 'SIGINT', 'SIGHUP']);
const SALIDA_CAIDA = 1;
const AVISO_CANDADO_PERDIDO = 'aviso: candado perdido';

const escribirAviso = (linea) => { process.stderr.write(`${linea}\n`); };
const programarReal = (fn, ms) => {
  const t = setTimeout(fn, ms);
  return () => clearTimeout(t);
};

/** Lee la configuracion y carga el validador, como `principal.mjs`. @returns {Promise<{salida: number}|{salida: null, config: object, validarFoto: Function}>} */
async function preparar(argv, cargarValidador) {
  const config = leerConfig(argv);
  if (!config.ok) return { salida: SALIDAS.CONFIG };
  let validarFoto;
  try {
    ({ validarFoto } = await cargarValidador());
  } catch {
    return { salida: SALIDAS.ESQUEMA_FALLA };
  }
  return typeof validarFoto === 'function' ? { salida: null, config: config.valor, validarFoto } : { salida: SALIDAS.ESQUEMA_FALLA };
}

/**
 * El estado incremental de las sesiones vive en memoria (se carga del disco una vez). Al disco solo va cuando
 * hubo entrega real, o al cerrar si quedo por delante de lo escrito.
 */
function crearMemoriaSesiones(base) {
  const m = { estado: null, sucio: false };
  const escribir = async (estado) => {
    const r = await base.guardarSesiones(estado);
    m.sucio = r?.ok !== true;
    return r;
  };
  return {
    leer: async () => { m.estado ??= await base.leerEstadoSesiones(); return m.estado; },
    guardarSegun: (escribio) => async (estado) => {
      m.estado = estado;
      if (escribio()) return escribir(estado);
      m.sucio = true;
      return { ok: true, valor: true };
    },
    persistir: async () => { if (m.sucio && m.estado !== null) await escribir(m.estado); },
  };
}

/** @returns {Promise<boolean>} `true` si la promesa termino antes del plazo */
function terminaAntes(promesa, ms) {
  let reloj;
  const plazo = new Promise((resolver) => { reloj = setTimeout(() => resolver(false), ms); });
  return Promise.race([promesa.then(() => true, () => true), plazo]).finally(() => clearTimeout(reloj));
}

/**
 * `recolectar` de una corrida del bucle: las `deps` de siempre, con la entrega por contenido que da el bucle y el
 * estado de sesiones en memoria; vacia la cache del historial al cambiar el dia (Bogota); suelta la memoria de las
 * fuentes tras una corrida fallida; y un tope de corrida.
 */
function crearCorrida({ config, base, memoria, sesiones, entregaMonitor, recolectar, programar, topeMs, alTope }) {
  const dia = { actual: null };
  return async ({ ahoraMs, entregar, escribio }) => {
    const hoy = inicioDiaBogota(ahoraMs);
    if (dia.actual !== null && hoy !== dia.actual) base.cacheHistorial.clear();
    dia.actual = hoy;
    const deps = { ...base, entregar, entregarMonitor: entregaMonitor.entregar, leerEstadoSesiones: sesiones.leer, guardarSesiones: sesiones.guardarSegun(escribio) };
    const cancelarTope = programar(alTope, topeMs);
    let guardada = false;
    try {
      const r = await recolectar({ config, ahoraMs, deps, registro: memoria.registro });
      guardada = r?.ok === true;
      return r;
    } finally {
      // Lo leido en una corrida que no se guardo (fallo o lanzo: el estado no avanzo) no puede servirse de la
      // memoria. La excepcion sigue su camino: el bucle la atrapa.
      if (!guardada) memoria.marcarTodas();
      cancelarTope();
    }
  };
}

/** Renueva el candado en cada latido (si no, `recolectar.sh` lo daria por vencido); si se lo quitaron, avisa y sale. */
function crearRenovador({ candado, programar, avisar, alPerder }) {
  const estado = { cancelar: () => {} };
  const renovar = () => {
    if (candado.renovar().codigo === 'PERDIDO') {
      avisar(AVISO_CANDADO_PERDIDO);
      alPerder();
      return;
    }
    estado.cancelar = programar(renovar, LATIDO_FOTO_MS);
  };
  return { iniciar: () => { estado.cancelar = programar(renovar, LATIDO_FOTO_MS); }, detener: () => estado.cancelar() };
}

/** Salir libera el candado (solo si es suyo) y se hace una sola vez. */
function crearSalida({ candado, salir }) {
  const estado = { ya: false };
  const liberar = () => { try { candado.liberar(); } catch { /* ya no es suyo o no existe */ } };
  return {
    liberar,
    salirCon(codigo) {
      if (estado.ya) return;
      estado.ya = true;
      liberar();
      salir(codigo);
    },
  };
}

/**
 * Arranca el residente. Devuelve `{salida}` (un codigo, si no pudo arrancar) o `{salida: null, cerrar, liberar}`.
 * Todo lo del entorno entra por parametro; por omision, lo real.
 */
export async function arrancar(argv, {
  cargarValidador = () => import('../sitio/esquema/validar.mjs'), git = crearGit(), observar = fs.watch,
  recolectar = recolectarReal, avisar = escribirAviso, salir = (codigo) => process.exit(codigo), reloj = Date.now,
  programar = programarReal, dormir, pid = process.pid, topeCorridaMs = TOPE_CORRIDA_MS, esperaCierreMs = ESPERA_CIERRE_MS,
} = {}) {
  const listo = await preparar(argv, cargarValidador);
  if (listo.salida !== null) return { salida: listo.salida };
  const { config, validarFoto } = listo;
  const candado = crearCandado({ estado: config.estado, pid, reloj, dormir });
  if (!(await candado.tomarConEspera({ avisar })).ok) return { salida: SALIDAS.CONFIG };

  const { liberar, salirCon } = crearSalida({ candado, salir });
  // Las lineas fijas de las fuentes (plist ausente, transcripcion ilegible) salen una vez por AVISO_REPETIR_MS, no una por corrida.
  const guardian = crearGuardianAvisos({ escribir: avisar, reloj });
  // Los tokens del mes viven solo en memoria de este proceso (sin disco, sin `--estado`): la primera pasada corre en segundo plano.
  const tokens = crearContadorTokens({
    proyectos: config.proyectos ?? null, reloj, registrar: guardian.registrar, historia: config.historiaTokens ?? null, historiaHora: config.historiaHora ?? null, ...(config.alertaVeces === undefined ? {} : { umbral: config.alertaVeces }),
  });
  const base = dependenciasReales({ config, validarFoto, git, registrar: guardian.registrar, leerTokens: (ahoraMs, contexto) => tokens.leer(ahoraMs, contexto) });
  const memoria = crearMemoriaFuentes();
  const sesiones = crearMemoriaSesiones(base);
  // `monitor.json` se escribe solo si cambia su huella (sin `generada`) o toca el latido, como la foto.
  const entregaMonitor = crearEntregaPorContenido({ entregar: base.entregarMonitor, reloj });
  const corrida = crearCorrida({ config, base, memoria, sesiones, entregaMonitor, recolectar, programar, topeMs: topeCorridaMs, alTope: () => salirCon(SALIDA_CAIDA) });
  const bucle = crearBucle({
    recolectar: corrida, entregar: base.entregar, reloj, programar, avisar,
    marcarSucias: () => { memoria.marcarTodas(); vigilancia.reintentar(); },
  });
  const vigilancia = crearVigilancia({ config, memoria, bucle, observar, avisar });
  const renovador = crearRenovador({ candado, programar, avisar, alPerder: () => salirCon(SALIDA_CAIDA) });
  renovador.iniciar();
  vigilancia.iniciar();
  bucle.iniciar();

  const cierre = { promesa: null };
  const cerrar = () => {
    cierre.promesa ??= (async () => {
      vigilancia.detener();
      renovador.detener();
      tokens.detener();
      if (await terminaAntes(bucle.detener(), esperaCierreMs)) await sesiones.persistir();
      liberar();
    })();
    return cierre.promesa;
  };
  return { salida: null, cerrar, liberar };
}

/**
 * El programa: registra las señales y las salidas, y arranca. `proceso` es `process` (o uno falso en las pruebas).
 * @returns {Promise<{salida: number|null, cerrar?: () => Promise<void>, liberar?: () => void}>}
 */
export async function ejecutarPrograma(proceso, deps = {}) {
  const vivo = { residente: null, cerrando: false };
  const liberar = () => { try { vivo.residente?.liberar(); } catch { /* sin candado propio */ } };
  proceso.on('exit', liberar);
  proceso.on('uncaughtException', () => { liberar(); proceso.exit(SALIDA_CAIDA); });
  const alSenal = () => {
    if (vivo.residente === null) { proceso.exit(0); return; }
    if (vivo.cerrando) return;
    vivo.cerrando = true;
    vivo.residente.cerrar().then(() => proceso.exit(0), () => proceso.exit(SALIDA_CAIDA));
  };
  for (const senal of SENALES) proceso.on(senal, alSenal);
  const resultado = await arrancar(proceso.argv.slice(2), {
    avisar: (linea) => { proceso.stderr.write(`${linea}\n`); }, salir: (codigo) => proceso.exit(codigo), ...deps,
  });
  if (resultado.salida !== null) {
    proceso.exit(resultado.salida);
    return resultado;
  }
  vivo.residente = resultado;
  return resultado;
}

/** @returns {boolean} este archivo es el programa que se lanzo (y no una importacion) */
function esElPrograma() {
  try {
    return process.argv[1] !== undefined && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (esElPrograma()) {
  // Sin `--nombre-dueno` el nombre no se limpia: una linea fija por stderr, UNA vez por arranque (no por corrida; solo si la configuracion vale).
  const configurada = leerConfig(process.argv.slice(2));
  if (configurada.ok && configurada.valor.nombreDueno === null) escribirAviso(AVISO_SIN_NOMBRE);
  ejecutarPrograma(process);
}
