// @ts-check
/**
 * Las cajas de las tareas programadas (Auditoría, Parte diario) de Control de operación salen de `programadas` de monitor.json,
 * no de la foto cerebro-2: la foto no trae la corrida de una tarea programada. El cruce entre la caja y la fila es por NOMBRE
 * normalizado con la tabla cerrada de abajo (un solo lugar para cambiarla). Cero o más de una coincidencia = «SIN_DATO».
 * Puro: sin DOM, sin reloj y sin red.
 */
import { aBogota } from './monitor-modelo.mjs';
import { MS_MINUTO, DESFASE_BOGOTA_H } from './hora.mjs';

const MS_HORA = 60 * MS_MINUTO;

/**
 * Nombre con que cada tarea aparece en `programadas`: los de `NOMBRES_PROGRAMADAS` (la lista blanca del esquema; el recolector no publica
 * ningún otro, cualquier otro sale «tarea n»). Si cambian, se cambian en ese lugar y aquí; la prueba `tareas-monitor-alias` exige que cada
 * alias esté en la lista. Cada tarea admite varios alias.
 * @type {Readonly<Record<'auditoria' | 'parte_diario', readonly string[]>>}
 */
export const TAREAS_MONITOR = Object.freeze({
  auditoria: Object.freeze(['Auditoría IDC (software + ODIN)']),
  parte_diario: Object.freeze(['Parte diario de fábrica']),
});

/**
 * @typedef {Readonly<{estado: 'OK' | 'FALLA' | 'SIN_DATO', ultimaMs: number | null, hora: string | null, fecha: string | null}>} EstadoTarea
 * `hora` hh:mm y `fecha` AAAA-MM-DD, las dos en America/Bogota.
 */
/** @type {EstadoTarea} */
const SIN_DATO = Object.freeze({ estado: 'SIN_DATO', ultimaMs: null, hora: null, fecha: null });

/**
 * El nombre sin tildes, en minúsculas y con guiones, guiones bajos y espacios repetidos reducidos a un espacio.
 * @param {unknown} nombre @returns {string}
 */
export function normalizarNombre(nombre) {
  if (typeof nombre !== 'string') return '';
  return nombre.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[\s_-]+/g, ' ').trim();
}

/** @param {unknown} id @returns {readonly string[] | null} */
const aliasDe = (id) => (typeof id === 'string' && Object.hasOwn(TAREAS_MONITOR, id) ? TAREAS_MONITOR[/** @type {'auditoria'} */ (id)] : null);

/** La única fila de `programadas` que cruza con la tarea; con ninguna o más de una, null. @param {string} id @param {unknown} programadas @returns {any | null} */
function filaDe(id, programadas) {
  const alias = aliasDe(id);
  if (alias === null || !Array.isArray(programadas)) return null;
  const nombres = new Set(alias.map(normalizarNombre));
  const coinciden = programadas.filter((p) => typeof p === 'object' && p !== null && nombres.has(normalizarNombre(p.nombre)));
  return coinciden.length === 1 ? coinciden[0] : null;
}

/** La fecha AAAA-MM-DD de Bogotá de un instante. @param {number} ms @returns {string} */
const fechaBogota = (ms) => new Date(ms - DESFASE_BOGOTA_H * MS_HORA).toISOString().slice(0, 10);

/**
 * Cómo le fue a la tarea en su última corrida, según su fila de `programadas`. «SIN_DATO» si el monitor no se leyó, el nombre no cruza con
 * una sola fila, no hay última corrida legible o la fila misma no sabe su estado. La FALLA es la fila en `FALLO`.
 * @param {string} id `auditoria` o `parte_diario`
 * @param {unknown} programadas `monitor.programadas` (null = el monitor no se leyó)
 * @returns {EstadoTarea}
 */
export function estadoTarea(id, programadas) {
  const fila = filaDe(id, programadas);
  const hora = fila === null ? null : aBogota(fila.ultima)?.hora ?? null;
  const ms = hora === null ? NaN : Date.parse(fila.ultima);
  if (hora === null || !Number.isFinite(ms) || (fila.estado !== 'OK' && fila.estado !== 'FALLO')) return SIN_DATO;
  return Object.freeze({ estado: fila.estado === 'OK' ? 'OK' : 'FALLA', ultimaMs: ms, hora, fecha: fechaBogota(ms) });
}

/**
 * Almacén en memoria de la última lista de `programadas`: lo escribe el ciclo del monitor y lo lee el ciclo de la foto al pintar.
 * Lo que no es una lista queda como null («sin dato»). Nada se guarda en disco. Si el contenido cambia (llega un monitor distinto, o el
 * monitor se cae), avisa por `alCambiar` para que la página repinte las cajas sin esperar al siguiente ciclo de la foto; un aviso que
 * lanza no deshace lo guardado.
 * @param {() => void} [alCambiar]
 * @returns {{poner: (programadas: unknown) => void, leer: () => readonly object[] | null}}
 */
export function crearAlmacenProgramadas(alCambiar) {
  /** @type {readonly object[] | null} */
  let guardada = null;
  /** @type {string} */
  let huella = 'null';
  return {
    poner(programadas) {
      guardada = Array.isArray(programadas) ? programadas : null;
      const nueva = JSON.stringify(guardada);
      if (nueva === huella) return;
      huella = nueva;
      try { alCambiar?.(); } catch { /* repintar no es de este almacén: lo guardado queda */ }
    },
    leer: () => guardada,
  };
}
