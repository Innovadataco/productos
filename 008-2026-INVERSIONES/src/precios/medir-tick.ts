/**
 * La medición del tick sobre los cierres (S-TICK): por rango de la tabla inferida (`src/bolsa/tick.ts`), cuántos cierres ENTEROS hay,
 * cuántos son múltiplos del paso, qué porcentaje es y el máximo común divisor. Puro y exacto: no lee la base ni imprime nada.
 * El reporte lleva SOLO conteos y porcentajes (puede correr sobre datos reales): ningún precio, especie ni fecha. Por eso el mcd
 * lleva tope de 1.000: con un solo cierre el mcd exacto sería el precio mismo.
 * El porcentaje se trunca (nunca sube a 100.00 por redondeo) y un rango cumple solo si TODOS sus cierres son múltiplos.
 * Sin ningún cierre entero no hay nada que confirmar: el resultado es SIN_DATOS (no CUMPLE) y el código de salida es 3.
 */
import { Prisma } from "@prisma/client";
import { TABLA_TICK_INFERIDA } from "@/bolsa/tick";

type Decimal = Prisma.Decimal;

/** El tope del mcd que se muestra. */
const TOPE_MCD = 1000n;
/** Con menos cierres que esto el mcd no dice nada (con uno sería el precio mismo): se muestra «-». */
const MIN_CIERRES_PARA_MCD = 3;
const ULTIMA = TABLA_TICK_INFERIDA.length - 1;
const sobre = TABLA_TICK_INFERIDA[ULTIMA]!;

const NOMBRES = ["menos de 5.000", "de 5.000 a menos de 10.000", "de 10.000 a 100.000", "más de 100.000 (sin verificar)"] as const;
/** Los pasos que se prueban: los de la tabla y, sobre lo verificado, el mayor (el que usa el tick en ese borde). */
const PASOS = [...TABLA_TICK_INFERIDA.map((f) => f.paso), sobre.paso] as const;

export interface RangoMedido {
  readonly nombre: string;
  readonly paso: number;
  readonly cierres: number;
  readonly multiplos: number;
  /** Porcentaje truncado a 2 decimales; null si el rango no tiene cierres. */
  readonly pct: string | null;
  /** El mcd de los cierres del rango, con tope de 1.000; null con menos de 3 cierres. */
  readonly mcd: string | null;
  readonly cumple: boolean;
}
export type ResultadoTick = "CUMPLE" | "NO_CUMPLE" | "SIN_DATOS";
export interface Medicion {
  readonly rangos: readonly RangoMedido[];
  /** Cierres enteros (los que entran en la cuenta de los rangos). */
  readonly enteros: number;
  /** Cierres con decimales: quedan fuera de la cuenta de los rangos. */
  readonly noEnteros: number;
  /** Precios de 0 o menos o que no son números: no son cierres. */
  readonly invalidos: number;
  /** Todo lo que llegó: enteros + no enteros + inválidos. */
  readonly total: number;
  /** true solo con al menos un cierre entero y todos los rangos en 100 %. */
  readonly cumple: boolean;
  readonly resultado: ResultadoTick;
}

function rangoDe(p: Decimal): number {
  const i = TABLA_TICK_INFERIDA.findIndex((f, k) => (k === ULTIMA ? p.lte(f.hasta) : p.lt(f.hasta)));
  return i === -1 ? PASOS.length - 1 : i;
}
const mcd = (a: bigint, b: bigint): bigint => (b === 0n ? a : mcd(b, a % b));
const truncado = (m: number, n: number): string => {
  const c = (BigInt(m) * 10000n) / BigInt(n);
  return `${c / 100n}.${String(c % 100n).padStart(2, "0")}`;
};

export function medirTick(precios: readonly Decimal[]): Medicion {
  const enteros: bigint[][] = PASOS.map(() => []);
  let noEnteros = 0;
  let invalidos = 0;
  for (const p of precios) {
    if (!(p instanceof Prisma.Decimal) || !p.isFinite() || !p.gt(0)) invalidos += 1;
    else if (!p.isInteger()) noEnteros += 1;
    else enteros[rangoDe(p)]!.push(BigInt(p.toFixed(0)));
  }
  const rangos = enteros.map((lista, i): RangoMedido => {
    const paso = PASOS[i]!.toNumber();
    const multiplos = lista.filter((v) => v % BigInt(paso) === 0n).length;
    const comun = lista.reduce((g, v) => mcd(g, v), 0n);
    return {
      nombre: NOMBRES[i]!,
      paso,
      cierres: lista.length,
      multiplos,
      pct: lista.length === 0 ? null : truncado(multiplos, lista.length),
      mcd: lista.length < MIN_CIERRES_PARA_MCD ? null : mcd(comun, TOPE_MCD).toString(),
      cumple: multiplos === lista.length,
    };
  });
  const totalEnteros = rangos.reduce((suma, r) => suma + r.cierres, 0);
  const resultado: ResultadoTick = totalEnteros === 0 ? "SIN_DATOS" : rangos.every((r) => r.cumple) ? "CUMPLE" : "NO_CUMPLE";
  return { rangos, enteros: totalEnteros, noEnteros, invalidos, total: precios.length, cumple: resultado === "CUMPLE", resultado };
}

export interface ReporteTick {
  readonly lineas: readonly string[];
  /** 0 si hay cierres enteros y todo rango cumple; 3 si alguno baja del 100 % o no hay ningún cierre entero (SIN_DATOS). */
  readonly codigoSalida: 0 | 3;
}

export function reporteTick(m: Medicion): ReporteTick {
  const lineas = m.rangos.map(
    (r, i) =>
      `rango ${i + 1} · ${r.nombre} · paso ${r.paso} · cierres ${r.cierres} · múltiplos ${r.multiplos} · ${r.pct === null ? "sin cierres" : `${r.pct} %`} · mcd ${r.mcd ?? "-"}`,
  );
  const fraccion = m.total === 0 ? "sin precios" : `${truncado(m.enteros, m.total)} %`;
  return {
    lineas: [
      ...lineas,
      `cierres no enteros (fuera de la cuenta): ${m.noEnteros}`,
      `precios inválidos: ${m.invalidos}`,
      `cierres enteros sobre el total: ${m.enteros} de ${m.total} · ${fraccion}`,
      `resultado · ${m.resultado}`,
    ],
    codigoSalida: m.cumple ? 0 : 3,
  };
}
