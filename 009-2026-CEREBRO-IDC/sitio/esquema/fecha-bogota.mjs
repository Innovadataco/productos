// Fecha y hora de Bogotá (UTC-5 fijo, sin horario de verano) de un instante ISO-8601 con zona, solo con aritmética:
// sin `Date` ni reloj, porque el validador es portable (página, recolector y pruebas lo cargan igual).
import { BOGOTA_MINUTOS } from './monitor-esquema.mjs';

const MINUTOS = 60;
const RE_ISO = /^([0-9]{4})-([0-9]{2})-([0-9]{2})T([0-9]{2}):([0-9]{2})(:[0-9]{2})?(Z|[+-][0-9]{2}:[0-9]{2})$/;

const MINUTOS_DIA = 24 * MINUTOS;
const esBisiesto = (a) => (a % 4 === 0 && a % 100 !== 0) || a % 400 === 0;
export const diasDelMes = (anio, mes) => [31, esBisiesto(anio) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][mes - 1];

/** Días desde 1970-01-01 de una fecha civil (algoritmo de Hinnant), sin `Date`: el validador es portable y sin reloj. */
export function diasCiviles(anio, mes, dia) {
  const a = anio - (mes <= 2 ? 1 : 0);
  const era = Math.floor(a / 400);
  const aEra = a - era * 400;
  const dEnAnio = Math.floor((153 * (mes + (mes > 2 ? -3 : 9)) + 2) / 5) + dia - 1;
  return era * 146097 + aEra * 365 + Math.floor(aEra / 4) - Math.floor(aEra / 100) + dEnAnio - 719468;
}

/** Fecha civil de un número de días desde 1970-01-01 (inversa de `diasCiviles`). */
export function fechaCivil(dias) {
  const z = dias + 719468;
  const era = Math.floor(z / 146097);
  const dEra = z - era * 146097;
  const aEra = Math.floor((dEra - Math.floor(dEra / 1460) + Math.floor(dEra / 36524) - Math.floor(dEra / 146096)) / 365);
  const dEnAnio = dEra - (365 * aEra + Math.floor(aEra / 4) - Math.floor(aEra / 100));
  const mp = Math.floor((5 * dEnAnio + 2) / 153);
  const mes = mp + (mp < 10 ? 3 : -9);
  return { anio: aEra + era * 400 + (mes <= 2 ? 1 : 0), mes, dia: dEnAnio - Math.floor((153 * mp + 2) / 5) + 1 };
}

/** Año, mes (1 a 12), día y hora de Bogotá del ISO `generado` (zona fija UTC-5), solo con aritmética. */
export function bogotaDe(iso) {
  const m = RE_ISO.exec(iso);
  const zona = m[7] === 'Z' ? 0 : (m[7][0] === '-' ? -1 : 1) * (Number(m[7].slice(1, 3)) * MINUTOS + Number(m[7].slice(4, 6)));
  // minutos desde la época en UTC, luego en Bogotá; el día y la hora salen del cociente y el resto del día
  const minutosUtc = diasCiviles(Number(m[1]), Number(m[2]), Number(m[3])) * MINUTOS_DIA + Number(m[4]) * MINUTOS + Number(m[5]) - zona;
  const local = minutosUtc + BOGOTA_MINUTOS;
  const dias = Math.floor(local / MINUTOS_DIA);
  return { ...fechaCivil(dias), hora: Math.floor((local - dias * MINUTOS_DIA) / MINUTOS) };
}

const RE_FECHA = /^([0-9]{4})-([0-9]{2})-([0-9]{2})$/;
const RE_MES = /^([0-9]{4})-([0-9]{2})$/;
const RE_HORA = /^([0-9]{4})-([0-9]{2})-([0-9]{2})T([0-9]{2})$/;
const MESES = 12;
const ANIO_MIN = 2000;
const HORAS = 24;

const entre = (texto, minimo, maximo) => Number(texto) >= minimo && Number(texto) <= maximo;
/** El mes es de 1 a 12, el dia existe en ese mes (`2026-02-31` no) y el anio no es absurdo (`0000-01-01` no). */
const mesYDia = (m) => entre(m[1], ANIO_MIN, 9999) && entre(m[2], 1, MESES) && entre(m[3], 1, diasDelMes(Number(m[1]), Number(m[2])));

/** Formatos de fecha y hora de `monitor.json` (nombre -> comprobación): ISO con zona, `AAAA-MM-DD`, `AAAA-MM` y `AAAA-MM-DDTHH`. */
export const FORMATOS_FECHA = Object.freeze({
  iso: (valor) => {
    const m = RE_ISO.exec(valor);
    return m !== null && mesYDia(m) && entre(m[4], 0, HORAS - 1) && entre(m[5], 0, MINUTOS - 1);
  },
  fecha: (valor) => {
    const m = RE_FECHA.exec(valor);
    return m !== null && mesYDia(m);
  },
  mes: (valor) => {
    const m = RE_MES.exec(valor);
    return m !== null && entre(m[2], 1, MESES);
  },
  hora: (valor) => {
    const m = RE_HORA.exec(valor);
    return m !== null && mesYDia(m) && entre(m[4], 0, HORAS - 1);
  },
});
