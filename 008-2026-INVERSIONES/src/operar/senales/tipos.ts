/**
 * D-039 · el tipo de una señal del simulador. Las señales son funciones puras: sin base, sin red y sin reloj. Muestran
 * cifras y avisos con su umbral; no dicen qué hacer. Los montos viajan en texto decimal exacto (nunca number
 * redondeado). El umbral entra siempre como parámetro (la fila de la tabla de umbrales): no hay constante ni valor por omisión aquí.
 *
 * Forma: `Senal` es la suma de las 8 señales, discriminada por `clave` y, dentro de cada una, por `estado`. Cada estado fija su color,
 * su umbral y su motivo, así que las combinaciones inválidas (AVISO neutro, SIN_DATO con valor, motivo de otra señal, umbral en una
 * señal informativa) no compilan. Las señales con umbral (1, 2, 5 y 7) sin fila de umbrales salen SIN_DATO «SIN_UMBRALES»: sin color,
 * sin valor y sin umbral (GATE #3); con fila, AVISO (rojo) o SIN_AVISO con su umbral.
 */

export const CLAVES_SENAL = ["dividendo", "comision", "no-perder", "ganancia-real", "historia", "tendencia", "puntas", "escenarios"] as const;
export type ClaveSenal = (typeof CLAVES_SENAL)[number];

/** Las señales que tienen umbral en la tabla: 1 (dividendo), 2 (comisión), 5 (historia) y 7 (puntas). */
export type ClaveConUmbral = "dividendo" | "comision" | "historia" | "puntas";
export type ClaveSinUmbral = Exclude<ClaveSenal, ClaveConUmbral>;

/** AVISO y SIN_AVISO: señal con umbral y con su fila. INFORMATIVA: con su valor y sin umbral. SIN_DATO: no se pudo mirar (con su motivo). */
export type EstadoSenal = "AVISO" | "SIN_AVISO" | "INFORMATIVA" | "SIN_DATO";

/** Los consumidores reconocen el estado con estos predicados, nunca con el literal. */
export const esEstadoAviso = (e: EstadoSenal): e is "AVISO" => e === "AVISO";
/** AVISO y SIN_AVISO: las que traen umbral y color por su fila. */
export const esEstadoConUmbral = (e: EstadoSenal): e is "AVISO" | "SIN_AVISO" => e === "AVISO" || e === "SIN_AVISO";

/** La fila de la tabla de umbrales (con su id y su version): la fuente única es `umbrales.ts`; aquí solo se re-exporta. */
export type { UmbralesSenales } from "./umbrales";

/** Los motivos por los que se ignora la punta: la lista cerrada de las señales (paridad con `pantalla/punta.ts` en pruebas y por tipo). */
export const MOTIVOS_PUNTA = ["FALTA_UNA", "NO_VALIDA", "COMPRA_MAYOR_QUE_VENTA", "HORA_NO_VALIDA"] as const;
export type MotivoPuntaSenal = (typeof MOTIVOS_PUNTA)[number];

/** Por qué una señal no tiene dato, por clave: un código, no un texto (la vista pone las palabras). */
// SIN_UMBRALES (E3'): no hay fila de umbrales (señales 1, 2 y 7; la 5 lo trae en E3b). GANA sobre los demás motivos de esas señales (GATE #3).
export const MOTIVOS_SIN_DATO = {
  // PROXIMA_EX_SIN_EFECTIVO: la próxima ex de la especie no trae decretos en efectivo (p. ej. solo fracción de escisión).
  dividendo: ["SIN_DECRETO", "PROXIMA_EX_SIN_EFECTIVO", "SIN_UMBRALES"],
  comision: ["TARIFA", "SIN_UMBRALES"],
  // TARIFA tiene dos sentidos según la señal: en la 3, falta la tarifa del lado de la orden; en la 4, falta la de CUALQUIERA de los dos lados
  // (la ganancia real usa la compra y la venta). TARIFA_INVIABLE: la que hay se come todo el valor. AJUSTE_NO_CIERRA: la búsqueda del precio agotó su tope.
  // COSTO: no hay costo de la posición. CANTIDAD_SOBRE_LO_TENIDO: la orden vende más acciones de las que se tienen.
  "no-perder": ["TARIFA", "TARIFA_INVIABLE", "AJUSTE_NO_CIERRA", "COSTO", "CANTIDAD_SOBRE_LO_TENIDO"],
  "ganancia-real": ["TARIFA", "COSTO", "CANTIDAD_SOBRE_LO_TENIDO"],
  historia: ["HISTORIA_INSUFICIENTE", "EVENTO_EN_VENTANA", "SIN_UMBRALES"],
  tendencia: ["HISTORIA_INSUFICIENTE"],
  // LIMITES_DE_BANDA (E3b, senales-v3): una punta coincide con un límite de la banda del precio de trii escrito por el dueño; solo existe en la lista v3 (`motivosSinDatoDe`, dto-dueno.ts).
  puntas: ["PUNTAS_NO_ESCRITAS", ...MOTIVOS_PUNTA, "SIN_UMBRALES", "LIMITES_DE_BANDA"],
  // E3b (b) · B4 · la 8 (escenarios, D3 y D6): HISTORIA_INSUFICIENTE (no alcanza el plazo de 3 meses) y SIN_CIERRES (0 cierres); OCUPADO (el turno de la decisión está ocupado, no hay corrida) y NO_CALCULADA (el lector o el motor fallaron);
  // TARIFA (no hay referencia —ni precio para no perder ni neto de hoy—: falta la tarifa de venta; o, en una compra, la señal 3 sale SIN_DATO, sin tarifa de un lado o con ella: TARIFA_INVIABLE, AJUSTE_NO_CIERRA; o el equilibrio no se calcula). OCUPADO y NO_CALCULADA existen SOLO en la lista v3 (`motivosSinDatoDe`, dto-dueno.ts), como LIMITES_DE_BANDA.
  escenarios: ["HISTORIA_INSUFICIENTE", "SIN_CIERRES", "OCUPADO", "TARIFA", "NO_CALCULADA"],
} as const satisfies Record<ClaveSenal, readonly string[]>;
export type MotivoSinDatoDe<C extends ClaveSenal> = (typeof MOTIVOS_SIN_DATO)[C][number];

/** La marca existe solo en el tipo: un umbral escrito a mano no la tiene y no compila; solo `umbralDeFila` (construir.ts) lo produce. */
declare const MARCA_UMBRAL: unique symbol;
export type UnidadUmbral = "%" | "dias";
/** La unidad va atada a la clave: el umbral del dividendo es en días; el de las otras tres, en %. */
export type UnidadDe<C extends ClaveConUmbral> = C extends "dividendo" ? "dias" : "%";
export interface UmbralSenal<U extends UnidadUmbral = UnidadUmbral, C extends ClaveConUmbral = ClaveConUmbral> {
  readonly [MARCA_UMBRAL]: true;
  /** La señal a la que pertenece: un umbral de las puntas (también en %) no entra en la comisión. */
  readonly clave: C;
  /** Decimal exacto en texto, sin notación científica. */
  readonly valor: string;
  readonly unidad: U;
}
/** El umbral de la señal C, con la unidad y la clave de esa señal. */
export type UmbralDe<C extends ClaveConUmbral> = UmbralSenal<UnidadDe<C>, C>;

// ---------------------------------------------------------------- valores
/** Lo que pasa si la orden se hace antes de la fecha ex, según el lado: un código; la vista pone las palabras. */
export type AntesDeLaEx = "LO_PIERDE_SI_VENDE_ANTES" | "LO_RECIBE_SI_COMPRA_ANTES";
/** Señal 1 · el próximo dividendo. Los días son de calendario; el monto va en su moneda (USD sin convertir). */
interface ValorDividendoBase {
  /** «AAAA-MM-DD». */
  readonly fechaEx: string;
  readonly dias: number;
  /** «AAAA-MM-DD». En pesos, la más tardía de los decretos en efectivo de esa ex. */
  readonly fechaPago: string;
  readonly valorPorAccion: string;
  /** valor × la cantidad de la orden (en una venta, × min(cantidad, tenencia)), en la moneda del decreto. */
  readonly total: string;
  /** Las acciones sobre las que se cuenta `total` (las efectivas: en venta, min(cantidad, tenencia), nunca negativas): un entero en texto, sin separadores. total = valorPorAccion × acciones. */
  readonly acciones: string;
  readonly antesDeLaEx: AntesDeLaEx;
}
/** En pesos: con la cuenta de cobro de `efectoDelDividendo`. */
export interface ValorDividendoCop extends ValorDividendoBase {
  readonly moneda: "COP";
  readonly cobra: "CUMPLE" | "NO_CUMPLE" | "POR_VERIFICAR";
}
/** En dólares, sin convertir: no hay cuenta de cobro (es solo en pesos), y por eso no hay campo `cobra`. */
export interface ValorDividendoUsd extends ValorDividendoBase {
  readonly moneda: "USD";
}
export type ValorDividendo = ValorDividendoCop | ValorDividendoUsd;

/** Cuántas acciones hacen falta para que la comisión deje de pasar el umbral, o que no baja con ninguna cantidad. */
export type CantidadDesde = { readonly tipo: "DESDE"; readonly cantidad: string } | { readonly tipo: "NUNCA_BAJA" };

/** Señal 2 con umbral. */
export interface ValorComision {
  /** La comisión total en pesos (comisión, IVA y otros cargos), a 4 decimales. */
  readonly total: string;
  /** total / (cantidad × precio) × 100, calculado con 40 cifras significativas. */
  readonly pct: string;
  /** El menor número de acciones con el que el porcentaje no pasa el umbral. Depende del umbral: solo con fila. */
  readonly cantidadDesde: CantidadDesde;
}
/** Señal 2 sin umbral: el % de comisión de la orden con la tarifa real del lado, nada que dependa del umbral. */
export type ValorComisionInformativa = Omit<ValorComision, "cantidadDesde">;

export interface ValorNoPerder {
  /** El menor precio (al tick) que recupera lo gastado con las comisiones. */
  readonly precio: string;
  /** (precio − precio de la orden) / precio de la orden × 100; negativo si queda por debajo. */
  readonly distanciaPct: string;
}
export type ValorGananciaReal =
  | { readonly aplica: true; readonly recibeNeto: string; readonly costoPromedio: string; readonly costoDeLoVendido: string; readonly ganancia: string }
  | { readonly aplica: false; readonly nota: "NO_APLICA_EN_COMPRA" };

/** Señal 5 · dónde queda el precio de la orden frente al rango de 52 semanas y las medias (distancias en %, a la precisión de Decimal: 20 cifras significativas). */
export interface ValorHistoria {
  /** Cierres dentro de la ventana de 365 días. */
  readonly cierresEnVentana: number;
  readonly maximo52: { readonly precio: string; readonly dia: string };
  readonly minimo52: { readonly precio: string; readonly dia: string };
  readonly media50: string;
  readonly media200: string;
  /** (máx − P) / máx × 100. */
  readonly distanciaMaximoPct: string;
  /** (P − mín) / mín × 100. */
  readonly distanciaMinimoPct: string;
  readonly distanciaMedia50Pct: string;
  readonly distanciaMedia200Pct: string;
  /** El extremo del año más cercano al precio de la orden: el de menor distancia con signo (si empatan, el máximo). El aviso se mide contra ese. */
  readonly extremoCercano: "MAXIMO" | "MINIMO";
  /** La distancia con signo a ese extremo, en %: negativa = el precio queda FUERA del rango (sobre el máximo o bajo el mínimo). */
  readonly distanciaCercanaPct: string;
  /** El precio de la orden queda sobre el máximo o bajo el mínimo de la ventana (distancia cercana negativa): la vista dice «sobre el máximo del año» / «bajo el mínimo del año». */
  readonly fueraDelRango: boolean;
}

export interface ValorTendencia {
  readonly tendencia: "SUBE" | "BAJA" | "IGUAL";
  readonly media50: string;
  readonly media200: string;
  /** (media50 − media200) / media200 × 100. */
  readonly diferenciaPct: string;
  /** La volatilidad anual dividida por √12, en %, a 6 decimales. */
  readonly volatilidadMensualPct: string;
}

/**
 * E3b (a) · D3 · el estado de la banda de las puntas (senales-v3): REVISADA (hay precio de trii escrito por el dueño y se miró la banda) o SIN_PRECIO_TRII («sin precio de trii: no se revisó la banda»).
 * No cambia el veredicto de las puntas (AVISO o SIN_AVISO según la diferencia): lo dice la línea. Si una punta coincide con un límite, la señal sale SIN_DATO «LIMITES_DE_BANDA» y no lleva valor.
 */
export const ESTADOS_BANDA = ["REVISADA", "SIN_PRECIO_TRII"] as const;
export type EstadoBanda = (typeof ESTADOS_BANDA)[number];

/** Señal 7 con umbral. */
export interface ValorPuntas {
  readonly compra: string;
  readonly venta: string;
  readonly diferencia: string;
  readonly medio: string;
  /** La diferencia sobre el punto medio, en %, a la precisión de Decimal (20 cifras significativas). */
  readonly diferenciaPct: string;
  readonly hora: string | null;
  /** E3b (a) · senales-v3: si se revisó la banda del precio de trii (las filas senales-v2 guardadas no la traen). */
  readonly banda: EstadoBanda;
}
/** Señal 7 sin umbral: las dos puntas (compra = bid, venta = ask), su diferencia y esa diferencia en % del punto medio (la misma cuenta de la 7 con umbral: `costoDePunta`), sin interpretarlas. */
export type ValorPuntasInformativa = Pick<ValorPuntas, "compra" | "venta" | "diferencia" | "diferenciaPct">;

export const PLAZOS_ESCENARIO = [1, 3, 6, 12] as const;
export type PlazoEscenarioMeses = (typeof PLAZOS_ESCENARIO)[number];
/**
 * Señal 8 por plazo (forma D3, E3b (b) · B4): SOLO la probabilidad de estar sobre la referencia y el peor 5 % (la ganancia neta en el percentil 5), en texto con 2 decimales fijos (nunca notación científica); sin p50 ni p95.
 * OK trae sus dos cifras; INSUFICIENTE (el plazo no alcanza su historia mínima) trae lo que hay (`cierres`) y lo que hace falta (`minimo`), sin cifras.
 */
export type PlazoEscenarioV3 =
  | { readonly meses: PlazoEscenarioMeses; readonly estado: "OK"; readonly probabilidadPct: string; readonly p5: string }
  | { readonly meses: PlazoEscenarioMeses; readonly estado: "INSUFICIENTE"; readonly motivo: "HISTORIA_INSUFICIENTE"; readonly cierres: number; readonly minimo: number };
export interface ValorEscenariosV3 {
  readonly lado: "COMPRA" | "VENTA";
  /** Compra: el precio para no perder (señal 3). Venta: lo que se recibe hoy (neto de la comisión). En pesos, 2 decimales fijos. */
  readonly referencia: string;
  /** Siempre los 4 plazos, en el orden de `PLAZOS_ESCENARIO` (1, 3, 6, 12). */
  readonly plazos: readonly PlazoEscenarioV3[];
}

/** El valor de cada señal cuando tiene umbral y su fila. */
export interface ValorConUmbral {
  readonly dividendo: ValorDividendo;
  readonly comision: ValorComision;
  readonly historia: ValorHistoria;
  readonly puntas: ValorPuntas;
}
/** El valor de cada señal INFORMATIVA (las que no tienen umbral). Las de dividendo, comisión y puntas sin fila ya no salen INFORMATIVAS (GATE #3): sus formas quedan hasta que T4 las retire. */
export interface ValorInformativo {
  readonly dividendo: ValorDividendo;
  readonly comision: ValorComisionInformativa;
  readonly "no-perder": ValorNoPerder;
  readonly "ganancia-real": ValorGananciaReal;
  readonly historia: ValorHistoria;
  readonly tendencia: ValorTendencia;
  readonly puntas: ValorPuntasInformativa;
  readonly escenarios: ValorEscenariosV3;
}

// ---------------------------------------------------------------- estados
interface SenalBase<C extends ClaveSenal> {
  readonly clave: C;
}
/** AVISO: el único ROJO; trae su umbral. */
export interface SenalAviso<C extends ClaveConUmbral> extends SenalBase<C> {
  readonly estado: "AVISO";
  readonly color: "ROJO";
  readonly valor: ValorConUmbral[C];
  readonly umbral: UmbralDe<C>;
  readonly motivoSinDato: null;
}
export interface SenalSinAviso<C extends ClaveConUmbral> extends SenalBase<C> {
  readonly estado: "SIN_AVISO";
  readonly color: "NEUTRO";
  readonly valor: ValorConUmbral[C];
  readonly umbral: UmbralDe<C>;
  readonly motivoSinDato: null;
}
export interface SenalInformativaDe<C extends ClaveSenal> extends SenalBase<C> {
  readonly estado: "INFORMATIVA";
  readonly color: "NEUTRO";
  readonly valor: ValorInformativo[C];
  readonly umbral: null;
  readonly motivoSinDato: null;
}
/** SIN_DATO de una señal con umbral, CON fila: no pudo mirar, pero el umbral sigue a la vista. */
export interface SenalSinDatoConUmbral<C extends ClaveConUmbral> extends SenalBase<C> {
  readonly estado: "SIN_DATO";
  readonly color: "NEUTRO";
  readonly valor: null;
  readonly umbral: UmbralDe<C>;
  readonly motivoSinDato: Exclude<MotivoSinDatoDe<C>, "SIN_UMBRALES">;
}
/** SIN_DATO sin umbral: las señales sin umbral y las que tienen umbral pero no hay fila. */
export interface SenalSinDatoSinUmbral<C extends ClaveSenal> extends SenalBase<C> {
  readonly estado: "SIN_DATO";
  readonly color: "NEUTRO";
  readonly valor: null;
  readonly umbral: null;
  readonly motivoSinDato: MotivoSinDatoDe<C>;
}

/** Lo que puede ser una señal con umbral cuando HAY fila. */
export type SenalConUmbralDe<C extends ClaveConUmbral> = SenalAviso<C> | SenalSinAviso<C> | SenalSinDatoConUmbral<C>;
/** Lo que es una señal con umbral cuando NO hay fila de umbrales (GATE #3): SIN_DATO con el motivo «SIN_UMBRALES», sin color, sin valor y sin umbral. Nunca INFORMATIVA ni otro motivo. */
export interface SenalSinFilaDe<C extends ClaveConUmbral> extends SenalBase<C> {
  readonly estado: "SIN_DATO";
  readonly color: "NEUTRO";
  readonly valor: null;
  readonly umbral: null;
  readonly motivoSinDato: Extract<MotivoSinDatoDe<C>, "SIN_UMBRALES">;
}
/** Lo que puede ser una señal que no tiene umbral: INFORMATIVA o SIN_DATO, nunca color. */
export type SenalSinUmbralDe<C extends ClaveSinUmbral> = SenalInformativaDe<C> | SenalSinDatoSinUmbral<C>;

/** Una señal de la clave C, en cualquiera de sus estados válidos. */
export type SenalDe<C extends ClaveSenal> = C extends ClaveConUmbral ? SenalConUmbralDe<C> | SenalSinFilaDe<C> : C extends ClaveSinUmbral ? SenalSinUmbralDe<C> : never;

/** Las 8 señales, discriminadas por `clave`. */
export type Senal = SenalDe<ClaveSenal>;

export type SenalDividendo = SenalDe<"dividendo">;
export type SenalComision = SenalDe<"comision">;
export type SenalNoPerder = SenalDe<"no-perder">;
export type SenalGananciaReal = SenalDe<"ganancia-real">;
export type SenalHistoria = SenalDe<"historia">;
export type SenalTendencia = SenalDe<"tendencia">;
export type SenalPuntas = SenalDe<"puntas">;
export type SenalEscenarios = SenalDe<"escenarios">;
