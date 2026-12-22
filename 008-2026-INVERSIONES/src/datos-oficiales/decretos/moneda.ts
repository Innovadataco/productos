/**
 * La moneda de un decreto de dividendo (DIV-USD). COP o USD, siempre en dinero. Puro, sin base ni servidor: lo importan el lector del
 * CSV (filas.ts) y las vistas.
 * - Un decreto en USD se guarda y se muestra en dólares. El USD se convierte a COP solo para los movimientos esperados, con la TRM
 *   oficial de la fecha de pago (si aún no hay la del día, la última anterior, marcada provisional); el resto de las cuentas (caja,
 *   totales, proyección) no convierte. Quien suma o compara pesos no lo cuenta (vigentes.ts: DECRETOS_EN_PESOS) y lo muestra aparte
 *   con la nota «en USD, no se convierte».
 * - `MONEDAS_DECRETO` son las etiquetas del enum Moneda de la base (tests/unit/datos-oficiales/decretos/espejo-check.test.ts).
 */
export const MONEDAS_DECRETO = ["COP", "USD"] as const;
export type MonedaDecreto = (typeof MONEDAS_DECRETO)[number];

export const esMonedaDecreto = (valor: unknown): valor is MonedaDecreto => typeof valor === "string" && (MONEDAS_DECRETO as readonly string[]).includes(valor);

/** La nota que acompaña a todo monto en dólares. */
export const NOTA_USD_SIN_CONVERTIR = "en USD, no se convierte";

const DECIMAL = /^(-?)(\d+)(?:\.(\d+))?$/;
const MILES = /\B(?=(\d{3})+(?!\d))/g;
const MENOS = "−";
const SIN_DATO = "—";
/** Al menos los centavos. */
const MIN_DECIMALES = 2;

/**
 * «0.2» → «US$ 0,20»; «1234567.891» → «US$ 1.234.567,891». Exacto: del texto decimal, sin pasar por punto flotante ni redondear (más de
 * dos decimales se muestran todos). Lo que no es un decimal con punto, «—» (nunca «US$ 0»).
 */
export function dolares(valor: string): string {
  const m = DECIMAL.exec(valor);
  if (m === null) return SIN_DATO;
  const entero = m[2]!.replace(/^0+(?=\d)/, "").replace(MILES, ".");
  const fraccion = (m[3] ?? "").replace(/0+$/, "").padEnd(MIN_DECIMALES, "0");
  const esCero = /^0+$/.test(entero.replace(/\./g, "")) && /^0+$/.test(fraccion);
  return `${m[1] === "-" && !esCero ? MENOS : ""}US$ ${entero},${fraccion}`;
}
