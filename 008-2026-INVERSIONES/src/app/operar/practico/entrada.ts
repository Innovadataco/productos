/**
 * De lo que calcula el servidor (`simularEnServidor`) a la entrada de la vista práctica: junta la simulación, los datos del
 * cierre (de la posición leída, antes de valorar con el precio escrito), la caja, el plan, la sensibilidad y los datos de la
 * especie. Puro: no lee nada; todo viene en `hecha`.
 */
import type { PedidoSimulacion } from "@/operar/pantalla/entrada";
import { puntaLeida } from "@/operar/pantalla/punta";
import type { SimulacionServidor } from "@/operar/pantalla/simular-servidor";
import { cuandoDeLaFuente, type PrecioVerificado } from "../serializar-simulacion";
import type { EntradaVistaPractica } from "./vista";

/** null si la simulación no es válida (los errores del dueño no llevan vista práctica). `verificado`: solo el dueño (D6, R5b); con fuente YAHOO la vista dice Yahoo y la hora de su barra. */
export function entradaPractica(hecha: SimulacionServidor, pedido: PedidoSimulacion, verificado: PrecioVerificado | null = null): EntradaVistaPractica | null {
  if (!hecha.resultado.ok) return null;
  const operada = hecha.entradas.estado.posiciones.find((p) => p.instrumentoId === pedido.operacion.instrumentoId);
  const c = operada?.cierre;
  const especie = hecha.analisis?.especie ?? null;
  return {
    ahora: hecha.ahora,
    operacion: pedido.operacion,
    simulacion: hecha.resultado.simulacion,
    nombre: operada?.nemotecnico ?? "",
    // Sin camino vivo desde D-039 fase 1 (el saldo ya no se escribe): se quita o se reconecta en la fase 2 (spec D-039, puntos de la fase 2).
    caja: { fuente: pedido.saldo !== null ? "ESCRITA" : hecha.entradas.caja.fechaCorte === null ? "SIN_CERTIFICACION" : "AV", fechaCorte: hecha.entradas.caja.fechaCorte },
    cierre:
      c === null || c === undefined || c.fecha === undefined
        ? null
        : { precio: c.precio, fecha: c.fecha, ...(c.fuente === undefined ? {} : { fuente: c.fuente }), ...(c.traidoEn === undefined ? {} : { traidoEn: c.traidoEn }) },
    atrasoHabil: especie?.atrasoHabil ?? null,
    hoyHabil: especie?.hoyHabil ?? null,
    precioEscrito: pedido.precioActual,
    ...(cuandoDeLaFuente(verificado) === null || verificado === null || verificado.precioUsado.instanteBarra === null ? {} : { yahoo: { instante: new Date(verificado.precioUsado.instanteBarra) } }),
    punta: puntaLeida(pedido) ?? null,
    costoVivoConComision: operada?.costoVivoConComision ?? null,
    planDesde: hecha.entradas.plan?.vigenteDesde ?? null,
    sensibilidad: hecha.sensibilidad,
    especie: especie?.datos ?? null,
    proyeccion: especie?.proyeccion ?? null,
    analisis: hecha.analisis === null ? null : { cambios: hecha.analisis.cambios, nombres: hecha.analisis.nombres, volatilidad: hecha.analisis.comparacion.volatilidad },
  };
}
