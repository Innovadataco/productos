/**
 * Informe de la medicion: pasa los resultados de cada fase a las medidas del veredicto (`calculos.mjs`) y escribe una
 * linea fija por fase y por criterio. Sin rutas ni valores de las fuentes: solo cifras.
 */
import { MINUTO_MS, SEGUNDO_MS } from '../../recolector/constantes.mjs';

const KIB = 1024;
const MIB = KIB * KIB;
const SEGUNDOS_POR_MINUTO = MINUTO_MS / SEGUNDO_MS;
const SIN_DATO = 'sin dato';
const CRITERIOS_RSS = new Set(['RSS_REPOSO', 'RSS_CAMBIOS']);

const numero = (v, cifras) => (typeof v === 'number' && Number.isFinite(v) ? v.toFixed(cifras) : SIN_DATO);
const conUnidad = (v, cifras, unidad) => (typeof v === 'number' && Number.isFinite(v) ? `${v.toFixed(cifras)} ${unidad}` : SIN_DATO);
const bytesPorHora = (b) => (typeof b !== 'number' || !Number.isFinite(b) ? SIN_DATO : (b >= MIB ? `${(b / MIB).toFixed(1)} MiB/h` : `${(b / KIB).toFixed(1)} KiB/h`));
const escenarioDe = (r) => (String(r.escenario).endsWith('cambios') ? 'con cambios' : 'reposo');
const valorOSin = (v) => (typeof v === 'number' ? v : null);

/** @returns {object} las medidas que `veredicto` espera, a partir de los resultados de las fases que corrieron */
export function medidasParaVeredicto(resultados) {
  const escenario = (nombre) => ({
    residenteCpuH: valorOSin(resultados?.residente?.[nombre]?.cpuSPorHora),
    recolectarCpuH: valorOSin(resultados?.recolectar?.[nombre]?.cpuSPorHora),
    residentePendienteMbH: valorOSin(resultados?.residente?.[nombre]?.pendienteMbH),
  });
  return { reposo: escenario('reposo'), cambios: escenario('cambios'), puntaAPuntaMaxMs: valorOSin(resultados?.puntaAPunta?.criterioMs) };
}

const FORMAS = Object.freeze({
  1: (r) => `fase 1 · recolectar.sh · ${escenarioDe(r)} · ${r.corridas} corridas cada ${r.intervaloS} s · CPU ${numero(r.cpuSPorHora, 1)} s/h · RSS máx ${numero(r.rssMaxBytes / MIB, 1)} MiB · corrida mediana ${numero(r.realMedianaS, 2)} s (máx ${numero(r.realMaximoS, 2)} s) · fallidas ${r.fallidas}`,
  2: (r) => `fase 2 · residente · ${escenarioDe(r)} · ${numero(r.duracionS / SEGUNDOS_POR_MINUTO, 1)} min · CPU ${numero(r.cpuSPorHora, 1)} s/h · RSS máx ${numero(r.rssMaxBytes / MIB, 1)} MiB · pendiente RSS ${conUnidad(r.pendienteMbH, 1, 'MiB/h')} · cliente SSE ${bytesPorHora(r.bytesPorHora)} · avisos ${r.avisos} · salida ${r.codigo}`,
  3: (r) => `fase 3 · arnés · ${escenarioDe(r)} · ${numero(r.duracionS / SEGUNDOS_POR_MINUTO, 1)} min · ${numero(r.corridasPorMin, 1)} corridas/min · ${numero(r.releidasPorCorrida, 2)} fuentes releídas por corrida`,
  5: (r) => `fase 5 · tokens por rol · ${r.conversaciones} conversaciones ficticias · ${numero(r.mib, 1)} MiB · pasada inicial ${conUnidad(r.primeraPasadaS, 2, 's')} · lectura de cada minuto mediana ${conUnidad(r.seguimientoMedianaS, 3, 's')} (máx ${conUnidad(r.seguimientoMaxS, 3, 's')}) · RSS máx ${numero(r.pasadaRssMaxBytes / MIB, 1)} MiB · reconstrucción ${conUnidad(r.reconstruirS, 2, 's')} · RSS máx ${numero(r.reconstruirRssMaxBytes / MIB, 1)} MiB`,
  4: (r) => `fase 4 · punta a punta · ${r.repeticiones} repeticiones · mediana ${conUnidad(r.medianaMs, 0, 'ms')} · máx ${conUnidad(r.maximoMs, 0, 'ms')} · perdidas ${r.perdidas}`,
});

/** @returns {string} la linea de resumen de una fase */
export function lineaDeFase(resultado) {
  return FORMAS[resultado.fase](resultado);
}

function detalleDeCriterio(c) {
  if (c.id.startsWith('CPU')) return `residente ${conUnidad(c.valor, 1, 's/h')} <= recolectar.sh ${conUnidad(c.referencia, 1, 's/h')}`;
  if (CRITERIOS_RSS.has(c.id)) return `pendiente ${conUnidad(c.valor, 1, 'MiB/h')} <= ${conUnidad(c.referencia, 1, 'MiB/h')}`;
  return `${conUnidad(c.valor, 0, 'ms')} < ${conUnidad(c.referencia, 0, 'ms')}`;
}

/** @returns {string[]} la linea del veredicto y una por criterio */
export function lineasDeVeredicto(v) {
  const titulo = v.aceptado === true ? 'ACEPTADO' : (v.aceptado === false ? 'NO ACEPTADO' : 'INCONCLUSO');
  const estado = (c) => (c.cumple === true ? 'cumple' : (c.cumple === false ? 'NO cumple' : SIN_DATO));
  return [`VEREDICTO · ${titulo}`, ...v.criterios.map((c) => `  ${c.id} · ${estado(c)} · ${detalleDeCriterio(c)}`)];
}
