/**
 * INV-SPEC-18 · F2 · Compara lo que se debe tener (los objetivos, de calcularEsperado) con lo vigente en la tabla y dice qué se escribe:
 * nuevo, versión, anulado o sin cambios. Idempotente: contenido igual no escribe. Un estado que este módulo no conoce (p. ej. CONFIRMADO, SPEC 20)
 * NO se toca. Puro: empareja por los cuatro campos de la clave natural (instrumento, tipo, anuncio, cuota); `claveDeEsperado` es su sha256.
 */
import { createHash } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { ESTADOS_ESPERADO, TIPO_ESPERADO, type Esperado } from "./tipos";
import { diaIso } from "./trm";

/** Un esperado vigente en la tabla: su clave (sha256 de [tipo, instrumentoId, tipoDividendo, fechaAnuncio, cuota], SIN versión) y su versión. */
export type EsperadoGuardado = Omit<Esperado, "estado"> & {
  /** Un texto: la tabla puede traer estados que este módulo no conoce todavía (CONFIRMADO, de la SPEC 20). */
  readonly estado: string;
  readonly clave: string;
  readonly version: number;
};

export type TipoEscritura = "NUEVO" | "VERSION" | "ANULADO";

export interface Escritura {
  readonly tipo: TipoEscritura;
  readonly clave: string;
  /** La versión que se inserta: 1 si es nuevo; la vigente + 1 si no. */
  readonly version: number;
  /** La versión vigente que se retira al insertar esta; null si es nuevo. */
  readonly retira: number | null;
  readonly esperado: Esperado;
}

export interface ConteosPlan {
  readonly nuevos: number;
  readonly versiones: number;
  readonly anulados: number;
  readonly sinCambios: number;
  /** De lo que se escribe. */
  readonly provisionales: number;
  /** De lo que se escribe. */
  readonly revisar: number;
  /** Vigentes en un estado desconocido: no se tocan. */
  readonly intactos: number;
}

export interface Plan {
  readonly escrituras: readonly Escritura[];
  readonly conteos: ConteosPlan;
}

type ClaveNatural = Pick<Esperado, "instrumentoId" | "tipoDividendo" | "fechaAnuncio" | "cuota">;

/** Los campos de la clave natural, en orden y con la fecha como día: el JSON evita que dos campos distintos den el mismo texto. */
const camposDeClave = (c: ClaveNatural): readonly [string, string, string, number] => [c.instrumentoId, c.tipoDividendo, diaIso(c.fechaAnuncio), c.cuota];

/** sha256 en hexadecimal (64) de [TIPO_ESPERADO, instrumentoId, tipoDividendo, fechaAnuncio, cuota]. Sin la versión. */
export function claveDeEsperado(c: ClaveNatural): string {
  return createHash("sha256").update(JSON.stringify([TIPO_ESPERADO, ...camposDeClave(c)])).digest("hex");
}

/** Con qué se empareja un objetivo con lo vigente: la clave natural, no la clave sha256 guardada. */
const llaveNatural = (c: ClaveNatural): string => JSON.stringify(camposDeClave(c));

// ───────────── Igualdad de contenido ─────────────

const mismaFecha = (a: Date | null, b: Date | null): boolean => (a === null || b === null ? a === b : a.getTime() === b.getTime());
/** Igual en valor, sin importar la escala (1050 = 1050,00). */
const mismoMonto = (a: Prisma.Decimal | null, b: Prisma.Decimal | null): boolean => (a === null || b === null ? a === b : a.eq(b));

/**
 * ¿Dos esperados dicen lo mismo? Compara lo que se guarda y lo que hace cambiar un monto. Las etiquetas no entran: salen de
 * `provisional`, `trmDesde` y `retencionOrigen`, que sí se comparan.
 */
function mismoContenido(a: Esperado, b: Esperado): boolean {
  return (
    a.estado === b.estado && a.motivo === b.motivo &&
    a.decretoId === b.decretoId && a.decretoVersion === b.decretoVersion && a.monedaDecreto === b.monedaDecreto &&
    mismoMonto(a.valorPorAccion, b.valorPorAccion) && mismaFecha(a.fechaDerecho, b.fechaDerecho) && mismaFecha(a.fechaPago, b.fechaPago) &&
    a.cantidad === b.cantidad && a.cantidadFija === b.cantidadFija &&
    mismoMonto(a.bruto, b.bruto) && mismoMonto(a.brutoCop, b.brutoCop) && mismoMonto(a.retencionCop, b.retencionCop) && mismoMonto(a.netoCop, b.netoCop) &&
    a.retencionOrigen === b.retencionOrigen && mismoMonto(a.retencionTasa, b.retencionTasa) &&
    mismoMonto(a.trmValor, b.trmValor) && mismaFecha(a.trmDesde, b.trmDesde) && a.provisional === b.provisional
  );
}

// ───────────── Plan ─────────────

const SIN_CONTEOS: ConteosPlan = { nuevos: 0, versiones: 0, anulados: 0, sinCambios: 0, provisionales: 0, revisar: 0, intactos: 0 };

/**
 * De varias filas vigentes de una misma clave (la tabla guarda una sola) cuenta la de mayor versión. El mapa es local y no sale
 * de la función: copiarlo en cada paso costaría O(n²) con miles de filas.
 */
function vigentesPorLlave(vigentes: readonly EsperadoGuardado[]): ReadonlyMap<string, EsperadoGuardado> {
  const porLlave = new Map<string, EsperadoGuardado>();
  for (const v of vigentes) {
    const llave = llaveNatural(v);
    const actual = porLlave.get(llave);
    if (actual === undefined || v.version > actual.version) porLlave.set(llave, v);
  }
  return porLlave;
}

/** Una sola escritura (o ninguna) para un objetivo, contra su vigente. */
function escribirUno(objetivo: Esperado, vigente: EsperadoGuardado | undefined): Escritura | "INTACTO" | null {
  if (vigente === undefined) return { tipo: "NUEVO", clave: claveDeEsperado(objetivo), version: 1, retira: null, esperado: objetivo };
  if (!(ESTADOS_ESPERADO as readonly string[]).includes(vigente.estado)) return "INTACTO";
  if (mismoContenido(objetivo, { ...vigente, estado: vigente.estado as Esperado["estado"] })) return null;
  return { tipo: objetivo.estado === "ANULADO" ? "ANULADO" : "VERSION", clave: vigente.clave, version: vigente.version + 1, retira: vigente.version, esperado: objetivo };
}

function sumar(c: ConteosPlan, r: Escritura | "INTACTO" | null): ConteosPlan {
  if (r === null) return { ...c, sinCambios: c.sinCambios + 1 };
  if (r === "INTACTO") return { ...c, intactos: c.intactos + 1 };
  return {
    ...c,
    nuevos: c.nuevos + (r.tipo === "NUEVO" ? 1 : 0),
    versiones: c.versiones + (r.tipo === "VERSION" ? 1 : 0),
    anulados: c.anulados + (r.tipo === "ANULADO" ? 1 : 0),
    provisionales: c.provisionales + (r.esperado.provisional ? 1 : 0),
    revisar: c.revisar + (r.esperado.estado === "REVISAR" ? 1 : 0),
  };
}

/** Dos objetivos de la misma clave natural serían dos versiones vigentes a la vez: es un error de quien llama. */
function exigirClavesUnicas(objetivos: readonly Esperado[]): void {
  if (new Set(objetivos.map(llaveNatural)).size !== objetivos.length) throw new RangeError("Dos objetivos con la misma clave natural.");
}

export function planificar(objetivos: readonly Esperado[], vigentes: readonly EsperadoGuardado[]): Plan {
  exigirClavesUnicas(objetivos);
  const porLlave = vigentesPorLlave(vigentes);
  const resultados = objetivos.map((o) => escribirUno(o, porLlave.get(llaveNatural(o))));
  return {
    escrituras: resultados.filter((r): r is Escritura => r !== null && r !== "INTACTO"),
    conteos: resultados.reduce(sumar, SIN_CONTEOS),
  };
}
