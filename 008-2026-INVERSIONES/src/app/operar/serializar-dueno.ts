/**
 * D-039 fase 2 · la vista del DUEÑO como texto: solo la orden, las notas del precio usado, lo que calcula el sistema y su línea de condiciones (`VistaDueno`). Puro.
 * Es lo que el dueño recibe y lo que se guarda en `resultado.tecnica`: ni la caja, ni los pesos, ni el resto de las especies, ni el análisis, ni la vista práctica, ni los avisos de la caja.
 * La familia sigue con `aRespuestaSimulacion` (serializar-simulacion.ts), sin cambios.
 * Las notas del dueño son solo las del PRECIO USADO («Valorado con el precio escrito…» o «…de Yahoo…», y la de los escenarios): `NOTA_VALORACION`, `NOTA_VALORACION_CON_PRECIO` y `NOTA_CAJA_SIN_COMISION` hablan de la
 * caja o de «las demás» especies y no van (G1). Sin precio escrito no hay notas.
 */
import { esEstadoConUmbral } from "@/operar/senales/tipos";
import { cantidadEs } from "@/plan/edicion/formato";
import { pesos } from "./decision/formato";
import { textoPesosRedondos } from "@/operar/simulador/textos";
import type { Simulacion } from "@/operar/simulador/tipos";
import { copiarVistaDueno, type SenalesDueno } from "@/operar/guardadas/dto-dueno";
import type { DecisionRespuesta } from "./decision/vista";
import { NOTA_ESCENARIOS_CON_PRECIO, cuandoDeLaFuente, textoPrecioEscrito, textoPrecioYahoo, type PrecioEscrito, type PrecioVerificado } from "./serializar-simulacion";
import { TEXTOS_SENALES as S } from "./decision/textos-senales";
import { TEXTOS_SIMULADOR_DUENO as D } from "./textos-simulador-dueno";
import type { VistaDueno } from "./tipos-simulador";

/**
 * D7: la comisión del dueño sale SOLO de la señal 2 (tarifa de Trii) y por LISTA BLANCA, que falla cerrado: TARIFA únicamente si la señal está en AVISO o SIN_AVISO (`esEstadoConUmbral`) y trae su valor con el total en texto.
 * Todo lo demás da SIN_TARIFA, sin valor y «sin dato», nunca la estimación con la historia: la señal no está, es SIN_DATO con cualquier motivo, INFORMATIVA, las señales son null o el estado es inesperado.
 */
function comisionDeLaSenal(senales: SenalesDueno | null): VistaDueno["comision"] {
  const c = senales?.lista.find((x) => x.clave === "comision");
  const valor: unknown = c === undefined || !esEstadoConUmbral(c.estado) ? null : c.valor;
  const total = typeof valor === "object" && valor !== null ? (valor as { readonly total?: unknown }).total : undefined;
  return typeof total === "string" ? { fuente: "TARIFA", valor: pesos(total), texto: S.COMISION_TARIFA } : { fuente: "SIN_TARIFA", valor: null, texto: S.COMISION_SIN_DATO };
}

/** Las notas del precio usado: vacías sin precio escrito; con él, cómo se valoró y qué pasa con los escenarios (con la hora de la barra de Yahoo si el precio es el verificado de Yahoo). */
function notasDelPrecio(precioEscrito: PrecioEscrito | null, verificado: PrecioVerificado | null): string[] {
  if (precioEscrito === null) return [];
  const cuando = cuandoDeLaFuente(verificado);
  return cuando === null
    ? [textoPrecioEscrito(precioEscrito.precio, precioEscrito.cierreFecha), NOTA_ESCENARIOS_CON_PRECIO]
    : [textoPrecioYahoo(precioEscrito.precio, cuando, precioEscrito.cierreFecha), D.NOTA_ESCENARIOS_YAHOO];
}

export interface EntradaVistaDueno {
  readonly simulacion: Simulacion;
  readonly instrumentoId: string;
  readonly precioEscrito: PrecioEscrito | null;
  readonly verificado: PrecioVerificado | null;
  readonly decision: DecisionRespuesta;
  readonly avisoPunta: string | undefined;
  readonly condiciones: string;
  /** E2': las señales del dueño (null si se degradaron); la comisión de D7 sale de la señal 2.  */
  readonly senales: SenalesDueno | null;
}

export function aVistaDueno({ simulacion: s, instrumentoId, precioEscrito, verificado, decision, avisoPunta, condiciones, senales }: EntradaVistaDueno): VistaDueno {
  // El DTO cerrado (orden del Líder 17:11): lo que sale se COPIA campo por campo, también `decision`.
  return copiarVistaDueno({
    tipo: "DUENO",
    especies: s.especies.filter((e) => e.instrumentoId === instrumentoId).map((e) => ({ nemotecnico: e.nemotecnico, cantidadAntes: cantidadEs(e.antes.cantidad), cantidadDespues: cantidadEs(e.despues.cantidad) })),
    valorOrden: textoPesosRedondos(s.valorOrden),
    comision: comisionDeLaSenal(senales),
    notas: notasDelPrecio(precioEscrito, verificado),
    decision,
    ...(avisoPunta === undefined ? {} : { avisoPunta }),
    condiciones,
  });
}
