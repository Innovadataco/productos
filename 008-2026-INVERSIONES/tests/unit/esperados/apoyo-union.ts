// Apoyo de las pruebas de src/esperados/union.ts (INV-SPEC-18 · F4, fase ROJO). No es una prueba (no termina en .test.ts). SOLO datos ficticios.
// Contiene: los tipos del contrato (copiados aquí para que tsc no dependa de un módulo que aún no existe), la carga del módulo con un fallo claro,
// las fábricas de pares (esperado, decreto) coherentes, la tabla de CASOS por motivo (la usan union.test.ts y mutantes-union.test.ts) y un MODELO
// DE REFERENCIA con interruptores por regla: sirve para comprobar que cada caso de la tabla MATA la mutación «quitar esa regla».
// ALTO-1 (revisión de seguridad): la unión ganó tres reglas de montos (PESOS, TRM y RETENCION) y un cuarto parámetro, la TRM oficial; los casos de esas reglas están al final de la tabla.
import { existsSync } from "node:fs";
import { join } from "node:path";
import type { Prisma } from "@prisma/client";
import type { DecretosParaEsperados } from "@/esperados/leer";
import { deCantidad, multiplicar, restar } from "@/esperados/montos";
import { claveDeEsperado, type EsperadoGuardado } from "@/esperados/planificar";
import type { DecretoDeEsperado, RetencionEstimada, TrmLeida } from "@/esperados/tipos";
import { SRC } from "./apoyo-imports";
import { D, F, FICT_A, FICT_B, aprendida, decreto, dia, esperado, trmAnterior, trmDelDia } from "./apoyo";
import { diaDe, fallaDeMontos, montosDeReferencia, montosPorOmision, trmOficialDe, type MutacionDeMontos, type TrmOficial } from "./apoyo-montos-referencia";

export { trmOficialDe, type TrmOficial };

type Decimal = Prisma.Decimal;

// ───────────── El contrato (F4) ─────────────

export const MOTIVOS_ESPERADOS = [
  "DECRETO_NO_VIGENTE", "DECRETO_ANULADO", "CLAVE_DISTINTA", "ESPECIE_DISTINTA", "TIPO_DISTINTO", "CUOTA_DISTINTA", "ANUNCIO_DISTINTO",
  "VERSION_DISTINTA", "MONEDA_DISTINTA", "VALOR_DISTINTO", "FECHAS_DISTINTAS", "MONTO_INCOHERENTE", "PESOS_INCOHERENTE", "TRM_INCOHERENTE", "RETENCION_INCOHERENTE",
] as const;
export type MotivoDescarte = (typeof MOTIVOS_ESPERADOS)[number];

export interface EsperadoUnido {
  readonly esperado: EsperadoGuardado;
  readonly decreto: DecretoDeEsperado;
  readonly vencido: boolean;
}
export interface ResultadoUnion {
  readonly unidos: readonly EsperadoUnido[];
  /** Solo códigos: sin ids ni valores. */
  readonly descartados: readonly MotivoDescarte[];
  /** Cuántos esperados con estado REVISAR hay entre los evaluados (no se pintan como fila). */
  readonly porRevisar: number;
}
export interface ModuloUnion {
  readonly MOTIVOS_DESCARTE: readonly string[];
  /** `trmOficial` (cuarto parámetro, opcional): las vigencias oficiales de la TRM por su `desde` (AAAA-MM-DD). Sin él se cierra: toda TRM guardada es TRM_INCOHERENTE. */
  unirConDecreto(esperados: readonly EsperadoGuardado[], decretos: DecretosParaEsperados, hoy: Date, trmOficial?: TrmOficial): ResultadoUnion;
}

export const RUTA_UNION = join(SRC, "esperados", "union.ts");
const ESPECIFICADOR = "@/esperados/union";

/** Carga src/esperados/union.ts. Si no existe, el fallo lo dice con todas sus letras (F4 rojo). El especificador va en una variable: tsc no lo resuelve y no falla. */
export async function cargarUnion(): Promise<ModuloUnion> {
  if (!existsSync(RUTA_UNION)) throw new Error("F4 rojo: src/esperados/union.ts aún no existe (el verde de la unión es de otra fase).");
  return (await import(/* @vite-ignore */ ESPECIFICADOR)) as ModuloUnion;
}

// ───────────── Fábricas ─────────────

export const HOY = F.hoy;
export const CANTIDAD = 100n;
export const VALOR = "17.5";
/** 17,5 × 100 */
export const BRUTO = "1750";

export const decretoBase = (c: Partial<DecretoDeEsperado> = {}): DecretoDeEsperado => decreto({ valorPorAccion: D(VALOR), ...c });

/**
 * El esperado de un decreto, COHERENTE consigo mismo: la clave es el hash de su propia clave natural, el bruto es valor × cantidad de SU valor y SU
 * cantidad (salvo que `c` los fije) y los montos en pesos son los del cálculo sin TRM ni retención (COP: brutoCop = neto = bruto a centavos; USD: sin TRM, pesos nulos y
 * provisional). Con `c` se muta un campo; la clave, el bruto y los montos por omisión se recalculan, así una mutación no arrastra otra regla; lo que `c` diga de los
 * montos (brutoCop, retencionCop, netoCop, trmValor, trmDesde, provisional, retencionOrigen, retencionTasa) manda sobre el recálculo.
 */
export function esperadoDe(d: DecretoDeEsperado, c: Partial<EsperadoGuardado> = {}): EsperadoGuardado {
  const parcial = {
    ...esperado({
      instrumentoId: d.instrumentoId, tipoDividendo: d.tipo, fechaAnuncio: d.fechaAnuncio, cuota: d.cuota, decretoId: d.id, decretoVersion: d.version,
      monedaDecreto: d.moneda, valorPorAccion: d.valorPorAccion, fechaDerecho: d.fechaEx, fechaPago: d.fechaPago, cantidad: CANTIDAD,
    }),
    ...c,
  };
  const bruto = Object.hasOwn(c, "bruto") ? (c.bruto ?? null) : multiplicar(parcial.valorPorAccion, deCantidad(parcial.cantidad));
  const montos = montosPorOmision(bruto, parcial.monedaDecreto);
  return { ...parcial, bruto, ...montos, ...c, clave: c.clave ?? claveDeEsperado(parcial), version: 1 };
}

export const decretos = (vigentes: readonly DecretoDeEsperado[] = [], anulados: readonly DecretoDeEsperado[] = []): DecretosParaEsperados => ({ vigentes, anulados });

export interface EntradaUnion {
  readonly esperados: readonly EsperadoGuardado[];
  readonly decretos: DecretosParaEsperados;
  readonly hoy: Date;
  /** Las vigencias oficiales de la TRM; sin ellas, el cuarto parámetro no se pasa. */
  readonly trmOficial?: TrmOficial;
}

/** La unión del módulo (real o copia) con la entrada completa, TRM oficial incluida. */
export const unirEntrada = (m: ModuloUnion, e: EntradaUnion): ResultadoUnion => m.unirConDecreto(e.esperados, e.decretos, e.hoy, e.trmOficial);

/** El par coherente: un esperado y su decreto vigente. */
export function entradaCoherente(): EntradaUnion {
  const d = decretoBase();
  return { esperados: [esperadoDe(d)], decretos: decretos([d]), hoy: HOY };
}

/** El esperado coherente de `d`, con la mutación `c`, contra el decreto `dEnLista` (que es el que está en las listas; por omisión, `d`). */
function conDecreto(d: DecretoDeEsperado, c: Partial<EsperadoGuardado>, dEnLista: DecretoDeEsperado = d): EntradaUnion {
  return { esperados: [esperadoDe(d, c)], decretos: decretos([dEnLista]), hoy: HOY };
}

// ───────────── Los montos de la unión (ALTO-1): fixtures ─────────────

/** La TRM del día de pago (viernes 17-mar-2028): su vigencia arranca ese día y cubre el fin de semana. 1750 × 4000,123457 = 7 000 216,04975 → 7 000 216,05. */
export const TRM_DEL_PAGO = "4000.123457";
export const BRUTO_COP_CON_TRM_DEL_PAGO = "7000216.05";
/** Una TRM anterior al pago que ya terminó (hasta < pago): la de un esperado provisional. 1750 × 3999,5 = 6 999 125,00. */
export const TRM_VIEJA = "3999.5";
export const TRM_FALSA = "4321.5";
export const OFICIAL_DEL_PAGO: TrmOficial = trmOficialDe(["2028-03-17", "2028-03-20", TRM_DEL_PAGO]);
export const OFICIAL_VIEJA: TrmOficial = trmOficialDe(["2028-03-15", "2028-03-16", TRM_VIEJA]);
/** Varias vigencias: la oficial del día de pago, la vieja y una lejana; solo la que lleva el `desde` del esperado cuenta. */
export const OFICIAL_VARIAS: TrmOficial = trmOficialDe(["2028-03-01", "2028-03-02", "3900.5"], ["2028-03-15", "2028-03-16", TRM_VIEJA], ["2028-03-17", "2028-03-20", TRM_DEL_PAGO]);

export const SIN_RETENCION_ESTIMADA: RetencionEstimada = { origen: "SIN_DATO", tasa: null, base: null };
/** 8 %: 1750 × 0,08 = 140,00 (COP). */
export const RETENCION_8 = aprendida("0.08");

export const decretoUsd = (c: Partial<DecretoDeEsperado> = {}): DecretoDeEsperado => decretoBase({ moneda: "USD", ...c });
export const trmDelPago = (): TrmLeida => trmDelDia(TRM_DEL_PAGO, dia("2028-03-17"));
export const trmVieja = (): TrmLeida => trmAnterior(TRM_VIEJA, dia("2028-03-15"));

/** El esperado de `d` con los montos que el cálculo daría con esa TRM y esa retención (lógica de REFERENCIA); `c` lo muta. */
export function esperadoConMontos(d: DecretoDeEsperado, trm: TrmLeida | null, retencion: RetencionEstimada, c: Partial<EsperadoGuardado> = {}): EsperadoGuardado {
  const bruto = esperadoDe(d).bruto;
  if (bruto === null) throw new Error("el esperado de referencia tiene bruto");
  return esperadoDe(d, { ...montosDeReferencia(bruto, d.moneda, trm, retencion), retencionOrigen: retencion.origen, retencionTasa: retencion.tasa, ...c });
}

/** La entrada de un esperado contra su decreto vigente; `trmOficial` solo viaja si se da. */
export const entradaDe = (d: DecretoDeEsperado, e: EsperadoGuardado, trmOficial?: TrmOficial): EntradaUnion => ({
  esperados: [e], decretos: decretos([d]), hoy: HOY, ...(trmOficial === undefined ? {} : { trmOficial }),
});

// ───────────── Los casos por motivo (mutación mínima de cada regla) ─────────────

export interface CasoDeMotivo {
  readonly nombre: string;
  readonly motivo: MotivoDescarte;
  readonly armar: () => EntradaUnion;
}

const OTRO_ANUNCIO = dia("2028-02-21");
const OTRA_EX = dia("2028-03-11");
const OTRO_PAGO = dia("2028-03-18");
const VALOR_MUTADO = "17.6";
const CLAVE_AJENA = "f".repeat(64);

/** Una mutación de un campo de la clave natural / del contenido: del lado del DECRETO (el esperado queda coherente) y del lado del ESPERADO (coherente consigo mismo). */
function porLados(motivo: MotivoDescarte, campo: string, deDecreto: Partial<DecretoDeEsperado>, deEsperado: Partial<EsperadoGuardado>): readonly CasoDeMotivo[] {
  return [
    { nombre: `${campo}: cambia el decreto`, motivo, armar: () => conDecreto(decretoBase(), {}, decretoBase(deDecreto)) },
    { nombre: `${campo}: cambia el esperado (coherente consigo mismo)`, motivo, armar: () => conDecreto(decretoBase(), deEsperado) },
  ];
}

export const CASOS_DE_MOTIVO: readonly CasoDeMotivo[] = [
  // (2) el decreto
  { nombre: "decreto inexistente", motivo: "DECRETO_NO_VIGENTE", armar: () => ({ esperados: [esperadoDe(decretoBase({ id: "fict-decreto-inexistente" }))], decretos: decretos([decretoBase()]), hoy: HOY }) },
  { nombre: "sin decretos en ninguna lista", motivo: "DECRETO_NO_VIGENTE", armar: () => ({ esperados: [esperadoDe(decretoBase())], decretos: decretos(), hoy: HOY }) },
  { nombre: "decreto retirado (reemplazado, ya no está en las listas)", motivo: "DECRETO_NO_VIGENTE", armar: () => ({ esperados: [esperadoDe(decretoBase({ version: 1 }))], decretos: decretos([decretoBase({ id: "fict-decreto-2", version: 2 })]), hoy: HOY }) },
  { nombre: "el decreto está en vigentes pero con reemplazadoEn (ya no es vigente)", motivo: "DECRETO_NO_VIGENTE", armar: () => conDecreto(decretoBase(), {}, decretoBase({ reemplazadoEn: dia("2028-03-01") })) },
  { nombre: "anulado que ya fue reemplazado: no es un anulado vigente", motivo: "DECRETO_NO_VIGENTE", armar: () => ({ esperados: [esperadoDe(decretoBase())], decretos: decretos([], [decretoBase({ anulada: true, reemplazadoEn: dia("2028-03-01") })]), hoy: HOY }) },
  { nombre: "decreto anulado vigente", motivo: "DECRETO_ANULADO", armar: () => ({ esperados: [esperadoDe(decretoBase())], decretos: decretos([], [decretoBase({ anulada: true })]), hoy: HOY }) },
  { nombre: "decreto anulado vigente, en dólares", motivo: "DECRETO_ANULADO", armar: () => ({ esperados: [esperadoDe(decretoBase({ moneda: "USD" }))], decretos: decretos([], [decretoBase({ moneda: "USD", anulada: true })]), hoy: HOY }) },
  // (3) la clave
  { nombre: "clave que no es el hash de la clave natural", motivo: "CLAVE_DISTINTA", armar: () => conDecreto(decretoBase(), { clave: CLAVE_AJENA }) },
  { nombre: "clave del hash de OTRA clave natural (otra cuota)", motivo: "CLAVE_DISTINTA", armar: () => conDecreto(decretoBase(), { clave: claveDeEsperado({ instrumentoId: FICT_A, tipoDividendo: "ORDINARIO", fechaAnuncio: F.anuncio, cuota: 2 }) }) },
  { nombre: "clave vacía", motivo: "CLAVE_DISTINTA", armar: () => conDecreto(decretoBase(), { clave: "" }) },
  // (4) el contenido: un decreto AJENO con un esperado coherente consigo mismo
  {
    nombre: "decretoId de un decreto AJENO de otra especie (esperado coherente consigo mismo)", motivo: "ESPECIE_DISTINTA",
    armar: () => ({ esperados: [esperadoDe(decretoBase(), { decretoId: "fict-decreto-ajeno-b" })], decretos: decretos([decretoBase(), decretoBase({ id: "fict-decreto-ajeno-b", instrumentoId: FICT_B })]), hoy: HOY }),
  },
  {
    nombre: "decretoId de un decreto AJENO de la misma especie y otra cuota (esperado coherente consigo mismo)", motivo: "CUOTA_DISTINTA",
    armar: () => ({ esperados: [esperadoDe(decretoBase(), { decretoId: "fict-decreto-ajeno-c2" })], decretos: decretos([decretoBase(), decretoBase({ id: "fict-decreto-ajeno-c2", cuota: 2 })]), hoy: HOY }),
  },
  ...porLados("ESPECIE_DISTINTA", "especie", { instrumentoId: FICT_B }, { instrumentoId: FICT_B }),
  ...porLados("TIPO_DISTINTO", "tipo", { tipo: "EXTRAORDINARIO" }, { tipoDividendo: "EXTRAORDINARIO" }),
  ...porLados("CUOTA_DISTINTA", "cuota", { cuota: 2 }, { cuota: 2 }),
  ...porLados("ANUNCIO_DISTINTO", "anuncio", { fechaAnuncio: OTRO_ANUNCIO }, { fechaAnuncio: OTRO_ANUNCIO }),
  ...porLados("VERSION_DISTINTA", "versión", { version: 2 }, { decretoVersion: 2 }),
  ...porLados("MONEDA_DISTINTA", "moneda", { moneda: "USD" }, { monedaDecreto: "USD" }),
  ...porLados("VALOR_DISTINTO", "valor", { valorPorAccion: D(VALOR_MUTADO) }, { valorPorAccion: D(VALOR_MUTADO) }),
  // (5) fechas y monto
  ...porLados("FECHAS_DISTINTAS", "fecha ex", { fechaEx: OTRA_EX }, { fechaDerecho: OTRA_EX }),
  ...porLados("FECHAS_DISTINTAS", "fecha de pago", { fechaPago: OTRO_PAGO }, { fechaPago: OTRO_PAGO }),
  { nombre: "bruto distinto de valor × cantidad", motivo: "MONTO_INCOHERENTE", armar: () => conDecreto(decretoBase(), { bruto: D("1751") }) },
  { nombre: "cantidad cambiada con el bruto viejo (bruto ≠ valor × cantidad)", motivo: "MONTO_INCOHERENTE", armar: () => conDecreto(decretoBase(), { cantidad: 101n, bruto: D(BRUTO) }) },
  { nombre: "bruto nulo en un ESPERADO", motivo: "MONTO_INCOHERENTE", armar: () => conDecreto(decretoBase(), { bruto: null }) },
  ...bordeDeSeisDecimales(),
  ...casosDeMontos(),
];

// ───────────── Los casos de las tres reglas de montos (ALTO-1) ─────────────

function casosDeMontos(): readonly CasoDeMotivo[] {
  const cop = decretoBase();
  const usd = decretoUsd();
  const caso = (motivo: CasoDeMotivo["motivo"], nombre: string, d: DecretoDeEsperado, trm: TrmLeida | null, ret: RetencionEstimada, c: Partial<EsperadoGuardado>, oficial?: TrmOficial): CasoDeMotivo =>
    ({ nombre, motivo, armar: () => entradaDe(d, esperadoConMontos(d, trm, ret, c), oficial) });
  const pesos = (nombre: string, c: Partial<EsperadoGuardado>, d = cop, trm: TrmLeida | null = null, ret: RetencionEstimada = SIN_RETENCION_ESTIMADA, oficial?: TrmOficial): CasoDeMotivo =>
    caso("PESOS_INCOHERENTE", nombre, d, trm, ret, c, oficial);
  const conTrm = (nombre: string, c: Partial<EsperadoGuardado>, ret: RetencionEstimada = SIN_RETENCION_ESTIMADA): CasoDeMotivo => pesos(nombre, c, usd, trmDelPago(), ret, OFICIAL_DEL_PAGO);
  const trmMala = (nombre: string, trm: TrmLeida | null, oficial: TrmOficial | undefined, c: Partial<EsperadoGuardado> = {}, d = usd, ret: RetencionEstimada = SIN_RETENCION_ESTIMADA): CasoDeMotivo =>
    caso("TRM_INCOHERENTE", nombre, d, trm, ret, c, oficial);
  const retencionMala = (nombre: string, c: Partial<EsperadoGuardado>, ret: RetencionEstimada = SIN_RETENCION_ESTIMADA, d = cop, trm: TrmLeida | null = null, oficial?: TrmOficial): CasoDeMotivo =>
    caso("RETENCION_INCOHERENTE", nombre, d, trm, ret, c, oficial);
  const d10 = decretoBase({ valorPorAccion: D("10") });
  return [
    // PESOS · COP
    pesos("COP: brutoCop 0,01 de más", { brutoCop: D("1750.01"), netoCop: D("1750.01") }),
    pesos("COP: brutoCop 0,01 de menos", { brutoCop: D("1749.99"), netoCop: D("1749.99") }),
    pesos("COP: brutoCop con milésimas (1750,001)", { brutoCop: D("1750.001"), netoCop: D("1750.001") }),
    pesos("COP: brutoCop nulo", { brutoCop: null, netoCop: null }),
    pesos("COP: el escenario del hallazgo (900 000 000,00, retención 0, SIN_DATO)", { brutoCop: D("900000000.00"), retencionCop: D("0"), netoCop: D("900000000.00") }),
    pesos("COP: netoCop 0,01 de más sin retención", { netoCop: D("1750.01") }),
    pesos("COP: netoCop 0,01 de menos sin retención", { netoCop: D("1749.99") }),
    pesos("COP: netoCop nulo con brutoCop", { netoCop: null }),
    pesos("COP con retención aprendida: el neto no descuenta la retención", { netoCop: D("1750.00") }, cop, null, RETENCION_8),
    pesos("COP con retención aprendida: neto 0,01 menos que bruto − retención (la base lo prohíbe; aquí se prueba)", { netoCop: D("1609.99") }, cop, null, RETENCION_8),
    pesos("COP: mitad de centavo 12,345 se redondea hacia arriba (12,35), no hacia abajo", { brutoCop: D("12.34"), netoCop: D("12.34") }, decretoBase({ valorPorAccion: D("0.12345") })),
    pesos("COP: brutoCop NaN no lanza", { brutoCop: D("NaN"), netoCop: D("NaN") }),
    // PESOS · USD con TRM
    conTrm("USD con TRM: brutoCop 0,01 de más", { brutoCop: D("7000216.06"), netoCop: D("7000216.06") }),
    conTrm("USD con TRM: brutoCop 0,01 de menos", { brutoCop: D("7000216.04"), netoCop: D("7000216.04") }),
    conTrm("USD con TRM: brutoCop sin convertir (los dólares)", { brutoCop: D("1750.00"), netoCop: D("1750.00") }),
    conTrm("USD con TRM: brutoCop y netoCop nulos", { brutoCop: null, netoCop: null }),
    conTrm("USD con TRM: netoCop 0,01 de más", { netoCop: D("7000216.06") }),
    conTrm("USD con TRM y retención aprendida: el neto no descuenta la retención", { netoCop: D("7000216.05") }, RETENCION_8),
    // PESOS · USD sin TRM
    pesos("USD sin TRM: brutoCop y netoCop no nulos", { brutoCop: D("1750.00"), netoCop: D("1750.00") }, usd),
    pesos("USD sin TRM: solo brutoCop no nulo", { brutoCop: D("1750.00") }, usd),
    pesos("USD sin TRM: solo netoCop no nulo", { netoCop: D("1750.00") }, usd),
    // PESOS · orden
    pesos("orden: pesos gana a TRM y a retención", { trmValor: D(TRM_FALSA), retencionTasa: D("0.08") }, usd, trmDelPago(), SIN_RETENCION_ESTIMADA, OFICIAL_DEL_PAGO),
    // TRM
    trmMala("USD: trmValor que no es el oficial de su día", trmDelDia(TRM_FALSA, dia("2028-03-17")), OFICIAL_DEL_PAGO),
    trmMala("USD: trmValor 0,000001 por encima del oficial (borde)", trmDelDia("4000.123458", dia("2028-03-17")), OFICIAL_DEL_PAGO),
    trmMala("USD: trmValor 0,000001 por debajo del oficial (borde)", trmDelDia("4000.123456", dia("2028-03-17")), OFICIAL_DEL_PAGO),
    trmMala("USD: trmDesde sin vigencia oficial (mapa vacío)", trmDelPago(), new Map()),
    trmMala("USD: trmDesde sin vigencia oficial (el mapa trae otro día)", trmDelPago(), OFICIAL_VIEJA),
    trmMala("USD: sin cuarto parámetro la TRM no se puede cruzar", trmDelPago(), undefined),
    trmMala("USD: provisional=false con una vigencia que terminó el día antes del pago", trmDelDia(TRM_VIEJA, dia("2028-03-15")), trmOficialDe(["2028-03-15", "2028-03-16", TRM_VIEJA])),
    trmMala("USD: provisional=false con otro día y una vigencia lejana que no cubre el pago", trmDelDia(TRM_VIEJA, dia("2028-03-10")), trmOficialDe(["2028-03-10", "2028-03-12", TRM_VIEJA])),
    trmMala("USD: provisional=false con una vigencia que empieza después del pago", trmDelDia("4001.5", dia("2028-03-18")), trmOficialDe(["2028-03-18", "2028-03-20", "4001.5"])),
    trmMala("USD sin TRM: trmDesde no nulo", null, OFICIAL_DEL_PAGO, { trmDesde: dia("2028-03-15") }),
    trmMala("USD sin TRM: provisional=false", null, OFICIAL_DEL_PAGO, { provisional: false }),
    trmMala("COP: trmValor no nulo", null, OFICIAL_DEL_PAGO, { trmValor: D(TRM_DEL_PAGO) }, cop),
    trmMala("COP: trmDesde no nulo", null, OFICIAL_DEL_PAGO, { trmDesde: dia("2028-03-17") }, cop),
    trmMala("COP: provisional=true", null, OFICIAL_DEL_PAGO, { provisional: true }, cop),
    trmMala("USD: trmValor sin trmDesde (no lanza)", trmDelPago(), OFICIAL_DEL_PAGO, { trmDesde: null }),
    trmMala("orden: TRM gana a retención", trmDelDia(TRM_FALSA, dia("2028-03-17")), OFICIAL_DEL_PAGO, { retencionTasa: D("0.08") }),
    // RETENCION
    retencionMala("SIN_DATO con tasa", { retencionTasa: D("0.08") }),
    retencionMala("SIN_DATO con tasa y retencionCop de esa tasa (solo el origen miente)", { retencionOrigen: "SIN_DATO" }, RETENCION_8),
    retencionMala("SIN_DATO con retencionCop (neto coherente con ella)", { retencionCop: D("140.00"), netoCop: D("1610.00") }),
    retencionMala("APRENDIDA con tasa nula", { retencionOrigen: "APRENDIDA" }),
    retencionMala("POR_DEFECTO con tasa nula", { retencionOrigen: "POR_DEFECTO" }),
    retencionMala("APRENDIDA con tasa y sin retencionCop", { retencionCop: null, netoCop: D("1750.00") }, RETENCION_8),
    retencionMala("retencionCop 0,01 de más (neto coherente con la guardada)", { retencionCop: D("140.01"), netoCop: D("1609.99") }, RETENCION_8),
    retencionMala("retencionCop 0,01 de menos (neto coherente con la guardada)", { retencionCop: D("139.99"), netoCop: D("1610.01") }, RETENCION_8),
    retencionMala("retención en la mitad exacta: 1000 × 0,100005 = 100,005 es 100,01, no 100,00", { retencionCop: D("100.00"), netoCop: D("900.00") }, aprendida("0.100005"), d10),
    retencionMala("USD con TRM: retencionCop 0,01 de más (neto coherente con la guardada)", { retencionCop: D("560017.29"), netoCop: D("6440198.76") }, RETENCION_8, usd, trmDelPago(), OFICIAL_DEL_PAGO),
    retencionMala("USD sin TRM: retencionCop no nula con los pesos nulos", { retencionCop: D("140.00") }, SIN_RETENCION_ESTIMADA, usd),
    retencionMala("tasa NaN no lanza", { retencionOrigen: "APRENDIDA", retencionTasa: D("NaN"), retencionCop: D("140.00"), netoCop: D("1610.00") }),
  ];
}

/** Un par coherente que SÍ se une (cada familia de montos), con la TRM oficial que le toca. */
export interface CasoFeliz {
  readonly nombre: string;
  readonly armar: () => EntradaUnion;
}

export const CASOS_FELICES_DE_MONTOS: readonly CasoFeliz[] = ((): readonly CasoFeliz[] => {
  const cop = decretoBase();
  const usd = decretoUsd();
  const feliz = (nombre: string, d: DecretoDeEsperado, trm: TrmLeida | null, ret: RetencionEstimada, oficial?: TrmOficial, c: Partial<EsperadoGuardado> = {}): CasoFeliz =>
    ({ nombre, armar: () => entradaDe(d, esperadoConMontos(d, trm, ret, c), oficial) });
  const domingo = decretoUsd({ fechaPago: dia("2028-03-19") });
  return [
    feliz("COP con retención aprendida (1750 × 0,08 = 140,00; neto 1610,00)", cop, null, RETENCION_8),
    feliz("COP SIN_DATO (sin retención)", cop, null, SIN_RETENCION_ESTIMADA),
    feliz("COP con retención por defecto (0,07)", cop, null, { origen: "POR_DEFECTO", tasa: D("0.07"), base: null }),
    feliz("COP: mitad de centavo 12,345 → 12,35 (hacia arriba)", decretoBase({ valorPorAccion: D("0.12345") }), null, SIN_RETENCION_ESTIMADA),
    feliz("COP: retención en la mitad exacta 1000 × 0,100005 → 100,01", decretoBase({ valorPorAccion: D("10") }), null, aprendida("0.100005")),
    feliz("COP: una tasa cualquiera pero aplicada con exactitud se une (la tasa guardada no se cruza: residuo aceptado)", cop, null, aprendida("0.3333333333")),
    feliz("USD con la TRM del día de pago, SIN_DATO", usd, trmDelPago(), SIN_RETENCION_ESTIMADA, OFICIAL_DEL_PAGO),
    feliz("USD con la TRM del día de pago y retención aprendida", usd, trmDelPago(), RETENCION_8, OFICIAL_DEL_PAGO),
    feliz("USD con la TRM del día de pago y varias vigencias en el mapa", usd, trmDelPago(), SIN_RETENCION_ESTIMADA, OFICIAL_VARIAS),
    feliz("USD provisional: la TRM de otro día (la vigencia ya terminó), SIN_DATO", usd, trmVieja(), SIN_RETENCION_ESTIMADA, OFICIAL_VIEJA),
    feliz("USD provisional con retención aprendida", usd, trmVieja(), RETENCION_8, OFICIAL_VIEJA),
    feliz("USD no provisional: pago domingo con la TRM que empezó el sábado y rige hasta el lunes (trmDesde ≠ día de pago)", domingo, trmDelDia("4001.5", dia("2028-03-18")), SIN_RETENCION_ESTIMADA, trmOficialDe(["2028-03-18", "2028-03-20", "4001.5"])),
    feliz("USD no provisional: la vigencia termina el mismo día del pago", usd, trmDelDia(TRM_VIEJA, dia("2028-03-15")), SIN_RETENCION_ESTIMADA, trmOficialDe(["2028-03-15", "2028-03-17", TRM_VIEJA])),
    feliz("USD sin TRM (provisional, pesos nulos), SIN_DATO", usd, null, SIN_RETENCION_ESTIMADA),
    feliz("USD sin TRM con retención aprendida: tasa no nula y retencionCop nula (sin pesos no hay retención)", usd, null, RETENCION_8),
  ];
})();

// ───────────── Borde de 6 decimales ─────────────

/** valor con 6 decimales × una cantidad de más de 2^53: el producto exacto tiene 6 decimales y más de 20 cifras. El módulo NO redondea (montos.multiplicar es exacto). */
export const VALOR_BORDE = "17.123457";
export const CANTIDAD_BORDE = 98765432109876543211n;
export const decretoBorde = (): DecretoDeEsperado => decretoBase({ valorPorAccion: D(VALOR_BORDE) });
/** OJO: `Decimal.add/sub` de Prisma redondean a 20 cifras; el borde se arma con `restar` (exacta, 80 dígitos). */
export const brutoBorde = (): Decimal => multiplicar(D(VALOR_BORDE), deCantidad(CANTIDAD_BORDE));
const UN_MILLONESIMO = D("0.000001");

function bordeDeSeisDecimales(): readonly CasoDeMotivo[] {
  const con = (bruto: Decimal): EntradaUnion => conDecreto(decretoBorde(), { cantidad: CANTIDAD_BORDE, bruto });
  return [
    { nombre: "borde de 6 decimales: bruto con +1 en el último decimal", motivo: "MONTO_INCOHERENTE", armar: () => con(restar(brutoBorde(), UN_MILLONESIMO.neg())) },
    { nombre: "borde de 6 decimales: bruto con −1 en el último decimal", motivo: "MONTO_INCOHERENTE", armar: () => con(restar(brutoBorde(), UN_MILLONESIMO)) },
  ];
}

export const entradaBordeExacto = (): EntradaUnion => conDecreto(decretoBorde(), { cantidad: CANTIDAD_BORDE, bruto: brutoBorde() });

// ───────────── Modelo de referencia con interruptores ─────────────

/** Las reglas que el modelo puede «quitar» (mutaciones): los 15 motivos y, además, las del estado, REVISAR, el vencido, la del monto exacto y las mutaciones finas de los montos en pesos. */
export type ReglaQuitable = MotivoDescarte | "SOLO_ESPERADO" | "CONTAR_REVISAR" | "VENCIDO_CON_IGUAL" | "MONTO_A_CENTAVOS" | MutacionDeMontos;

/**
 * La unión escrita en claro, en el orden fijo del contrato. `quitar` desactiva reglas para comprobar que cada caso de la tabla las detecta:
 * quitar DECRETO_NO_VIGENTE manda los no encontrados a DECRETO_ANULADO y viceversa (el código cambia: el caso lo ve); quitar un motivo de
 * contenido simplemente no lo evalúa; VENCIDO_CON_IGUAL usa `<=`; MONTO_A_CENTAVOS compara a 2 decimales.
 */
export function modeloUnion(
  esperados: readonly EsperadoGuardado[], dec: DecretosParaEsperados, hoy: Date, quitar: ReadonlySet<ReglaQuitable> = new Set(), trmOficial: TrmOficial = new Map(),
): ResultadoUnion {
  const on = (r: ReglaQuitable): boolean => !quitar.has(r);
  const vigentes = new Map(dec.vigentes.filter((d) => d.reemplazadoEn === null && !d.anulada).map((d) => [d.id, d] as const));
  const anulados = new Set(dec.anulados.filter((d) => d.reemplazadoEn === null).map((d) => d.id));
  const unidos: EsperadoUnido[] = [];
  const descartados: MotivoDescarte[] = [];
  let porRevisar = 0;
  for (const e of esperados) {
    if (on("CONTAR_REVISAR") && e.estado === "REVISAR") porRevisar += 1;
    if (on("SOLO_ESPERADO") && e.estado !== "ESPERADO") continue;
    const d = vigentes.get(e.decretoId);
    if (d === undefined) {
      const real: MotivoDescarte = anulados.has(e.decretoId) ? "DECRETO_ANULADO" : "DECRETO_NO_VIGENTE";
      // Quitar una de las dos reglas confunde su código con el de la otra: el caso de esa regla lo ve.
      const otro: MotivoDescarte = real === "DECRETO_ANULADO" ? "DECRETO_NO_VIGENTE" : "DECRETO_ANULADO";
      descartados.push(on(real) ? real : otro);
      continue;
    }
    const reglas: ReadonlyArray<readonly [MotivoDescarte, () => boolean]> = [
      ["CLAVE_DISTINTA", () => e.clave === claveDeEsperado(e)],
      ["ESPECIE_DISTINTA", () => d.instrumentoId === e.instrumentoId],
      ["TIPO_DISTINTO", () => d.tipo === e.tipoDividendo],
      ["CUOTA_DISTINTA", () => d.cuota === e.cuota],
      ["ANUNCIO_DISTINTO", () => diaDe(d.fechaAnuncio) === diaDe(e.fechaAnuncio)],
      ["VERSION_DISTINTA", () => d.version === e.decretoVersion],
      ["MONEDA_DISTINTA", () => d.moneda === e.monedaDecreto],
      ["VALOR_DISTINTO", () => d.valorPorAccion.eq(e.valorPorAccion)],
      ["FECHAS_DISTINTAS", () => diaDe(d.fechaEx) === diaDe(e.fechaDerecho) && diaDe(d.fechaPago) === diaDe(e.fechaPago)],
      ["MONTO_INCOHERENTE", () => montoCoherente(e, d, quitar.has("MONTO_A_CENTAVOS") ? 2 : 80)],
    ];
    const falla = reglas.find(([motivo, cumple]) => on(motivo) && !cumple())?.[0] ?? fallaDeMontos(e, d, trmOficial, quitar);
    if (falla !== null && falla !== undefined) descartados.push(falla);
    else unidos.push({ esperado: e, decreto: d, vencido: quitar.has("VENCIDO_CON_IGUAL") ? diaDe(e.fechaPago) <= diaDe(hoy) : diaDe(e.fechaPago) < diaDe(hoy) });
  }
  return { unidos, descartados, porRevisar };
}

/** `decimales` 80 = exacto; 2 = la mutación «a centavos». */
function montoCoherente(e: EsperadoGuardado, d: DecretoDeEsperado, decimales: number): boolean {
  if (e.bruto === null) return false;
  const esperadoExacto = multiplicar(d.valorPorAccion, deCantidad(e.cantidad));
  return decimales === 80 ? e.bruto.eq(esperadoExacto) : e.bruto.toDecimalPlaces(decimales).eq(esperadoExacto.toDecimalPlaces(decimales));
}
