/**
 * Recuperacion de huecos de las dos historias (por dia y por hora) en el cambio de mes: el contador de tokens (`tokens.mjs`) cierra solo los dias y las
 * horas del mes en curso (salen de su agregado); lo que cayo en un mes ANTERIOR mientras el residente estaba caido no esta en memoria y se lee de las
 * transcripciones con el mismo codigo de la reconstruccion (`lectura-mes.mjs`).
 * - Compara la ULTIMA linea de cada historia con el ultimo dia y la ultima hora cerrados del mes anterior. Si falta algo, lee ese mes (y los
 *   intermedios) y devuelve las filas de los dias (origen `recuperado`) y de las horas que faltan. Acotado a lo que la historia retiene: los dias, desde su
 *   ultima linea (nunca antes de `completo_desde`); las horas, los ultimos 15 dias.
 * - Si las transcripciones ya no tienen esos dias u horas (sin consumo en lo leido), NO hay fila: ni linea ni ceros. El hueco queda y `dias` lo muestra con `roles: {}`.
 * - Todo o nada: si algun mes no se pudo leer del todo (archivos sin leer, corte por memoria), devuelve `null` y no se escribe nada.
 * - Con una historia vacia no hay con que comparar: no recupera (la siembra la reconstruccion).
 */
import { mesesEntre, leerMes, horasDelMes, filasDelMes } from './lectura-mes.mjs';
import { HORAS_HISTORIA } from './tokens-comun.mjs';
import { claveHora } from './tokens-alertas.mjs';
import { paredBogota, instanteBogota } from './tiempo.mjs';
import { DIA_MS } from './constantes.mjs';

const dosCifras = (n) => String(n).padStart(2, '0');
const fechaDeMs = (ms) => new Date(ms).toISOString().slice(0, 10);
const masUnDia = (fecha) => fechaDeMs(Date.parse(`${fecha}T00:00:00Z`) + DIA_MS);

/** La ultima clave de hora de la historia por hora (`Map` hora texto -> roles), o `null` si esta vacia. */
function ultimaClaveHora(horas) {
  let ultima = null;
  for (const hora of horas.keys()) {
    const clave = Math.floor(Date.parse(`${hora}:00:00Z`) / (60 * 60 * 1000));
    if (ultima === null || clave > ultima) ultima = clave;
  }
  return ultima;
}

/**
 * Los rangos que faltan de los meses anteriores: dias (AAAA-MM-DD, `[desde, hasta]`) y horas (claves, `[desde, hasta]`), o `null` en cada uno si no falta nada.
 * @returns {{dias: {desde: string, hasta: string}|null, horas: {desde: number, hasta: number}|null}}
 */
export function huecosDeMesesAnteriores({ ahoraMs, historiaDias, historiaHora }) {
  const p = paredBogota(ahoraMs);
  const inicioMes = `${p.anio}-${dosCifras(p.mes)}-01`;
  const ultimoDiaPrevio = fechaDeMs(Date.parse(`${inicioMes}T00:00:00Z`) - DIA_MS);
  let dias = null;
  if (historiaDias.completoDesde !== null && historiaDias.dias.size > 0) {
    const ultima = [...historiaDias.dias.keys()].sort().at(-1);
    const desde = masUnDia(ultima) > historiaDias.completoDesde ? masUnDia(ultima) : historiaDias.completoDesde;
    if (desde <= ultimoDiaPrevio) dias = { desde, hasta: ultimoDiaPrevio };
  }
  let horas = null;
  const ultimaHora = historiaHora === null ? null : ultimaClaveHora(historiaHora);
  if (ultimaHora !== null) {
    const ahoraClave = claveHora(p.anio, p.mes, p.dia, p.hora);
    const desde = Math.max(ultimaHora + 1, ahoraClave - HORAS_HISTORIA);
    const hasta = claveHora(p.anio, p.mes, 1, 0) - 1;
    if (desde <= hasta) horas = { desde, hasta };
  }
  return { dias, horas };
}

/** Los meses (anio, mes) que hay que leer para cubrir los dos rangos. */
function mesesNecesarios({ dias, horas }, ahoraMs) {
  const desdes = [];
  if (dias !== null) desdes.push(Date.parse(`${dias.desde}T12:00:00Z`));
  if (horas !== null) desdes.push(horas.desde * 60 * 60 * 1000);
  const mas = Math.min(...desdes);
  const p = paredBogota(ahoraMs);
  return mesesEntre(mas, instanteBogota({ anio: p.anio, mes: p.mes, dia: 1, hora: 0, minuto: 0 }) - 1);
}

/**
 * @param {{proyectos: string, ahoraMs: number, contexto: {roles?: Map<string, string>, estado?: object}, historiaDias: {completoDesde: string|null, dias: Map<string, object>},
 *   historiaHora: Map<string, object>|null, rss?: () => number, topeRss?: number}} datos
 * @returns {Promise<{dias: object[], horas: object[]}|null>} las filas que faltan (pueden ser 0), o `null` si la lectura no fue completa
 */
export async function recuperarHuecos({ proyectos, ahoraMs, contexto, historiaDias, historiaHora, rss, topeRss }) {
  const huecos = huecosDeMesesAnteriores({ ahoraMs, historiaDias, historiaHora });
  if (huecos.dias === null && huecos.horas === null) return { dias: [], horas: [] };
  const filasDias = [];
  const filasHoras = [];
  for (const { anio, mes } of mesesNecesarios(huecos, ahoraMs)) {
    const leido = await leerMes({ proyectos, anio, mes, ahoraMs, rss, ...(topeRss === undefined ? {} : { topeRss }) });
    if (leido === null) return null;
    const ctx = { ...contexto };
    if (huecos.dias !== null) {
      const delMes = filasDelMes(leido, ctx, { desde: huecos.dias.desde, hasta: huecos.dias.hasta, ahoraMs, origen: 'recuperado', omitirVacios: true });
      if (delMes === null) return null;
      filasDias.push(...delMes);
    }
    if (huecos.horas !== null) filasHoras.push(...horasDelMes(leido, ctx, ahoraMs).filter((f) => dentro(f.hora, huecos.horas)));
  }
  return { dias: filasDias, horas: filasHoras };
}

const dentro = (hora, { desde, hasta }) => {
  const clave = Math.floor(Date.parse(`${hora}:00:00Z`) / (60 * 60 * 1000));
  return clave >= desde && clave <= hasta;
};
