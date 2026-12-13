/**
 * Los textos de la sección «¿Y si…?» de /operar (O2 con la tarifa de O5), en un solo lugar y bajo el candado de lenguaje
 * de /operar. Dicen qué se calcula y con qué datos; nunca juzgan la operación. Sin imports en valor: los usa el
 * componente de cliente.
 */
export const TEXTOS_SIMULADOR = {
  EYEBROW: "Simulador",
  TITULO: "¿Y si…?",
  INTRO: "Escriba la operación que piensa e Inversiones calcula sus efectos con sus datos: los pesos antes y después, la caja, el valor, la comisión, las reglas de su plan que toca y el análisis del antes y el después. No se guarda nada ni se envía ninguna orden.",
  SIN_ESPECIES: "No hay especies en el portafolio para simular.",
  ESPECIE: "Especie",
  LADO: "Operación",
  CANTIDAD: "Cantidad de acciones",
  PRECIO: "Precio por acción ($)",
  AVISO_CORREGIR: "Corregir",
  AVISO_SEGUIR: "Seguir así",
  COMISIONISTA: "Comisionista",
  PRECIO_ACTUAL: "Precio actual en trii Pro ($, opcional)",
  AYUDA_PRECIO_ACTUAL:
    "El precio que ve en trii Pro, como lo muestra trii (2.345,5 o $ 2.345,5), con o sin $. Si el campo trae un precio, de Yahoo o escrito por usted, la especie se valora a ese precio y no al último cierre; no se guarda. Si lo deja vacío, se valora al último cierre. Hasta un millón de pesos y dos decimales.",
  /** Formulario mínimo: UNA línea corta a la vista por campo; la ayuda completa (AYUDA_*) va en el «?» plegado. */
  AYUDA_PRECIO: "Lo que pide por cada acción, no el total.",
  AYUDA_PRECIO_ACTUAL_CORTA: "El de trii Pro; vacío, se usa el último cierre.",
  AYUDA_PUNTA_CORTA: "La compra y la venta que ve en trii, las dos.",
  MAS_DATOS: "Datos de trii (opcional)",
  PUNTA_COMPRA: "Punta de compra en trii ($, opcional)",
  PUNTA_VENTA: "Punta de venta en trii ($, opcional)",
  PUNTA_HORA: "Hora de la punta (opcional, como 10:35)",
  AYUDA_PUNTA:
    "La compra y la venta que ve en trii, como los muestra trii (1.295 y 1.305,5, con o sin $); la compra no puede ser mayor que la venta. Con ellas se dice el spread y su costo, aparte de la comisión; no se guardan.",
  ANALISIS: "Análisis del antes y el después",
  PARTIDA: "Valor de partida de los escenarios (pesos)",
  ESCENARIOS: "Escenarios a 12 meses (pesos; acciones, fondo y caja; sin aportes, con los parámetros por omisión de Proyecciones)",
  VARIACION: "variación",
  SIN_ESCENARIOS: "Los escenarios no se calcularon en esta simulación (el cálculo está ocupado, no hay historia o el valor de partida no es positivo).",
  PARA_REVISAR: "Para revisar",
  DETALLE: "Ver detalle",
  FRENTE_LIMITE: "Límite",
  /** El selector de lo que muestra el resultado: la acción sola (por omisión) o con el plan y el portafolio. */
  MODO_GRUPO: "Qué quiere ver",
  MODO_ACCION: "La acción sola",
  MODO_PORTAFOLIO: "Con mi plan y portafolio",
  /** Sufijo de la tabla de precios en el modo del portafolio: la compra pasa de la caja registrada. */
  PASA_LA_CAJA: " · pasa la caja registrada",
  SIN_CAMBIOS: "Con esta operación ninguna medida cambia de nivel",
  APARECEN: "Puntos para revisar que aparecen",
  DESAPARECEN: "Puntos para revisar que desaparecen",
  SIN_ANALISIS: "El análisis del antes y el después no se pudo calcular en esta simulación.",
  AYUDA_NUMERO: "Como en la ficha: 3.172 o 4.613,27.",
  BOTON: "Simular",
  CALCULANDO: "Calculando…",
  RESULTADO: "Resultado de la simulación",
  ERRORES: "No se pudo simular con lo escrito:",
  VALOR_ORDEN: "Valor de la orden",
  COMISION: "Comisión",
  CAJA: "Caja",
  VALOR_ACCIONES: "Valor de las acciones",
  ANTES: "antes",
  DESPUES: "después",
  PESOS: "Pesos en el portafolio",
  REGLAS: "Reglas de su plan que la orden toca",
  SIN_REGLAS: "La orden no toca ninguna regla de su plan que rija hoy.",
  AVISOS: "Avisos",
  TARIFAS: "Las tarifas de comisión se cargan en Edición › Tarifas de comisión.",
  FALLO: "No se pudo simular la operación. Intente de nuevo.",
  /** D-038 · al dueño, si su simulación no se guardó (500 o respuesta sin número válido): sin resultado. El servidor usa este mismo texto. */
  NO_SE_GUARDO: "La simulación no se guardó. Intente de nuevo.",
  /** D-038 R8 · al dueño, cuando NO se sabe si se guardó (la red falla, se agota el tiempo, la respuesta no valida o el COMMIT no se confirmó). «No se guardó» solo se dice cuando es seguro. El servidor usa este mismo texto. */
  NO_SE_GUARDO_TAMANO: "La simulación no se guardó: su resultado pasa del tamaño que se puede guardar. Repetirla no cambia nada; avise con la especie que simuló.",
  NO_CONFIRMADO: "No se pudo confirmar si la simulación se guardó. Si la repite, quedará con otro número.",
  SESION: "La sesión venció. Ingrese de nuevo.",
  DEMASIADAS: "Demasiadas simulaciones seguidas. Intente de nuevo en un momento.",
  INVALIDO: "Revise lo escrito: la especie, la operación, una cantidad entera, un precio y, si lo escribió, el precio actual.",
} as const;

/**
 * Los textos de «Explicar con IA» (frente C): el botón, lo que dice según cómo vaya el pedido y el resultado. Describen,
 * no aconsejan: los revisa el candado de lenguaje (tests/unit/operar/explicar/lenguaje-explicar.candado.test.ts, con
 * `prohibidasEn`). La IA describe cómo queda el portafolio después de la operación; la lista de «Para revisar» de arriba
 * muestra qué cambia. El aviso fijo no está aquí: lo pone el validador.
 */
export const TEXTOS_EXPLICAR = {
  ETIQUETA: "Explicar con IA",
  TITULO: "Explicación con IA",
  REVISAR: "Para revisar:",
  PIDIENDO: "Pidiendo la explicación…",
  EN_CURSO: "La IA está describiendo cómo queda el portafolio después de la operación…",
  EN_ESPERA: "En espera: hay otro análisis en curso y este empieza al terminar.",
  LISTA: "Explicación lista.",
  TARDO: "La IA tardó más de 60 s. La lista de «Dónde mirar» de arriba muestra qué cambia con esta operación.",
  LISTA_VISIBLE: "La lista de «Dónde mirar» de arriba sigue mostrando qué cambia con esta operación.",
  RECHAZADA: "El sistema no publicó la explicación de la IA porque",
  FALLIDA: "No se pudo obtener la explicación de la IA porque",
  DESCARTADA: "La explicación en espera no se hizo: la IA se apagó mientras esperaba.",
  NO_COMPLETO: "La explicación no se pudo completar.",
  SIN_RESULTADO: "No se obtuvo ningún resultado de la IA.",
  CAMBIO: "La simulación cambió. Vuelva a simular.",
  APAGADO: "La explicación con IA está apagada en la configuración de la IA.",
  TAREA_INACTIVA: "La explicación de la simulación está inactiva en la configuración de la IA.",
  OCUPADO: "Hay un análisis anterior terminando. Puede volver a pedirlo en un momento.",
  DEMASIADO: "Aguarde unos segundos antes de volver a pedirlo.",
  SIN_SERVICIO: "El servicio de análisis no responde. Inténtelo más tarde.",
  SIN_PUNTOS: "Ningún punto de «Para revisar» queda presente después de la operación: no hay nada que explicar.",
  SIN_ESTADO: "No se pudo consultar el estado de la explicación; intente de nuevo.",
  ERROR: "No se pudo pedir la explicación. Inténtelo de nuevo.",
  PEDIDO_TARDO: "El servicio de análisis no respondió a tiempo. Inténtelo de nuevo.",
} as const;

export const LADOS_SIMULADOR = [
  { valor: "COMPRAR", texto: "Comprar" },
  { valor: "VENDER", texto: "Vender" },
] as const;

export const COMISIONISTAS_SIMULADOR = [
  { valor: "TRII", texto: "Trii" },
  { valor: "AV", texto: "Acciones & Valores" },
] as const;

export const ORIGEN_COMISION = {
  TARIFA: "de su tarifa",
  HISTORIA: "estimada con su historia",
  SIN_HISTORIA: "no se estima",
} as const;

/** A11Y-3 (3.3.3) · qué falló en cada campo que el servidor rechazó (el 400 trae `campos`): una línea por campo, con su nombre, para que no baste el aviso general. */
export const ERROR_POR_CAMPO: Readonly<Record<string, string>> = {
  instrumentoId: "Especie: elija una de la lista.",
  lado: "Operación: elija comprar o vender.",
  cantidad: "Cantidad: escriba un número entero de acciones.",
  precioLimite: "Precio por acción: escriba un precio.",
  comisionista: "Comisionista: elija uno de la lista.",
  precioActual: "Precio actual: escriba un precio o déjelo vacío.",
};

/** El mensaje por estado HTTP de la ruta (los textos del servidor no se muestran tal cual salvo los de la simulación). */
export function mensajeDeEstado(estado: number): string {
  if (estado === 401) return TEXTOS_SIMULADOR.SESION;
  if (estado === 429) return TEXTOS_SIMULADOR.DEMASIADAS;
  if (estado === 400) return TEXTOS_SIMULADOR.INVALIDO;
  return TEXTOS_SIMULADOR.FALLO;
}

/** S-PUNTA · por qué se ignoró la punta que escribió el dueño, en UNA línea corta (la simulación sigue sin ella). */
export const PUNTA_IGNORADA = {
  FALTA_UNA: "Punta ignorada: escriba compra y venta.",
  NO_VALIDA: "Punta ignorada: compra y venta no válidas.",
  COMPRA_MAYOR_QUE_VENTA: "Punta ignorada: la compra supera la venta.",
  HORA_NO_VALIDA: "Punta ignorada: la hora va como 10:35.",
} as const;
