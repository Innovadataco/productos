// Apoyo de las pruebas de integración de la F4 de INV-SPEC-18 (esperados-pantalla y esperados-pantalla-datos): la siembra del escenario por el camino REAL (importación de
// Trii, guardarDecretos con el recálculo apagado y recalcularEsperados) y la carga dinámica de lo que la F4 todavía no escribe (src/esperados/unidos.ts, los textos del aviso y
// datosEsperados). No es una prueba (no termina en .test.ts). Datos inventados (FICT*); la base debe ser *_test.
//
// Escenario (una corrida; cada archivo siembra el suyo con otra etiqueta):
//   A  decretos COP en las cuotas 1 (ya pagada) y 2 (por pagar), con 100 acciones compradas 100 días antes de hoy.
//   B  un decreto COP en la cuota 4 (la especie ajena: a su decreto apunta la fila de A del CASO OBLIGATORIO).
//   U  un decreto USD en la cuota 1 (una especie no mezcla monedas: MONEDA_MEZCLADA). La TRM de la base de pruebas no se controla: el esperado puede salir provisional o sin pesos.
//   C  (obsoletos) un decreto que se versionó DESPUÉS de calcular su esperado: el esperado apunta a la versión retirada del decreto.
//   D  (obsoletos) un decreto que se anuló DESPUÉS de calcular su esperado.
// Los obsoletos se siembran aparte y se REPARAN al terminar (reparar): una fila obsoleta que se quedara vigente en la base ensuciaría el conteo global de datosEsperados.
import { PrismaClient } from "@prisma/client";
import type { LectorEsperados } from "@/esperados/leer";
import { recalcularEsperados } from "@/esperados/recalcular";
import { fechaEnBogota } from "@/precios/horario";
import { comprarAcciones, crearDueno, exigirBasePruebas, fechasPasadas, guardarCuotas, iso, masDias, type CuotaCsv, type Dueno, type FechasDecreto } from "./esperados-siembra";

export { exigirBasePruebas, iso, masDias };

const corrida = Date.now().toString(36).toUpperCase().slice(-6);
let n = 0;
const sinRecalculo = async (): Promise<void> => undefined;

export interface Especie {
  readonly nemotecnico: string;
  readonly id: string;
}

export interface Escenario {
  readonly dueno: Dueno;
  /** La fecha de negocio de la corrida (medianoche UTC del día de Bogotá). */
  readonly hoy: Date;
  readonly fechasPasadas: FechasDecreto;
  readonly fechasFuturas: FechasDecreto;
  readonly a: Especie;
  readonly b: Especie;
  readonly u: Especie;
  /** La versión vigente del decreto de B (cuota 4), a la que apunta la fila ajena. */
  readonly decretoDeBId: string;
}

export interface Obsoletos {
  readonly c: Especie;
  readonly d: Especie;
}

/** Los datos que de ninguna manera pueden salir en un resultado de descartes ni en un log: ids, claves, nemotécnicos y valores de la fila ajena. */
export const VALOR_AJENO = "9.876543";
export const BRUTO_AJENO = "69.135801";

async function especiesCompradas(db: PrismaClient, dueno: Dueno, letras: readonly string[], hoy: Date): Promise<Especie[]> {
  const nemotecnicos = letras.map((l) => `FICT${l}${corrida}`);
  await comprarAcciones(db, dueno, nemotecnicos.map((nemotecnico) => ({ nemotecnico, cantidad: 100, fecha: masDias(hoy, -100) })), `${corrida}-${(n += 1)}`);
  return Promise.all(nemotecnicos.map(async (nemotecnico) => ({ nemotecnico, id: (await db.instrumento.findFirstOrThrow({ where: { nemotecnico } })).id })));
}

const exigirAplicado = (r: { readonly estado: string }, que: string): void => {
  if (r.estado !== "APLICADO") throw new Error(`La siembra de ${que} no quedó APLICADA: ${JSON.stringify(r)}`);
};

const idsDe = (...e: Especie[]): ReadonlyMap<string, string> => new Map(e.map((x) => [x.nemotecnico, x.id]));

/** La especie A y la B con sus decretos y sus esperados, por el camino real. `etiqueta` distingue al dueño de cada archivo (el correo es único). */
export async function sembrarEscenario(db: PrismaClient, etiqueta: string): Promise<Escenario> {
  await exigirBasePruebas(db);
  const hoy = fechaEnBogota(new Date());
  const dueno = await crearDueno(db, `${etiqueta}-${corrida.toLowerCase()}`);
  const pasadas = fechasPasadas(hoy);
  const futuras: FechasDecreto = { anuncio: iso(masDias(hoy, -7)), ex: iso(masDias(hoy, 14)), pago: iso(masDias(hoy, 21)) };
  const [a, b, u] = await especiesCompradas(db, dueno, ["A", "B", "U"], hoy);
  if (a === undefined || b === undefined || u === undefined) throw new Error("La siembra de especies ficticias no devolvió A, B y U");
  const cuotas: CuotaCsv[] = [
    { especie: a.nemotecnico, cuota: 1, valor: "4.291731", fechas: pasadas },
    { especie: a.nemotecnico, cuota: 2, valor: "3.719413", fechas: futuras },
    { especie: b.nemotecnico, cuota: 4, valor: "3.512345", fechas: pasadas },
    { especie: u.nemotecnico, cuota: 1, valor: "0.123457", moneda: "USD", fechas: pasadas },
  ];
  exigirAplicado(await guardarCuotas(db, dueno, idsDe(a, b, u), cuotas, sinRecalculo), "A, B y U");
  await recalcularEsperados(db, { origen: "cli", aplicar: true, instrumentoIds: [a.id, b.id, u.id], hoy });
  const decretoDeB = await db.dividendoDecretado.findFirstOrThrow({ where: { instrumentoId: b.id, cuota: 4, reemplazadoEn: null }, select: { id: true } });
  return { dueno, hoy, fechasPasadas: pasadas, fechasFuturas: futuras, a, b, u, decretoDeBId: decretoDeB.id };
}

/** C (decreto versionado tras calcular) y D (decreto anulado tras calcular): sus esperados quedan apuntando a la versión retirada. */
export async function sembrarObsoletos(db: PrismaClient, e: Escenario): Promise<Obsoletos> {
  const [c, d] = await especiesCompradas(db, e.dueno, ["C", "D"], e.hoy);
  if (c === undefined || d === undefined) throw new Error("La siembra de especies ficticias no devolvió C y D");
  const ids = idsDe(c, d);
  const fechas = e.fechasPasadas;
  exigirAplicado(await guardarCuotas(db, e.dueno, ids, [{ especie: c.nemotecnico, valor: "4.291731", fechas }, { especie: d.nemotecnico, valor: "4.291731", fechas }], sinRecalculo), "C y D");
  await recalcularEsperados(db, { origen: "cli", aplicar: true, instrumentoIds: [c.id, d.id], hoy: e.hoy });
  exigirAplicado(await guardarCuotas(db, e.dueno, ids, [{ especie: c.nemotecnico, valor: "5.5", fechas }, { especie: d.nemotecnico, valor: "4.291731", fechas, anulada: true }], sinRecalculo), "C y D (cambio)");
  return { c, d };
}

/** Recalcula C y D para que sus esperados queden al día (coherentes o ANULADO): la base de pruebas no debe guardar obsoletos de esta prueba. */
export async function repararObsoletos(db: PrismaClient, e: Escenario, o: Obsoletos): Promise<void> {
  await recalcularEsperados(db, { origen: "cli", aplicar: true, instrumentoIds: [o.c.id, o.d.id], hoy: e.hoy });
}

// ───────────── Lo que la F4 todavía no escribe ─────────────

/** Una carga dinámica con un nombre que tsc no resuelve: el módulo aún no existe (rojo) y, cuando exista, se carga con el alias `@/` igual que un import normal. */
const cargar = (ruta: string): Promise<unknown> => import(/* @vite-ignore */ ruta);

/** Una fila de esperado guardada, tal como la entrega leerEsperados con la F4 (gana `calculadoEn`). */
export interface EsperadoUnido {
  readonly clave: string;
  readonly version: number;
  readonly estado: string;
  readonly instrumentoId: string;
  readonly cuota: number;
  readonly decretoId: string;
  readonly decretoVersion: number;
  readonly calculadoEn: Date;
}

export interface UnidoPrueba {
  readonly esperado: EsperadoUnido;
  readonly decreto: { readonly id: string; readonly version: number; readonly cuota: number };
  readonly vencido: boolean;
}

export interface ResultadoUnionPrueba {
  readonly unidos: readonly UnidoPrueba[];
  /** MotivoDescarte[]: cada uno es un código (texto) o un objeto que lo lleva en `codigo`. Nunca ids ni valores. */
  readonly descartados: readonly unknown[];
  readonly porRevisar: number;
}

/** El cliente o una transacción (LectorEsperados): leerEsperadosUnidos corre con cualquiera de los dos. */
export type LeerUnidos = (db: LectorEsperados, instrumentoIds: readonly string[], hoy: Date) => Promise<ResultadoUnionPrueba>;

export async function cargarLeerUnidos(): Promise<LeerUnidos> {
  const modulo = (await cargar("@/esperados/unidos")) as { readonly leerEsperadosUnidos?: unknown };
  if (typeof modulo.leerEsperadosUnidos !== "function") throw new Error("@/esperados/unidos no exporta leerEsperadosUnidos");
  return modulo.leerEsperadosUnidos as LeerUnidos;
}

/** El código de un descartado, sea un texto o un objeto con `codigo`. */
export function codigoDe(descartado: unknown): string {
  if (typeof descartado === "string") return descartado;
  const codigo = (descartado as { readonly codigo?: unknown } | null)?.codigo;
  return typeof codigo === "string" ? codigo : "?";
}
export const codigosDe = (r: ResultadoUnionPrueba): string[] => r.descartados.map(codigoDe);

/** JSON que tolera bigint (para buscar un dato dentro de un resultado sin que el serializador falle). */
export const comoTexto = (valor: unknown): string => JSON.stringify(valor, (_clave, v: unknown) => (typeof v === "bigint" ? v.toString() : v)) ?? "";

/** Los textos del aviso (constantes de @/esperados/textos, que la F4 crea): un texto fijo o una función del conteo. */
export async function textosDelAviso(): Promise<{ readonly descartados: (cuantos: number) => string; readonly porRevisar: (cuantos: number) => string }> {
  const modulo = (await import("@/esperados/textos")) as unknown as Record<string, unknown>;
  const texto = (nombre: string) => (cuantos: number): string => {
    const valor = modulo[nombre];
    if (typeof valor === "function") return String((valor as (n: number) => unknown)(cuantos));
    if (typeof valor === "string") return valor;
    throw new Error(`@/esperados/textos no exporta ${nombre}`);
  };
  return { descartados: texto("avisoDescartados"), porRevisar: texto("avisoPorRevisar") };
}

export interface FilaPantalla {
  readonly [campo: string]: unknown;
}
export type ResultadoDatosEsperados =
  | { readonly tipo: "OK"; readonly filas: readonly FilaPantalla[]; readonly aviso: unknown; readonly vacio: boolean }
  | { readonly tipo: "ERROR"; readonly texto: string };
export type DatosEsperados = (db: unknown, hoy: Date) => Promise<ResultadoDatosEsperados>;

export async function cargarDatosEsperados(): Promise<DatosEsperados> {
  const modulo = (await import("@/app/dividendos/datos")) as unknown as Record<string, unknown>;
  if (typeof modulo["datosEsperados"] !== "function") throw new Error("@/app/dividendos/datos no exporta datosEsperados");
  return modulo["datosEsperados"] as DatosEsperados;
}
