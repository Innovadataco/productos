/**
 * Lectura de UN mes de transcripciones, sin estado en memoria entre mes y mes: la comparten la reconstruccion (`reconstruir-tokens.mjs`) y la
 * recuperacion de huecos del residente (`recuperar-huecos.mjs`). Devuelve el agregado del mes y su lector, y de ahi las filas de la historia por dia
 * y por hora. Una lectura incompleta (archivos sin leer, corte por memoria, carpeta ilegible) es `null`: nunca una cifra parcial.
 */
import { crearAgregado } from './tokens-agregado.mjs';
import { crearLector } from './tokens-lector.mjs';
import { crearRolDe, filasDeHoras, HORAS_HISTORIA } from './tokens-comun.mjs';
import { claveHora } from './tokens-alertas.mjs';
import { paredBogota, instanteBogota } from './tiempo.mjs';

/** Presupuesto de bytes por llamada al lector: la lectura de un mes no compite con corridas de un minuto. */
const PRESUPUESTO_BYTES = 256 * 1024 * 1024;
const MAXIMO_VUELTAS = 10 * 1000;

const dosCifras = (n) => String(n).padStart(2, '0');

/** Los meses (anio, mes) de Bogota desde `desdeMs` hasta `hastaMs`, en orden. */
export function mesesEntre(desdeMs, hastaMs) {
  const meses = [];
  const fin = paredBogota(hastaMs);
  for (let p = paredBogota(desdeMs); p.anio < fin.anio || (p.anio === fin.anio && p.mes <= fin.mes); p = { anio: p.mes === 12 ? p.anio + 1 : p.anio, mes: p.mes === 12 ? 1 : p.mes + 1 }) {
    meses.push({ anio: p.anio, mes: p.mes });
  }
  return meses;
}

/** Lee un mes entero: `null` si algo no se pudo leer (archivos sin leer, corte por memoria o carpeta ilegible). */
export async function leerMes({ proyectos, anio, mes, ahoraMs, rss, topeRss }) {
  const agregado = crearAgregado({ anio, mes });
  const lector = crearLector({ proyectos, agregado, ...(rss === undefined ? {} : { rss }), topeRss });
  for (let vuelta = 0; vuelta < MAXIMO_VUELTAS; vuelta += 1) {
    const r = await lector.avanzar({ ahoraMs, presupuestoBytes: PRESUPUESTO_BYTES });
    if (!r.listado || r.sinLeer > 0 || r.cortada) return null;
    if (r.terminado) return { agregado, lector };
  }
  return null;
}

/** La clave de la primera hora del mes siguiente y el ultimo instante (ms) del mes del agregado. */
export const siguiente = ({ anio, mes }) => ({ anio: mes === 12 ? anio + 1 : anio, mes: mes === 12 ? 1 : mes + 1 });
export const finDeMes = (a) => instanteBogota({ ...siguiente(a), dia: 1, hora: 0, minuto: 0 }) - 1;

/** Las horas cerradas de los ultimos 15 dias de este mes como filas de la historia por hora. */
export function horasDelMes({ agregado, lector }, contexto, ahoraMs) {
  const p = paredBogota(ahoraMs);
  const ahoraClave = claveHora(p.anio, p.mes, p.dia, p.hora);
  const sig = siguiente(agregado);
  const horas = agregado.horas(Math.min(ahoraMs, finDeMes(agregado)), crearRolDe(contexto, lector.indicios));
  return filasDeHoras(horas, { desdeClave: ahoraClave - HORAS_HISTORIA, hastaClave: Math.min(ahoraClave, claveHora(sig.anio, sig.mes, 1, 0)) });
}

/** Las filas de los dias CERRADOS de un mes (de `desde` a `hasta`, ambos AAAA-MM-DD) con el `origen` dado; `omitirVacios`: sin los dias sin consumo (no hay dato). */
export function filasDelMes({ agregado, lector }, contexto, { desde, hasta, ahoraMs, origen = 'reconstruido', omitirVacios = false }) {
  const mesTexto = `${agregado.anio}-${dosCifras(agregado.mes)}`;
  const t = agregado.instantanea(Math.min(ahoraMs, finDeMes(agregado)), { rolDe: crearRolDe(contexto, lector.indicios), historia: { completoDesde: desde, dias: new Map() } });
  if (t === null) return null;
  return t.por_rol.dias.filter((d) => d.fecha.startsWith(mesTexto) && d.fecha >= desde && d.fecha <= hasta).filter((d) => !omitirVacios || Object.keys(d.roles).length > 0).map((d) => ({ fecha: d.fecha, roles: d.roles, origen }));
}

