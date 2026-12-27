/**
 * Tareas programadas: una transcripcion con un mensaje de usuario cuyo primer bloque de texto empieza con
 * `<scheduled-task name="...">` es una corrida de esa tarea. Tabla CERRADA nombre -> nodo; una tarea que
 * no esta aqui no es un nodo (y su sesion no cuenta como rol).
 */
import { congelar } from './resultado.mjs';

export const TAREAS = congelar({
  'parte-diario-fabrica': 'parte_diario',
  'auditoria-software': 'auditoria',
});

/** @param {string|null|undefined} nombre @returns {string|null} el nodo (`parte_diario`, `auditoria`) o `null` */
export function nodoDeTarea(nombre) {
  return typeof nombre === 'string' && Object.hasOwn(TAREAS, nombre) ? TAREAS[nombre] : null;
}
