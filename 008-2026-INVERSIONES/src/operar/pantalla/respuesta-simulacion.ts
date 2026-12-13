import "server-only";
/**
 * Lo común de armar la respuesta de «Simular» para las dos ramas de la ruta (la familia, que simula sin guardar; el dueño, que además guarda,
 * src/operar/guardadas/simular-y-guardar.ts): la vista práctica, el aviso de la punta ignorada y la respuesta con su rol. Sin base y sin escritura.
 */
import { entradaPractica } from "@/app/operar/practico/entrada";
import { aVistaPractica } from "@/app/operar/practico/vista";
import type { VistaPractica } from "@/app/operar/practico/tipos";
import type { DecisionRespuesta } from "@/app/operar/decision/vista";
import { aRespuestaSimulacion, type PrecioVerificado } from "@/app/operar/serializar-simulacion";
import { aVistaDueno } from "@/app/operar/serializar-dueno";
import { textoErrorDueno } from "@/operar/simulador/textos";
import type { RespuestaDueno, RespuestaSimulacion } from "@/app/operar/tipos-simulador";
import { PUNTA_IGNORADA } from "@/app/operar/textos-simulador";
import type { SenalesDueno } from "@/operar/guardadas/dto-dueno";
import type { PedidoSimulacion } from "./entrada";
import type { SimulacionServidor } from "./simular-servidor";

/** La vista práctica, o null si no se pudo armar (la simulación sigue sin ella) con el nombre del error. Al registro, solo el nombre del error. */
export function armarPractica(hecha: SimulacionServidor, pedido: PedidoSimulacion, dueno: boolean, verificado: PrecioVerificado | null = null): { readonly vista: VistaPractica | null; readonly error: string | null } {
  try {
    const entrada = entradaPractica(hecha, pedido, dueno ? verificado : null);
    return { vista: entrada === null ? null : aVistaPractica(entrada, dueno), error: null };
  } catch (error) {
    const nombre = error instanceof Error ? error.name : "desconocido";
    console.error(`[operar:simular] vista práctica no calculada (${nombre})`);
    return { vista: null, error: nombre };
  }
}

/** S-PUNTA · si la punta que escribió se ignoró, el texto de por qué; si no escribió ninguna o se leyó bien, undefined. */
export const avisoPuntaDe = (pedido: PedidoSimulacion): string | undefined => (pedido.punta?.estado === "IGNORADA" ? PUNTA_IGNORADA[pedido.punta.motivo] : undefined);

/** La respuesta de la FAMILIA (simula sin guardar): la vista práctica y el aviso de la punta ignorada; sin decisión ni nada del dueño. */
export function respuestaDe(hecha: SimulacionServidor, pedido: PedidoSimulacion, practico: VistaPractica | null): RespuestaSimulacion {
  const { operacion } = pedido;
  return aRespuestaSimulacion(hecha.resultado, operacion.instrumentoId, hecha.estado.posiciones, hecha.entradas.caja.fechaCorte, hecha.vista, hecha.precioEscrito, practico, avisoPuntaDe(pedido));
}

/** D-039 fase 2 · los errores del formulario del DUEÑO (sin fila): los mismos textos de siempre. */
export function respuestaDuenoConErrores(hecha: SimulacionServidor): Extract<RespuestaDueno, { readonly ok: false }> {
  if (hecha.resultado.ok) throw new RangeError("La simulación es válida: no hay errores que responder.");
  return { ok: false, errores: hecha.resultado.errores.map(textoErrorDueno) };
}

/** D-039 fase 2 · la respuesta del DUEÑO con una simulación válida: su vista reducida (`VistaDueno`), sin la caja ni el portafolio. Lanza si la simulación no es válida. */
export function respuestaDueno(hecha: SimulacionServidor, pedido: PedidoSimulacion, decision: DecisionRespuesta, verificado: PrecioVerificado, condiciones: string, senales: SenalesDueno | null): Extract<RespuestaDueno, { readonly ok: true }> {
  if (!hecha.resultado.ok) throw new RangeError("La simulación válida dio errores al armar la respuesta.");
  const { operacion } = pedido;
  // E2-CONTRATO §1: las señales van AL LADO de la vista (espejo de `resultado.senales` de la fila); la misma copia sirve a `aVistaDueno` para la comisión de D7.
  return { ok: true, vista: aVistaDueno({ simulacion: hecha.resultado.simulacion, instrumentoId: operacion.instrumentoId, precioEscrito: hecha.precioEscrito, verificado, decision, avisoPunta: avisoPuntaDe(pedido), condiciones, senales }), senales };
}
