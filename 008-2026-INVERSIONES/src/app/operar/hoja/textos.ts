/**
 * Los textos de la pantalla de la hoja de vida (H10), en un solo lugar y bajo el candado de lenguaje de /operar: 008 informa, no aconseja.
 * Reusa el formato del tablero y del plan; aquí solo van las frases de la hoja. Sin Date, Decimal ni bigint: texto.
 */
import type { MotivoTurno } from "@/app/proyecciones/turno";
import type { MotivoInsuficiente } from "@/operar/hoja/tipos";

export const TITULO_HOJA = "Hoja de vida de la acción";
export const ETIQUETA_SELECTOR = "Acción";
export const BOTON_VER = "Ver";
export const OPCION_VACIA = "Elija una acción";
export const GUIA_SIN_ELEGIR = "Elija una acción para ver su hoja de vida: su precio, su resultado, su historial y su plan.";
export const SIN_ESPECIES = "Todavía no hay acciones con movimientos para mostrar.";
export const NO_ENCONTRADA = "Especie no encontrada. Elija otra de la lista.";
export const ERROR_DE_CARGA = "No se pudo cargar la hoja de vida.";
export const REINTENTAR = "Reintentar";
export const VOLVER = "Volver al informe";
export const BOTON_SIMULAR = "Simular operación";
export const HOY = "hoy";
export const DATO_VIEJO = "dato viejo";
/** El texto oculto de la variación del día, para quien no ve la flecha ni el color. */
export const SENTIDO = { gain: "sube", loss: "baja", neutro: "sin cambio" } as const;

export const PLEGADOS = {
  historial: "Historial",
  dividendos: "Dividendos",
  comportamiento: "Comportamiento y riesgo",
  plan: "Su plan",
} as const;

export const ROTULOS = {
  dividendoProximo: "Próximo dividendo",
  dividendoPendiente: "Pago pendiente",
  plan: "Su plan",
  proyeccion: "Proyección 12 m",
  resultado: "Resultado total",
  costo: "Costo promedio",
} as const;

/** El monto de un pago pendiente es una estimación (el bruto de los decretos), no lo que va a llegar. */
export const ESTIMADO = "estimado";
export const SIN_DECRETOS = "Sin decretos publicados";
export const SIN_REGLA = "Sin regla para esta acción";
export const SIN_RIESGO = "No se pudo calcular el riesgo del portafolio.";
export const SIN_POSICION = "Sin posición";

export const avisoSinPosicion = (nemo: string): string => `Sin posición: ya no tiene acciones de ${nemo}.`;

/** Un texto por CADA motivo (el `Record` exhaustivo: un motivo nuevo no compila sin su texto). */
export const MOTIVO_INSUFICIENTE: Readonly<Record<MotivoInsuficiente, string>> = {
  SIN_CIERRES: "la acción no tiene cierres todavía",
  SIN_CIERRE_PREVIO: "falta un cierre anterior para medir el día",
  SIN_MOVIMIENTOS: "la acción no tiene movimientos cargados",
  ESPECIE_INCOMPLETA: "faltan movimientos por cargar de la acción",
  SIN_DECRETOS: "no hay decretos de dividendos",
  SIN_REGLA: "el plan no tiene regla para esta acción",
  HISTORIA_CORTA: "la historia de precios es corta",
};
/** Por qué NO se proyecta: la proyección solo usa los cierres de Yahoo y pide una historia mínima. Es la ÚNICA redacción: el renglón y el plegable de la proyección la comparten. */
const MOTIVO_PROYECCION: Readonly<Record<MotivoInsuficiente, string>> = {
  ...MOTIVO_INSUFICIENTE,
  SIN_CIERRES: "faltan cierres de Yahoo para proyectar",
};
export const textoSinProyeccion = (motivo: MotivoInsuficiente): string => `Datos insuficientes: ${MOTIVO_PROYECCION[motivo]}`;
export const avisoInsuficiente = (motivo: MotivoInsuficiente): string => `Datos insuficientes: ${MOTIVO_INSUFICIENTE[motivo]}.`;
export const ERROR_PROYECCION = "No se pudo calcular la proyección.";

/** El turno de cálculo se rechazó: qué pasó y cuándo volver a intentar, sin cifras. */
export function textoRechazo(motivo: MotivoTurno, reintentarEnS: number): string {
  switch (motivo) {
    case "EN_VUELO":
      return "Ya hay un cálculo de su hoja en curso: recargue en unos segundos.";
    case "FRECUENCIA":
      return `Muchos cálculos seguidos: intente de nuevo en ${reintentarEnS} s.`;
    case "OCUPADO":
      return `El sistema está ocupado calculando: intente de nuevo en ${reintentarEnS} s.`;
  }
}

export const SIN_HISTORIAL_MOVIMIENTOS = "Sin movimientos de esta acción.";
export const SIN_HISTORIAL_INCOMPLETA = "Faltan movimientos por cargar: no se arma el historial.";
export const SIN_DIVIDENDOS = "Sin decretos ni pagos de dividendos de esta acción.";
export const SIN_DECISIONES = "Todavía no hay decisiones registradas de esta acción.";
export const SIN_PLAN = "El plan no tiene regla ni decisión de esta acción.";
export const NOTA_DECISIONES = "Cambio del precio ajustado: funcionó si se movió a favor de la decisión más de 2 %, no funcionó si en contra más de 2 %, neutro si menos, pendiente si aún no pasan los días.";

export const COLUMNAS_HISTORIAL = ["Fecha", "Tipo", "Cantidad", "Precio", "Comisión", "Resultado"] as const;
export const COLUMNAS_RANGOS = ["Rango", "Variación", "Máximo", "Mínimo", "Volatilidad", "Caída máxima", "Ruedas"] as const;
export const COLUMNAS_RIESGO = ["Peso", "1 m", "3 m", "6 m", "12 m", "Volatilidad", "Caída máx.", "Dividendo 12 m", "Aporte al riesgo"] as const;
export const ETIQUETAS_RANGO = { "1M": "1 mes", "3M": "3 meses", "6M": "6 meses", "1A": "1 año", TODO: "Todo" } as const;

export const unaOVarias = (n: number, uno: string, varios: string): string => `${n} ${n === 1 ? uno : varios}`;
