// @ts-check
/**
 * Modelo puro del panel «Por rol» de Control de operación (monitor-4, `tokens.por_rol`). Sin DOM, sin reloj y sin red.
 * Recibe lo ya leído (`leerPorRol`), el día y la hora de Bogotá, el rango y el modo («todo» o «sin» lectura de caché) y devuelve
 * todo lo que se pinta, ya calculado: columnas apiladas, cifras, tipos, filas por rol, «Ahora» por rol, avisos y alertas.
 * Un día anterior a `completo_desde`, o cerrado y con `roles` vacío (hueco de la historia), nunca es 0: sale marcado `sin` (rayado) y no suma. Alturas y anchos son pasos enteros de 0 a 100.
 */
import { formatoTokens, formatoPorcentaje, SIN_DATO } from './tokens-formato.mjs';
import { ROLES, TIPOS, TIPO_CACHE_LEIDA, rolDe } from './tokens-roles.mjs';
import { pasoDe } from './tokens-modelo.mjs';
import { textoOtrasHoy } from './tokens-rol-otras.mjs';
import { alertasDe, leyendaAlerta, textoAlerta, alertasDeColumna } from './tokens-rol-alertas.mjs';

/** @typedef {NonNullable<ReturnType<typeof import('./tokens-rol-lectura.mjs').leerPorRol>>} PorRol */

export const RANGOS = Object.freeze([
  ['hoy', 'Hoy'], ['d7', '7 días'], ['mes', 'Mes actual'], ['m1', '1 mes'], ['m2', '2 meses'],
].map(([id, nombre]) => Object.freeze({ id, nombre })));
export const MODOS = Object.freeze(['todo', 'sin']);
const SIN_CACHE = 'sin lectura de caché';
const PASOS = 100;
const DIAS_RANGO = Object.freeze({ d7: 7, m1: 30, m2: 60 });
const MARCAS_HORA = Object.freeze(['00', '06', '12', '18', '23']);
const SEPARADOR = '—';
const FUERA = '—';

/** @param {string} f AAAA-MM-DD @returns {string} DD-MM */
export const ddmm = (f) => `${f.slice(8, 10)}-${f.slice(5, 7)}`;
/** @param {string} f @param {number} n @returns {string} la fecha n días antes */
export function fechaMenos(f, n) {
  const d = new Date(`${f}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString().slice(0, 10);
}
/** @param {string} rango @param {string} hoy @returns {string} primer día del rango */
function desdeDe(rango, hoy) {
  if (rango === 'hoy') return hoy;
  if (rango === 'mes') return `${hoy.slice(0, 8)}01`;
  return fechaMenos(hoy, /** @type {Record<string, number>} */ (DIAS_RANGO)[rango] - 1);
}

/** @param {readonly number[] | undefined} c @param {string} modo @returns {number} */
const valorDe = (c, modo) => (c === undefined ? 0 : c[0] + c[1] + c[2] + (modo === 'todo' ? c[3] : 0));
/** @param {Readonly<Record<string, readonly number[]>>} roles @param {string} modo */
const sumaRoles = (roles, modo) => Object.values(roles).reduce((s, c) => s + valorDe(c, modo), 0);
/** @param {readonly Readonly<Record<string, readonly number[]>>[]} lista @returns {number[]} los 4 tipos sumados */
function sumaTipos(lista) {
  const t = [0, 0, 0, 0];
  for (const roles of lista) for (const c of Object.values(roles)) c.forEach((v, k) => { t[k] += v; });
  return t;
}
/** @param {number} n @returns {string} */
const millones = (n) => formatoTokens(n, 'millones');

/**
 * @typedef {{etiqueta: string, clave: string, sin: boolean, hoy: boolean, roles: Readonly<Record<string, readonly number[]>>}} Base
 */

/** @param {PorRol} p @param {string} hoy @param {number} hora @returns {Base[]} */
function basesDeHoy(p, hoy, hora) {
  return p.horas.map((roles, h) => {
    const hh = String(h).padStart(2, '0');
    return { etiqueta: `${hh}:00`, clave: `${hoy}T${hh}`, sin: false, hoy: h === hora, roles };
  });
}

/**
 * Un día cerrado sin datos completos es el anterior a `completo_desde` o un hueco de la historia (`roles` vacío, que el recolector no inventa).
 * El día de hoy vacío no es un hueco: aún no hay consumo.
 * @param {{fecha: string, roles: object}} d @param {string} hoy @param {string} completo
 */
const diaSinDatos = (d, hoy, completo) => d.fecha < completo || (d.fecha < hoy && Object.keys(d.roles).length === 0);

/** @param {PorRol} p @param {string} hoy @param {string} desde @returns {Base[]} */
function basesDeDias(p, hoy, desde) {
  const completo = p.completoDesde ?? hoy;
  return p.dias.filter((d) => d.fecha >= desde && d.fecha <= hoy)
    .map((d) => ({ etiqueta: ddmm(d.fecha), clave: d.fecha, sin: diaSinDatos(d, hoy, completo), hoy: d.fecha === hoy, roles: d.roles }));
}

/** Pasos acumulados: la suma de los pasos de una columna es exactamente su paso total (sin errores de redondeo). @param {Record<string, number>} valores @param {number} mayor @returns {{rol: string, paso: number}[]} */
function segmentosDe(valores, mayor) {
  let acumulado = 0;
  let previo = 0;
  const salida = [];
  for (const rol of ROLES) {
    const v = valores[rol.id] ?? 0;
    if (v <= 0) continue;
    acumulado += v;
    const hasta = pasoDe((acumulado / mayor) * PASOS);
    if (hasta > previo) salida.push({ rol: rol.id, paso: hasta - previo });
    previo = hasta;
  }
  return salida;
}

/** El texto de cada línea del desglose de una columna. @param {Base} b @param {string} modo @param {PorRol} p @param {boolean} esHora */
function desgloseDe(b, modo, p, esHora) {
  if (b.sin) return [{ texto: `${b.etiqueta} · sin datos completos`, clase: null }];
  const total = sumaRoles(b.roles, modo);
  const lineas = [{ texto: `${b.etiqueta} · ${millones(total)}${modo === 'sin' ? ` ${SIN_CACHE}` : ''}`, clase: null }];
  for (const rol of ROLES) {
    const v = valorDe(b.roles[rol.id], modo);
    if (v > 0) lineas.push({ texto: `${rol.nombre}: ${millones(v)}`, clase: rol.clase });
  }
  const t = sumaTipos([b.roles]);
  const cuenta = (/** @type {number} */ k) => !(modo === 'sin' && k === TIPO_CACHE_LEIDA);
  const tt = t.reduce((s, v, k) => s + (cuenta(k) ? v : 0), 0);
  lineas.push({ texto: SEPARADOR, clase: null });
  TIPOS.forEach((tipo, k) => { if (cuenta(k)) lineas.push({ texto: `${tipo.nombre}: ${millones(t[k])} · ${formatoPorcentaje(t[k], tt)}`, clase: tipo.clase }); });
  for (const a of alertasDeColumna(p.alertas, b.clave, esHora)) lineas.push({ texto: textoAlerta(a, true), clase: 'rr-alerta' });
  return lineas;
}

/** @param {Base[]} bases @param {string} modo @param {PorRol} p @param {boolean} esHora */
function columnasDe(bases, modo, p, esHora) {
  const mayor = Math.max(1, ...bases.filter((b) => !b.sin).map((b) => sumaRoles(b.roles, modo)));
  return bases.map((b) => {
    const valores = Object.fromEntries(Object.entries(b.roles).map(([id, c]) => [id, valorDe(c, modo)]));
    return {
      etiqueta: b.etiqueta, sin: b.sin, hoy: b.hoy,
      alarma: !b.sin && alertasDeColumna(p.alertas, b.clave, esHora).length > 0,
      total: b.sin ? null : sumaRoles(b.roles, modo),
      segmentos: b.sin ? [] : segmentosDe(valores, mayor),
      desglose: desgloseDe(b, modo, p, esHora),
    };
  });
}

/** @param {number[]} t @param {string} modo */
function tiposDe(t, modo) {
  const tt = t.reduce((s, v, k) => s + (modo === 'sin' && k === TIPO_CACHE_LEIDA ? 0 : v), 0);
  return TIPOS.map((tipo, k) => {
    const fuera = modo === 'sin' && k === TIPO_CACHE_LEIDA;
    return { id: tipo.id, nombre: tipo.nombre, clase: tipo.clase, valor: t[k], texto: millones(t[k]), fuera, pct: fuera ? FUERA : formatoPorcentaje(t[k], tt), paso: fuera ? 0 : pasoDe((t[k] / (tt || 1)) * PASOS) };
  });
}

/** Por rol: lo que suma el rango y lo de hoy. @param {Base[]} cuentan @param {Readonly<Record<string, readonly number[]>>} hoyRoles @param {string} modo */
function totalesPorRol(cuentan, hoyRoles, modo) {
  /** @type {Record<string, number>} */
  const rango = {};
  for (const b of cuentan) for (const [id, c] of Object.entries(b.roles)) rango[id] = (rango[id] ?? 0) + valorDe(c, modo);
  const hoy = Object.fromEntries(Object.entries(hoyRoles).map(([id, c]) => [id, valorDe(c, modo)]));
  return { rango, hoy };
}

/** @param {PorRol} p @param {Record<string, number>} rango @param {Record<string, number>} hoy @param {string} esteRango @param {readonly any[]} alertas */
function filasDe(p, rango, hoy, esteRango, alertas) {
  const total = Object.values(rango).reduce((s, v) => s + v, 0);
  const ids = ROLES.map((r) => r.id).filter((id) => (rango[id] ?? 0) > 0 || (hoy[id] ?? 0) > 0 || (p.ahora[id] ?? 0) > 0);
  ids.sort((a, b) => (rango[b] ?? 0) - (rango[a] ?? 0));
  const tope = Math.max(1, ...ids.map((id) => rango[id] ?? 0));
  return ids.map((id) => {
    const r = rango[id] ?? 0;
    const h = hoy[id] ?? 0;
    const rol = /** @type {NonNullable<ReturnType<typeof rolDe>>} */ (rolDe(id));
    return {
      rol: id, nombre: rol.nombre, clase: rol.clase, rangoValor: r, hoyValor: h,
      rangoTexto: esteRango === 'hoy' ? null : millones(r), hoyTexto: millones(h), pct: formatoPorcentaje(r, total),
      pasoRango: pasoDe((r / tope) * PASOS), pasoHoy: pasoDe((h / tope) * PASOS),
      ahoraTexto: (p.ahora[id] ?? 0) > 0 ? formatoTokens(p.ahora[id], 'entero') : null,
      alarma: alertas.some((a) => a.rol === id), sinBase: p.sinBase.includes(id),
    };
  });
}

/** @param {PorRol} p */
function ahoraDe(p) {
  return ROLES.filter((r) => (p.ahora[r.id] ?? 0) > 0).sort((a, b) => p.ahora[b.id] - p.ahora[a.id])
    .map((r) => ({ rol: r.id, nombre: r.nombre, clase: r.clase, texto: formatoTokens(p.ahora[r.id], 'entero') }));
}

/** @param {unknown} v @param {readonly string[]} validos @param {string} que */
function validar(v, validos, que) {
  if (typeof v !== 'string' || !validos.includes(v)) throw new RangeError(`${que} desconocido: ${String(v)}`);
}

/**
 * @param {PorRol} p lo leído de `tokens.por_rol`
 * @param {{hoy: string, hora: number, rango: string, modo: string}} entrada `hoy` AAAA-MM-DD de Bogotá; `hora` 0 a 23 (o -1 si no se sabe)
 */
export function modeloRol(p, { hoy, hora, rango, modo }) {
  validar(rango, RANGOS.map((r) => r.id), 'rango');
  validar(modo, MODOS, 'modo');
  const nombre = /** @type {{nombre: string}} */ (RANGOS.find((r) => r.id === rango)).nombre;
  const esHora = rango === 'hoy';
  const desde = desdeDe(rango, hoy);
  const bases = esHora ? basesDeHoy(p, hoy, hora) : basesDeDias(p, hoy, desde);
  const completo = p.completoDesde ?? hoy;
  const hoyRoles = p.dias.find((d) => d.fecha === hoy)?.roles ?? {};
  const cuentan = esHora ? [{ roles: hoyRoles, sin: false }] : bases.filter((b) => !b.sin);
  const { rango: porRango, hoy: porHoy } = totalesPorRol(/** @type {Base[]} */ (cuentan), hoyRoles, modo);
  const efectivo = desde < completo ? completo : desde;
  const alertas = alertasDe(p.alertas, esHora ? hoy : efectivo, esHora);
  const horaActual = hora >= 0 && hora < 24 ? p.horas[hora] : null;
  return {
    rango: { id: rango, nombre }, modo,
    aviso: !esHora && desde < completo ? `Sin datos completos antes del ${ddmm(completo)}: la cifra cuenta desde ese día.` : null,
    columnas: columnasDe(bases, modo, p, esHora),
    ejes: esHora ? [...MARCAS_HORA] : [bases[0], bases[Math.floor(bases.length / 2)], bases[bases.length - 1]].map((b) => b.etiqueta),
    cifraHoy: { valor: sumaRoles(hoyRoles, modo), texto: millones(sumaRoles(hoyRoles, modo)), unidad: modo === 'sin' ? SIN_CACHE : 'desde las 00:00' },
    cifraRango: esHora
      ? { rotulo: 'Esta hora', valor: horaActual === null ? null : sumaRoles(horaActual, modo), texto: horaActual === null ? SIN_DATO : millones(sumaRoles(horaActual, modo)), unidad: `desde las ${String(hora).padStart(2, '0')}:00` }
      : { rotulo: nombre, valor: Object.values(porRango).reduce((s, v) => s + v, 0), texto: millones(Object.values(porRango).reduce((s, v) => s + v, 0)), unidad: `del ${ddmm(efectivo)} al ${ddmm(hoy)}` },
    tipos: tiposDe(sumaTipos(esHora ? [hoyRoles] : /** @type {Base[]} */ (cuentan).map((b) => b.roles)), modo),
    filas: filasDe(p, esHora ? porHoy : porRango, porHoy, rango, alertas),
    ahora: ahoraDe(p),
    alerta: alertas.length === 0 ? null : `${textoAlerta(alertas[alertas.length - 1], false, p.umbral)}${alertas.length > 1 ? ` Hay ${alertas.length} en el rango.` : ''}`,
    leyendaAlerta: leyendaAlerta(alertas.length, p.umbral, p.sinBase),
    otrasHoy: textoOtrasHoy(p.otrasHoy),
    nombreAria: `${nombre}: ${millones(Object.values(porRango).reduce((s, v) => s + v, 0))} tokens${modo === 'sin' ? ` ${SIN_CACHE}` : ''}; el detalle por rol está en la lista de abajo`,
  };
}
