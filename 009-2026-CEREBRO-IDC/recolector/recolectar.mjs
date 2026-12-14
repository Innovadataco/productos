/**
 * Orquestador de los pasos 1 a 4 de la compuerta (ESPECIFICACION §5), con todas
 * las dependencias inyectadas. Nunca lanza: devuelve `{ok:true}` o
 * `{ok:false, paso, codigo, salida}` con el codigo de salida del proceso. Una
 * excepcion no clasificada es `CAIDA` del paso donde ocurrio. Ningun texto de una
 * fuente, de una excepcion ni de un detector llega al resultado.
 */
import { leerBandeja, leerHistorial } from './fuente-bandeja.mjs';
import { leerOdin } from './fuente-odin.mjs';
import { leerRolesSesion, leerActividad } from './fuente-sesiones.mjs';
import { leerVigia } from './fuente-vigia.mjs';
import { crearLectorGit } from './fuente-commits.mjs';
import { leerEstado, guardarEstado, siguienteEstado } from './estado.mjs';
import { estadosRoles, transicionesVigia, produccion, eventosCommit, commitsHoy, mezclarEventos } from './derivar.mjs';
import { armarFoto, serializar } from './foto.mjs';
import { verificarDetectores } from './detectores.mjs';
import { entregar } from './entrega.mjs';
import { inicioDiaBogota, fechaValida } from './tiempo.mjs';
import { SALIDAS, salidaCaida } from './config.mjs';
import { VENTANA_EVENTOS_MS } from './constantes.mjs';
import { ok, congelar } from './resultado.mjs';

/** Referencia de cada repo (Fabrica Cerebro, 13-12): codigo `origin/main` (nunca HEAD), gestion y odin `main`. Sin fetch. */
const REFERENCIAS = congelar({ codigo: 'origin/main', gestion: 'main', odin: 'main' });

/**
 * Dependencias reales a partir de la configuracion.
 * @param {{config: Record<string, string>, validarFoto: Function, git: Function}} datos
 */
export function dependenciasReales({ config, validarFoto, git }) {
  const repos = {
    codigo: { ruta: config.repoCodigo, ref: REFERENCIAS.codigo },
    gestion: { ruta: config.repoGestion, ref: REFERENCIAS.gestion },
    odin: { ruta: config.odin, ref: REFERENCIAS.odin },
  };
  return {
    git,
    leerCommits: crearLectorGit({ git, repos }),
    validarFoto,
    detectar: (bytes) => verificarDetectores({ bytes, python: config.python, vivo: config.detectorVivo, r2f: config.detectorR2f }),
    entregar: (bytes) => entregar({ dir: config.entrega, bytes }),
    guardarEstado: (estado) => guardarEstado({ dir: config.estado, estado }),
  };
}

/**
 * @param {number} paso
 * @param {string} codigo
 * @param {number} salida
 */
const fallaDe = (paso, codigo, salida) => Object.freeze({ ok: false, paso, codigo, salida });

/**
 * Lee una fuente; `null` si fallo.
 * @param {Promise<{ok: boolean, valor?: any}>} promesa
 */
async function valorDe(promesa) {
  const r = await promesa;
  return r.ok ? r.valor : null;
}

/**
 * Paso 1: todas las fuentes, en orden. La primera que falla corta.
 * @returns {Promise<{valor: object}|{salida: number}>}
 */
async function leerFuentes(config, ahoraMs, deps) {
  const previo = await valorDe(leerEstado({ dir: config.estado }));
  if (previo === null) return { salida: SALIDAS.ESTADO };
  const abiertos = await valorDe(leerBandeja({ archivo: config.bandeja }));
  if (abiertos === null) return { salida: SALIDAS.BANDEJA };
  const historial = await valorDe(leerHistorial({ git: deps.git, repo: config.odin, ahoraMs }));
  if (historial === null) return { salida: SALIDAS.HISTORIAL };
  const odin = await valorDe(leerOdin({ git: deps.git, repo: config.odin, ahoraMs }));
  if (odin === null) return { salida: SALIDAS.ODIN };
  const sesiones = await valorDe(leerRolesSesion({ archivo: config.sesionesLog }));
  const actividad = sesiones === null ? null : await valorDe(leerActividad({ proyectos: config.proyectos, sesiones, ahoraMs }));
  if (actividad === null) return { salida: SALIDAS.SESIONES };
  const vigia = await valorDe(leerVigia({ carpeta: config.vigia }));
  if (vigia === null) return { salida: SALIDAS.VIGIA };
  const leidos = await deps.leerCommits({ desdeMs: ahoraMs - VENTANA_EVENTOS_MS, hastaMs: ahoraMs, puntas: previo.puntas });
  if (leidos?.ok !== true) return { salida: SALIDAS.COMMITS };
  return { valor: { previo, abiertos, historial, odin, actividad, vigia, commits: leidos.valor, puntas: leidos.puntas } };
}

/**
 * Deriva la foto y el estado de la proxima corrida.
 * @returns {{foto: object, siguiente: object}}
 */
function derivar(f, ahoraMs) {
  const transiciones = transicionesVigia({ caidoPrevio: f.previo.caido, vigia: f.vigia, ahoraMs });
  const nuevos = [...eventosCommit({ commits: f.commits, corteMs: f.previo.corteMs, ahoraMs }), ...transiciones.eventos];
  const siguiente = siguienteEstado({ previo: f.previo, ahoraMs, caido: transiciones.caido, eventosNuevos: nuevos, puntas: f.puntas });
  const foto = armarFoto({
    ahoraMs,
    bandejaAbiertos: f.abiertos.length,
    roles: estadosRoles({ actividad: f.actividad, abiertos: f.abiertos, ahoraMs }),
    odin: f.odin,
    commitsHoy: commitsHoy({ commits: f.commits, inicioDiaMs: inicioDiaBogota(ahoraMs) }),
    produccion: produccion(f.vigia),
    eventos: mezclarEventos({ bandeja: f.historial, syncs: f.odin.syncs, estado: siguiente.eventos, ahoraMs }),
  });
  return { foto, siguiente };
}

/**
 * Paso 2: serializa y valida los mismos bytes que se entregaran.
 * @returns {Promise<{bytes: Buffer}|{salida: number}>}
 */
async function validar(foto, deps) {
  const bytes = serializar(foto);
  if (!bytes.ok) return { salida: SALIDAS.ESQUEMA_FALLA };
  let r;
  try {
    r = await deps.validarFoto(bytes.valor.toString('utf8'));
  } catch {
    return { salida: SALIDAS.ESQUEMA_FALLA };
  }
  if (r !== null && typeof r === 'object' && r.ok === true) return { bytes: bytes.valor };
  const rechazada = r !== null && typeof r === 'object' && r.ok === false;
  return { salida: rechazada ? SALIDAS.ESQUEMA_RECHAZA : SALIDAS.ESQUEMA_FALLA };
}

/**
 * Pasos 3 y 4 sobre los mismos bytes.
 * @returns {Promise<{salida: number}|null>} `null` si todo salio bien
 */
async function detectarYEntregar(bytes, siguiente, deps, marca) {
  marca.paso = 3;
  const d = await deps.detectar(bytes);
  if (d?.ok !== true) return { salida: d?.cual === 'r2f' ? SALIDAS.DETECTOR_R2F : SALIDAS.DETECTOR_VIVO };
  marca.paso = 4;
  const e = await deps.entregar(bytes);
  if (e?.ok !== true) return { salida: SALIDAS.ENTREGA };
  const g = await deps.guardarEstado(siguiente);
  return g?.ok === true ? null : { salida: SALIDAS.ESTADO_GUARDAR };
}

const PASO_DE_SALIDA = (salida) => Math.floor(salida / 10) - 1;

/**
 * @param {{config: Record<string, string>, ahoraMs: number, deps: object}} datos
 * @returns {Promise<Readonly<{ok: true, valor: true}|{ok: false, paso: number, codigo: string, salida: number}>>}
 */
export async function recolectar({ config, ahoraMs, deps }) {
  const marca = { paso: 1 };
  if (!fechaValida(ahoraMs)) return fallaDe(1, 'FUENTE', SALIDAS.RELOJ);
  const falla = (salida, codigo) => fallaDe(PASO_DE_SALIDA(salida), codigo, salida);
  try {
    const fuentes = await leerFuentes(config, ahoraMs, deps);
    if (fuentes.salida) return falla(fuentes.salida, 'FUENTE');
    const { foto, siguiente } = derivar(fuentes.valor, ahoraMs);
    marca.paso = 2;
    const v = await validar(foto, deps);
    if (v.salida) return falla(v.salida, 'ESQUEMA');
    const f = await detectarYEntregar(v.bytes, siguiente, deps, marca);
    if (f === null) return ok(true);
    return falla(f.salida, marca.paso === 3 ? 'DETECTOR' : 'ENTREGA');
  } catch {
    return fallaDe(marca.paso, 'CAIDA', salidaCaida(marca.paso));
  }
}
