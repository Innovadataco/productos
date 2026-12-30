/**
 * Compuerta del Monitor de trabajo, DESPUES de la de la foto y sin tocarla (misma forma: derivar, validar, entregar):
 * 1) deriva `monitor.json` de lo ya leido (`monitor.mjs`, puro) con el TABLERO, las programadas, los tokens y la version de 008 opcionales; 2) valida los MISMOS bytes
 * con el validador portable `monitor-6`; 4) los entrega (`monitor.json`, modo 600, atomico); y solo entonces guarda
 * los eventos en el historial del dia (`historial-monitor.mjs`). Los pasos conservan el numero de la compuerta de la
 * foto (1 derivar, 2 esquema, 4 entrega). El historial, el TABLERO y las programadas NUNCA cortan: su falla no cambia el resultado.
 * Con todo inyectado y sin lanzar: `{ok: true, valor: {monitor, bytes}}` o `{ok: false, paso, codigo}`; una excepcion
 * sin clasificar es `CAIDA` del paso donde ocurrio, sin su texto.
 */
import { derivarMonitor } from './monitor.mjs';
import { PROGRAMADAS_SIN_DATO } from './monitor-programadas.mjs';
import { crearMarcaDecide } from './marca-decide.mjs';
import { limpiarTodo } from './nombre-dueno.mjs';
import { RE_SHA } from './fuente-commits.mjs';
import { validarMonitor } from '../sitio/esquema/validar-monitor.mjs';
import { MONITOR_TOPE_TEXTO, MONITOR_TOPE_HERRAMIENTA, RE_VERSION_CORTA } from '../sitio/esquema/monitor-esquema.mjs';

const PASO_DERIVAR = 1;
const PASO_ESQUEMA = 2;
const PASO_ENTREGA = 4;

const fallaDe = (paso, codigo) => Object.freeze({ ok: false, paso, codigo });

/**
 * Tope del esquema `monitor-4` de cada clave de texto libre (`titulo` y `objetivo` de 300; `herramienta`, `rol`, `de`, `para`,
 * `nombre` y `cron` de 80). Toda otra clave (ids, listas cerradas, fechas) no lleva tope aqui: el validador la acota.
 */
const TOPE_POR_CLAVE = Object.freeze({
  titulo: MONITOR_TOPE_TEXTO, objetivo: MONITOR_TOPE_TEXTO,
  herramienta: MONITOR_TOPE_HERRAMIENTA, rol: MONITOR_TOPE_HERRAMIENTA, de: MONITOR_TOPE_HERRAMIENTA, para: MONITOR_TOPE_HERRAMIENTA,
  nombre: MONITOR_TOPE_HERRAMIENTA, cron: MONITOR_TOPE_HERRAMIENTA,
});
const topeDe = (clave) => (Object.hasOwn(TOPE_POR_CLAVE, clave) ? TOPE_POR_CLAVE[clave] : undefined);

/**
 * El TABLERO opcional: una lista vacia si no hay, no se puede leer o la lectura lanza. Se le pasa la punta de main de ODIN que la corrida ya leyo (`leidos.commits.puntas.odin`;
 * `null` si no tiene forma de sha) para que la fecha por blame no la vuelva a leer.
 */
async function leerTableroSeguro(deps, ahoraMs, leidos) {
  try {
    const punta = leidos?.commits?.puntas?.odin;
    const r = await deps.leerTablero?.(ahoraMs, { punta: typeof punta === 'string' && RE_SHA.test(punta) ? punta : null });
    return r?.ok === true && Array.isArray(r.valor) ? r.valor : [];
  } catch {
    return [];
  }
}

/** Las tareas programadas opcionales: lo que da `deps.leerProgramadas(ahoraMs)`, o «sin dato» si no hay, falla, lanza o da otra forma. */
async function leerProgramadasSeguro(deps, ahoraMs) {
  try {
    const r = await deps.leerProgramadas?.(ahoraMs);
    return r !== null && typeof r === 'object' && !Array.isArray(r) ? r : PROGRAMADAS_SIN_DATO;
  } catch {
    return PROGRAMADAS_SIN_DATO;
  }
}

/**
 * Los tokens opcionales: lo que da `deps.leerTokens(ahoraMs, {roles, estado})` (cifras o «calculando»), o `null` («sin dato») si no hay, lanza o da otra forma.
 * `roles` (lineas ROL de `sesiones.log`) y `estado` (sesiones de 24 h) son lo que el residente ya leyo, solo para resolver el rol de cada conversacion.
 */
async function leerTokensSeguro(deps, ahoraMs, leidos) {
  try {
    const r = await deps.leerTokens?.(ahoraMs, { roles: leidos?.sesiones?.roles, estado: leidos?.sesiones?.estado });
    return r !== null && typeof r === 'object' && !Array.isArray(r) ? r : null;
  } catch {
    return null;
  }
}

/** Lo que el TABLERO dice del despliegue de [008] (`{hex, desdeMs}`, dato interno: solo va a `version-008.mjs`, nunca al monitor) o `null`. */
function confirmacionDe(tablero) {
  const fila = tablero.find((f) => f?.codigo === '[008]' && f.area === 'IDC' && f.produccion !== undefined);
  return fila === undefined ? null : { hex: fila.produccion?.hex, desdeMs: fila.produccion?.desdeMs };
}

/**
 * La version de 008 opcional: lo que da `deps.leerVersion008(ahoraMs)` (`{version, desplegadoMs}`), o `null` («sin dato») si no hay, lanza o da otra forma.
 * Nunca corta la corrida: es la unica parte del monitor que sale a la red, y solo cuando se configuro `--salud-008`.
 */
async function leerVersion008Seguro(deps, ahoraMs, tablero) {
  try {
    const r = await deps.leerVersion008?.(ahoraMs, confirmacionDe(tablero));
    const valida = r !== null && typeof r === 'object' && typeof r.version === 'string' && RE_VERSION_CORTA.test(r.version)
      && (r.desplegadoMs === null || Number.isSafeInteger(r.desplegadoMs));
    return valida ? { version: r.version, desplegadoMs: r.desplegadoMs } : null;
  } catch {
    return null;
  }
}

/**
 * El ultimo commit de main por carpeta (sin ventana), solo para la etapa: lo que da `deps.leerUltimosCommits(ahoraMs, {punta})` con la punta de main que la corrida ya leyo
 * (`leidos.commits.puntas.codigo`; sin ella, `null` y el lector lee la suya), o `null` si no hay lector, falla, lanza o da otra forma: entonces la etapa sale de los commits de 24 h.
 */
async function leerUltimosCommitsSeguro(deps, ahoraMs, leidos) {
  try {
    const punta = leidos?.commits?.puntas?.codigo;
    const r = await deps.leerUltimosCommits?.(ahoraMs, { punta: typeof punta === 'string' ? punta : null });
    return r?.ok === true && Array.isArray(r.valor) ? r.valor : null;
  } catch {
    return null;
  }
}

/**
 * El despliegue ACTIVO de [009] (solo para la etapa): lo que da `deps.leerDespliegueActivo(ahoraMs)` (`{ok: true, valor: {ms, ...}|null}`), o `null` («sin dato») si no hay
 * funcion, falla, lanza o da otra forma. Sin dato la etapa de [009] queda sin despliegue: nunca se cae al mas nuevo de la lista de despliegues.
 */
async function leerDespliegueActivoSeguro(deps, ahoraMs) {
  try {
    const r = await deps.leerDespliegueActivo?.(ahoraMs);
    const v = r?.ok === true ? r.valor : null;
    return v !== null && typeof v === 'object' && Number.isSafeInteger(v.ms) && v.ms > 0 ? { ms: v.ms } : null;
  } catch {
    return null;
  }
}

/** @returns {Promise<boolean>} los bytes pasan el validador; un validador que lanza o que rechaza es `false` */
async function esValido(texto, deps) {
  try {
    const r = await (deps.validarMonitor ?? validarMonitor)(texto);
    return r !== null && typeof r === 'object' && r.ok === true;
  } catch {
    return false;
  }
}

/**
 * El historial del dia, con los titulos ya sin el nombre del dueno (el almacen tambien limpia, es idempotente): ni una falla
 * ni una excepcion cambian el resultado del monitor, y si limpiar lanza no se guarda nada.
 */
async function guardarHistorialSeguro(deps, eventos, ahoraMs) {
  try {
    await deps.guardarHistorial?.({ eventos: limpiarTodo(eventos, deps.limpiaNombre ?? null, topeDe), ahoraMs });
  } catch {
    // el almacen avisa por su cuenta; un fallo no corta el monitor
  }
}

/**
 * @param {{leidos: Record<string, any>, ahoraMs: number, deps: {entregarMonitor: Function, validarMonitor?: Function, derivarMonitor?: Function, guardarHistorial?: Function, leerTablero?: Function, leerProgramadas?: Function, leerTokens?: Function, leerVersion008?: Function, leerUltimosCommits?: Function, leerDespliegueActivo?: Function, marcaDecide?: string|null}}} datos
 * @returns {Promise<Readonly<{ok: true, valor: {monitor: object, bytes: Buffer}}|{ok: false, paso: number, codigo: string}>>}
 */
export async function compuertaMonitor({ leidos, ahoraMs, deps }) {
  let paso = PASO_DERIVAR;
  try {
    const tablero = await leerTableroSeguro(deps, ahoraMs, leidos);
    const programadas = await leerProgramadasSeguro(deps, ahoraMs);
    const tokens = await leerTokensSeguro(deps, ahoraMs, leidos);
    const version008 = await leerVersion008Seguro(deps, ahoraMs, tablero);
    const ultimosCommits = await leerUltimosCommitsSeguro(deps, ahoraMs, leidos);
    const despliegueActivo = await leerDespliegueActivoSeguro(deps, ahoraMs);
    // La marca de decision (`--marca-decide`) llega como literal en `deps.marcaDecide`; sin ella (o invalida) no hay marca.
    const marcaDecide = crearMarcaDecide(deps.marcaDecide);
    // La marca, el conteo DECIDE y los eventos DECISION salen del texto CRUDO, dentro de `derivarMonitor`; despues se limpia todo lo que sale.
    const derivado = (deps.derivarMonitor ?? derivarMonitor)({ leidos, tablero, programadas, marcaDecide, tokens, version008, ultimosCommits, despliegueActivo, ahoraMs });
    const { historial } = derivado;
    const monitor = limpiarTodo(derivado.monitor, deps.limpiaNombre ?? null, topeDe);
    paso = PASO_ESQUEMA;
    const bytes = Buffer.from(`${JSON.stringify(monitor)}\n`, 'utf8');
    if (!(await esValido(bytes.toString('utf8'), deps))) return fallaDe(PASO_ESQUEMA, 'ESQUEMA');
    paso = PASO_ENTREGA;
    const e = await deps.entregarMonitor(bytes);
    if (e?.ok !== true) return fallaDe(PASO_ENTREGA, 'ENTREGA');
    await guardarHistorialSeguro(deps, historial ?? [], ahoraMs);
    return Object.freeze({ ok: true, valor: Object.freeze({ monitor, bytes }) });
  } catch {
    return fallaDe(paso, 'CAIDA');
  }
}
