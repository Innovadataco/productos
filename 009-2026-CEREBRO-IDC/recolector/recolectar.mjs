/**
 * Orquestador de la corrida: lee las fuentes (`fuentes.mjs`) y pasa por la compuerta
 * (`compuerta.mjs`: derivar, validar la forma, entregar y guardar el estado), con todas
 * las dependencias inyectadas. Nunca lanza: devuelve `{ok:true}` o
 * `{ok:false, paso, codigo, salida}` con el codigo de salida del proceso. Una excepcion
 * no clasificada es `CAIDA` del paso donde ocurrio. Ningun texto de una fuente ni de una
 * excepcion llega al resultado.
 */
import { crearLectorGit } from './fuente-commits.mjs';
import { guardarEstado } from './estado.mjs';
import { entregar } from './entrega.mjs';
import { escribirAtomico } from './atomico.mjs';
import { abrirRegular } from './lectura.mjs';
import { leerDespliegues } from './despliegues.mjs';
import { estadoInicial } from './sesiones-incremental.mjs';
import { leerFuentes } from './fuentes.mjs';
import { compuerta } from './compuerta.mjs';
import { fechaValida } from './tiempo.mjs';
import { SALIDAS, salidaCaida } from './config.mjs';
import { ok, congelar } from './resultado.mjs';

/** Referencia de cada repo (Fabrica Cerebro, 13-12): codigo `origin/main` (nunca HEAD), gestion y odin `main`. Sin fetch. */
const REFERENCIAS = congelar({ codigo: 'origin/main', gestion: 'main', odin: 'main' });

/** El log de las fuentes: una linea por aviso, a stderr (recolectar.sh la descarta; el residente la deja en el log de launchd). */
const registrarLinea = (linea) => { process.stderr.write(`${linea}\n`); };

const ARCHIVO_SESIONES = 'sesiones.json';
const MAXIMO_SESIONES_BYTES = 64 * 1024 * 1024;

/** Estado incremental -> JSON (los bytes pendientes de cada archivo van en base64). */
function sesionesAJson(estado) {
  const archivos = Object.fromEntries(Object.entries(estado.archivos).map(([ruta, a]) => [ruta, { desplazamiento: a.desplazamiento, pendiente: Buffer.from(a.pendiente).toString('base64') }]));
  return JSON.stringify({ archivos, sesiones: estado.sesiones, mensajes: estado.mensajes, llamadas: estado.llamadas, nombres: estado.nombres });
}

const esObjeto = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** JSON -> estado incremental; `null` si no tiene la forma. */
function sesionesDeJson(texto) {
  let o;
  try {
    o = JSON.parse(texto);
  } catch {
    return null;
  }
  if (!esObjeto(o) || !esObjeto(o.archivos) || !esObjeto(o.sesiones) || !Array.isArray(o.mensajes)) return null;
  if (!Array.isArray(o.llamadas) || !esObjeto(o.nombres)) return null;
  const archivos = {};
  for (const [ruta, a] of Object.entries(o.archivos)) {
    if (!esObjeto(a) || !Number.isSafeInteger(a.desplazamiento) || a.desplazamiento < 0 || typeof a.pendiente !== 'string') return null;
    archivos[ruta] = { desplazamiento: a.desplazamiento, pendiente: Buffer.from(a.pendiente, 'base64') };
  }
  return { archivos, sesiones: o.sesiones, mensajes: o.mensajes, llamadas: o.llamadas, nombres: o.nombres };
}

/**
 * Lee el estado incremental de las sesiones de `<estado>/sesiones.json`. Es solo un cache: ausente,
 * ilegible o con otra forma, se empieza de cero.
 * @param {string} dir
 */
async function leerSesionesGuardadas(dir) {
  const abierto = await abrirRegular(`${dir}/${ARCHIVO_SESIONES}`);
  if (!abierto.ok) return estadoInicial();
  const { manejador, st } = abierto.valor;
  try {
    const texto = st.size > MAXIMO_SESIONES_BYTES ? null : await manejador.readFile({ encoding: 'utf8' });
    return (texto === null ? null : sesionesDeJson(texto)) ?? estadoInicial();
  } catch {
    return estadoInicial();
  } finally {
    await manejador.close().catch(() => {});
  }
}

/** @returns {Promise<{ok: boolean}>} */
async function guardarSesionesEn(dir, estado) {
  try {
    const r = await escribirAtomico({ dir, nombre: ARCHIVO_SESIONES, contenido: sesionesAJson(estado), modo: 0o600 });
    return { ok: r.ok === true };
  } catch {
    return { ok: false };
  }
}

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
    cacheHistorial: new Map(),
    leerDespliegues: () => leerDespliegues({ ejecutables: config.ejecutables, plistWeb: config.plistWeb, registrar: registrarLinea }),
    leerEstadoSesiones: () => leerSesionesGuardadas(config.estado),
    guardarSesiones: (estado) => guardarSesionesEn(config.estado, estado),
    entregar: (bytes) => entregar({ dir: config.entrega, bytes }),
    guardarEstado: (estado) => guardarEstado({ dir: config.estado, estado }),
  };
}

const fallaDe = (paso, codigo, salida) => Object.freeze({ ok: false, paso, codigo, salida });

/**
 * @param {{config: Record<string, string>, ahoraMs: number, deps: object}} datos
 * @returns {Promise<Readonly<{ok: true, valor: true}|{ok: false, paso: number, codigo: string, salida: number}>>}
 */
export async function recolectar({ config, ahoraMs, deps }) {
  if (!fechaValida(ahoraMs)) return fallaDe(1, 'FUENTE', SALIDAS.RELOJ);
  try {
    const leidas = await leerFuentes({ config, deps, ahoraMs });
    if (!leidas.ok) return fallaDe(1, 'FUENTE', leidas.salida);
    const r = await compuerta({ leidos: leidas.valor, ahoraMs, deps });
    return r.ok ? ok(true) : r;
  } catch {
    return fallaDe(1, 'CAIDA', salidaCaida(1));
  }
}
