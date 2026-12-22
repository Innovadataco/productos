// Apoyo de las pruebas de src/esperados/union.ts (INV-SPEC-18 · F4, fase ROJO). No es una prueba (no termina en .test.ts). SOLO datos ficticios.
// Contiene: los tipos del contrato (copiados aquí para que tsc no dependa de un módulo que aún no existe), la carga del módulo con un fallo claro,
// las fábricas de pares (esperado, decreto) coherentes, la tabla de CASOS por motivo (la usan union.test.ts y mutantes-union.test.ts) y un MODELO
// DE REFERENCIA con interruptores por regla: sirve para comprobar que cada caso de la tabla MATA la mutación «quitar esa regla».
import { existsSync } from "node:fs";
import { join } from "node:path";
import type { Prisma } from "@prisma/client";
import type { DecretosParaEsperados } from "@/esperados/leer";
import { deCantidad, multiplicar, restar } from "@/esperados/montos";
import { claveDeEsperado, type EsperadoGuardado } from "@/esperados/planificar";
import type { DecretoDeEsperado } from "@/esperados/tipos";
import { SRC } from "./apoyo-imports";
import { D, F, FICT_A, FICT_B, decreto, dia, esperado } from "./apoyo";

type Decimal = Prisma.Decimal;

// ───────────── El contrato (F4) ─────────────

export const MOTIVOS_ESPERADOS = [
  "DECRETO_NO_VIGENTE", "DECRETO_ANULADO", "CLAVE_DISTINTA", "ESPECIE_DISTINTA", "TIPO_DISTINTO", "CUOTA_DISTINTA", "ANUNCIO_DISTINTO",
  "VERSION_DISTINTA", "MONEDA_DISTINTA", "VALOR_DISTINTO", "FECHAS_DISTINTAS", "MONTO_INCOHERENTE",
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
  unirConDecreto(esperados: readonly EsperadoGuardado[], decretos: DecretosParaEsperados, hoy: Date): ResultadoUnion;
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
 * El esperado de un decreto, COHERENTE consigo mismo: la clave es el hash de su propia clave natural y el bruto es valor × cantidad de SU valor y SU
 * cantidad (salvo que `c` los fije). Con `c` se muta un campo; la clave y el bruto se recalculan, así una mutación no arrastra otra regla.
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
  return { ...parcial, bruto, brutoCop: bruto, netoCop: bruto, clave: c.clave ?? claveDeEsperado(parcial), version: 1 };
}

export const decretos = (vigentes: readonly DecretoDeEsperado[] = [], anulados: readonly DecretoDeEsperado[] = []): DecretosParaEsperados => ({ vigentes, anulados });

export interface EntradaUnion {
  readonly esperados: readonly EsperadoGuardado[];
  readonly decretos: DecretosParaEsperados;
  readonly hoy: Date;
}

/** El par coherente: un esperado y su decreto vigente. */
export function entradaCoherente(): EntradaUnion {
  const d = decretoBase();
  return { esperados: [esperadoDe(d)], decretos: decretos([d]), hoy: HOY };
}

/** El esperado coherente de `d`, con la mutación `c`, contra el decreto `dEnLista` (que es el que está en las listas; por omisión, `d`). */
function conDecreto(d: DecretoDeEsperado, c: Partial<EsperadoGuardado>, dEnLista: DecretoDeEsperado = d): EntradaUnion {
  return { esperados: [esperadoDe(d, c)], decretos: decretos([dEnLista]), hoy: HOY };
}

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
];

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

/** Las reglas que el modelo puede «quitar» (mutaciones): los 12 motivos y, además, las del estado, REVISAR, el vencido y las dos mutaciones de monto. */
export type ReglaQuitable = MotivoDescarte | "SOLO_ESPERADO" | "CONTAR_REVISAR" | "VENCIDO_CON_IGUAL" | "MONTO_A_CENTAVOS";

const diaDe = (f: Date): string => f.toISOString().slice(0, 10);

/**
 * La unión escrita en claro, en el orden fijo del contrato. `quitar` desactiva reglas para comprobar que cada caso de la tabla las detecta:
 * quitar DECRETO_NO_VIGENTE manda los no encontrados a DECRETO_ANULADO y viceversa (el código cambia: el caso lo ve); quitar un motivo de
 * contenido simplemente no lo evalúa; VENCIDO_CON_IGUAL usa `<=`; MONTO_A_CENTAVOS compara a 2 decimales.
 */
export function modeloUnion(esperados: readonly EsperadoGuardado[], dec: DecretosParaEsperados, hoy: Date, quitar: ReadonlySet<ReglaQuitable> = new Set()): ResultadoUnion {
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
    const falla = reglas.find(([motivo, cumple]) => on(motivo) && !cumple());
    if (falla !== undefined) descartados.push(falla[0]);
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
