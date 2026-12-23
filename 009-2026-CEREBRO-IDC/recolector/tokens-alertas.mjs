/**
 * Alertas de consumo anormal por rol (contrato `monitor-4` v0.6), en PURO. Alerta = el total (4 tipos, cache leida incluida) de un rol en una hora
 * >= N veces su promedio por hora en las 168 horas ANTERIORES a esa hora (ventana movil), contando solo las horas CON consumo y con una base de al
 * menos `HORAS_BASE_MIN` horas. La condicion usa el promedio sin redondear; `veces` sale con un decimal y `promedio` entero. Las alertas cubren
 * los ultimos 7 dias (168 horas, la actual incluida). `sinBase` lista los roles con consumo en esos 7 dias y menos de 6 horas de base (y sin alerta):
 * la pagina lo dice, nunca queda en silencio. Los datos son totales por hora y rol; aqui no hay ids ni textos.
 */
import { ROLES_TOKENS, MONITOR_EVENTOS_MAX } from '../sitio/esquema/monitor-esquema.mjs';

/** Horas con consumo que hacen falta de base para poder alertar. */
export const HORAS_BASE_MIN = 6;
/** La ventana movil de la base y de las alertas: 7 dias en horas. */
export const HORAS_VENTANA = 7 * 24;
const HORA_MS = 60 * 60 * 1000;

/** Clave entera de una hora de pared de Bogota (consecutiva: una hora mas, una unidad mas). */
export const claveHora = (anio, mes, dia, hora) => Math.floor(Date.UTC(anio, mes - 1, dia, hora) / HORA_MS);

/** `AAAA-MM-DDTHH` de una clave de hora. */
export const textoHora = (clave) => new Date(clave * HORA_MS).toISOString().slice(0, 13);

const redondear1 = (n) => Math.round(n * 10) / 10;

/** Las horas con consumo de un rol dentro de [desde, hasta]. */
const enRango = (horas, desde, hasta) => [...horas].filter(([h]) => h >= desde && h <= hasta);

/** La alerta de una hora (`null` si no hay base o no alcanza el umbral). */
function alertaDe(rol, hora, total, horas, umbral) {
  const base = enRango(horas, hora - HORAS_VENTANA, hora - 1);
  if (base.length < HORAS_BASE_MIN) return null;
  const promedio = base.reduce((suma, [, t]) => suma + t, 0) / base.length;
  if (total < umbral * promedio) return null;
  return { rol, hora: textoHora(hora), veces: redondear1(total / promedio), tokens: total, promedio: Math.round(promedio) };
}

/**
 * @param {{horas: Map<string, Map<number, number>>, ahoraClave: number, umbral: number}} datos
 *   `horas`: rol -> clave de hora -> total (solo horas con consumo, con el rol ya en la lista cerrada); `ahoraClave`: la hora en curso
 * @returns {{alertas: Array<{rol: string, hora: string, veces: number, tokens: number, promedio: number}>, sinBase: string[]}}
 *   alertas: las mas recientes primero y, a igual hora, por la lista de roles
 */
export function calcularAlertas({ horas, ahoraClave, umbral }) {
  const alertas = [];
  const sinBase = [];
  const desde = ahoraClave - HORAS_VENTANA + 1;
  for (const rol of ROLES_TOKENS) {
    const delRol = horas.get(rol);
    if (delRol === undefined) continue;
    const recientes = enRango(delRol, desde, ahoraClave);
    if (recientes.length === 0) continue;
    const delas = recientes.map(([hora, total]) => alertaDe(rol, hora, total, delRol, umbral)).filter((a) => a !== null);
    alertas.push(...delas);
    if (delas.length === 0 && enRango(delRol, ahoraClave - HORAS_VENTANA, ahoraClave - 1).length < HORAS_BASE_MIN) sinBase.push(rol);
  }
  alertas.sort((a, b) => (a.hora === b.hora ? ROLES_TOKENS.indexOf(a.rol) - ROLES_TOKENS.indexOf(b.rol) : (a.hora < b.hora ? 1 : -1)));
  return { alertas: alertas.slice(0, MONITOR_EVENTOS_MAX), sinBase };
}
