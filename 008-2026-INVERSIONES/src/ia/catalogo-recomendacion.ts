/**
 * Catálogo de claves de `hechos-v3` (RECOMENDACION, el frente R): lo que se le muestra a la IA local (Ollama) al simular una
 * orden. Son DATOS planos (sin importar `catalogo.ts`, que los convierte en entradas): la etiqueta, la unidad, la política
 * de sujeto y si admite dirección o cercanía. Las reglas de las etiquetas son las de `catalogo.ts` (las cuida
 * `tests/unit/ia/catalogo.test.ts`): sin dígitos, sin cifras en palabras, sin nombres de especie ni palabras de consejo.
 *
 * Grupos: la orden, la caja, la especie, los totales, el plan, la historia de la especie, el abanico, el decreto de
 * dividendo, los derivados con valor (los casos que el código detecta) y las opciones que calcula el código. Ninguna clave
 * lleva rango (no usa los tramos de SIMULACION). El armador (R4a) decide cuáles entran en cada paquete (hasta 99 hechos).
 */
import type { Unidad } from "./contrato";

export interface DefinicionClave {
  readonly etiqueta: string;
  readonly unidad: Unidad;
  /** EXIGIDO: cita a la especie (o, en el plan, al ancla de su regla). OPCIONAL: puede citarla. NINGUNO: del portafolio. */
  readonly sujeto: "EXIGIDO" | "OPCIONAL" | "NINGUNO";
  readonly direccion?: boolean;
  readonly cercania?: boolean;
}

const d = (etiqueta: string, unidad: Unidad, sujeto: DefinicionClave["sujeto"], extra: { readonly direccion?: boolean; readonly cercania?: boolean } = {}): DefinicionClave =>
  Object.freeze({ etiqueta, unidad, sujeto, ...extra });

/** Las claves, en el orden del catálogo (el orden del objeto es el de `clavesDe`). */
export const DEFINICION_RECOMENDACION = Object.freeze({
  ESPECIE_NOMBRE: d("nombre de la especie", "NOMBRE", "NINGUNO"),
  FECHA_HOY: d("fecha de hoy", "FECHA", "NINGUNO"),
  // La orden simulada: la cantidad, el precio límite, el valor y la comisión.
  ORDEN_CANTIDAD_COMPRA: d("cantidad de acciones de la orden de compra", "ACCIONES", "EXIGIDO"),
  ORDEN_CANTIDAD_VENTA: d("cantidad de acciones de la orden de venta", "ACCIONES", "EXIGIDO"),
  ORDEN_PRECIO_LIMITE: d("precio límite de la orden", "PESOS", "EXIGIDO"),
  ORDEN_VALOR: d("valor de la orden", "PESOS", "EXIGIDO"),
  ORDEN_COMISION: d("comisión de la orden", "PESOS", "NINGUNO"),
  ORDEN_COMISION_PORCENTAJE: d("porcentaje de la comisión de la orden", "PORCENTAJE", "NINGUNO"),
  ORDEN_COMISION_MINIMA: d("comisión mínima por orden", "PESOS", "NINGUNO"),
  // La caja antes y después (redondeada a tres cifras por el armador).
  CAJA_ANTES: d("caja antes de la orden", "PESOS", "NINGUNO"),
  CAJA_DESPUES: d("caja después de la orden", "PESOS", "NINGUNO", { direccion: true }),
  // Por especie.
  PESO_ANTES: d("peso de la especie antes de la orden", "PORCENTAJE", "EXIGIDO"),
  PESO_DESPUES: d("peso de la especie después de la orden", "PORCENTAJE", "EXIGIDO", { direccion: true }),
  CIERRE_ESPECIE: d("precio de cierre de la especie", "PESOS", "EXIGIDO", { direccion: true }),
  FECHA_CIERRE_ESPECIE: d("fecha del cierre de la especie", "FECHA", "EXIGIDO"),
  DIAS_HABILES_CIERRE: d("días hábiles desde el cierre de la especie", "DIAS", "EXIGIDO"),
  COSTO_PROMEDIO: d("costo promedio de la especie", "PESOS", "EXIGIDO"),
  GANANCIA_PERDIDA_PORCENTAJE: d("ganancia o pérdida de la especie sin vender", "PORCENTAJE", "EXIGIDO", { direccion: true }),
  // Totales del portafolio.
  HHI_ANTES: d("concentración del portafolio antes de la orden", "PUNTOS", "NINGUNO"),
  HHI_DESPUES: d("concentración del portafolio después de la orden", "PUNTOS", "NINGUNO", { direccion: true }),
  NUMERO_ESPECIES: d("número de especies del portafolio", "ESPECIES", "NINGUNO"),
  // El plan: el ancla de la regla (fecha desde la que rige) y sus hechos, que citan al ancla.
  REGLA_DEL_PLAN: d("regla del plan vigente desde", "FECHA", "OPCIONAL"),
  REGLA_NIVEL_SI_SUPERA: d("nivel de la regla cuando el precio sube", "PESOS", "EXIGIDO"),
  REGLA_NIVEL_SI_BAJA: d("nivel de la regla cuando el precio baja", "PESOS", "EXIGIDO"),
  REGLA_ACCION_COMPRA: d("cantidad de acciones de compra de la regla", "ACCIONES", "EXIGIDO"),
  REGLA_ACCION_VENTA: d("cantidad de acciones de venta de la regla", "ACCIONES", "EXIGIDO"),
  REGLA_PLAZO: d("plazo de la regla", "FECHA", "OPCIONAL"),
  REGLA_DISTANCIA: d("distancia al nivel de la regla", "PORCENTAJE", "EXIGIDO", { direccion: true, cercania: true }),
  // La historia de la especie (de la operada: todo; del resto, solo la variación a largo plazo).
  HISTORIA_VARIACION_CORTO: d("variación de la especie a corto plazo", "PORCENTAJE", "EXIGIDO", { direccion: true }),
  HISTORIA_VARIACION_MEDIO: d("variación de la especie a medio plazo", "PORCENTAJE", "EXIGIDO", { direccion: true }),
  HISTORIA_VARIACION_LARGO: d("variación de la especie a largo plazo", "PORCENTAJE", "EXIGIDO", { direccion: true }),
  HISTORIA_RANGO_MINIMO: d("precio mínimo de la historia de la especie", "PESOS", "EXIGIDO"),
  HISTORIA_RANGO_MAXIMO: d("precio máximo de la historia de la especie", "PESOS", "EXIGIDO"),
  HISTORIA_VOLATILIDAD: d("volatilidad histórica de la especie", "PORCENTAJE", "EXIGIDO"),
  // El abanico (rangos de lo que pasó en la historia, no una predicción).
  ABANICO_BAJO_MEDIO: d("precio bajo del abanico a medio plazo", "PESOS", "EXIGIDO"),
  ABANICO_CENTRAL_MEDIO: d("precio central del abanico a medio plazo", "PESOS", "EXIGIDO"),
  ABANICO_ALTO_MEDIO: d("precio alto del abanico a medio plazo", "PESOS", "EXIGIDO"),
  ABANICO_BAJO_LARGO: d("precio bajo del abanico a largo plazo", "PESOS", "EXIGIDO"),
  ABANICO_CENTRAL_LARGO: d("precio central del abanico a largo plazo", "PESOS", "EXIGIDO"),
  ABANICO_ALTO_LARGO: d("precio alto del abanico a largo plazo", "PESOS", "EXIGIDO"),
  // El dividendo decretado (solo `dividendo_decretado`; el frente de dividendos agrega sus claves antes de encender).
  PROXIMO_EX_DIVIDENDO: d("fecha ex del próximo dividendo", "FECHA", "EXIGIDO"),
  DIAS_A_EX_DIVIDENDO: d("días que faltan para la fecha ex del dividendo", "DIAS", "EXIGIDO", { cercania: true }),
  DIVIDENDO_POR_ACCION: d("dividendo decretado por acción", "PESOS", "EXIGIDO"),
  DIVIDENDO_FECHA_PAGO: d("fecha de pago del dividendo", "FECHA", "EXIGIDO"),
  DIVIDENDO_BRUTO_ESTIMADO: d("dividendo bruto estimado", "PESOS", "EXIGIDO"),
  // Los derivados con valor: los casos que detecta el código (el valor es el tamaño del caso).
  COMPRA_SUPERA_CAJA: d("lo que falta en caja para cubrir la compra", "PESOS", "EXIGIDO"),
  VENTA_SUPERA_TENENCIA: d("acciones de la venta que exceden la tenencia", "ACCIONES", "EXIGIDO"),
  BAJO_MINIMO: d("lo que falta para llegar al mínimo de la orden", "PESOS", "EXIGIDO"),
  REGLA_CONTRARIA: d("distancia a la que la orden contradice la regla", "PORCENTAJE", "EXIGIDO"),
  CERCA_FECHA_EX: d("días entre la orden y la fecha ex", "DIAS", "EXIGIDO", { cercania: true }),
  CONCENTRACION_SOBRE_UMBRAL: d("concentración por encima del umbral", "PORCENTAJE", "NINGUNO"),
  DATO_ATRASADO: d("días de atraso del cierre de la especie", "DIAS", "EXIGIDO"),
  HISTORIA_INSUFICIENTE: d("meses de historia disponibles de la especie", "MESES", "EXIGIDO"),
  // Las opciones que calcula el código para el ajuste (el modelo elige una por su id, nunca escribe la cifra).
  OPCION_CANTIDAD_CUBRE_CAJA: d("cantidad de acciones que cubre la caja", "ACCIONES", "EXIGIDO"),
  OPCION_CANTIDAD_SOBRE_MINIMO: d("cantidad de acciones que supera el mínimo", "ACCIONES", "EXIGIDO"),
  OPCION_DIA_DESPUES_FECHA_EX: d("día hábil siguiente a la fecha ex", "FECHA", "EXIGIDO"),
} as const satisfies Readonly<Record<string, DefinicionClave>>);

export type ClaveRecomendacion = keyof typeof DEFINICION_RECOMENDACION;

/**
 * Los hechos del plan: citan al ancla de SU regla (REGLA_DEL_PLAN), como los de REGLAS, para que dos reglas de una especie no
 * choquen. El armador de paquetes (`paquete.ts`) los acepta con el ancla como sujeto.
 */
export const CLAVES_DE_REGLA_DE_RECOMENDACION: readonly ClaveRecomendacion[] = Object.freeze([
  "REGLA_NIVEL_SI_SUPERA", "REGLA_NIVEL_SI_BAJA", "REGLA_ACCION_COMPRA", "REGLA_ACCION_VENTA", "REGLA_PLAZO", "REGLA_DISTANCIA",
] as const satisfies readonly ClaveRecomendacion[]);
