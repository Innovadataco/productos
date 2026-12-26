/**
 * `tokens.por_rol` (contrato `monitor-4`, MONITOR-CONTRATO.md v0.6), en PURO: de lo que el agregado acumula por conversacion
 * (`convs`: conversacion -> celda (dia, hora) -> las 4 clases) y por minuto (`minutosConv`) arma los agregados por ROL. El rol de
 * cada conversacion lo da `rolDe(conv)` (lista cerrada o `otras`); aqui no hay ids, titulos ni rutas: solo sumas por rol.
 * Cada rol lleva sus 4 clases en el orden de `TOKENS_CLASES` (salida, entrada, cache escrita, cache leida); un rol en 0 no va.
 * Los dias antes de `completo_desde` (o sin historia) van con `roles: {}`: nunca ceros inventados.
 */
import { TOKENS_CLASES, TOKENS_POR_ROL_DIAS, ROLES_TOKENS } from '../sitio/esquema/monitor-esquema.mjs';
import { calcularAlertas, claveHora } from './tokens-alertas.mjs';

const HORAS = 24;
const ROL_OTRAS = 'otras';
const CLASES = TOKENS_CLASES.length;
const VENTANA_AHORA_MIN = 5;
const HORA_MS = 60 * 60 * 1000;
/** Dias de la ventana de las alertas y del `sin_base` sin historia por hora. */
const DIAS_VENTANA = 7;
/** Umbral de alerta por omision (veces su promedio por hora): el N de `--alerta-veces`. */
export const UMBRAL_POR_OMISION = 5;
/** Sin historia de dias: no hay `completo_desde` y ningun dia anterior trae datos. */
export const SIN_HISTORIA = Object.freeze({ completoDesde: null, dias: new Map() });

const dosCifras = (n) => String(n).padStart(2, '0');
const sumaClases = (v) => v.reduce((a, b) => a + b, 0);

/** Suma `valores` (4 clases) en `destino[rol]`, creandolo si falta. */
function acumular(destino, rol, valores) {
  const actual = destino.get(rol) ?? [0, 0, 0, 0];
  for (let c = 0; c < CLASES; c += 1) actual[c] += valores[c];
  destino.set(rol, actual);
}

/** `{rol: [4]}` de un mapa rol -> clases, sin los roles en 0. */
const comoObjeto = (mapa) => Object.fromEntries([...mapa].filter(([, v]) => sumaClases(v) > 0).map(([rol, v]) => [rol, [...v]]));

/**
 * Las celdas de cada conversacion pasadas a roles: rol -> celda -> clases, solo hasta la hora `p` (lo posterior se deja fuera).
 * @returns {Map<string, Map<number, number[]>>}
 */
export function celdasPorRol(convs, rolDe, p) {
  const salida = new Map();
  const limite = (p.dia - 1) * HORAS + p.hora;
  for (const [conv, celdas] of convs) {
    const rol = rolDe(conv);
    const delRol = salida.get(rol) ?? new Map();
    for (const [celda, v] of celdas) {
      if (celda <= limite) acumular(delRol, celda, v);
    }
    salida.set(rol, delRol);
  }
  return salida;
}

/** Total por hora (4 clases sumadas) de cada rol del mes: rol -> clave de hora -> total, solo horas con consumo. */
export function totalesPorHora(porRol, anio, mes) {
  const salida = new Map();
  for (const [rol, celdas] of porRol) {
    const horas = new Map();
    for (const [celda, v] of celdas) {
      const total = sumaClases(v);
      if (total > 0) horas.set(claveHora(anio, mes, Math.floor(celda / HORAS) + 1, celda % HORAS), total);
    }
    if (horas.size > 0) salida.set(rol, horas);
  }
  return salida;
}

/** Las horas de la historia por hora (hora texto -> `{rol: total}`) que son de antes de este mes, como rol -> clave -> total. */
function horasDelArchivo(archivo, inicioMesClave) {
  const salida = new Map();
  for (const [hora, roles] of archivo) {
    const clave = Math.floor(Date.parse(`${hora}:00:00Z`) / HORA_MS);
    if (clave >= inicioMesClave) continue; // las del mes en curso salen del agregado: es la fuente que cuadra con `hoy_por_hora`
    for (const [rol, total] of Object.entries(roles)) salida.set(rol, (salida.get(rol) ?? new Map()).set(clave, total));
  }
  return salida;
}

/** Sin historia por hora no hay alertas, y todo rol con consumo en los ultimos 7 dias va en `sin_base` (nunca en silencio). */
function sinHistoriaHora(dias) {
  const conConsumo = new Set(dias.slice(-DIAS_VENTANA).flatMap((d) => Object.keys(d.roles)));
  return { alertas: [], sinBase: ROLES_TOKENS.filter((rol) => conConsumo.has(rol)) };
}

/** Alertas y `sin_base` sobre la historia por hora (meses anteriores) mas las horas del agregado del mes en curso. */
function alertasDe({ anio, mes, p, porRol, historiaHora, umbral }) {
  const horas = horasDelArchivo(historiaHora, claveHora(anio, mes, 1, 0));
  for (const [rol, delMes] of totalesPorHora(porRol, anio, mes)) horas.set(rol, new Map([...(horas.get(rol) ?? []), ...delMes]));
  return calcularAlertas({ horas, ahoraClave: claveHora(anio, mes, p.dia, p.hora), umbral });
}

/** Los roles de un dia del mes (1 a 31) desde las celdas por rol. */
function rolesDelDia(porRol, dia) {
  const roles = new Map();
  for (const [rol, celdas] of porRol) {
    for (let hora = 0; hora < HORAS; hora += 1) {
      const v = celdas.get((dia - 1) * HORAS + hora);
      if (v !== undefined) acumular(roles, rol, v);
    }
  }
  return comoObjeto(roles);
}

/** Los 60 dias que terminan hoy: hoy y los del mes desde `completo_desde` salen del agregado, los de meses anteriores de la historia. */
function armarDias({ anio, mes, p, porRol, historia }) {
  const mesTexto = `${anio}-${dosCifras(mes)}`;
  return Array.from({ length: TOKENS_POR_ROL_DIAS }, (_, i) => {
    const atras = TOKENS_POR_ROL_DIAS - 1 - i;
    const fecha = new Date(Date.UTC(anio, mes - 1, p.dia - atras)).toISOString().slice(0, 10);
    if (atras === 0) return { fecha, roles: rolesDelDia(porRol, p.dia) };
    const completo = historia.completoDesde !== null && fecha >= historia.completoDesde;
    if (!completo) return { fecha, roles: {} };
    if (fecha.startsWith(mesTexto)) return { fecha, roles: rolesDelDia(porRol, Number(fecha.slice(8, 10))) };
    return { fecha, roles: historia.dias.get(fecha) ?? {} };
  });
}

/** «Ahora» por rol: la misma ventana (5 minutos) y el mismo redondeo que `ahora_por_minuto`; un rol en 0 no va. */
function armarAhora({ minutosConv, minutoActual, rolDe }) {
  const recientes = new Map();
  for (let m = minutoActual - VENTANA_AHORA_MIN + 1; m <= minutoActual; m += 1) {
    for (const [conv, n] of minutosConv.get(m) ?? []) recientes.set(rolDe(conv), (recientes.get(rolDe(conv)) ?? 0) + n);
  }
  return Object.fromEntries([...recientes].map(([rol, n]) => [rol, Math.round(n / VENTANA_AHORA_MIN)]).filter(([, n]) => n > 0));
}

/**
 * `otras_hoy` (contrato v0.7): las conversaciones de rol `otras` con consumo HOY (hasta la hora de la corrida, el limite de `celdasPorRol`),
 * partidas en tareas programadas (`esTarea`) y sin rol: solo conteos y tokens (los 4 tipos sumados); ni nombres ni ids.
 */
function armarOtrasHoy({ convs, rolDe, esTarea, p }) {
  const desde = (p.dia - 1) * HORAS;
  const hasta = desde + p.hora;
  const otras = { tareas_programadas: { conversaciones: 0, tokens: 0 }, sin_rol: { conversaciones: 0, tokens: 0 } };
  for (const [conv, celdas] of convs) {
    if (rolDe(conv) !== ROL_OTRAS) continue;
    const tokens = [...celdas].filter(([celda]) => celda >= desde && celda <= hasta).reduce((total, [, v]) => total + sumaClases(v), 0);
    if (tokens === 0) continue;
    const grupo = esTarea(conv) ? otras.tareas_programadas : otras.sin_rol;
    grupo.conversaciones += 1;
    grupo.tokens += tokens;
  }
  return otras;
}

/**
 * @param {{anio: number, mes: number, p: {dia: number, hora: number}, convs: Map<string, Map<number, number[]>>, minutosConv: Map<number, Map<string, number>>,
 *   minutoActual: number, rolDe: (conv: string) => string, esTarea?: (conv: string) => boolean, historia?: {completoDesde: string|null, dias: Map<string, object>}, umbral?: number,
 *   historiaHora?: Map<string, object>|null}} datos
 *   `historiaHora`: hora texto -> `{rol: total}` de la historia por hora, o `null` si no hay (sin la opcion o no se pudo leer: no hay alertas y todo rol con consumo va en `sin_base`);
 *   `p`: la hora de pared de Bogota de la corrida; `historia.dias`: fecha -> `{rol: [4]}` de los dias cerrados de meses anteriores
 * @returns {{completo_desde: string|null, umbral_veces: number, ahora: object, hoy_por_hora: object[], dias: object[], alertas: object[], sin_base: string[], otras_hoy: object}}
 */
export function armarPorRol({ anio, mes, p, convs, minutosConv, minutoActual, rolDe, esTarea = () => false, historia = SIN_HISTORIA, umbral = UMBRAL_POR_OMISION, historiaHora = null }) {
  const porRol = celdasPorRol(convs, rolDe, p);
  const hoyPorHora = Array.from({ length: HORAS }, (_, hora) => {
    const roles = new Map();
    if (hora <= p.hora) for (const [rol, celdas] of porRol) { const v = celdas.get((p.dia - 1) * HORAS + hora); if (v !== undefined) acumular(roles, rol, v); }
    return comoObjeto(roles);
  });
  const dias = armarDias({ anio, mes, p, porRol, historia });
  const { alertas, sinBase } = historiaHora === null ? sinHistoriaHora(dias) : alertasDe({ anio, mes, p, porRol, historiaHora, umbral });
  return {
    completo_desde: historia.completoDesde,
    umbral_veces: umbral,
    ahora: armarAhora({ minutosConv, minutoActual, rolDe }),
    hoy_por_hora: hoyPorHora,
    dias,
    alertas,
    sin_base: sinBase,
    otras_hoy: armarOtrasHoy({ convs, rolDe, esTarea, p }),
  };
}
