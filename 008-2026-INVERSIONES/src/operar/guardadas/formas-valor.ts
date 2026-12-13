/**
 * E2' · la forma de lo que se guarda en `valor` de cada señal del dueño: UNA tabla para ESCRIBIR (`copiarSenalesDueno`, dto-dueno.ts) y para LEER (`validarSenales`, fila.ts). Módulo hoja: sin imports.
 */
const esObjeto = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** E3' T5a · `horaONula` (la hora de las puntas: null o HH:MM) y `cantidadDesde` (la de la comisión: {tipo: "DESDE", cantidad} o {tipo: "NUNCA_BAJA"}) son las hojas que trae el valor con umbral. */
type Hoja = "texto" | "numero" | "booleano" | "horaONula" | "cantidadDesde";
type FormaValor = Readonly<Record<string, Hoja>>;
/** Una forma y, si la señal tiene dos, la clave y el valor que la distinguen. */
type FormaConDiscriminante = readonly [FormaValor, (readonly [string, string | boolean])?];
const T: Hoja = "texto";
const DIVIDENDO_BASE = { fechaEx: T, dias: "numero", fechaPago: T, valorPorAccion: T, total: T, acciones: T, antesDeLaEx: T, moneda: T } as const satisfies FormaValor;
/** H1 · las claves y el tipo de hoja de CADA valor que E2' guarda (src/operar/senales/tipos.ts: Valor*). Una clave de más o de menos, o una hoja de otro tipo, se rechaza. */
export const FORMAS_VALOR: Readonly<Record<string, readonly FormaConDiscriminante[]>> = {
  dividendo: [[{ ...DIVIDENDO_BASE, cobra: T }, ["moneda", "COP"]], [DIVIDENDO_BASE, ["moneda", "USD"]]],
  comision: [[{ total: T, pct: T }]],
  "no-perder": [[{ precio: T, distanciaPct: T }]],
  "ganancia-real": [[{ aplica: "booleano", recibeNeto: T, costoPromedio: T, costoDeLoVendido: T, ganancia: T }, ["aplica", true]], [{ aplica: "booleano", nota: T }, ["aplica", false]]],
  tendencia: [[{ tendencia: T, media50: T, media200: T, diferenciaPct: T, volatilidadMensualPct: T }]],
  puntas: [[{ compra: T, venta: T, diferencia: T, diferenciaPct: T }]],
};
/** E3' T5a · el valor de las señales 1, 2 y 7 CON umbral (AVISO y SIN_AVISO): el dividendo es el mismo; la comisión suma `cantidadDesde`; las puntas suman `medio` y `hora`. */
export const FORMAS_VALOR_CON_UMBRAL: Readonly<Record<string, readonly FormaConDiscriminante[]>> = {
  dividendo: FORMAS_VALOR.dividendo!,
  comision: [[{ total: T, pct: T, cantidadDesde: "cantidadDesde" }]],
  puntas: [[{ compra: T, venta: T, diferencia: T, medio: T, diferenciaPct: T, hora: "horaONula" }]],
};
/** E3' T5a parte 2 · la hora de las puntas (y de la entrada, fila.ts): HH:MM. */
export const HORA = /^\d{2}:\d{2}$/;
/** E3' T5a parte 2 · la cantidad de `cantidadDesde`: entero positivo sin ceros a la izquierda, de 1 a 15 cifras. UNA regla para guardar y para leer; la vista la importa (T6). Las 15 cifras son `CIFRAS_CANTIDAD_DESDE` (senales/comision.ts). */
export const ENTERO_CANTIDAD_DESDE = /^[1-9]\d{0,14}$/;
const cantidadDesdeCumple = (v: unknown): boolean => {
  if (!esObjeto(v) || !Object.hasOwn(v, "tipo")) return false;
  const llaves = Object.keys(v);
  if (v.tipo === "NUNCA_BAJA") return llaves.length === 1;
  return v.tipo === "DESDE" && llaves.length === 2 && typeof v.cantidad === "string" && ENTERO_CANTIDAD_DESDE.test(v.cantidad);
};
const hojaCumple = (hoja: Hoja, v: unknown): boolean => {
  if (hoja === "texto") return typeof v === "string";
  if (hoja === "numero") return typeof v === "number" && Number.isFinite(v);
  if (hoja === "horaONula") return v === null || (typeof v === "string" && HORA.test(v));
  if (hoja === "cantidadDesde") return cantidadDesdeCumple(v);
  return typeof v === "boolean";
};
/** El valor trae exactamente las claves de alguna de las formas de su señal (la de dividendo se distingue por `cobra`; la de ganancia, por `aplica`), con hojas del tipo que toca. `conUmbral`: las formas de AVISO y SIN_AVISO. */
export function valorCumpleForma(clave: string, valor: unknown, conUmbral = false): boolean {
  if (!esObjeto(valor)) return false;
  const llaves = Object.keys(valor);
  const formas = conUmbral ? FORMAS_VALOR_CON_UMBRAL : FORMAS_VALOR;
  return (Object.hasOwn(formas, clave) ? formas[clave]! : []).some(([forma, discriminante]) => {
    const esperadas = Object.keys(forma);
    if (discriminante !== undefined && valor[discriminante[0]] !== discriminante[1]) return false;
    return llaves.length === esperadas.length && esperadas.every((k) => Object.hasOwn(valor, k) && hojaCumple(forma[k]!, valor[k]));
  });
}



/** E3' T5a · el umbral de una línea v6 en lo que se guarda: solo `valor` (decimal en texto, sin signo) y `unidad` (días para el dividendo, % para las demás). Las claves con umbral son las de `FORMAS_VALOR_CON_UMBRAL`. */
const DECIMAL_UMBRAL = /^\d{1,24}(\.\d{1,24})?$/;
/** El umbral del dividendo son días: entero de hasta 9 cifras (la columna es Int). */
const ENTERO_DIAS_UMBRAL = /^\d{1,9}$/;
export const tieneUmbral = (clave: string): boolean => Object.hasOwn(FORMAS_VALOR_CON_UMBRAL, clave);
export function umbralCumple(clave: string, umbral: unknown): boolean {
  if (!esObjeto(umbral) || !tieneUmbral(clave)) return false;
  const llaves = Object.keys(umbral);
  if (llaves.length !== 2 || !Object.hasOwn(umbral, "valor") || !Object.hasOwn(umbral, "unidad")) return false;
  return typeof umbral.valor === "string" && (clave === "dividendo" ? ENTERO_DIAS_UMBRAL : DECIMAL_UMBRAL).test(umbral.valor) && umbral.unidad === (clave === "dividendo" ? "dias" : "%");
}
