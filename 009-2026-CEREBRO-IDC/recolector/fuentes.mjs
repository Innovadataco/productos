/**
 * Paso 1 de la compuerta: el registro CERRADO de fuentes (ESPECIFICACION §3), con los despliegues al final. Cada entrada
 * es `{nombre, leer(config, deps, ahoraMs, previos)}` y envuelve a una `fuente-*` llamandola
 * igual que antes; `previos` son los valores ya leidos (solo `commits` los necesita: la punta
 * del estado). Se leen en orden y la primera que falla corta. Una excepcion no se atrapa
 * aqui: sube y la compuerta la vuelve CAIDA del paso 1.
 */
import { leerBandeja, leerHistorial } from './fuente-bandeja.mjs';
import { leerOdin } from './fuente-odin.mjs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { leerRolesSesion } from './fuente-sesiones.mjs';
import { estadoInicial, leerArchivos, contenidoDe } from './sesiones-incremental.mjs';
import { leerVigia } from './fuente-vigia.mjs';
import { leerEstado } from './estado.mjs';
import { SALIDAS, salidaCaida } from './config.mjs';
import { VENTANA_EVENTOS_MS } from './constantes.mjs';
import { congelar } from './resultado.mjs';

/** Salida del proceso cuando falla cada fuente. Es la lista cerrada: un nombre fuera de ella no se lee. */
const SALIDA_DE = congelar({
  estado: SALIDAS.ESTADO,
  bandeja: SALIDAS.BANDEJA,
  historial: SALIDAS.HISTORIAL,
  odin: SALIDAS.ODIN,
  sesiones: SALIDAS.SESIONES,
  vigia: SALIDAS.VIGIA,
  commits: SALIDAS.COMMITS,
  despliegues: SALIDAS.COMMITS,
});

/** Nombres de las fuentes, en el orden de lectura. */
export const NOMBRES_FUENTES = congelar(Object.keys(SALIDA_DE));

const fuente = (nombre, leer) => Object.freeze({ nombre, leer });

/** @param {Promise<{ok: boolean, valor?: any}>} promesa  @returns {Promise<{ok: boolean, valor?: any}>} */
const comoResultado = async (promesa) => {
  const r = await promesa;
  return r?.ok === true ? { ok: true, valor: r.valor } : { ok: false };
};

const MAXIMO_CARPETAS = 2000;
const MAXIMO_ARCHIVOS = 5000;

/**
 * Transcripciones `*.jsonl` de primer nivel modificadas en las ultimas 24 h, de la mas reciente a la mas vieja.
 * @returns {Promise<string[]|null>} `null` si no se puede listar `proyectos`
 */
async function listarTranscripciones(proyectos, ahoraMs) {
  if (typeof proyectos !== 'string' || !path.isAbsolute(proyectos)) return null;
  let carpetas;
  try {
    carpetas = (await fs.readdir(proyectos, { withFileTypes: true })).filter((e) => e.isDirectory());
  } catch {
    return null;
  }
  const recientes = [];
  for (const carpeta of carpetas.slice(0, MAXIMO_CARPETAS)) {
    const dir = path.join(proyectos, carpeta.name);
    const entradas = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
    for (const e of entradas.filter((x) => x.isFile() && x.name.endsWith('.jsonl'))) {
      const archivo = path.join(dir, e.name);
      const st = await fs.lstat(archivo).catch(() => null);
      if (st?.isFile() && st.mtimeMs >= ahoraMs - VENTANA_EVENTOS_MS) recientes.push({ archivo, mtimeMs: st.mtimeMs });
    }
  }
  return recientes.sort((a, b) => b.mtimeMs - a.mtimeMs).slice(0, MAXIMO_ARCHIVOS).map((r) => r.archivo);
}

/** El estado incremental sin lo que ya no se lee: archivos fuera de la lista y sesiones de mas de 24 h. */
function podar(estado, archivos, ahoraMs) {
  const vigentes = new Set(archivos);
  const desde = ahoraMs - VENTANA_EVENTOS_MS;
  return {
    archivos: Object.fromEntries(Object.entries(estado.archivos).filter(([ruta]) => vigentes.has(ruta))),
    sesiones: Object.fromEntries(Object.entries(estado.sesiones).filter(([, s]) => s.ms >= desde)),
    mensajes: estado.mensajes,
    llamadas: estado.llamadas,
    nombres: estado.nombres,
  };
}

/**
 * Sesiones: actividad, ultima accion y mensajes de 24 h, leidos de forma incremental. El estado previo
 * viene por `deps.leerEstadoSesiones` y el nuevo sale en `estado` para que la compuerta lo guarde. Si
 * fallan mas de la mitad de las lecturas es FUENTE: no se publica una foto con roles en pausa por un
 * problema de permisos.
 */
async function leerSesiones(config, deps, ahoraMs) {
  const sesiones = await leerRolesSesion({ archivo: config.sesionesLog });
  if (sesiones?.ok !== true) return { ok: false };
  const archivos = await listarTranscripciones(config.proyectos, ahoraMs);
  if (archivos === null) return { ok: false };
  const roles = new Map(sesiones.valor.map((s) => [s.id, s.rol]));
  const previo = (await deps.leerEstadoSesiones?.()) ?? estadoInicial();
  const leido = await leerArchivos({ estado: previo, archivos, ahoraMs, detalle: config.integracionDetalle === true });
  if (leido.fallidas * 2 > archivos.length) return { ok: false };
  const estado = podar(leido.estado, archivos, ahoraMs);
  return { ok: true, valor: { ...contenidoDe(estado, { roles, ahoraMs }), estado } };
}

async function leerCommitsDesde(_config, deps, ahoraMs, previos) {
  const leidos = await deps.leerCommits({ desdeMs: ahoraMs - VENTANA_EVENTOS_MS, hastaMs: ahoraMs, puntas: previos.estado.puntas });
  return leidos?.ok === true ? { ok: true, valor: { commits: leidos.valor, puntas: leidos.puntas } } : { ok: false };
}

/**
 * Despliegues de Cerebro: nunca corta la corrida. Si la dependencia no esta, falla o lanza, no hay
 * eventos (la propia fuente ya deja su linea en el log).
 */
async function leerDespliegues(_config, deps, ahoraMs) {
  try {
    const r = await deps.leerDespliegues?.(ahoraMs);
    return { ok: true, valor: r?.ok === true && Array.isArray(r.valor) ? r.valor : [] };
  } catch {
    return { ok: true, valor: [] };
  }
}

/** El registro: lista cerrada, congelada, en el orden de la compuerta. */
export const REGISTRO = congelar([
  fuente('estado', (config) => comoResultado(leerEstado({ dir: config.estado }))),
  fuente('bandeja', (config) => comoResultado(leerBandeja({ archivo: config.bandeja }))),
  fuente('historial', (config, deps, ahoraMs) => comoResultado(leerHistorial({ git: deps.git, repo: config.odin, ahoraMs, cache: deps.cacheHistorial }))),
  fuente('odin', (config, deps, ahoraMs) => comoResultado(leerOdin({ git: deps.git, repo: config.odin, ahoraMs }))),
  fuente('sesiones', leerSesiones),
  fuente('vigia', (config) => comoResultado(leerVigia({ carpeta: config.vigia }))),
  fuente('commits', leerCommitsDesde),
  fuente('despliegues', leerDespliegues),
]);

/**
 * @param {{config: Record<string, string>, deps: object, ahoraMs: number, registro?: ReadonlyArray<{nombre: string, leer: Function}>}} datos
 * @returns {Promise<Readonly<{ok: true, valor: Record<string, any>}|{ok: false, fuente: string, salida: number}>>}
 */
export async function leerFuentes({ config, deps, ahoraMs, registro = REGISTRO }) {
  const leidos = {};
  for (const { nombre, leer } of registro) {
    if (!Object.hasOwn(SALIDA_DE, nombre)) return Object.freeze({ ok: false, fuente: String(nombre), salida: salidaCaida(1) });
    const r = await leer(config, deps, ahoraMs, leidos);
    if (r?.ok !== true) return Object.freeze({ ok: false, fuente: nombre, salida: SALIDA_DE[nombre] });
    leidos[nombre] = r.valor;
  }
  return Object.freeze({ ok: true, valor: leidos });
}
