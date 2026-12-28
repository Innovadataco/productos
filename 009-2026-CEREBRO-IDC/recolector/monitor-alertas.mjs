/**
 * Las alertas de consumo anormal (`tokens.por_rol.alertas`, contrato `monitor-4` v0.6) como eventos `CONSUMO_ANORMAL` de `monitor.json`:
 * `{id propio, hace_min, proyecto: null, tipo, titulo «Consumo anormal · V× su promedio por hora» (coma decimal), de: nombre visible del rol,
 * para: null, origen: 'dato'}`. Una alerta, un evento: el id sale de la hora y del rol, estable entre corridas y sin nada de sesion. Solo
 * entran las de las ultimas 24 h (el limite de `eventos`); la lista queda del mas reciente al mas antiguo y con el tope de 300.
 */
import { nombreDeRol } from './monitor-eventos.mjs';
import { MINUTO_MS } from './constantes.mjs';
import { ROL_OTRAS } from '../sitio/esquema/herramientas.mjs';
import { MONITOR_EVENTOS_MAX, MONITOR_HACE_MIN_MAX, ROLES_TOKENS } from '../sitio/esquema/monitor-esquema.mjs';

/** Los roles de Inversiones no se nombran en los eventos (como el resto de `eventos`): su alerta sigue solo en `por_rol.alertas` (decision de Fabrica, contrato v0.6.1). */
const ROLES_SIN_EVENTO = new Set(['fabrica_inv', 'desarrollo_inv']);

const HORA_MIN = 60;
const NOMBRE_OTRAS = ROL_OTRAS;
const BASE_ID = 36;
const DESFASE_BOGOTA_MIN = 5 * HORA_MIN;

/** Id propio, estable: `ca` + la hora y el rol en base 36 (menos de 12 caracteres). */
const idDe = ({ hora, rol }) => `ca${Math.floor(Date.parse(`${hora}:00:00Z`) / (HORA_MIN * MINUTO_MS)).toString(BASE_ID)}${ROLES_TOKENS.indexOf(rol)}`;

const coma = (n) => String(n).replace('.', ',');

/** Los minutos desde el FIN de la hora de la alerta (0 si la hora sigue en curso). Los campos de la hora son de pared de Bogota (UTC-5 fijo). */
function haceMin(hora, ahoraMs) {
  const [anio, mes, dia, h] = [hora.slice(0, 4), hora.slice(5, 7), hora.slice(8, 10), hora.slice(11, 13)].map(Number);
  const finDeLaHora = Date.UTC(anio, mes - 1, dia, h + 1);
  const ahoraDePared = ahoraMs - DESFASE_BOGOTA_MIN * MINUTO_MS;
  return Math.max(0, Math.round((ahoraDePared - finDeLaHora) / MINUTO_MS));
}

/**
 * @param {object|null} tokens el campo `tokens` ya armado (puede ser `null` o «calculando»)
 * @param {object[]} eventos los eventos que ya derivo el monitor (de mas reciente a mas antiguo)
 * @param {number} ahoraMs
 * @returns {object[]} `eventos` con los de las alertas mezclados, de mas reciente a mas antiguo, hasta el tope
 */
export function eventosDeAlertas(tokens, eventos, ahoraMs) {
  const alertas = tokens?.por_rol?.alertas;
  if (!Array.isArray(alertas) || alertas.length === 0) return eventos;
  const nuevos = alertas
    .filter((a) => !ROLES_SIN_EVENTO.has(a.rol))
    .map((a) => ({ a, hace: haceMin(a.hora, ahoraMs) }))
    .filter(({ hace }) => hace <= MONITOR_HACE_MIN_MAX)
    .map(({ a, hace }) => ({
      id: idDe(a), hace_min: hace, proyecto: null, tipo: 'CONSUMO_ANORMAL', titulo: `Consumo anormal · ${coma(a.veces)}× su promedio por hora`,
      de: nombreDeRol(a.rol) ?? NOMBRE_OTRAS, para: null, origen: 'dato',
    }));
  return [...nuevos, ...eventos].sort((x, y) => x.hace_min - y.hace_min).slice(0, MONITOR_EVENTOS_MAX);
}
