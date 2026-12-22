/**
 * INV-SPEC-18 · F2 y F4 · Los textos de los movimientos esperados. Solo informan, sin dar acciones ni juicios, y nunca llaman
 * «retención legal» a la retención estimada: es lo que se descontó en el último pago real de la misma especie. Ninguno promete
 * frescura (el esperado se calcula al guardar un decreto o al recalcular a mano, y cada fila dice cuándo) ni nombra comandos.
 * Las fechas van en el formato de pantalla («15-mar-2028»), nunca en ISO.
 */
import { fecha } from "../app/tablero/formato";
import { diaIso } from "./trm";

export const TITULO_SECCION = "Esperado · estimado · no es caja";
export const RETENCION_POR_CONFIRMAR = "sin retención: por confirmar";
/** El signo menos es el matemático (U+2212), como en el resto de la pantalla. */
export const RETENCION_ESTIMADA_NOTA = "retención estimada (bruto \u2212 neto del último pago)";
export const PROVISIONAL_SIN_TRM = "provisional: sin TRM oficial";

// ───────────── F4 · lo que se pinta en /dividendos y en la hoja ─────────────

export const NOTA_NO_ES_CAJA =
  "No es caja: es una estimación desde el decreto vigente y no entra a ningún total ni a la conciliación. Se calcula cuando se guarda un decreto o cuando se recalcula a mano; mire la fecha de cada fila.";
export const NOTA_DOS_CIFRAS =
  "La proyección de pagos es bruta y usa la tenencia de hoy; el esperado descuenta la retención estimada (o indica que falta) y usa la tenencia a la fecha ex. Para un mismo pago las dos cifras pueden diferir.";
export const NOTA_HOJA_DOS_CIFRAS =
  "\u201CEstimado\u201D es bruto con las acciones de hoy; \u201CEsperado\u201D descuenta la retención estimada (o indica que falta) y usa las acciones a la fecha ex.";
export const ETIQUETA_ESPERADO_HOJA = "Esperado";
export const ACCIONES_PUEDEN_CAMBIAR = "puede cambiar hasta la fecha ex";
export const RETENCION_POR_DEFECTO_NOTA = "retención por defecto (sin pago anterior de la especie)";
export const VER_DETALLE_ESPERADOS = "Ver el detalle de los movimientos esperados";
export const ESPERADOS_VACIO = "No hay movimientos esperados para mostrar.";
export const ESPERADOS_ERROR = "No se pudieron leer los movimientos esperados.";
export const ESPECIE_SIN_NOMBRE = "especie sin nombre";
/** Donde no hay cifra que pintar (un USD sin ninguna TRM no tiene valor en pesos): nunca «$ 0». */
export const SIN_CIFRA = "\u2014";
export const ETIQUETA_VENCIDO = "vencido: sin confirmar";
/** Las columnas de la tabla de /dividendos, en su orden. */
export const ESPERADOS_COLUMNAS = ["Especie", "Fecha de pago", "Valor esperado", "Acciones", "Cómo se calculó"] as const;

const plural = (n: number, uno: string, varios: string): string => (n === 1 ? uno : varios);

/** El aviso de lo que no se pinta por no coincidir con su decreto vigente: solo el conteo, sin códigos, ids ni valores. */
export function avisoDescartados(cuantos: number): string {
  return `${cuantos} ${plural(cuantos, "movimiento esperado no se muestra porque no coincide", "movimientos esperados no se muestran porque no coinciden")} con su decreto vigente.`;
}

/** El aviso de lo que quedó por revisar: solo el conteo. */
export function avisoPorRevisar(cuantos: number): string {
  return `${cuantos} ${plural(cuantos, "movimiento esperado está por revisar y no se muestra", "movimientos esperados están por revisar y no se muestran")}.`;
}

/** La TRM usada no es la del día de pago: dice de qué día es. */
export function etiquetaProvisional(trmDesde: Date): string {
  return `provisional: TRM del ${fecha(diaIso(trmDesde))}`;
}

/** La TRM usada es la del día de pago: dice de qué día es. */
export function etiquetaConvertido(trmDesde: Date): string {
  return `convertido con la TRM del ${fecha(diaIso(trmDesde))}`;
}

/** Cuándo se calculó el esperado: la fila no promete estar al día, dice de cuándo es. */
export function etiquetaCalculado(calculadoEn: Date): string {
  return `calculado el ${fecha(diaIso(calculadoEn))}`;
}
