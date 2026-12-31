/** Qué relectura de cifras propias toca ahora. Solo agrega cifras: nunca crea publicaciones. */
import type { AjustesLectura, FechasDePropia, Relectura } from "./tipos";
import { DIA_MS, HORA_MS } from "./ventana";

export interface SituacionRelectura {
  readonly ahora: Date;
  readonly esDuenoDeLaApp: boolean | undefined;
  /** Las publicaciones propias guardadas. */
  readonly propias: readonly FechasDePropia[];
  /** Hasta qué creación llegó ya la relectura a la hora. */
  readonly horaHasta: Date | null;
  /** Día UTC (AAAA-MM-DD) de la última relectura diaria. */
  readonly dia: string | null;
}

const MINUTO_MS = 60_000;
// Lo más que X entrega en una página de la cronología.
const MAXIMO_POR_PAGINA = 100;

function aLaHora(s: SituacionRelectura, a: AjustesLectura): Relectura | null {
  const corte = s.ahora.getTime() - a.relecturaHoraMin * MINUTO_MS;
  const piso = Math.max(s.ahora.getTime() - a.relecturaHoraAtrasMaxHoras * HORA_MS, s.horaHasta?.getTime() ?? 0);
  const hora = a.relecturaHoraMin * MINUTO_MS;
  // La que ya se leyó con una hora o más de publicada tiene su cifra de la hora.
  const pendientes = s.propias
    .filter((p) => p.leidaEn.getTime() - p.creadaEn.getTime() < hora)
    .map((p) => p.creadaEn.getTime())
    .filter((t) => t > piso && t <= corte);
  if (pendientes.length === 0) return null;
  const desdeFecha = new Date(Math.min(...pendientes));
  // Desde esa fecha entran también las que aún no cumplen la hora, y X las entrega primero.
  const caben = s.propias.filter((p) => p.creadaEn >= desdeFecha).length;
  const porPagina = Math.min(MAXIMO_POR_PAGINA, Math.max(a.porPaginaRelecturaHora, caben));
  // Una de más: X puede entregar páginas incompletas o haber publicaciones aún sin guardar.
  const topePaginas = Math.ceil(caben / porPagina) + 1;
  return { tipo: "hora", desdeFecha, porPagina, topePaginas, horaHasta: new Date(corte) };
}

/** Apagada si no consta que la cuenta sea dueña: con la tarifa alta no cabe en el mes. */
function delDia(s: SituacionRelectura, a: AjustesLectura): Relectura | null {
  const dia = s.ahora.toISOString().slice(0, 10);
  if (s.esDuenoDeLaApp !== true || a.relecturaPropiasDias === 0 || s.dia === dia) return null;
  const desdeFecha = new Date(s.ahora.getTime() - a.relecturaPropiasDias * DIA_MS);
  if (!s.propias.some((p) => p.creadaEn >= desdeFecha)) return null;
  return { tipo: "dia", desdeFecha, porPagina: a.porPaginaRelecturaDia, dia };
}

export function relecturasQueTocan(s: SituacionRelectura, a: AjustesLectura): readonly Relectura[] {
  return [aLaHora(s, a), delDia(s, a)].filter((r) => r !== null);
}
