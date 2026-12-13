/**
 * «Mi plan» · las reglas generales del portafolio. Pura. El mínimo por orden es NO_ACTUAR·MONTO_ORDEN_BAJO; cada
 * excepción, un NO_ACTUAR·LIBRE con prefijo fijo; «sin tope de peso», un NO_ACTUAR·LIBRE con texto fijo. Las otras reglas
 * de portafolio se conservan tal cual.
 */
import type { DatosRegla } from "../validar";
import { DETALLE_SIN_TOPE, PREFIJO_EXCEPCION, detalleMinimo } from "./textos";
import type { Generales } from "./tipos";

const general = (r: Partial<DatosRegla> & Pick<DatosRegla, "detalle">): DatosRegla => ({ instrumentoId: null, condicion: "LIBRE", nivel: null, accion: "NO_ACTUAR", cantidad: null, plazoHasta: null, ...r });

export function reglasDeGenerales(g: Generales): DatosRegla[] {
  return [
    ...(g.minimo === null ? [] : [general({ condicion: "MONTO_ORDEN_BAJO", nivel: g.minimo, detalle: detalleMinimo(g.minimo) })]),
    ...g.excepciones.map((e) => general({ detalle: `${PREFIJO_EXCEPCION}${e.trim()}` })),
    ...(g.sinTopeDePeso ? [general({ detalle: DETALLE_SIN_TOPE })] : []),
  ];
}

export interface GeneralesLeidos<R extends DatosRegla> {
  readonly generales: Generales;
  readonly reclamadas: R[];
  readonly conservadas: R[];
}

export function generalesDeReglas<R extends DatosRegla>(reglas: readonly R[]): GeneralesLeidos<R> {
  const delPortafolio = reglas.filter((r) => r.instrumentoId === null);
  const minimo = delPortafolio.find((r) => r.accion === "NO_ACTUAR" && r.condicion === "MONTO_ORDEN_BAJO" && r.nivel !== null);
  const libres = delPortafolio.filter((r) => r.accion === "NO_ACTUAR" && r.condicion === "LIBRE" && r.nivel === null);
  const excepciones = libres.filter((r) => r.detalle.startsWith(PREFIJO_EXCEPCION));
  const sinTope = libres.find((r) => r.detalle === DETALLE_SIN_TOPE);
  const reclamadas = [...(minimo ? [minimo] : []), ...excepciones, ...(sinTope ? [sinTope] : [])];
  return {
    generales: { minimo: minimo?.nivel ?? null, excepciones: excepciones.map((r) => r.detalle.slice(PREFIJO_EXCEPCION.length)), sinTopeDePeso: sinTope !== undefined },
    reclamadas,
    conservadas: delPortafolio.filter((r) => !reclamadas.includes(r)),
  };
}
