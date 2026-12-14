/**
 * Paso 1 de la compuerta: el registro CERRADO de fuentes (ESPECIFICACION §3). Cada entrada
 * es `{nombre, leer(config, deps, ahoraMs, previos)}` y envuelve a una `fuente-*` llamandola
 * igual que antes; `previos` son los valores ya leidos (solo `commits` los necesita: la punta
 * del estado). Se leen en orden y la primera que falla corta. Una excepcion no se atrapa
 * aqui: sube y la compuerta la vuelve CAIDA del paso 1.
 */
import { leerBandeja, leerHistorial } from './fuente-bandeja.mjs';
import { leerOdin } from './fuente-odin.mjs';
import { leerRolesSesion, leerActividad } from './fuente-sesiones.mjs';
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
});

/** Nombres de las fuentes, en el orden de lectura. */
export const NOMBRES_FUENTES = congelar(Object.keys(SALIDA_DE));

const fuente = (nombre, leer) => Object.freeze({ nombre, leer });

/** @param {Promise<{ok: boolean, valor?: any}>} promesa  @returns {Promise<{ok: boolean, valor?: any}>} */
const comoResultado = async (promesa) => {
  const r = await promesa;
  return r?.ok === true ? { ok: true, valor: r.valor } : { ok: false };
};

async function leerSesiones(config, _deps, ahoraMs) {
  const sesiones = await leerRolesSesion({ archivo: config.sesionesLog });
  if (sesiones?.ok !== true) return { ok: false };
  return comoResultado(leerActividad({ proyectos: config.proyectos, sesiones: sesiones.valor, ahoraMs }));
}

async function leerCommitsDesde(_config, deps, ahoraMs, previos) {
  const leidos = await deps.leerCommits({ desdeMs: ahoraMs - VENTANA_EVENTOS_MS, hastaMs: ahoraMs, puntas: previos.estado.puntas });
  return leidos?.ok === true ? { ok: true, valor: { commits: leidos.valor, puntas: leidos.puntas } } : { ok: false };
}

/** El registro: lista cerrada, congelada, en el orden de la compuerta. */
export const REGISTRO = congelar([
  fuente('estado', (config) => comoResultado(leerEstado({ dir: config.estado }))),
  fuente('bandeja', (config) => comoResultado(leerBandeja({ archivo: config.bandeja }))),
  fuente('historial', (config, deps, ahoraMs) => comoResultado(leerHistorial({ git: deps.git, repo: config.odin, ahoraMs }))),
  fuente('odin', (config, deps, ahoraMs) => comoResultado(leerOdin({ git: deps.git, repo: config.odin, ahoraMs }))),
  fuente('sesiones', leerSesiones),
  fuente('vigia', (config) => comoResultado(leerVigia({ carpeta: config.vigia }))),
  fuente('commits', leerCommitsDesde),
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
