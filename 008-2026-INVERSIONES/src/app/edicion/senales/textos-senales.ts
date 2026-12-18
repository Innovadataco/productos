/**
 * Los textos de /edicion/senales, en un solo lugar y con su candado de lenguaje (tests/unit/edicion/senales/). Dicen qué avisa cada señal del
 * simulador y con qué umbral; nunca juzgan un precio ni una operación. Los rangos repiten RANGOS_UMBRALES_SENALES (una prueba lo exige). Sin
 * imports en valor: los usa también el formulario de cliente.
 */
export const TEXTOS_SENALES = {
  TITULO: "Señales del simulador",
  INTRO: "Cuándo avisan las señales del simulador de Operar: los umbrales de aviso del dividendo, de la comisión, de la historia del precio y de las puntas. Las señales informan lo que muestran los datos y de dónde salen; no recomiendan comprar ni vender. Un cambio es una versión nueva: la anterior queda en la historia.",
  SIN_VERSIONES: "Todavía no hay ninguna versión de umbrales guardada, así que no se puede crear una nueva desde aquí.",
  VIGENTE: "Versión vigente",
  NUEVA: "Nueva versión",
  HISTORIA: "Historia",
  SIN_HISTORIA: "Todavía no hay versiones guardadas.",
  GUARDAR: "Guardar la versión",
  GUARDANDO: "Guardando…",
  GUARDADA: "Versión guardada",
  VER_OPERAR: "Volver a Operar",
} as const;

/** Los seis umbrales, en el orden del formulario (el de las señales: dividendo, comisión, historia, puntas). */
export const CAMPOS_SENALES = [
  "dividendoDiasAviso",
  "comisionPctAviso",
  "historiaDistanciaPctAviso",
  "puntasDiferenciaPctAviso",
  "puntasBandaPct",
  "puntasBandaToleranciaPct",
] as const;

/** Cada rótulo dice a qué señal pertenece y su unidad: el resumen de errores los usa sin el contexto del formulario. */
export const ETIQUETAS_SENALES = {
  dividendoDiasAviso: "Dividendo: días de aviso antes de la fecha ex (días)",
  comisionPctAviso: "Comisión: peso sobre el valor de la orden (%)",
  historiaDistanciaPctAviso: "Historia: distancia al máximo o al mínimo de 52 semanas (%)",
  puntasDiferenciaPctAviso: "Puntas: diferencia entre compra y venta (%)",
  puntasBandaPct: "Puntas: banda alrededor del precio de trii (%)",
  puntasBandaToleranciaPct: "Puntas: tolerancia para coincidir con un límite de la banda (%)",
  motivo: "Motivo del cambio",
  versionBase: "Versión de partida",
  umbrales: "Umbrales",
  cuerpo: "Formulario",
} as const;

export const AYUDAS_SENALES = {
  dividendoDiasAviso: "De 1 a 60 días. La señal avisa si la próxima fecha ex está a ese número de días o a menos. Entero.",
  comisionPctAviso: "De 0,1 a 5. La señal avisa si la comisión pasa de ese porcentaje del valor de la orden. Hasta 2 decimales.",
  historiaDistanciaPctAviso: "De 1 a 50. La señal avisa si el precio de la orden queda a menos de esa distancia del máximo o del mínimo. Hasta 2 decimales.",
  puntasDiferenciaPctAviso: "De 0,1 a 20. La señal avisa si la diferencia entre las puntas pasa de ese porcentaje del punto medio. Hasta 2 decimales.",
  puntasBandaPct: "De 1 a 50. Ancho de la banda de la BVC a cada lado del precio de trii que usted escribió. Hasta 2 decimales.",
  puntasBandaToleranciaPct: "De 0 a 1. Cuánto se admite para decir que una punta coincide con un límite de la banda; 0 es solo la igualdad exacta. Hasta 2 decimales.",
} as const;

const MENSAJES: Readonly<Record<string, string>> = {
  FORMATO_INVALIDO: "Escriba un número como en la ficha: 1,5. Si ya lo hizo, vuelva a cargar la página.",
  FALTA: "Falta este dato. Vuelva a cargar la página.",
  VACIO: "Falta este dato.",
  DEMASIADO_LARGO: "Es demasiado largo: hasta 2.000 caracteres.",
  FUERA_DE_RANGO: "Está fuera del rango permitido (mire la ayuda del campo).",
  DEBE_SER_ENTERO: "Escriba un número entero, sin decimales.",
  DECIMALES_DE_MAS: "Escriba hasta 2 decimales.",
  UMBRAL_CAMBIO: "Mientras editaba se guardó otra versión. Vuelva a cargar la página.",
  AUTOR_INEXISTENTE: "Solo el dueño puede guardar cambios.",
};

export const mensajeSenales = (codigo: string): string => MENSAJES[codigo] ?? "No se pudo guardar. Intente de nuevo.";

export const etiquetaDeCampo = (campo: string): string => (ETIQUETAS_SENALES as Readonly<Record<string, string>>)[campo] ?? ETIQUETAS_SENALES.cuerpo;
