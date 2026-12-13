/**
 * Los textos de /edicion/decretos, en un solo lugar y con su candado de lenguaje (tests/unit/edicion/decretos/). Son los del
 * mockup aprobado (pestaña «Nuevo (a) Decretos»). Registran lo que el dueño decide y de dónde sale (la referencia oficial);
 * nunca juzgan un dividendo ni recomiendan comprar ni vender. Sin imports: los usa también el formulario de cliente.
 */
export const TEXTOS_DECRETOS = {
  TITULO: "Decretos de dividendos",
  VOLVER: "Volver a la configuración",
  EYEBROW: "/edicion/decretos · solo el dueño",
  REGISTRAR: "Registrar un decreto de dividendo",
  FORMULARIO: "Formulario de decreto",
  ESPECIE: "Especie",
  ELIJA_ESPECIE: "Elija la especie",
  TIPO: "Tipo",
  ORDINARIO: "Ordinario",
  EXTRAORDINARIO: "Extraordinario",
  FECHA_ANUNCIO: "Fecha de anuncio",
  MONEDA: "Moneda",
  NOTA_USD: "En dólares: el valor se guarda y se muestra en USD, sin convertir a pesos (en USD, no se convierte). Hasta 6 decimales, como 0,20.",
  REFERENCIA: "Referencia oficial",
  REFERENCIA_EJEMPLO: "https://… o sfc:radicado",
  NOTA: "Nota",
  CUOTAS: "Cuotas",
  CUOTAS_REGION: "Cuotas del decreto",
  COL_CUOTA: "Cuota",
  COL_VALOR: "Valor por acción",
  COL_FECHA_EX: "Fecha ex",
  COL_FECHA_PAGO: "Fecha de pago",
  COL_ACCION: "Acción",
  QUITAR: "Quitar",
  QUITAR_UNICA: "Un decreto lleva al menos una cuota.",
  QUITAR_GUARDADA: "Una cuota guardada no se quita: se anula desde el historial.",
  AGREGAR: "Agregar cuota",
  GUARDAR: "Guardar como versión nueva",
  GUARDANDO: "Guardando…",
  HASTA: "Hasta 12 cuotas por decreto.",
  NADA_SE_SOBRESCRIBE: "Nada se sobrescribe: guardar crea la versión siguiente y retira la anterior.",
  GUARDADA: "Guardada",
  SIN_CAMBIOS: "Sin cambios: lo escrito ya estaba registrado.",
  HISTORIAL: "Historial de versiones",
  HISTORIAL_REGION: "Historial de versiones",
  SIN_HISTORIAL: "Todavía no hay decretos registrados.",
  COL_VERSION: "Versión",
  COL_ESTADO: "Estado",
  COL_VALOR_VERSION: "Valor",
  COL_REGISTRADA: "Registrada",
  COL_POR: "Por",
  COL_NOTA: "Nota",
  VIGENTE: "Vigente",
  ANULADA: "Anulada",
  EDITAR: "Editar",
  SIN_DATO: "—",
  POR_DUENO: "Dueño",
  POR_FAMILIA: "Familia",
  NOTA_ANULACION: "Nota de anulación (obligatoria)",
  NOTA_ANULACION_EJEMPLO: "Explique por qué anula este decreto",
  CUOTA_A_ANULAR: "Cuota vigente a anular",
  ELIJA_CUOTA: "Elija la cuota",
  ANULAR: "Anular",
  ANULANDO: "Anulando…",
  SIN_ANULABLES: "No hay cuotas vigentes que anular.",
} as const;

/** «Quitar cuota 2»: el nombre accesible de cada botón «Quitar». */
export const quitarCuota = (n: number): string => `Quitar cuota ${n}`;

/** «Reemplazada el 20-ene-2027». */
export const reemplazadaEl = (dia: string): string => `Reemplazada el ${dia}`;

/** El nombre de cada campo en el HTML: el servidor señala `cuota2.fechaEx`; el formulario, el control con ese id. */
export const idDeCampo = (campo: string): string | undefined => {
  const simple: Readonly<Record<string, string>> = {
    especie: "decreto-especie", tipo: "decreto-tipo", fechaAnuncio: "decreto-fecha-anuncio", moneda: "decreto-moneda", referencia: "decreto-referencia", nota: "decreto-nota",
  };
  if (simple[campo]) return simple[campo];
  const cuota = /^cuota(\d+)\.(valorPorAccion|fechaEx|fechaPago)$/.exec(campo);
  if (!cuota) return undefined;
  const sufijo = { valorPorAccion: "valor", fechaEx: "ex", fechaPago: "pago" }[cuota[2] as "valorPorAccion" | "fechaEx" | "fechaPago"];
  return `decreto-cuota-${cuota[1]}-${sufijo}`;
};
