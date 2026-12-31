/** Por qué una mención no tiene etiquetas. Lista cerrada: es lo único que se guarda del motivo. */
export const MOTIVOS_ANALISIS = Object.freeze([
  "modelo_no_responde",
  "sin_saldo",
  "muy_larga",
  "falla_con_este_texto",
  "ordenes_escondidas",
  "ilegible",
] as const);
export type MotivoAnalisis = (typeof MOTIVOS_ANALISIS)[number];
