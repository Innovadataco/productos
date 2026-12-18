/**
 * Fuente de las tareas programadas de la app (OPCIONAL) del Monitor de trabajo. De cada tarea sale una copia NUEVA con
 * solo cuatro campos: `displayName`, `cronExpression`, `enabled` y `lastRunAt`. Nada mas se lee ni se copia (ni id,
 * ni rutas, ni sesiones, ni el texto de la tarea). Con cualquier falla, `FUENTE` sin el texto de la excepcion.
 */
import { abrirRegular } from './lectura.mjs';
import { TOPE_BANDEJA_BYTES } from './constantes.mjs';
import { ok, falla } from './resultado.mjs';

/** Tareas que salen como mucho. */
export const TOPE_TAREAS_APP = 100;

const RE_ISO_CON_ZONA = /^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}(:[0-9]{2}(\.[0-9]+)?)?(Z|[+-][0-9]{2}:[0-9]{2})$/;

const esTexto = (v) => typeof v === 'string';

/** @returns {string|null} el texto si es ISO con zona que `Date.parse` acepta; si no, `null` */
function instanteDe(v) {
  return esTexto(v) && RE_ISO_CON_ZONA.test(v) && !Number.isNaN(Date.parse(v)) ? v : null;
}

/** @returns {{displayName: string, cronExpression: string, enabled: boolean, lastRunAt: string|null}|null} la copia de 4 campos; `null` si falta nombre o cron */
function tareaDe(t) {
  if (t === null || typeof t !== 'object' || Array.isArray(t)) return null;
  const { displayName, cronExpression, enabled, lastRunAt } = t;
  if (!esTexto(displayName) || displayName === '' || !esTexto(cronExpression)) return null;
  return { displayName, cronExpression, enabled: enabled === true, lastRunAt: instanteDe(lastRunAt) };
}

/**
 * @param {unknown} texto el JSON de las tareas
 * @returns {Array<object>|null} las tareas, o `null` si no es un JSON con `scheduledTasks` en lista
 */
function parsearTareas(texto) {
  let crudo;
  try {
    crudo = JSON.parse(texto);
  } catch {
    return null;
  }
  if (crudo === null || typeof crudo !== 'object' || !Array.isArray(crudo.scheduledTasks)) return null;
  return crudo.scheduledTasks.slice(0, TOPE_TAREAS_APP).map(tareaDe).filter((t) => t !== null);
}

/**
 * @param {{archivo: string}} opciones ruta absoluta del archivo de tareas
 * @returns {Promise<Readonly<{ok: true, valor: Array<{displayName: string, cronExpression: string, enabled: boolean, lastRunAt: string|null}>}|{ok: false, codigo: 'FUENTE'}>>}
 */
export async function leerTareasApp({ archivo } = {}) {
  const abierto = await abrirRegular(archivo);
  if (!abierto.ok) return falla('FUENTE');
  const { manejador, st } = abierto.valor;
  try {
    if (st.size > TOPE_BANDEJA_BYTES) return falla('FUENTE');
    // Con tope real: se lee hasta el tope + 1 y, si hay mas, el archivo crecio despues del stat y se rechaza.
    const buffer = Buffer.alloc(TOPE_BANDEJA_BYTES + 1);
    const { bytesRead } = await manejador.read(buffer, 0, buffer.length, 0);
    if (bytesRead > TOPE_BANDEJA_BYTES) return falla('FUENTE');
    const tareas = parsearTareas(buffer.subarray(0, bytesRead).toString('utf8'));
    return tareas === null ? falla('FUENTE') : ok(tareas);
  } catch {
    return falla('FUENTE');
  } finally {
    await manejador.close().catch(() => {});
  }
}
