/**
 * El cálculo puro de las posiciones vivas por especie (INV-SPEC-12): lo comprado o recibido menos lo vendido, y su costo. Sin base de datos
 * ni `server-only` (HOJA-SEC B1): lo que lee la base está en src/lotes/posiciones.ts, que reexporta todo esto.
 */
import { Prisma } from "@prisma/client";
import { costoAbiertoConComisionDe } from "./costo";
import { primerRechazo, ventasSinCuadrar } from "./coherencia";
import type { Asignacion, LoteFifo, VentaFifo } from "./tipos";

export interface Posicion {
  readonly instrumentoId: string;
  readonly nemotecnico: string | null;
  readonly cantidad: bigint;
  /** Costo de lo que queda (sin comisiones), según el lote: Trii o el portal de A&V. */
  readonly costoVivo: Prisma.Decimal;
  /**
   * Lo que queda, CON la comisión de compra de las acciones que quedan (src/lotes/costo.ts). Solo para mostrar (el simulador y el costo promedio
   * de la hoja y del tablero): ni la ganancia ni el cuadre lo usan. null si la lectura no pidió la comisión de los lotes (`LoteLeido.comision`
   * ausente): nunca se da por cero. La lectura de `posiciones()` la pide solo con `conComision` (el rol de la IA no puede leer esa columna).
   */
  readonly costoVivoConComision: Prisma.Decimal | null;
  readonly lotesVivos: number;
}

export interface ResultadoPosiciones {
  readonly posiciones: Posicion[];
  /**
   * Especies que quedan fuera hasta resolverse: con ventas sin asignar (VENTA_SIN_LOTES) o con asignaciones
   * que no cuadran con sus lotes y ventas (la misma regla que aplica la construcción, src/lotes/coherencia.ts).
   * Así una bloqueada inválida ya guardada nunca produce una posición negativa ni un costo vivo negativo.
   */
  readonly especiesIncompletas: readonly string[];
}

export interface LoteLeido extends LoteFifo {
  /** La comisión de compra del lote (0 en un lote de escisión). Ausente = no se leyó: el costo con comisión de la especie queda en null. */
  readonly comision?: Prisma.Decimal;
  readonly instrumentoId: string;
  readonly nemotecnico: string | null;
}

export interface VentaLeida extends VentaFifo {
  readonly instrumentoId: string;
}

export interface AsignacionLeida extends Asignacion {
  readonly especieLote: string;
  readonly especieVenta: string;
}

/** Lo que lee `posiciones()` y lo que necesita `calcularPosiciones`: lotes, ventas aprobadas y asignaciones. */
export interface Leido {
  readonly lotes: readonly LoteLeido[];
  readonly ventas: readonly VentaLeida[];
  readonly asignaciones: readonly AsignacionLeida[];
}

/** Agrupa por especie; una fila puede caer en dos especies (las de una asignación cruzada). */
function agrupar<T>(filas: readonly T[], especies: (x: T) => readonly string[]): Map<string, T[]> {
  const m = new Map<string, T[]>();
  for (const x of filas) {
    for (const e of new Set(especies(x))) {
      const lista = m.get(e);
      if (lista) lista.push(x);
      else m.set(e, [x]);
    }
  }
  return m;
}

/** Especies cuyas asignaciones no cuadran (regla de coherencia) o con ventas que no quedan asignadas exactas. */
function especiesSinCuadrar(d: Leido): Set<string> {
  const lotes = agrupar(d.lotes, (l) => [l.instrumentoId]);
  const ventas = agrupar(d.ventas, (v) => [v.instrumentoId]);
  const asignaciones = agrupar(d.asignaciones, (a) => [a.especieLote, a.especieVenta]);
  const especies = new Set([...lotes.keys(), ...ventas.keys(), ...asignaciones.keys()]);
  return new Set(
    [...especies].filter((e) => {
      const [l, v, a] = [lotes.get(e) ?? [], ventas.get(e) ?? [], asignaciones.get(e) ?? []];
      return primerRechazo(l, v, a) !== null || ventasSinCuadrar(v, a).length > 0;
    }),
  );
}

interface Acumulado {
  readonly nemotecnico: string | null;
  readonly cantidad: bigint;
  readonly costo: Prisma.Decimal;
  readonly costoConComision: Prisma.Decimal | null;
  readonly vivos: number;
}

/** Suma al costo con comisión de la especie el de lo que queda del lote; null (no se leyó la comisión) se queda en null. */
function sumarConComision(actual: Prisma.Decimal | null, l: LoteLeido, sinComisionQueQueda: Prisma.Decimal, queda: bigint): Prisma.Decimal | null {
  if (actual === null || l.comision === undefined) return null;
  return actual.add(costoAbiertoConComisionDe(sinComisionQueQueda, { comision: l.comision, cantidad: l.cantidad }, queda));
}

/** Suma por especie lo que queda de cada lote. Un lote agotado no aporta costo (lo que le sobre es redondeo). */
function acumular(d: Leido): Map<string, Acumulado> {
  const vendidoPorLote = new Map<string, { cantidad: bigint; costo: Prisma.Decimal }>();
  for (const a of d.asignaciones) {
    const previo = vendidoPorLote.get(a.loteId) ?? { cantidad: 0n, costo: new Prisma.Decimal(0) };
    vendidoPorLote.set(a.loteId, { cantidad: previo.cantidad + a.cantidad, costo: previo.costo.add(a.costoBase) });
  }
  const porEspecie = new Map<string, Acumulado>();
  for (const l of d.lotes) {
    const vendido = vendidoPorLote.get(l.id) ?? { cantidad: 0n, costo: new Prisma.Decimal(0) };
    const queda = l.cantidad - vendido.cantidad;
    const actual = porEspecie.get(l.instrumentoId) ?? { nemotecnico: l.nemotecnico, cantidad: 0n, costo: new Prisma.Decimal(0), costoConComision: new Prisma.Decimal(0), vivos: 0 };
    const sinComisionQueQueda = l.costo.sub(vendido.costo);
    porEspecie.set(l.instrumentoId, {
      ...actual,
      cantidad: actual.cantidad + queda,
      costo: queda > 0n ? actual.costo.add(sinComisionQueQueda) : actual.costo,
      costoConComision: queda > 0n ? sumarConComision(actual.costoConComision, l, sinComisionQueQueda, queda) : actual.costoConComision,
      vivos: actual.vivos + (queda > 0n ? 1 : 0),
    });
  }
  return porEspecie;
}

/**
 * Posiciones con cantidad > 0, puro sobre lo leído. Las especies incompletas quedan fuera y se informan. Una lectura de UNA
 * especie (sus lotes, sus ventas y las asignaciones que la tocan) da para ella lo mismo que la lectura de todas.
 */
export function calcularPosiciones(d: Leido): ResultadoPosiciones {
  const incompletas = especiesSinCuadrar(d);
  const lista = [...acumular(d).entries()]
    .filter(([id, p]) => p.cantidad > 0n && !incompletas.has(id))
    .map(([instrumentoId, p]) => ({ instrumentoId, nemotecnico: p.nemotecnico, cantidad: p.cantidad, costoVivo: p.costo, costoVivoConComision: p.costoConComision, lotesVivos: p.vivos }))
    .sort((a, b) => (a.nemotecnico ?? "").localeCompare(b.nemotecnico ?? ""));
  return { posiciones: lista, especiesIncompletas: [...incompletas].sort() };
}
