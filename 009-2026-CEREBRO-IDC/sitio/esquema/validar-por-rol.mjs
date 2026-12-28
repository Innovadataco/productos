// Reglas cruzadas de `tokens` (esquema `monitor-4`, MONITOR-CONTRATO.md v0.6): día y mes de Bogotá, sumas, y las de `por_rol`:
// días consecutivos, «ahora», alertas y `sin_base`. Funciones puras sobre el valor ya validado en su forma: devuelven
// verdadero o falso y el validador decide el código. Portable: sin node:, sin estado de módulo.
import { bogotaDe, diasCiviles, diasDelMes, fechaCivil } from './fecha-bogota.mjs';
import { TOKENS_CLASES, TOKENS_POR_ROL_DIAS, TOKENS_ALERTAS_DIAS, MONITOR_TRABAJANDO_ROLES_MAX } from './monitor-esquema.mjs';

const RE_SESION = /sesion/;
const MARCAS_COMBINADAS = ['\u0300', '\u036f'];
/** `veces` va redondeado a un decimal (medio decimal de tolerancia) y `promedio` a un entero (medio token): el cociente puede moverse en ambos sentidos. */
const ALERTA_TOLERANCIA = 0.05 + 2 ** -30;
const MEDIO = 0.5;

const suma = (lista) => lista.reduce((a, b) => a + b, 0);
const sumaTipos = (tipos) => suma(tipos);
const totalRoles = (roles) => suma(Object.values(roles).map(sumaTipos));
const texto2 = (n) => String(n).padStart(2, '0');
const fechaTexto = ({ anio, mes, dia }) => `${anio}-${texto2(mes)}-${texto2(dia)}`;
const sinCeros = (roles) => Object.values(roles).every((tipos) => sumaTipos(tipos) > 0);

/** Minúsculas y sin tildes (sin expresión con bandera global: el candado de portabilidad la prohíbe). */
const sinTildes = (texto) => [...texto.toLowerCase().normalize('NFD')].filter((c) => c < MARCAS_COMBINADAS[0] || c > MARCAS_COMBINADAS[1]).join('');

/**
 * ¿Lleva la palabra «sesion» (sin tildes, cualquier caso) alguna clave o texto del nodo crudo?
 * @param {{tipo: string}} nodo nodo del analizador estricto
 * @returns {boolean}
 */
export function contieneSesion(nodo) {
  if (nodo.tipo === 'texto') return RE_SESION.test(sinTildes(nodo.valor));
  if (nodo.tipo === 'arreglo') return nodo.items.some(contieneSesion);
  if (nodo.tipo !== 'objeto') return false;
  return nodo.pares.some(([clave, valor]) => RE_SESION.test(sinTildes(clave)) || contieneSesion(valor));
}

/** Un rol en 0 no va: ni en «ahora», ni en una hora, ni en un día. */
const rolesSinCeros = (p) => Object.values(p.ahora).every((v) => v > 0) && p.hoy_por_hora.every(sinCeros) && p.dias.every((d) => sinCeros(d.roles));

/** Cada hora de hoy y cada tipo de las 24 horas cuadran con `hoy`. */
function cuadraHoy(p, t) {
  if (!p.hoy_por_hora.every((roles, h) => totalRoles(roles) === t.hoy.por_hora[h])) return false;
  return TOKENS_CLASES.every((c, i) => suma(p.hoy_por_hora.map((roles) => suma(Object.values(roles).map((tipos) => tipos[i])))) === t.hoy.clases[c]);
}

/** Los 60 días consecutivos que terminan hoy, el último suma `hoy.total`, los del mes desde `completo_desde` suman `mes.por_dia`, y antes de `completo_desde` no hay datos. */
function cuadraDias(p, t) {
  const [a, m, d] = t.hoy.fecha.split('-').map(Number);
  const hoyDias = diasCiviles(a, m, d);
  const desde = p.completo_desde;
  if (desde !== null && desde > t.hoy.fecha) return false;
  return p.dias.every((dia, i) => {
    if (dia.fecha !== fechaTexto(fechaCivil(hoyDias - (TOKENS_POR_ROL_DIAS - 1 - i)))) return false;
    if (i === TOKENS_POR_ROL_DIAS - 1) return totalRoles(dia.roles) === t.hoy.total;
    if (desde === null || dia.fecha < desde) return Object.keys(dia.roles).length === 0;
    return dia.fecha.slice(0, 7) !== t.mes.mes || totalRoles(dia.roles) === t.mes.por_dia[Number(dia.fecha.slice(8, 10)) - 1];
  });
}

/** «Ahora» por rol suma `ahora_por_minuto`, con la holgura del redondeo: ± el número de roles. */
const cuadraAhora = (p, t) => Math.abs(suma(Object.values(p.ahora)) - t.ahora_por_minuto) <= Object.keys(p.ahora).length;

/** Una alerta: alcanza el umbral, su razón es tokens / promedio (un decimal), cae en los últimos 7 días y, si es de hoy, coincide con la hora de hoy. */
function alertaValida(a, p, t, hora) {
  if (a.promedio < 1 || a.veces < p.umbral_veces) return false;
  if (a.veces < a.tokens / (a.promedio + MEDIO) - ALERTA_TOLERANCIA || a.veces > a.tokens / (a.promedio - MEDIO) + ALERTA_TOLERANCIA) return false;
  const fecha = a.hora.slice(0, 10);
  const primera = p.dias[TOKENS_POR_ROL_DIAS - TOKENS_ALERTAS_DIAS - 1].fecha; // 8 fechas: la ventana de 168 h cruza hasta 8 días civiles
  if (fecha < primera || fecha > t.hoy.fecha) return false;
  if (fecha !== t.hoy.fecha) return true;
  const h = Number(a.hora.slice(11));
  return h <= hora && a.tokens === suma(p.hoy_por_hora[h][a.rol] ?? []);
}

/** Alertas válidas y sin repetir (rol, hora), y `sin_base` sin repetir ni roles que ya tienen alerta. */
function cuadraAlertas(p, t, hora) {
  if (!p.alertas.every((a) => alertaValida(a, p, t, hora))) return false;
  if (new Set(p.alertas.map((a) => `${a.rol}|${a.hora}`)).size !== p.alertas.length) return false;
  if (new Set(p.sin_base).size !== p.sin_base.length) return false;
  return p.sin_base.every((rol) => !p.alertas.some((a) => a.rol === rol));
}

/** `otras_hoy`: tareas programadas + sin rol suman los 4 tipos de `otras` del último día de `dias` (que es hoy). */
function cuadraOtrasHoy(p) {
  const { tareas_programadas: tareas, sin_rol: sinRol } = p.otras_hoy;
  return tareas.tokens + sinRol.tokens === sumaTipos(p.dias[TOKENS_POR_ROL_DIAS - 1].roles.otras ?? []);
}

/**
 * ¿Cuadra `tokens.por_rol` con el resto de `tokens`?
 * @param {object} t `tokens` completo ya validado en su forma
 * @param {number} hora hora de Bogotá de `generado` (0 a 23)
 * @returns {boolean}
 */
function porRolCuadra(t, hora) {
  const p = t.por_rol;
  return rolesSinCeros(p) && cuadraHoy(p, t) && cuadraDias(p, t) && cuadraAhora(p, t) && cuadraAlertas(p, t, hora) && cuadraOtrasHoy(p);
}

/** `tokens` ya completo: día y mes de Bogotá de `generado`, sumas, lo que está por venir en 0 y, al final, `por_rol`. */
function hoyYMesCuadran(t, { anio, mes, dia, hora }) {
  const mesTexto = `${anio}-${texto2(mes)}`;
  if (t.hoy.fecha !== `${mesTexto}-${texto2(dia)}` || t.mes.mes !== mesTexto) return false;
  if (t.mes.por_dia.length !== diasDelMes(anio, mes)) return false;
  const clases = TOKENS_CLASES.map((c) => t.hoy.clases[c]);
  if (suma(t.hoy.por_hora) !== t.hoy.total || suma(clases) !== t.hoy.total) return false;
  if (suma(t.mes.por_dia) !== t.mes.total || t.mes.por_dia[dia - 1] !== t.hoy.total) return false;
  return t.hoy.por_hora.slice(hora + 1).every((v) => v === 0) && t.mes.por_dia.slice(dia).every((v) => v === 0);
}

/**
 * Las reglas cruzadas de `tokens` completo (tokens y por_rol de monitor-4).
 * @param {{generado: string, tokens: object}} m `monitor.json` ya validado en su forma
 * @returns {boolean}
 */
export function tokensCuadra(m) {
  const fecha = bogotaDe(m.generado);
  return hoyYMesCuadran(m.tokens, fecha) && porRolCuadra(m.tokens, fecha.hora);
}

/**
 * `contadores.trabajando_roles` (monitor-5): nombres sin repetir y con largo exacto min(trabajando, tope).
 * @param {{trabajando: number, trabajando_roles: readonly string[]}} contadores ya validado en su forma
 * @returns {boolean}
 */
export function trabajandoRolesCuadra({ trabajando, trabajando_roles: roles }) {
  return new Set(roles).size === roles.length && roles.length === Math.min(trabajando, MONITOR_TRABAJANDO_ROLES_MAX);
}
