/**
 * Lo que imprime el CLI de la captura de dividendos y su código de salida. Solo conteos, códigos y el id interno de la especie fallida: nunca
 * nemotécnicos, valores ni fechas. Salida: 0 bien (o ya hecho) · 3 alguna especie falló · 5 tope diario de peticiones · 7 bloqueo de Yahoo, los de
 * `ciclo.ts`.
 */
import { CODIGO_TOPE_VALORES_EVENTO, type ResultadoCaptura } from "./ciclo";

export interface Reporte {
  readonly lineas: string[];
  readonly codigoSalida: number;
}

export function reporteCaptura(r: ResultadoCaptura): Reporte {
  if (r.yaHecho) return { lineas: ["Dividendos: ya se hizo hoy: no se pide nada a Yahoo."], codigoSalida: 0 };
  const lineas = [
    `Dividendos: ${r.especies} especies, ${r.peticiones} peticiones, ${r.nuevos} dividendos nuevos (${r.corregidos} correcciones de Yahoo), ${r.yaNoPublicados} ya no publicados, ${r.descartados} eventos descartados, ${r.sinDividendos} especies sin dividendos.`,
  ];
  for (const aviso of r.avisos) lineas.push(`Aviso: ${aviso}.`);
  if (r.vigentesDistintos > 0) lineas.push(`${r.vigentesDistintos} vigentes distintos de Yahoo: por verificar.`);
  if (r.omitidosPorTope > 0) lineas.push(r.omitidosPorTope === 1 ? "1 valor omitido por tope." : `${r.omitidosPorTope} valores omitidos por tope.`);
  for (const o of r.omitidosPorEspecie) lineas.push(`Especie ${o.instrumentoId}: ${o.omitidos === 1 ? "1 omitido" : `${o.omitidos} omitidos`} (${CODIGO_TOPE_VALORES_EVENTO}).`);
  for (const f of r.fallidas) lineas.push(`Falló la especie ${f.instrumentoId}: ${f.codigo}.`);
  if (r.codigo === 7) lineas.push("Bloqueo (429/403/401): la corrida se detuvo, sin reintentos; la siguiente es la del próximo día hábil.");
  if (r.codigo === 5) lineas.push("Tope diario de peticiones alcanzado: no se pide más hoy.");
  return { lineas, codigoSalida: r.codigo };
}
