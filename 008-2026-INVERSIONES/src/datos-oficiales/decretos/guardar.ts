/**
 * Camino ÚNICO de escritura de dividendo_decretado (fase C, C4a). Nada más en src/ ni en scripts/ crea ni retira un
 * decreto (candado tests/unit/datos-oficiales/decretos/camino-unico.test.ts).
 * - La base exige una sola versión vigente por clave (especie, anuncio, tipo, cuota) y que no se repita un número de
 *   versión; la CADENA la garantiza este módulo: `planificar` solo acepta versiones 1..n con la n como única vigente
 *   (si no, CADENA_ROTA: una v2 sin v1, un número que no sigue al anterior o un retiro sin sucesor), y un cambio retira
 *   la vigente e inserta la n+1 en la misma transacción. Anular es una versión nueva `anulada` con su nota (P10).
 * - Una sola transacción para todo el archivo: se toma el candado de REGISTRO_DECRETOS, se releen y se vuelven a
 *   planificar las versiones y, por cada cambio, se retira la vigente (debe contar 1), se guarda la fila cruda cifrada y
 *   se inserta la versión siguiente. Si algo falla, no queda nada (tampoco la carga). Sin cambios, no se escribe nada.
 * - Escribe en cualquier base: la condición de C1 (no cargar decretos reales hasta que el motor de proyecciones cruzara
 *   los decretos con los pagos de Trii por ventana) se cumplió en C5b (src/proyecciones/dividendos.ts con ventana.ts),
 *   que retiró la guarda de C4a (candado tests/unit/datos-oficiales/decretos/sin-guarda.test.ts).
 * - Después del candado consultivo, la transacción fija lock_timeout (10 s): con la tabla tomada por una migración no
 *   espera los 60 s; la espera de otra carga de decretos la acota el timeout de la transacción. El orden
 *   de lectura es dividendo_decretado y después fila_fuente, y luego instrumento (`leerDominios`, el dominio de cada especie
 *   para `referenciaAceptada`); la migración de C1 toma fila_fuente primero: una migración futura que tome las dos debe
 *   correr con las cargas detenidas (si se cruzan, PostgreSQL aborta una; nada se corrompe). La migración de D-042
 *   (20261221150000) toma instrumento y luego dividendo_decretado: no reordenar la migración (el servicio de alertas toma
 *   instrumento y luego dividendo_decretado, y reordenarla la cruzaría con él); el cruce con este escritor lo evita el
 *   despliegue, que detiene la app y toma el candado propio (una carga en curso lo hace fallar).
 * - El nombre del archivo del dueño no se guarda (puede nombrar una especie): la carga dice NOMBRE_ARCHIVO; la identifica
 *   su sha256. El formulario de /edicion/decretos (D1) entra por este mismo camino con `origen` (su nombre de carga y su
 *   autor, que sale de la sesión) y `esperadas` (la versión que vio quien edita, contra la que se compara antes de retirar).
 * - Cada versión guarda quién la registró (registradoPorId, D-032): quien carga el CSV, o el `origen`. En lo anterior es nulo.
 * - INV-SPEC-18: tras el COMMIT de un guardado APLICADO se recalculan los movimientos esperados de las especies tocadas (`recalcular`, abajo). Es
 *   un efecto aparte y nunca lanza: si falla, el decreto ya está guardado y el fallo queda en el log con su huella (sin valores, nemotécnicos ni ids).
 */
import { createHash } from "node:crypto";
import { Prisma, type PrismaClient } from "@prisma/client";
import type { Llavero } from "../../cifrado/llavero";
import { ErrorEsperados, huellaDeFallo } from "../../esperados/errores";
import { CODIGO_UNICIDAD, esErrorPrisma } from "../../lib/choques";
import { diaIso } from "../../precios/horario";
import { crearCarga, guardarFilaCruda, tomarCandado, verFila, type FilaCruda } from "../registro/carga";
import type { Hallazgo } from "../registro/hallazgos";
import type { FilaDecreto } from "./csv";
import { hostDeReferencia, referenciaAceptada, validarDominioEmisor } from "./dominio-emisor";
import type { DecretoLeido, TipoDecreto } from "./filas";
import type { MonedaDecreto } from "./moneda";

type Tx = Prisma.TransactionClient;
type Db = PrismaClient | Tx;

export const TIPO_FUENTE = "REGISTRO_DECRETOS" as const;
const TRANSACCION = { timeout: 60_000, maxWait: 10_000 } as const;
export const NOMBRE_ARCHIVO = "decretos.csv";

export type CodigoDecretos =
  | "CADENA_ROTA" | "ANULACION_SIN_DECRETO" | "CONFLICTO_CONCURRENTE" | "CLAVE_OCUPADA" | "MONEDA_MEZCLADA" | "REFERENCIA_FUERA_DEL_EMISOR" | "EMISOR_SIN_DOMINIO";

export class ErrorDecretos extends Error {
  constructor(readonly codigo: CodigoDecretos, readonly linea = 0) {
    super(codigo);
    this.name = "ErrorDecretos";
  }
}

/** Una versión guardada de un decreto, con lo que hace falta para planificar. */
export interface VersionGuardada {
  readonly id: string;
  readonly instrumentoId: string;
  readonly tipo: TipoDecreto;
  readonly fechaAnuncio: Date;
  readonly cuota: number;
  readonly version: number;
  readonly vigente: boolean;
  readonly valorPorAccion: Prisma.Decimal;
  readonly moneda: MonedaDecreto;
  readonly fechaEx: Date;
  readonly fechaPago: Date;
  readonly referenciaOficial: string;
  readonly nota: string | null;
  readonly anulada: boolean;
  readonly filaFuenteId: string;
}

/** Una fila del CSV con su especie ya resuelta a un instrumento. */
export interface DecretoResuelto {
  readonly fila: FilaDecreto;
  readonly instrumentoId: string;
}

export type Plan =
  | { readonly accion: "NUEVO"; readonly version: 1 }
  | { readonly accion: "NUEVA_VERSION"; readonly version: number; readonly retirarId: string }
  | { readonly accion: "SIN_CAMBIOS"; readonly filaFuenteId: string }
  | { readonly accion: "RECHAZO"; readonly codigo: "CADENA_ROTA" | "ANULACION_SIN_DECRETO" };

export interface Planificado {
  readonly resuelto: DecretoResuelto;
  readonly plan: Exclude<Plan, { readonly accion: "RECHAZO" }>;
}

export interface ConteosDecretos {
  readonly filas: number;
  readonly nuevos: number;
  readonly versiones: number;
  readonly anulaciones: number;
  readonly sinCambios: number;
}

export const claveDecreto = (instrumentoId: string, tipo: TipoDecreto, fechaAnuncio: Date, cuota: number): string =>
  `${instrumentoId}|${tipo}|${diaIso(fechaAnuncio)}|${cuota}`;

/**
 * La clave natural de la fila cruda de una versión: la clave del decreto (con el instrumento, no el texto: un alias de
 * Trii no crea otra) y el número de versión. Así el único de fila_fuente es espejo de la clave de versión, y volver al
 * contenido de la v1 en una v3 no choca con la fila de la v1.
 */
export function claveNaturalDecreto(instrumentoId: string, d: Pick<DecretoLeido, "tipo" | "fechaAnuncio" | "cuota">, version: number): string {
  return createHash("sha256").update(JSON.stringify([TIPO_FUENTE, instrumentoId, d.tipo, diaIso(d.fechaAnuncio), d.cuota, version])).digest("hex");
}

/** La vigente, si la cadena es 1..n sin huecos ni repetidos y la n es la única vigente; si no, null. */
function vigenteDeCadenaSana(versiones: readonly VersionGuardada[]): VersionGuardada | null {
  const orden = [...versiones].sort((a, b) => a.version - b.version);
  if (!orden.every((v, i) => v.version === i + 1)) return null;
  const vigentes = orden.filter((v) => v.vigente);
  const ultima = orden[orden.length - 1];
  return vigentes.length === 1 && vigentes[0] === ultima ? ultima : null;
}

/** Mismo contenido: valor (como decimal) y su moneda, fechas, referencia, nota y anulada. La clave ya es la misma (la moneda no es parte de ella). */
export function mismoContenido(v: VersionGuardada, d: DecretoLeido): boolean {
  return (
    v.valorPorAccion.equals(new Prisma.Decimal(d.valorPorAccion)) && v.moneda === d.moneda && v.fechaEx.getTime() === d.fechaEx.getTime() &&
    v.fechaPago.getTime() === d.fechaPago.getTime() && v.referenciaOficial === d.referencia && v.nota === d.nota && v.anulada === d.anulada
  );
}

/** Qué hacer con una fila, dadas TODAS las versiones guardadas de su clave. Puro. */
export function planificar(versiones: readonly VersionGuardada[], d: DecretoLeido): Plan {
  if (versiones.length === 0) return d.anulada ? { accion: "RECHAZO", codigo: "ANULACION_SIN_DECRETO" } : { accion: "NUEVO", version: 1 };
  const vigente = vigenteDeCadenaSana(versiones);
  if (!vigente) return { accion: "RECHAZO", codigo: "CADENA_ROTA" };
  if (mismoContenido(vigente, d)) return { accion: "SIN_CAMBIOS", filaFuenteId: vigente.filaFuenteId };
  return { accion: "NUEVA_VERSION", version: vigente.version + 1, retirarId: vigente.id };
}

/** La clave del decreto sin su cuota: especie, tipo y fecha de anuncio. Las cuotas de un mismo decreto comparten moneda. */
const claveSinCuota = (clave: string): string => clave.slice(0, clave.lastIndexOf("|"));

/**
 * Los decretos (sin cuota) que quedarían con cuotas en dos monedas: las vigentes guardadas que no se anulan, con lo que trae el archivo
 * encima (una cuota del archivo reemplaza a la guardada; una anulada sale de la cuenta). Un decreto no mezcla pesos y dólares: el
 * formulario y el cruce suponen UNA moneda por decreto.
 */
function decretosConMonedasMezcladas(resueltos: readonly DecretoResuelto[], versiones: ReadonlyMap<string, readonly VersionGuardada[]>): ReadonlySet<string> {
  const porDecreto = new Map<string, Map<string, MonedaDecreto>>();
  const poner = (clave: string, moneda: MonedaDecreto | null) => {
    const decreto = claveSinCuota(clave);
    const cuotas = porDecreto.get(decreto) ?? new Map<string, MonedaDecreto>();
    if (moneda === null) cuotas.delete(clave);
    else cuotas.set(clave, moneda);
    porDecreto.set(decreto, cuotas);
  };
  for (const [clave, vs] of versiones) {
    const vigente = vs.find((v) => v.vigente);
    if (vigente !== undefined && !vigente.anulada) poner(clave, vigente.moneda);
  }
  for (const { fila, instrumentoId } of resueltos) {
    const d = fila.decreto;
    poner(claveDecreto(instrumentoId, d.tipo, d.fechaAnuncio, d.cuota), d.anulada ? null : d.moneda);
  }
  return new Set([...porDecreto].filter(([, cuotas]) => new Set(cuotas.values()).size > 1).map(([decreto]) => decreto));
}

/** El dominio del emisor de cada especie por id (null o sin clave: la especie no tiene). */
export type DominiosEmisor = ReadonlyMap<string, string | null>;

/**
 * La versión vigente que reemplaza el plan (la que retira): la de su `retirarId`. Solo la vigente exime: no una retirada ni la de otra cuota.
 */
function versionQueSeRetira(versiones: readonly VersionGuardada[], plan: { readonly retirarId: string }): VersionGuardada | undefined {
  return versiones.find((v) => v.id === plan.retirarId);
}

/**
 * D-042: ¿la referencia de esta fila vale para su especie? La decisión de aceptar es SOLO de `referenciaAceptada` (la SFC, la BVC o el dominio del emisor
 * de la especie). Devuelve el código del hallazgo, o null si vale. Exenciones (no hay escritura nueva de una referencia que el dominio actual no vio):
 * - SIN_CAMBIOS: la fila idéntica a la vigente, referencia incluida, no se escribe: no se revalida;
 * - la anulación cuya referencia es idéntica, byte a byte, a la de la versión vigente que reemplaza.
 * Cualquier otro cambio, incluida otra referencia, pasa por la validación completa. El código no repite el dominio ni la referencia.
 */
function codigoDeReferencia(plan: Planificado["plan"], d: DecretoLeido, versiones: readonly VersionGuardada[], dominio: string | null): "REFERENCIA_FUERA_DEL_EMISOR" | "EMISOR_SIN_DOMINIO" | null {
  if (plan.accion === "SIN_CAMBIOS") return null;
  if (plan.accion === "NUEVA_VERSION" && d.anulada && versionQueSeRetira(versiones, plan)?.referenciaOficial === d.referencia) return null;
  // El dominio EFECTIVO: uno guardado que no pasa validarDominioEmisor (la base solo exige el formato: com.co, www., xn--…) cuenta como ausente, igual que en referenciaAceptada.
  const efectivo = dominio !== null && validarDominioEmisor(dominio).ok ? dominio : null;
  if (referenciaAceptada(d.referencia, efectivo) !== null) return null;
  // Una https bien formada de una especie sin dominio efectivo (falta o no es válido): hay que revisar el dominio guardado; en cualquier otro caso, la referencia no es del emisor.
  return efectivo === null && hostDeReferencia(d.referencia) !== null ? "EMISOR_SIN_DOMINIO" : "REFERENCIA_FUERA_DEL_EMISOR";
}

export function planificarTodos(
  resueltos: readonly DecretoResuelto[], versiones: ReadonlyMap<string, readonly VersionGuardada[]>, dominios: DominiosEmisor,
): { readonly planes: readonly Planificado[]; readonly hallazgos: readonly Hallazgo[] } {
  const planes: Planificado[] = [];
  const hallazgos: Hallazgo[] = [];
  const mezclados = decretosConMonedasMezcladas(resueltos, versiones);
  for (const resuelto of resueltos) {
    const d = resuelto.fila.decreto;
    const clave = claveDecreto(resuelto.instrumentoId, d.tipo, d.fechaAnuncio, d.cuota);
    if (!d.anulada && mezclados.has(claveSinCuota(clave))) {
      hallazgos.push({ linea: d.linea, columna: null, codigo: "MONEDA_MEZCLADA" });
      continue;
    }
    const guardadas = versiones.get(clave) ?? [];
    const plan = planificar(guardadas, d);
    if (plan.accion === "RECHAZO") {
      hallazgos.push({ linea: d.linea, columna: null, codigo: plan.codigo });
      continue;
    }
    const codigo = codigoDeReferencia(plan, d, guardadas, dominios.get(resuelto.instrumentoId) ?? null);
    if (codigo === "REFERENCIA_FUERA_DEL_EMISOR") hallazgos.push({ linea: d.linea, columna: "referencia", codigo: "REFERENCIA_FUERA_DEL_EMISOR" });
    else if (codigo === "EMISOR_SIN_DOMINIO") hallazgos.push({ linea: d.linea, columna: "referencia", codigo: "EMISOR_SIN_DOMINIO" });
    else planes.push({ resuelto, plan });
  }
  return { planes, hallazgos };
}

export function contar(planes: readonly Planificado[]): ConteosDecretos {
  const de = (f: (p: Planificado) => boolean) => planes.filter(f).length;
  const anulacion = (p: Planificado) => p.plan.accion === "NUEVA_VERSION" && p.resuelto.fila.decreto.anulada;
  return {
    filas: planes.length,
    nuevos: de((p) => p.plan.accion === "NUEVO"),
    versiones: de((p) => p.plan.accion === "NUEVA_VERSION" && !anulacion(p)),
    anulaciones: de(anulacion),
    sinCambios: de((p) => p.plan.accion === "SIN_CAMBIOS"),
  };
}

export const hayCambios = (c: ConteosDecretos): boolean => c.nuevos + c.versiones + c.anulaciones > 0;

/** Todas las versiones (vigentes y retiradas) de los decretos de esos instrumentos, por clave. */
export async function leerVersiones(db: Db, instrumentoIds: readonly string[]): Promise<ReadonlyMap<string, readonly VersionGuardada[]>> {
  const filas = await db.dividendoDecretado.findMany({
    where: { instrumentoId: { in: [...new Set(instrumentoIds)] } },
    select: {
      id: true, instrumentoId: true, tipo: true, fechaAnuncio: true, cuota: true, version: true, reemplazadoEn: true, valorPorAccion: true, moneda: true,
      fechaEx: true, fechaPago: true, referenciaOficial: true, nota: true, anulada: true, filaFuenteId: true,
    },
    orderBy: [{ version: "asc" }, { id: "asc" }],
  });
  const porClave = new Map<string, VersionGuardada[]>();
  for (const { reemplazadoEn, tipo, ...f } of filas) {
    const v: VersionGuardada = { ...f, tipo: tipo as TipoDecreto, vigente: reemplazadoEn === null };
    const clave = claveDecreto(v.instrumentoId, v.tipo, v.fechaAnuncio, v.cuota);
    porClave.set(clave, [...(porClave.get(clave) ?? []), v]);
  }
  return porClave;
}

/** El dominio del emisor de las especies de las filas, por id (null si la especie no lo tiene), en una sola consulta con solo `id` y `dominioEmisor`. */
export async function leerDominios(db: Db, instrumentoIds: readonly string[]): Promise<DominiosEmisor> {
  const filas = await db.instrumento.findMany({ where: { id: { in: [...new Set(instrumentoIds)] } }, select: { id: true, dominioEmisor: true } });
  return new Map(filas.map((f) => [f.id, f.dominioEmisor]));
}

async function escribir(tx: Tx, cargaId: string, p: Planificado, llavero: Llavero, registradoPorId: string): Promise<void> {
  const { fila, instrumentoId } = p.resuelto;
  const d = fila.decreto;
  if (p.plan.accion === "SIN_CAMBIOS") return verFila(tx, cargaId, d.linea, p.plan.filaFuenteId);
  if (p.plan.accion === "NUEVA_VERSION") {
    // Primero el retiro: el índice único de la vigente no se puede diferir. La base pone la hora (inv_solo_retiro).
    const { count } = await tx.dividendoDecretado.updateMany({ where: { id: p.plan.retirarId, reemplazadoEn: null }, data: { reemplazadoEn: new Date() } });
    if (count !== 1) throw new ErrorDecretos("CONFLICTO_CONCURRENTE", d.linea);
  }
  const claveNatural = claveNaturalDecreto(instrumentoId, d, p.plan.version);
  const filaFuenteId = await guardarFilaCrudaLibre(tx, { cargaId, tipoFuente: TIPO_FUENTE, claveNatural, filaNo: d.linea, crudo: fila.crudo }, llavero, d.linea);
  await crearDecreto(tx, {
    filaFuenteId, instrumentoId, tipo: d.tipo, valorPorAccion: new Prisma.Decimal(d.valorPorAccion), fechaAnuncio: d.fechaAnuncio, cuota: d.cuota,
    fechaEx: d.fechaEx, fechaPago: d.fechaPago, moneda: d.moneda, referenciaOficial: d.referencia, nota: d.nota, version: p.plan.version, anulada: d.anulada,
    registradoPorId,
  }, d.linea);
}

/**
 * La fila cruda de esta versión. Si su llave natural ya está ocupada por otra fila (alguien la sembró por adelantado: la llave sale
 * de datos públicos), no hay versión que guardar hasta que el dueño la retire de la base: CLAVE_OCUPADA con su línea, un rechazo
 * claro y no un 500. Cualquier otro error sube tal cual.
 */
async function guardarFilaCrudaLibre(tx: Tx, fila: FilaCruda, llavero: Llavero, linea: number): Promise<string> {
  try {
    return await guardarFilaCruda(tx, fila, llavero);
  } catch (error) {
    if (esErrorPrisma(error, CODIGO_UNICIDAD) && esUnicidadDeLaFila(error)) throw new ErrorDecretos("CLAVE_OCUPADA", linea);
    throw error;
  }
}

/** El P2002 es de la llave natural de fila_fuente (tipo de fuente, llave y ocurrencia), no el de la «vista» (fila_de_carga: carga y número). */
function esUnicidadDeLaFila(error: Prisma.PrismaClientKnownRequestError): boolean {
  return JSON.stringify(error.meta?.["target"] ?? "").includes("claveNatural");
}

/**
 * Con el candado tomado, un P2002 aquí (la vigente o la versión ya existen) solo puede venir de un escritor fuera de
 * este camino: CONFLICTO_CONCURRENTE con su línea. Un P2002 en otra tabla (la fila cruda) sería un defecto propio y sube.
 */
async function crearDecreto(tx: Tx, data: Prisma.DividendoDecretadoUncheckedCreateInput, linea: number): Promise<void> {
  try {
    await tx.dividendoDecretado.create({ data, select: { id: true } });
  } catch (error) {
    if (esErrorPrisma(error, CODIGO_UNICIDAD)) throw new ErrorDecretos("CONFLICTO_CONCURRENTE", linea);
    throw error;
  }
}

/** De dónde viene la carga y quién registra cada versión (por omisión: el archivo CSV y quien lo carga). */
export interface OrigenGuardar {
  readonly nombreArchivo: string;
  readonly registradoPorId: string;
}

/**
 * INV-SPEC-18 · F3b: lo que corre DESPUÉS del COMMIT de un guardado APLICADO, con las especies que tocó (un decreto nuevo, una versión o una anulación;
 * no las filas SIN_CAMBIOS) y con el cliente de la base, nunca con la transacción. Un fallo suyo NO revierte ni frena el guardado: el decreto queda,
 * el guardado devuelve éxito y el fallo se registra con la huella `[esperados] origen=decreto … codigo=<CODIGO>`, sin valores, nemotécnicos ni ids.
 */
export type RecalcularTrasGuardar = (db: PrismaClient, instrumentoIds: readonly string[]) => Promise<unknown>;

/**
 * El módulo del recálculo, cargado al llamarlo y no al importar este archivo: lee con módulos «server-only» y quien importa este archivo puede no
 * tener la condición `react-server` de Node. Si no carga, sube MODULO_NO_CARGA, sin el mensaje del import (puede traer rutas, nemotécnicos o valores).
 */
async function cargarRecalculo(): Promise<typeof import("../../esperados/recalcular")> {
  try {
    return await import("../../esperados/recalcular");
  } catch {
    throw new ErrorEsperados("MODULO_NO_CARGA");
  }
}

/** Por omisión: `recalcularEsperados` con origen «decreto», aplicando, y su huella de éxito en el log. */
const recalcularEsperadosTrasGuardar: RecalcularTrasGuardar = async (db, instrumentoIds) => {
  const { recalcularEsperados } = await cargarRecalculo();
  const r = await recalcularEsperados(db, { origen: "decreto", aplicar: true, instrumentoIds });
  console.log(r.huella);
};

export interface EntradaGuardar {
  readonly usuarioId: string;
  readonly sha256: string;
  readonly resueltos: readonly DecretoResuelto[];
  readonly llavero: Llavero;
  readonly origen?: OrigenGuardar;
  /** La versión vigente que vio quien edita, por clave (0 = no había): si cambió, CONFLICTO_CONCURRENTE. */
  readonly esperadas?: ReadonlyMap<string, number>;
  /** Ver `RecalcularTrasGuardar`. Solo se inyecta en pruebas. */
  readonly recalcular?: RecalcularTrasGuardar;
}

export type ResultadoGuardar =
  | { readonly estado: "APLICADO"; readonly cargaId: string; readonly conteos: ConteosDecretos }
  | { readonly estado: "SIN_CAMBIOS"; readonly conteos: ConteosDecretos }
  | { readonly estado: "RECHAZADO"; readonly hallazgos: readonly Hallazgo[] };

/**
 * Quien edita desde un formulario ve una versión de cada cuota (0 si no existía); si la vigente ya no es esa, otra
 * pestaña o carga se adelantó: CONFLICTO_CONCURRENTE, antes de retirar ni escribir nada. Sin `esperadas` (el CLI), no mira.
 */
function exigirEsperadas(e: EntradaGuardar, versiones: ReadonlyMap<string, readonly VersionGuardada[]>): void {
  if (e.esperadas === undefined) return;
  for (const { fila, instrumentoId } of e.resueltos) {
    const d = fila.decreto;
    const clave = claveDecreto(instrumentoId, d.tipo, d.fechaAnuncio, d.cuota);
    const esperada = e.esperadas.get(clave);
    if (esperada === undefined) continue;
    const actual = Math.max(0, ...(versiones.get(clave) ?? []).map((v) => v.version));
    if (actual !== esperada) throw new ErrorDecretos("CONFLICTO_CONCURRENTE", d.linea);
  }
}

/** Lo que devuelve la transacción: el resultado y las especies cuyos decretos se escribieron (para el recálculo posterior). */
interface Transaccion {
  readonly resultado: ResultadoGuardar;
  readonly tocados: readonly string[];
}

const sinTocar = (resultado: ResultadoGuardar): Transaccion => ({ resultado, tocados: [] });

/** Las especies de los decretos que SÍ se escribieron: sin las filas SIN_CAMBIOS. */
const especiesTocadas = (planes: readonly Planificado[]): string[] => [...new Set(planes.filter((p) => p.plan.accion !== "SIN_CAMBIOS").map((p) => p.resuelto.instrumentoId))];

async function enTransaccion(tx: Tx, e: EntradaGuardar): Promise<Transaccion> {
  // Primero el candado consultivo, sin lock_timeout (que también lo cortaría): otra carga de decretos puede tardar más
  // de 10 s (2.000 cambios, unos 21 s); esa espera la acota el timeout de la transacción. Después, lo más que se espera
  // por un candado de tabla (una migración) son 10 s.
  await tomarCandado(tx, TIPO_FUENTE);
  await tx.$executeRaw`SET LOCAL lock_timeout = '10s'`;
  const instrumentoIds = e.resueltos.map((r) => r.instrumentoId);
  const versiones = await leerVersiones(tx, instrumentoIds);
  const dominios = await leerDominios(tx, instrumentoIds);
  exigirEsperadas(e, versiones);
  const { planes, hallazgos } = planificarTodos(e.resueltos, versiones, dominios);
  if (hallazgos.length > 0) return sinTocar({ estado: "RECHAZADO", hallazgos });
  const conteos = contar(planes);
  if (!hayCambios(conteos)) return sinTocar({ estado: "SIN_CAMBIOS", conteos });
  const cargaId = await crearCarga(tx, {
    tipoFuente: TIPO_FUENTE, nombreArchivo: e.origen?.nombreArchivo ?? NOMBRE_ARCHIVO, sha256: e.sha256, usuarioId: e.usuarioId,
    filasTotal: conteos.filas, filasNuevas: conteos.filas - conteos.sinCambios, filasRepetidas: conteos.sinCambios,
  });
  const registradoPorId = e.origen?.registradoPorId ?? e.usuarioId;
  for (const p of planes) await escribir(tx, cargaId, p, e.llavero, registradoPorId);
  // Los constraint triggers diferidos (retiro con sucesora, fila cruda con su decreto) se revisan al confirmar, y un error del COMMIT
  // puede no llegar a quien llama: se fuerzan aquí, para que un rechazo salga como error y no como APLICADO.
  await tx.$executeRaw`SET CONSTRAINTS ALL IMMEDIATE`;
  return { resultado: { estado: "APLICADO", cargaId, conteos }, tocados: especiesTocadas(planes) };
}

/**
 * Después del COMMIT: recalcula los esperados de las especies tocadas. NUNCA lanza: un fallo (o un defecto) del recálculo deja el decreto guardado
 * y se registra con la huella del fallo, que lleva solo el código (el mensaje de un error puede traer nemotécnicos, ids o valores).
 */
async function recalcularEsperadosTras(db: PrismaClient, e: EntradaGuardar, tocados: readonly string[]): Promise<void> {
  try {
    await (e.recalcular ?? recalcularEsperadosTrasGuardar)(db, tocados);
  } catch (error) {
    console.error(huellaDeFallo("decreto", error));
  }
}

/**
 * Aplica las filas ya leídas y resueltas. Los rechazos (CADENA_ROTA, ANULACION_SIN_DECRETO y CONFLICTO_CONCURRENTE)
 * vuelven como RECHAZADO sin haber escrito nada; cualquier otro error sube (puede haber ocurrido al confirmar).
 */
export async function guardarDecretos(db: PrismaClient, e: EntradaGuardar): Promise<ResultadoGuardar> {
  let hecho: Transaccion;
  try {
    hecho = await db.$transaction((tx) => enTransaccion(tx, e), TRANSACCION);
  } catch (error) {
    if (error instanceof ErrorDecretos) return { estado: "RECHAZADO", hallazgos: [{ linea: error.linea, columna: null, codigo: error.codigo }] };
    throw error;
  }
  // INV-SPEC-18: ya con el COMMIT hecho (el decreto es visible para todos), y solo si algo se escribió.
  if (hecho.resultado.estado === "APLICADO") await recalcularEsperadosTras(db, e, hecho.tocados);
  return hecho.resultado;
}
