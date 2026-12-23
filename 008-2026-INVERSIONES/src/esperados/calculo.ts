/**
 * INV-SPEC-18 · F2 · El cálculo de UN movimiento esperado de dividendo: valorPorAccion del decreto vigente × acciones al cierre del día
 * anterior a la ex (`tenenciaAntesDeLaEx` de src/plan/tenencia.ts) − retención estimada, en la fecha de pago. Puro: `hoy` y la TRM entran por parámetro.
 *
 * - La fecha que da derecho es la ex que publicó la fuente: no se calcula ninguna.
 * - Ex futura: la cantidad es la de hoy (lo posterior a hoy no cuenta) y no es fija; desde el día de la ex queda fija.
 * - Estados: decreto repetido (REVISAR) > anulado (ANULADO) > tenencia negativa (REVISAR) > cantidad cero (SIN_DERECHO) > ESPERADO.
 *   Fuera de ESPERADO no se afirma ningún monto.
 */
import { sumarDias } from "../plan/fechas";
import { tenenciaAntesDeLaEx } from "../plan/tenencia";
import { deCantidad, multiplicar } from "./montos";
import { aplicarRetencion } from "./retencion";
import { PROVISIONAL_SIN_TRM, RETENCION_POR_CONFIRMAR, etiquetaProvisional } from "./textos";
import { convertirConTrm } from "./trm";
import type { DecretoDeEsperado, EntradaCalculo, Esperado, EstadoEsperado, MotivoRevisarEsperado, RetencionEstimada, TrmLeida } from "./tipos";

/** La estimación de la retención entra al cálculo por aquí: así quien arma las entradas (objetivos.ts) no abre otro módulo con el nombre de una columna vieja de dividendo (candado columnas-viejas). */
export { estimarRetencion } from "./retencion";

interface Veredicto {
  readonly estado: EstadoEsperado;
  readonly motivo: MotivoRevisarEsperado | null;
}

export type MontosDe = Pick<Esperado,
  "bruto" | "brutoCop" | "retencionCop" | "netoCop" | "retencionOrigen" | "retencionTasa" | "trmValor" | "trmDesde" | "provisional" | "etiquetas">;

/** Entre varias vigentes (un decreto repetido) se usa la de mayor versión y, a igual versión, la de menor id: siempre la misma. */
const porVersionDesc = (a: DecretoDeEsperado, b: DecretoDeEsperado): number => b.version - a.version || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

function validarFechas(entrada: EntradaCalculo): void {
  const fechas = [entrada.hoy, ...entrada.decretos.flatMap((d) => [d.fechaEx, d.fechaPago, d.fechaAnuncio])];
  if (fechas.some((f) => Number.isNaN(f.getTime()))) throw new RangeError("Fecha inválida en la entrada del cálculo.");
}

/**
 * La cantidad que cobra y si ya es fija. Con la ex pasada o de hoy: la tenencia al cierre de ex − 1. Con la ex futura:
 * la del cierre de min(ex − 1, hoy), que es la de hoy porque hoy < ex.
 */
function cantidadQueCobra(entrada: EntradaCalculo, decreto: DecretoDeEsperado): { readonly cantidad: bigint; readonly fija: boolean } {
  const fija = entrada.hoy.getTime() >= decreto.fechaEx.getTime();
  const corte = fija ? decreto.fechaEx : sumarDias(entrada.hoy, 1);
  return { cantidad: tenenciaAntesDeLaEx(entrada.movimientos, corte), fija };
}

function veredictoDe(vigentes: readonly DecretoDeEsperado[], cantidad: bigint): Veredicto {
  if (vigentes.length > 1) return { estado: "REVISAR", motivo: "DECRETO_REPETIDO" };
  if (vigentes[0]!.anulada) return { estado: "ANULADO", motivo: null };
  if (cantidad < 0n) return { estado: "REVISAR", motivo: "TENENCIA_NEGATIVA" };
  if (cantidad === 0n) return { estado: "SIN_DERECHO", motivo: null };
  return { estado: "ESPERADO", motivo: null };
}

/** Los montos de un esperado sin afirmar nada (SIN_DERECHO, ANULADO, REVISAR): todo nulo y sin retención conocida. */
const sinMontos = (): MontosDe => ({
  bruto: null, brutoCop: null, retencionCop: null, netoCop: null, retencionOrigen: "SIN_DATO", retencionTasa: null,
  trmValor: null, trmDesde: null, provisional: false, etiquetas: [],
});

/**
 * Los montos de un esperado que sí se afirma: bruto, pesos (con la TRM si es USD), retención y las etiquetas que aplican. Es LA cuenta: la usan el cálculo y la
 * unión (union.ts), que con ella rehace los montos guardados y los cruza antes de pintarlos; así no hay dos cuentas ni dos redondeos.
 */
export function montosEsperadosDe(decreto: DecretoDeEsperado, cantidad: bigint, trm: TrmLeida | null, retencionEstimada: RetencionEstimada): MontosDe {
  const bruto = multiplicar(decreto.valorPorAccion, deCantidad(cantidad));
  const conversion = convertirConTrm(bruto, decreto.moneda, trm);
  const enPesos = conversion.brutoCop === null ? null : aplicarRetencion(conversion.brutoCop, retencionEstimada);
  const etiquetas = [
    ...(conversion.provisional ? [conversion.trmDesde === null ? PROVISIONAL_SIN_TRM : etiquetaProvisional(conversion.trmDesde)] : []),
    ...(retencionEstimada.origen === "SIN_DATO" ? [RETENCION_POR_CONFIRMAR] : []),
  ];
  return {
    bruto, brutoCop: conversion.brutoCop, retencionCop: enPesos?.retencionCop ?? null, netoCop: enPesos?.netoCop ?? null,
    retencionOrigen: retencionEstimada.origen, retencionTasa: retencionEstimada.tasa,
    trmValor: conversion.trmValor, trmDesde: conversion.trmDesde, provisional: conversion.provisional, etiquetas,
  };
}

export function calcularEsperado(entrada: EntradaCalculo): Esperado {
  validarFechas(entrada);
  const vigentes = entrada.decretos.filter((d) => d.reemplazadoEn === null).sort(porVersionDesc);
  if (vigentes.length === 0) throw new RangeError("Ningún decreto vigente para calcular el esperado.");
  const decreto = vigentes[0]!;
  const { cantidad, fija } = cantidadQueCobra(entrada, decreto);
  const veredicto = veredictoDe(vigentes, cantidad);
  const montos = veredicto.estado === "ESPERADO" ? montosEsperadosDe(decreto, cantidad, entrada.trm, entrada.retencionEstimada) : sinMontos();
  return {
    ...veredicto,
    instrumentoId: decreto.instrumentoId, tipoDividendo: decreto.tipo, fechaAnuncio: decreto.fechaAnuncio, cuota: decreto.cuota,
    decretoId: decreto.id, decretoVersion: decreto.version, monedaDecreto: decreto.moneda, valorPorAccion: decreto.valorPorAccion,
    fechaDerecho: decreto.fechaEx, fechaPago: decreto.fechaPago, cantidad, cantidadFija: fija,
    ...montos,
  };
}
