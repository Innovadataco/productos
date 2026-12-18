/**
 * Expresiones cron de 5 campos (minuto hora dia mes semana) y su proxima corrida
 * en hora de pared de Bogota (UTC-5 fijo, sin horario de verano).
 * Solo numeros, listas, rangos y pasos: sin nombres, macros ni L W # ?.
 */
import { falla, ok } from './resultado.mjs';
import { instanteBogota, paredBogota } from './tiempo.mjs';

const LARGO_MAX = 80;
const MINUTO_MS = 60 * 1000;
/** Dias que se miran hacia adelante (8 anios, para alcanzar un 29 de febrero). */
export const HORIZONTE_DIAS = 8 * 366;

const CAMPO_VALIDO = /^[0-9*,/-]+$/;
const NUMERO = /^[0-9]{1,2}$/;

/** Limites de cada campo, en el orden de la expresion. */
const LIMITES = Object.freeze([
  Object.freeze({ min: 0, max: 59 }),
  Object.freeze({ min: 0, max: 23 }),
  Object.freeze({ min: 1, max: 31 }),
  Object.freeze({ min: 1, max: 12 }),
  Object.freeze({ min: 0, max: 7 }),
]);

/**
 * @param {string} texto
 * @param {{min: number, max: number}} lim
 * @returns {number | null} el numero si es entero y esta dentro del limite
 */
function numero(texto, lim) {
  if (!NUMERO.test(texto)) return null;
  const n = Number(texto);
  return n >= lim.min && n <= lim.max ? n : null;
}

/**
 * Valores de una parte (`*`, `n`, `a-b`, con `/paso` opcional).
 * @param {string} parte
 * @param {{min: number, max: number}} lim
 * @returns {number[] | null}
 */
function valoresDeParte(parte, lim) {
  const trozos = parte.split('/');
  if (trozos.length > 2) return null;
  const [base, pasoTxt] = trozos;
  let paso = 1;
  if (pasoTxt !== undefined) {
    if (!NUMERO.test(pasoTxt)) return null;
    paso = Number(pasoTxt);
    if (paso < 1) return null;
  }
  let desde;
  let hasta;
  if (base === '*') {
    desde = lim.min;
    hasta = lim.max;
  } else if (base.includes('-')) {
    const extremos = base.split('-');
    if (extremos.length !== 2) return null;
    desde = numero(extremos[0], lim);
    hasta = numero(extremos[1], lim);
    if (desde === null || hasta === null || desde > hasta) return null;
  } else {
    desde = numero(base, lim);
    if (desde === null) return null;
    hasta = pasoTxt === undefined ? desde : lim.max;
  }
  const valores = [];
  for (let v = desde; v <= hasta; v += paso) valores.push(v);
  return valores;
}

/**
 * @param {string} campo
 * @param {{min: number, max: number}} lim
 * @returns {number[] | null} valores ordenados y sin repetir
 */
function valoresDeCampo(campo, lim) {
  const todos = [];
  for (const parte of campo.split(',')) {
    const v = valoresDeParte(parte, lim);
    if (v === null) return null;
    todos.push(...v);
  }
  return todos;
}

/**
 * @param {number[]} valores
 * @returns {number[]} ordenados y sin repetir
 */
function ordenados(valores) {
  return [...new Set(valores)].sort((a, b) => a - b);
}

/**
 * Analiza una expresion cron de 5 campos.
 * Como Vixie-cron, un campo de dia del mes o de dia de la semana que EMPIEZA con asterisco (incluido el de paso, por
 * ejemplo asterisco barra 2) es comodin y no cuenta como restringido. Asi, con paso 2 en el dia del mes y lunes en la
 * semana se exige AND (dia impar Y lunes); solo con ambos campos restringidos (ninguno empieza con asterisco) basta uno (OR).
 * @param {unknown} expr
 * @returns {{ok: boolean, valor?: object, codigo?: string}}
 *   `ok({minutos, horas, dias, meses, semana, diaRestringido, semanaRestringida})` o `falla('CRON')`
 */
export function parsearCron(expr) {
  if (typeof expr !== 'string' || expr.length > LARGO_MAX) return falla('CRON');
  const campos = expr.split(' ');
  if (campos.length !== 5 || campos.some((c) => !CAMPO_VALIDO.test(c))) return falla('CRON');
  const listas = campos.map((c, i) => valoresDeCampo(c, LIMITES[i]));
  if (listas.some((l) => l === null)) return falla('CRON');
  const [minutos, horas, dias, meses, semanaBruta] = listas;
  return ok({
    minutos: ordenados(minutos),
    horas: ordenados(horas),
    dias: ordenados(dias),
    meses: ordenados(meses),
    semana: ordenados(semanaBruta.map((d) => d % 7)),
    diaRestringido: !campos[2].startsWith('*'),
    semanaRestringida: !campos[4].startsWith('*'),
  });
}

/**
 * @param {{dias: number[], semana: number[], diaRestringido: boolean, semanaRestringida: boolean}} c
 * @param {number} dia
 * @param {number} semana
 * @returns {boolean} regla de cron: si ambos campos estan restringidos (ninguno empieza con `*`) basta uno; si no, deben coincidir los dos
 */
function coincideDia(c, dia, semana) {
  const porDia = c.dias.includes(dia);
  const porSemana = c.semana.includes(semana);
  return c.diaRestringido && c.semanaRestringida ? porDia || porSemana : porDia && porSemana;
}

/**
 * Primer minuto estrictamente posterior al de `desdeMs` que cumple la expresion,
 * en hora de pared de Bogota.
 * @param {unknown} expr
 * @param {number} desdeMs ms desde la epoca (UTC)
 * @returns {number | null} ms desde la epoca, o `null` si la expresion es invalida
 *   o no hay coincidencia dentro de `HORIZONTE_DIAS`
 */
export function proximaCorrida(expr, desdeMs) {
  const r = parsearCron(expr);
  if (!r.ok || typeof desdeMs !== 'number' || !Number.isFinite(desdeMs)) return null;
  const c = r.valor;
  const inicio = paredBogota(Math.floor(desdeMs / MINUTO_MS) * MINUTO_MS);
  const minutoInicio = instanteBogota(inicio);
  for (let i = 0; i <= HORIZONTE_DIAS; i += 1) {
    // Date.UTC normaliza el desborde de dia y mes; el calendario es el de pared de Bogota.
    const f = new Date(Date.UTC(inicio.anio, inicio.mes - 1, inicio.dia + i));
    const dia = { anio: f.getUTCFullYear(), mes: f.getUTCMonth() + 1, dia: f.getUTCDate() };
    if (!c.meses.includes(dia.mes) || !coincideDia(c, dia.dia, f.getUTCDay())) continue;
    for (const hora of c.horas) {
      for (const minuto of c.minutos) {
        const ms = instanteBogota({ ...dia, hora, minuto });
        if (ms > minutoInicio) return ms;
      }
    }
  }
  return null;
}
