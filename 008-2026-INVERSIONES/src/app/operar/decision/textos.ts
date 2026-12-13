/**
 * S5a · la lista CERRADA de textos de la zona de decisión de /operar (zona `[data-decision]`). Todo lo que
 * la pantalla dice sale de aquí: textos fijos y plantillas que reciben cifras ya escritas. Dicen lo que se calculó con sus
 * datos; nunca aconsejan ni juzgan la operación (candado propio: tests/unit/operar/decision/lenguaje-decision.candado.test.ts).
 * D-039 fase 1: las líneas de la zona son las del boceto v2 (§1b de la especificación), letra por letra; los bordes (pérdida, cero y sin dato)
 * son constantes de este archivo para cambiarlos en un lugar. Los textos viejos del veredicto viven en `textos-veredicto.ts` (legado hasta F8).
 * No importa nada: lo usa el componente de cliente.
 */
const TEXTOS_CERO = "sin ganancia ni pérdida";

export const TEXTOS = {
  /** El rótulo del plegado del detalle (boceto v2, §1b punto 6). */
  VER_DETALLE: "Ver detalle",
  /** El encabezado neutro de la zona del dueño. */
  TITULO_CIFRAS: "Cifras de la orden",
  OPINION_IA: "Opinión de la IA",
  NO_CALCULADO: "No se pudo calcular esta sección en esta simulación.",
  OCUPADO: "El cálculo está ocupado: intente de nuevo en un momento.",
  PASA_DEL_TOPE: "La sección es demasiado grande para mostrarse completa.",
  // ---- las líneas de la zona (boceto v2): COMPRA
  paga: (costo: string): string => `Paga ${costo}`,
  desglose: (orden: string, comision: string, porcentaje: string): string => `orden ${orden} + comisión ${comision} (${porcentaje})`,
  noPerder: (precio: string, porcentaje: string): string => `Para no perder: vender sobre ${precio} (${porcentaje})`,
  escenarioCompra: (porcentaje: string, precio: string): string => `Con la historia: ${porcentaje} de estar sobre ${precio} en 3 meses`,
  // ---- VENTA
  recibe: (neto: string): string => `Recibe ${neto}`,
  gananciaReal: (monto: string): string => `Ganancia real ${monto} frente a su costo, ya con comisiones`,
  perdidaReal: (monto: string): string => `Pérdida real ${monto} frente a su costo, ya con comisiones`,
  SIN_GANANCIA_NI_PERDIDA_REAL: "Sin ganancia ni pérdida frente a su costo, ya con comisiones",
  escenarioVenta: (porcentaje: string, neto: string): string => `Si espera 3 meses: ${porcentaje} de recibir más que hoy (${neto})`,
  // ---- bordes sin dato (por falta de tarifa, de datos o de lotes): sin la línea del desglose; el motivo queda en el detalle plegado
  PAGA_SIN_DATO: "Paga: sin dato",
  RECIBE_SIN_DATO: "Recibe: sin dato",
  GANANCIA_SIN_DATO: "Ganancia real: sin dato",
  NO_PERDER_SIN_DATO: "Para no perder: sin dato",
  ESCENARIO_COMPRA_SIN_DATO: "Con la historia, a 3 meses: sin dato",
  ESCENARIO_VENTA_SIN_DATO: "Si espera 3 meses: sin dato",
  DIVIDENDO: "Dividendo",
  PROBABILIDAD: "Probabilidad",
  NOTA_COMPRA: "Simulación con la historia de cierres de la especie; no es una predicción. Es la probabilidad de que el precio esté en el equilibrio o por encima.",
  NOTA_VENTA: "Simulación con la historia de cierres de la especie; no es una predicción. Supone mantener las acciones y venderlas en cada plazo: es la probabilidad de recibir más de lo que recibe hoy. La comisión futura se calcula con la tarifa de hoy.",
  SIN_CIERRES: "La especie no tiene cierres guardados: no se calcula la probabilidad.",
  SIN_TARIFA_PROBABILIDAD: "Sin tarifa de comisión no se calcula la probabilidad ni la ganancia.",
  // plantillas del detalle (reciben cifras ya escritas)
  plazo: (mes: number): string => (mes === 1 ? "1 mes" : `${mes} meses`),
  filaPlazo: (probabilidad: string, mediana: string, p5: string, p95: string): string =>
    `${probabilidad}; ganancia neta mediana ${mediana}, rango de ${p5} a ${p95}.`,
  filaPlazoVenta: (probabilidad: string, mediana: string, p5: string, p95: string): string =>
    `${probabilidad}; diferencia mediana ${mediana} frente a recibir hoy, rango de ${p5} a ${p95}.`,
  escenarioMaloVenta: (signo: number, monto: string): string => `${signo === 0 ? "igual que" : `${monto} ${signo > 0 ? "más" : "menos"} que`} recibir hoy en el 5 % de los casos más bajos.`,
  historiaCorta: (dias: number): string => `La historia de cierres es corta (${dias} días): no alcanza para calcular la probabilidad.`,
  porCobrar: (bruto: string, pago: string): string => `Dividendo por cobrar: ${bruto} brutos el ${pago}; lo recibe aun si vende`,
  porCobrarPorVerificar: (bruto: string, pago: string): string => `Dividendo de ${bruto} brutos el ${pago}: por verificar si lo cobra (lotes comprados cerca de la ex)`,
  porCobrarMasPorVerificar: (bruto: string): string => `${bruto} brutos más, por verificar si lo cobra (lotes comprados cerca de la ex)`,
  masDe99: "más de 99 %",
  menosDe1: "menos de 1 %",
  escenarioMalo: (signo: number, monto: string): string => `${signo === 0 ? TEXTOS_CERO : `${signo > 0 ? "ganancia" : "pérdida"} de ${monto}`} en el 5 % de los casos más bajos.`,
  rotuloEscenarioMalo: (plazo: string): string => `Escenario malo, ${plazo}`,
} as const;
