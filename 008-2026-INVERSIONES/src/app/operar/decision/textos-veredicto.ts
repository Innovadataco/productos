/**
 * LEGADO hasta F8 (D-039 fase 1): los textos del veredicto, del plan y del plazo mínimo que ya NO pinta ninguna pantalla. Solo los usa `motivos.ts`
 * (que queda sin uso hasta F8). La zona del dueño NO importa este archivo: el candado de lenguaje lo deja fuera del barrido, con su motivo.
 * No importa nada.
 */
const EXCEPCIONES_TEXTO = "El sistema no lee las excepciones que su plan pueda anotar; si esta orden es una de ellas, este NO no la considera.";
const TEXTOS_CERO = "sin ganancia ni pérdida";
const CONDICION = { CIERRE_BAJO: "cierre bajo", CIERRE_SOBRE: "cierre sobre" } as const;
const ACCION_PROHIBE = { NO_COMPRAR: "no permite comprar", NO_VENDER: "no permite vender", NO_TOCAR: "no permite comprar ni vender" } as const;
const AMBITO = { ESPECIE: "de la especie", PORTAFOLIO: "del portafolio" } as const;

export const TEXTOS_VEREDICTO = {
  TITULO: "Lo que calcula el sistema",
  // pantalla minimalista (S5a-MIN): lo que se ve sin abrir nada y el primer plegado
  MOTIVO_COMPLETO: "Motivo completo",
  OPINION_IA: "Opinión de la IA",
  R_COSTO_TOTAL: "Costo total",
  R_PRECIO_NO_PERDER: "Precio para no perder",
  R_PROBABILIDAD_3M: "Probabilidad a 3 m",
  SIN_DATO: "—",
  NO_CALCULADO: "No se pudo calcular esta sección en esta simulación.",
  OCUPADO: "El cálculo está ocupado: intente de nuevo en un momento.",
  PASA_DEL_TOPE: "La sección es demasiado grande para mostrarse completa.",
  // veredicto del sistema (S5b)
  TITULO_VEREDICTO: "Veredicto del sistema",
  SI: "SÍ",
  NO: "NO",
  ESPERAR: "ESPERAR",
  SIN_VEREDICTO: "SIN VEREDICTO",
  SI_MOTIVO: "Las reglas de su plan que el sistema mide (niveles y mínimo por orden) no lo impiden y los cálculos están completos. Las reglas sin nivel no se evalúan.",
  M_SIN_TARIFA: "Falta la tarifa de comisión.",
  M_SIN_CIERRES: "La especie no tiene cierres guardados.",
  // venta (16): lo que recibe hoy y la probabilidad de recibir más al mantener
  R_RECIBE_HOY: "Recibe hoy",
  R_GANANCIA_VENTA: "Ganancia de la venta",
  R_PERDIDA_VENTA: "Pérdida de la venta",
  R_RESULTADO_VENTA: "Resultado de la venta",
  R_PROBABILIDAD_MANTENER: "Probabilidad de que mantener le dé más a 3 m",
  NOTA_TARIFA_HOY: "La comisión futura se calcula con la tarifa de hoy.",
  SIN_GANANCIA_NI_PERDIDA: TEXTOS_CERO,
  // secciones
  EQUILIBRIO: "Equilibrio",
  PROBABILIDAD: "Probabilidad y plazo",
  DIVIDENDO: "Dividendo",
  PLAN: "Su plan",
  // equilibrio
  SIN_TARIFA: "sin tarifa de comisión cargada; cárguela en Edición › Tarifas",
  R_EQUILIBRIO: "Equilibrio",
  R_COSTO_ENTRADA: "Costo de entrada",
  R_NETO: "Neto frente al costo de los lotes",
  R_RECOMPRA: "Recompra",
  // probabilidad
  NOTA_COMPRA: "Simulación con la historia de cierres de la especie; no es una predicción. Es la probabilidad de que el precio esté en el equilibrio o por encima.",
  NOTA_VENTA: "Simulación con la historia de cierres de la especie; no es una predicción. Supone mantener las acciones y venderlas en cada plazo: es la probabilidad de recibir más de lo que recibe hoy. La comisión futura se calcula con la tarifa de hoy.",
  SIN_CIERRES: "La especie no tiene cierres guardados: no se calcula la probabilidad.",
  SIN_TARIFA_PROBABILIDAD: "Sin tarifa de comisión no se calcula la probabilidad ni la ganancia.",
  // dividendo
  SIN_DECRETO: "No hay decreto de dividendo próximo cargado para esta especie.",
  SOLO_USD: "Hay un decreto de dividendo solo en USD: no se convierte a pesos y no entra al cálculo del dividendo.",
  R_EN_USD: "En USD",
  enUsd: (valor: string, ex: string, pago: string): string => `${valor} por acción · ex ${ex} · pago ${pago} (en USD, no se convierte)`,
  DIVIDENDO_RECHAZADO: "No se pudo calcular el dividendo con esta orden.",
  R_FECHA_EX: "Fecha ex",
  R_PAGO: "Pago",
  R_VALOR: "Valor",
  R_COBRA: "Cobra",
  R_BRUTO: "Bruto estimado",
  R_PIERDE: "Pierde",
  R_PODRIA_PERDER: "Podría perder hasta",
  R_EQUILIBRIO_DIVIDENDO: "Equilibrio con el dividendo",
  // la línea que acompaña a las cifras del dividendo que NO descuentan la baja del precio en la fecha ex (solo rótulo: ninguna cifra cambia)
  NOTA_FECHA_EX: "En la fecha ex el precio suele bajar cerca del dividendo; esta cifra no lo descuenta.",
  VALOR_SIN_EFECTIVO: "sin dinero por acción: no es un dividendo en efectivo",
  COBRA_COMPRA_SI: "Sí: las acciones de la orden cobran el dividendo.",
  COBRA_COMPRA_NO: "No: las acciones de la orden quedan sin el dividendo.",
  COBRA_VENTA_SI: "Sí: las acciones que vende todavía cobran el dividendo.",
  COBRA_VENTA_NO: "No: vender antes de la fecha ex deja las acciones sin el dividendo.",
  COBRA_POR_VERIFICAR: "Por verificar: la regla de la fecha ex está por verificar y la fecha de la orden cae en el tramo dudoso.",
  DATOS_INSUFICIENTES: "Datos insuficientes: no se dicen cifras.",
  CALENDARIO_NO_CUBRE: "Datos insuficientes: el calendario de la bolsa no cubre la fecha ex, así que no se dicen cifras ni si cobra.",
  R_PLAZO_MINIMO: "Plazo mínimo",
  // la 4.ª cifra de un ESPERAR (S5a-REV): a qué se espera, en lugar del plazo mínimo
  R_OBJETIVO_PRECIO: "Espere a",
  R_OBJETIVO_FECHA: "Espere hasta",
  // el veredicto en una línea: «NO: orden bajo el mínimo del plan»
  SEPARADOR_VEREDICTO: ":",
  IMPUESTOS: "Impuestos: por confirmar con el contador",
  // punta (S-PUNTA): la que escribió el dueño, en un plegado aparte; el costo del spread va aparte de la comisión
  PUNTA: "Punta de trii",
  R_PUNTA: "Punta",
  R_SPREAD: "Spread",
  R_COSTO_SPREAD: "Costo del spread",
  // plan
  R_ESTADO: "Estado",
  R_MINIMO: "Mínimo por orden",
  R_NIVEL_NO_ALCANZADO: "Nivel no alcanzado",
  R_REGLA_CONTRARIA: "Regla contraria tocada",
  PLAN_EN_REGLA: "En regla: la orden no incumple las reglas con nivel ni el mínimo por orden de su plan para esta especie.",
  PLAN_SIN_REGLA: "Su plan no tiene reglas con nivel ni mínimo por orden para esta especie.",
  PLAN_MENOR_QUE_MINIMO: "Fuera de regla: la orden no llega al mínimo por orden.",
  PLAN_PROHIBE: "Fuera de regla: una regla de su plan prohíbe esta operación en esta especie.",
  R_PLAN_PROHIBE: "Regla que prohíbe",
  PLAN_REGLA_CONTRARIA: "Fuera de regla: el precio toca una regla de su plan con la acción contraria.",
  PLAN_NIVEL_NO_ALCANZADO: "El precio límite aún no llega al nivel de una regla de su plan para esta acción.",
  MINIMO_NO_APLICA_VENTA: "no aplica a ventas",
  SIN_MINIMO: "Su plan no tiene mínimo por orden.",
  // plantillas (reciben cifras ya escritas)
  plazo: (mes: number): string => (mes === 1 ? "1 mes" : `${mes} meses`),
  equilibrioCompra: (precio: string): string => `${precio} por acción: el menor precio de venta que recupera lo pagado y las comisiones de compra y de venta.`,
  costoEntrada: (total: string, comision: string): string => `${total}, con comisión de compra de ${comision}.`,
  netoVenta: (neto: string, costo: string, resultado: string): string => `Al vender recibe ${neto} netos de comisión; los lotes costaron ${costo} (con comisión de compra): ${resultado}.`,
  resultado: (signo: number, monto: string): string => (signo === 0 ? TEXTOS_CERO : `${signo > 0 ? "ganancia" : "pérdida"} de ${monto}`),
  recompra: (precio: string): string => `Con lo recibido neto puede recomprar las mismas acciones hasta ${precio} por acción.`,
  filaPlazo: (probabilidad: string, mediana: string, p5: string, p95: string): string =>
    `${probabilidad}; ganancia neta mediana ${mediana}, rango de ${p5} a ${p95}.`,
  filaPlazoVenta: (probabilidad: string, mediana: string, p5: string, p95: string): string =>
    `${probabilidad}; diferencia mediana ${mediana} frente a recibir hoy, rango de ${p5} a ${p95}.`,
  equilibrioVenta: (precio: string): string => `${precio} por acción: el menor precio de venta que recupera el costo de los lotes.`,
  escenarioMaloVenta: (signo: number, monto: string): string => `${signo === 0 ? "igual que" : `${monto} ${signo > 0 ? "más" : "menos"} que`} recibir hoy en el 5 % de los casos más bajos.`,
  historiaCorta: (dias: number): string => `La historia de cierres es corta (${dias} días): no alcanza para calcular la probabilidad.`,
  valorPorAccion: (valor: string): string => `${valor} por acción`,
  brutoPierde: (bruto: string): string => `${bruto} brutos, el dividendo que no cobra al vender antes de la fecha ex`,
  brutoPodriaPerder: (bruto: string): string => `${bruto} brutos, como máximo, si la regla de la fecha ex resulta contraria`,
  porCobrar: (bruto: string, pago: string): string => `Dividendo por cobrar: ${bruto} brutos el ${pago}; lo recibe aun si vende`,
  porCobrarPorVerificar: (bruto: string, pago: string): string => `Dividendo de ${bruto} brutos el ${pago}: por verificar si lo cobra (lotes comprados cerca de la ex)`,
  porCobrarMasPorVerificar: (bruto: string): string => `${bruto} brutos más, por verificar si lo cobra (lotes comprados cerca de la ex)`,
  minimoCumple: (ambito: keyof typeof AMBITO, nivel: string): string => `La orden cumple el mínimo por orden de su plan (${AMBITO[ambito]}): ${nivel}.`,
  minimoMenor: (ambito: keyof typeof AMBITO, nivel: string): string => `La orden queda por debajo del mínimo por orden de su plan (${AMBITO[ambito]}): ${nivel}. ${EXCEPCIONES_TEXTO}`,
  masDe99: "más de 99 %",
  menosDe1: "menos de 1 %",
  nivelDeRegla: (condicion: keyof typeof CONDICION, nivel: string): string => `regla de ${CONDICION[condicion]} ${nivel}`,
  recompraNoAlcanza: (primerTick: string): string => `Lo recibido neto no alcanza para recomprar a ${primerTick} por acción.`,
  plazoMinimoCifra: (fecha: string): string => `no venda antes de ${fecha}`,
  PLAZO_NO_APLICA_NO: "no aplica (veredicto NO)",
  PLAZO_NO_APLICA_SIN_VEREDICTO: "no aplica (sin veredicto)",
  probabilidadConUmbral: (probabilidad: string, umbral: string): string => `${probabilidad} (umbral: ${umbral} o más)`,
  plazoNingunoCifra: (meses: number): string => `ninguno hasta ${meses} m`,
  esperaFechaEx: (diaMes: string): string => `ex ${diaMes}`,
  plazoMinimoFecha: (fecha: string): string => `no venda antes de ${fecha}.`,
  esperarNivel: (nivel: string): string => `ESPERAR hasta que el precio llegue a ${nivel}`,
  esperarFechaEx: (fecha: string): string => `ESPERAR hasta la fecha ex ${fecha}`,
  mPlanProhibe: (accion: "NO_COMPRAR" | "NO_VENDER" | "NO_TOCAR", texto: string): string =>
    `Su plan ${ACCION_PROHIBE[accion]} esta especie${texto === "" ? "" : `: «${texto}»`}.`,
  mReglaContraria: (nivel: string): string => `El precio toca el nivel de una regla de su plan con la acción contraria (${nivel}).`,
  mNivelNoAlcanzado: (nivel: string): string => `El precio límite no llega al nivel de su regla: ${nivel}.`,
  mDividendo: (fecha: string, bruto: string, diferencia: string): string =>
    `Vender antes de la fecha ex ${fecha} deja de cobrar un dividendo de ${bruto} brutos, que cubre la diferencia de ${diferencia} bajo el equilibrio.`,
  mProbabilidadBaja: (probabilidad: string, umbral: string): string => `La probabilidad de superar el equilibrio a 3 meses es ${probabilidad}, por debajo del umbral de ${umbral}.`,
  plazoMinimoNinguno: (meses: number): string => `con la mediana, ningún plazo hasta ${meses} meses supera el equilibrio.`,
  escenarioMalo: (signo: number, monto: string): string => `${signo === 0 ? TEXTOS_CERO : `${signo > 0 ? "ganancia" : "pérdida"} de ${monto}`} en el 5 % de los casos más bajos.`,
  rotuloEscenarioMalo: (plazo: string): string => `Escenario malo, ${plazo}`,
  punta: (compra: string, venta: string, medio: string): string => `compra ${compra}, venta ${venta}, punto medio ${medio}`,
  spread: (spread: string, porcentaje: string, rotulo: string): string => `${spread} por acción, ${porcentaje} del punto medio (${rotulo})`,
  rotuloPunta: (hora: string | null): string => (hora === null ? "punta escrita por usted en trii" : `punta escrita por usted en trii, ${hora}`),
  costoSpread: (total: string, porAccion: string): string =>
    `${total} en esta orden: medio spread por lado contra el punto medio (${porAccion} por acción); se reporta aparte de la comisión y no se suma a ella.`,
  masReglas: (cuantas: number): string => `y ${cuantas} más`,
} as const;
