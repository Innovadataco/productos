/**
 * E2' · la forma de lo que se guarda en `valor` de cada señal del dueño: UNA tabla para ESCRIBIR (`copiarSenalesDueno`, dto-dueno.ts) y para LEER (`validarSenales`, fila.ts). Módulo hoja: sin imports en ejecución.
 */
const esObjeto = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * E3' T5a · `horaONula` (la hora de las puntas: null o HH:MM) y `cantidadDesde` (la de la comisión: {tipo: "DESDE", cantidad} o {tipo: "NUNCA_BAJA"}) son las hojas que trae el valor con umbral.
 * E3b (a) · `precioDia` ({precio, dia}: el máximo o el mínimo del año de la señal 5), `extremo` (MAXIMO o MINIMO) y `estadoBanda` (REVISADA o SIN_PRECIO_TRII: el estado de la banda de las puntas) son las de la v3.
 * E3b (b) · B4 · las de la señal 8 (`ValorEscenariosV3`, tipos.ts), también de la v3: `ladoOrden` (COMPRA o VENTA), `pesos2` (pesos en texto con 2 decimales FIJOS, sin notación científica) y `plazosEscenarios` (los 4 plazos, en el orden 1, 3, 6, 12).
 */
type Hoja = "texto" | "numero" | "booleano" | "horaONula" | "cantidadDesde" | "precioDia" | "extremo" | "estadoBanda" | "ladoOrden" | "pesos2" | "plazosEscenarios";
/** La versión de las señales cuya forma se pide (módulo hoja: sin importar las constantes de version.ts). La v1 es la de las filas v5; la v2, la de las v6 (solo lectura); la v3, la vigente. */
export type VersionForma = "senales-v1" | "senales-v2" | "senales-v3";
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
  // E3b (b) · B4 · la 8 (sin umbral: solo INFORMATIVA o SIN_DATO). Es señal solo de la lista v3 (`ORDEN_SENALES_V3`): las listas v1 y v2 no la traen, así que una fila v5 o v6 con ella se rechaza por el orden, no por esta tabla.
  escenarios: [[{ lado: "ladoOrden", referencia: "pesos2", plazos: "plazosEscenarios" }]],
};
const PUNTAS_V2 = { compra: T, venta: T, diferencia: T, medio: T, diferenciaPct: T, hora: "horaONula" } as const satisfies FormaValor;
/** E3' T5a · el valor de las señales 1, 2 y 7 CON umbral (AVISO y SIN_AVISO) de la v2 (solo lectura): el dividendo es el mismo; la comisión suma `cantidadDesde`; las puntas suman `medio` y `hora`. */
export const FORMAS_VALOR_CON_UMBRAL: Readonly<Record<string, readonly FormaConDiscriminante[]>> = {
  dividendo: FORMAS_VALOR.dividendo!,
  comision: [[{ total: T, pct: T, cantidadDesde: "cantidadDesde" }]],
  puntas: [[PUNTAS_V2]],
};
/**
 * E3b (a) · el valor de las señales con umbral de la v3 (la vigente): las de la v2 más la 5 (`historia`, la de `ValorHistoria`, tipos.ts) y las puntas con `banda` (su estado).
 * Si `ValorHistoria` cambia de claves, esta tabla debe seguirlo (la ayuda de pruebas `fila-v7.ficticio.ts` está tipada con `ValorHistoria` y avisa).
 */
export const FORMAS_VALOR_CON_UMBRAL_V3: Readonly<Record<string, readonly FormaConDiscriminante[]>> = {
  dividendo: FORMAS_VALOR.dividendo!,
  comision: FORMAS_VALOR_CON_UMBRAL.comision!,
  historia: [
    [
      {
        cierresEnVentana: "numero", maximo52: "precioDia", minimo52: "precioDia", media50: T, media200: T,
        distanciaMaximoPct: T, distanciaMinimoPct: T, distanciaMedia50Pct: T, distanciaMedia200Pct: T,
        extremoCercano: "extremo", distanciaCercanaPct: T, fueraDelRango: "booleano",
      },
    ],
  ],
  puntas: [[{ ...PUNTAS_V2, banda: "estadoBanda" }]],
};
/** Las formas con umbral de cada versión: la v1 (filas v5) no trae ninguna; una versión que no existe, tampoco. */
const formasConUmbralDe = (version: string): Readonly<Record<string, readonly FormaConDiscriminante[]>> =>
  version === "senales-v3" ? FORMAS_VALOR_CON_UMBRAL_V3 : version === "senales-v2" ? FORMAS_VALOR_CON_UMBRAL : {};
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
/** `precioDia`: exactamente {precio, dia}, los dos de texto. */
const precioDiaCumple = (v: unknown): boolean => esObjeto(v) && Object.keys(v).length === 2 && typeof v.precio === "string" && typeof v.dia === "string";
/** E3b (b) · B4 · pesos con 2 decimales FIJOS: entero sin ceros a la izquierda (hasta 30 cifras), «.», 2 decimales; con signo menos solo si no es cero («-0.00» no existe: el dominio lo escribe «0.00»). Nunca notación científica. */
const PESOS_DOS_DECIMALES = /^-?(0|[1-9]\d{0,29})\.\d{2}$/;
/** La probabilidad en %, de «0.00» a «100.00», con 2 decimales fijos. */
const PORCENTAJE_DOS_DECIMALES = /^(100\.00|(0|[1-9]\d?)\.\d{2})$/;
const pesos2Cumple = (v: unknown): boolean => typeof v === "string" && PESOS_DOS_DECIMALES.test(v) && v !== "-0.00";
const enteroNoNegativo = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
/**
 * Los meses de los plazos de la 8, en su orden (`PLAZOS_ESCENARIO`, tipos.ts). Módulo hoja: no importa el dominio en ejecución, así que la lista va escrita aquí y la ata una prueba REAL que importa las dos y las compara (`formas-valor-hojas.test.ts`).
 * B6a · T6 · exportada para esa prueba.
 */
export const MESES_DE_LOS_PLAZOS: readonly number[] = [1, 3, 6, 12];
/**
 * B6a · T2 · el plazo principal: el de la línea principal de la pantalla (`PLAZO_PRINCIPAL_ESCENARIOS`, minimo-cierres.ts, la fuente única; aquí va escrito por la misma razón que la lista de arriba y lo ata la misma prueba).
 * Sin historia para este plazo la señal entera es SIN_DATO (D2): una INFORMATIVA lo trae siempre con dato.
 */
export const MESES_DEL_PLAZO_PRINCIPAL = 3;
/** Un plazo de la 8: OK con exactamente {meses, estado, probabilidadPct, p5}, o INSUFICIENTE con exactamente {meses, estado, motivo, cierres, minimo} (cierres por debajo del mínimo que se pedía). Sin p50 ni p95 (D3). */
function plazoCumple(p: unknown, meses: number): boolean {
  if (!esObjeto(p) || p.meses !== meses) return false;
  const llaves = Object.keys(p);
  if (p.estado === "OK") {
    return llaves.length === 4 && Object.hasOwn(p, "probabilidadPct") && Object.hasOwn(p, "p5") && typeof p.probabilidadPct === "string" && PORCENTAJE_DOS_DECIMALES.test(p.probabilidadPct) && pesos2Cumple(p.p5);
  }
  return p.estado === "INSUFICIENTE" && llaves.length === 5 && p.motivo === "HISTORIA_INSUFICIENTE" && enteroNoNegativo(p.cierres) && enteroNoNegativo(p.minimo) && p.minimo > 0 && p.cierres < p.minimo;
}
/**
 * Los 4 plazos, cada uno con su forma, y dos invariantes que el dominio cumple por construcción (`senalEscenarios`, escenarios.ts) y que la fila exige también (B6a · T2): el plazo principal (3 meses) es OK (sin historia para él la señal entera es SIN_DATO)
 * y todos los INSUFICIENTE comparten `cierres` (son los de la misma serie). SIN regla de monotonía entre plazos: no se exige que un plazo INSUFICIENTE arrastre a los de más meses.
 */
function plazosEscenariosCumplen(v: unknown): boolean {
  if (!Array.isArray(v) || v.length !== MESES_DE_LOS_PLAZOS.length || !v.every((p, i) => plazoCumple(p, MESES_DE_LOS_PLAZOS[i]!))) return false;
  const plazos = v as readonly Record<string, unknown>[];
  if (plazos[MESES_DE_LOS_PLAZOS.indexOf(MESES_DEL_PLAZO_PRINCIPAL)]!.estado !== "OK") return false;
  return new Set(plazos.filter((p) => p.estado === "INSUFICIENTE").map((p) => p.cierres)).size <= 1;
}
/** Una hoja sin rama es un error de tipos (`default: never`) y, si llegara una en ejecución, no cumple: falla cerrado, nunca pasa como booleano. */
function hojaCumple(hoja: Hoja, v: unknown): boolean {
  switch (hoja) {
    case "ladoOrden": return v === "COMPRA" || v === "VENTA";
    case "pesos2": return pesos2Cumple(v);
    case "plazosEscenarios": return plazosEscenariosCumplen(v);
    case "texto": return typeof v === "string";
    case "precioDia": return precioDiaCumple(v);
    case "extremo": return v === "MAXIMO" || v === "MINIMO";
    case "estadoBanda": return v === "REVISADA" || v === "SIN_PRECIO_TRII";
    case "numero": return typeof v === "number" && Number.isFinite(v);
    case "horaONula": return v === null || (typeof v === "string" && HORA.test(v));
    case "cantidadDesde": return cantidadDesdeCumple(v);
    case "booleano": return typeof v === "boolean";
    default: {
      const hojaSinRama: never = hoja;
      void hojaSinRama;
      return false;
    }
  }
}
/**
 * El valor trae exactamente las claves de alguna de las formas de su señal (la de dividendo se distingue por `cobra`; la de ganancia, por `aplica`), con hojas del tipo que toca.
 * `conUmbral`: las formas de AVISO y SIN_AVISO, que dependen de la versión de las señales (`version`, por omisión «senales-v2»: lo que conocen quienes aún no leen la v3; la fila v7 se valida con «senales-v3»).
 * Las INFORMATIVAS (sin umbral) tienen una sola forma para todas las versiones.
 */
export function valorCumpleForma(clave: string, valor: unknown, conUmbral = false, version: VersionForma = "senales-v2"): boolean {
  if (!esObjeto(valor)) return false;
  const llaves = Object.keys(valor);
  const formas = conUmbral ? formasConUmbralDe(version) : FORMAS_VALOR;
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
/** La señal tiene umbral en esa versión: en la v2, el dividendo, la comisión y las puntas; en la v3, también la 5 (`historia`); en la v1, ninguna. Por omisión, la v2 (como hoy). */
export const tieneUmbral = (clave: string, version: VersionForma = "senales-v2"): boolean => Object.hasOwn(formasConUmbralDe(version), clave);
export function umbralCumple(clave: string, umbral: unknown, version: VersionForma = "senales-v2"): boolean {
  if (!esObjeto(umbral) || !tieneUmbral(clave, version)) return false;
  const llaves = Object.keys(umbral);
  if (llaves.length !== 2 || !Object.hasOwn(umbral, "valor") || !Object.hasOwn(umbral, "unidad")) return false;
  return typeof umbral.valor === "string" && (clave === "dividendo" ? ENTERO_DIAS_UMBRAL : DECIMAL_UMBRAL).test(umbral.valor) && umbral.unidad === (clave === "dividendo" ? "dias" : "%");
}
