/**
 * Los textos de /dividendos: los del mockup aprobado («Nuevo (b) Panel»), sin «Propuesta». Puro: solo texto. Informan lo cobrado, lo decretado y lo
 * que dice Yahoo (fuente NO oficial); los supuestos no son una predicción ni una promesa de pago. Nada dice qué operación hacer: el candado de
 * lenguaje (tests/unit/dividendos/lenguaje.candado.test.ts) recorre este archivo y lo pintado.
 */
export const TITULO = "Panel de dividendos";
export const EYEBROW = "Solo el dueño";
export const PIE =
  "Esta pantalla informa lo cobrado, lo decretado y lo que dice Yahoo, una fuente no oficial. Los supuestos no son una predicción ni una promesa de pago.";

export const NETO_TITULO = "Neto acumulado del portafolio";
export const RENTABILIDAD_TITULO = "Rentabilidad por dividendo del portafolio";
export const SIN_DATO = "—";
export const SIN_PAGOS_NOTA = "Sin pagos de Trii en los últimos 12 meses.";
export const SIN_COSTO_NOTA = "Sin acciones con costo: no hay rentabilidad que medir.";

export const DIALES_TITULO = "Rentabilidad por dividendo";
export const DIAL_CHIP = "Informativo · sin umbral";
export const DIAL_PORTAFOLIO = "Portafolio";
export const DEFINICION =
  "Rentabilidad por dividendo = dividendos netos pagados en los últimos 12 meses ÷ costo de las acciones (por especie). Del portafolio = suma de dividendos netos ÷ suma de costos.";
export const NOTA_DIVIDENDO_SOBRE_PRECIO = "En la hoja de vida de cada acción (Operar), «Dividendo 12 m» usa el precio de mercado, no el costo: son medidas distintas.";

export const VER_DETALLE_PAGADO = "Ver el detalle de lo pagado";
export const VER_DETALLE_YAHOO = "Ver el detalle del historial de Yahoo";
export const VER_DETALLE_PROYECCION = "Ver el detalle de la proyección";
export const PAGADO_TITULO = "Pagado por especie";
export const PAGADO_COLUMNAS = ["Especie", "Pagos", "Último pago", "Neto acumulado", "Rentabilidad por dividendo"] as const;

export const YAHOO_TITULO = "Historial de Yahoo (fuente no oficial)";
export const YAHOO_CHIP_FUENTE = "Fuente no oficial";
export const YAHOO_NOTA = "Yahoo no es fuente oficial; los controles no descartan nada solos: marcan para revisar.";
export const YAHOO_SIN_DATOS = "Todavía no hay dividendos de Yahoo guardados: la captura corre una vez al día, de lunes a viernes, a las 18:00.";
export const YAHOO_FECHA_COLUMNA = "Fecha del evento (Yahoo; suele ser la fecha ex)";
export const YAHOO_COLUMNAS = ["Especie", YAHOO_FECHA_COLUMNA, "Valor por acción", "Control"] as const;
export const TARJETAS_YAHOO_MAXIMAS = 12;

export const PROYECCION_TITULO = "Proyección de pagos";
export const PROYECCION_PERIODO_ETIQUETA = "Periodo de la proyección";
export const PROYECCION_BASE = "Base: decretos vigentes (no anulados) con su fecha de pago, por la tenencia de hoy.";
export const PROYECCION_SUPUESTO = "Supuesto, no decretado: se repite el último decreto de cada especie en la misma época del año.";
export const PROYECCION_ADVERTENCIA = "Los supuestos no son una predicción ni una promesa de pago.";
export const PROYECCION_TOTAL = "Total proyectado, bruto";
export const PROYECCION_COLUMNAS = ["Mes", "Especie", "Bruto", "Origen"] as const;
export const PROYECCION_VACIA = "No hay pagos decretados ni supuestos en este período.";
export const LEYENDA_LLENO = "Decretado (lleno)";
export const LEYENDA_RAYADO = "Supuesto (rayado)";

const plural = (n: number, uno: string, varios: string): string => (n === 1 ? uno : varios);

export const notaNeto = (pagos: number, especies: number): string =>
  pagos === 0 ? SIN_PAGOS_NOTA : `${pagos} ${plural(pagos, "pago", "pagos")} de ${especies} ${plural(especies, "especie", "especies")}, ya recibidos en los últimos 12 meses.`;

export const notaRentabilidad = (neto: string, costo: string, sinPosicion: number): string =>
  `${neto} ÷ ${costo} de costo.${sinPosicion > 0 ? ` ${sinPosicion} ${plural(sinPosicion, "especie con pagos y sin acciones hoy no entra", "especies con pagos y sin acciones hoy no entran")}.` : ""}`;

export const ariaDial = (titulo: string, valor: string, escala: string): string =>
  `Rentabilidad por dividendo ${titulo === DIAL_PORTAFOLIO ? "del portafolio" : `de ${titulo}`}: ${valor} por ciento, escala de 0 a ${escala} por ciento; informativo, sin umbral`;

export const notaDiales = (escala: string, promedio: string, costos: string, sinCosto: readonly string[], escalaSube: boolean): string =>
  `Escala neutra de 0 a ${escala} %: aquí no hay rojo, no es un riesgo.${escalaSube ? " La escala sube para que quepa el mayor valor." : ""} ` +
  `La marca del dial del portafolio es el promedio de las especies (${promedio} %). Costo: ${costos}.` +
  (sinCosto.length > 0 ? ` Sin costo todavía, por salidas sin asignar a un lote: ${sinCosto.join(", ")}.` : "");

export const FECHA_EVENTO = "Fecha del evento:";
export const notaDecreto = (valores: readonly string[]): string => (valores.length === 1 ? `El decreto dice ${valores[0]}.` : `Los decretos dicen ${valores.join(" y ")}.`);
export const notaRecortadas = (mostradas: number, total: number): string => `Se muestran las ${mostradas} tarjetas más recientes; el detalle trae los ${total} eventos.`;

export const CHIP = {
  CUADRA_DECRETO: "✓ Cuadra con el decreto",
  CUADRA_COBRADO: "✓ Cuadra con lo cobrado",
  DUPLICADO: "! Posible duplicado · por verificar",
  ATIPICO: "! Valor atípico frente a los decretos y a sus otros eventos · por verificar",
  DECRETO_DISTINTO: "! Valor atípico frente al decreto · por verificar",
} as const;
export const chipDiferencia = (diferencia: string, negativa: boolean): string => `! Diferencia con lo cobrado: ${diferencia}${negativa ? " (¿retención?)" : ""} · por verificar`;
export const chipSinCobro = (dias: number): string => `! Sin pago de Trii en los ${dias} días siguientes · por verificar`;
export const chipCambio = (anterior: string, actual: string): string => `! Yahoo cambió el valor: ${anterior} → ${actual} · por verificar`;

export const notaCorte = (corte: string, periodo: string, hasta: string): string => `Fecha de corte: ${corte}. Los periodos se cuentan desde ese día (${periodo}: hasta el ${hasta}).`;
export const ariaProyeccion = (periodo: string, total: string, deLoDecretado: string, deLoSupuesto: string, partes: readonly string[]): string =>
  partes.length === 0
    ? `Proyección a ${periodo}: sin pagos decretados ni supuestos en el período.`
    : `Proyección a ${periodo}, total ${total}: decretado ${deLoDecretado} y supuesto ${deLoSupuesto}; ${partes.join("; ")}`;
export const notaSinDecretoAnterior = (especies: readonly string[]): string => `Sin decreto anterior (no tienen supuesto): ${especies.join(", ")}.`;
export const tituloProyeccion = (periodo: string): string => `Proyección a ${periodo}`;

export const USD_TITULO = "Decretos en USD";
export const USD_COLUMNAS = ["Especie", "Cuota", "Valor por acción (US$)", "Fecha ex", "Fecha de pago"] as const;
export const USD_NOTA =
  "Decretos vigentes en dólares (en USD, no se convierte): el valor se muestra tal como lo publicó la fuente oficial. No entran a lo pagado, a los controles de Yahoo ni a la proyección, que son en pesos.";

/** El título del bloque de esperados para lectores de pantalla (h2 sr): distinto del h3 de la sección, que es TITULO_SECCION de src/esperados/textos.ts. */
export const TITULO_BLOQUE_ESPERADOS = "Movimientos esperados";
