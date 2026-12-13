/**
 * El abanico de la pantalla de proyecciones (frente proyecciones-pantalla). Puro.
 * - Eje: los días de la historia mensual antes de hoy, hoy y un día por mes proyectado (hoy + m meses, al final del mes
 *   si ese día no existe). El mes m del motor termina en la rueda round(m · ruedasPorMes): la fecha es aproximada y
 *   la pantalla la nombra «Mes m».
 * - Series: la historia solo antes de hoy y la proyección desde hoy; nunca una línea que las una.
 * - Plano: 6 curvas × 121 meses para interpolar un resultado hacia el siguiente aunque cambie el horizonte; más allá
 *   del horizonte se repite el último mes (el abanico crece o se recoge desde ahí, sin saltar).
 */
import type { Banda, SerieTiempo, Tono } from "@/app/_graficas";
import type { PuntoHistoria } from "./historia";
import { HORIZONTE_MAX_MESES } from "./opciones";
import type { PuntoVista } from "./vista";

const DIA_ISO = /^(\d{4})-(\d{2})-(\d{2})$/;
const dos = (n: number) => String(n).padStart(2, "0");

export function sumarMeses(dia: string, meses: number): string {
  const m = DIA_ISO.exec(dia);
  if (!m) return dia;
  const total = Number(m[1]) * 12 + (Number(m[2]) - 1) + meses;
  const [anio, mes] = [Math.floor(total / 12), total % 12];
  const ultimo = new Date(Date.UTC(anio, mes + 1, 0)).getUTCDate();
  return `${anio}-${dos(mes + 1)}-${dos(Math.min(Number(m[3]), ultimo))}`;
}

type Curva = readonly (number | null)[];

export interface Abanico {
  readonly dias: readonly string[];
  readonly indiceHoy: number;
  /** El mes proyectado de cada día; null en la historia. */
  readonly mes: readonly (number | null)[];
  readonly real: Curva;
  readonly p5: Curva;
  readonly p25: Curva;
  readonly p50: Curva;
  readonly p75: Curva;
  readonly p95: Curva;
  readonly aportado: Curva;
}

export const CURVAS = ["p5", "p25", "p50", "p75", "p95", "aportado"] as const;
export type NombreCurva = (typeof CURVAS)[number];
export type Curvas = Readonly<Record<NombreCurva, readonly number[]>>;

/** Una curva solo existe si TODOS los puntos la traen; si no (la hoja de vida no lleva p25, p75 ni lo aportado), queda vacía y se dibuja como null. */
const curvaDe = (puntos: readonly PuntoDelAbanico[], c: NombreCurva): number[] => {
  const valores = puntos.map((p) => p[c]);
  return valores.every((v): v is number => v !== undefined) ? valores : [];
};

const curvasDe = (puntos: readonly PuntoDelAbanico[]): Curvas => Object.fromEntries(CURVAS.map((c) => [c, curvaDe(puntos, c)])) as Record<NombreCurva, number[]>;

/** Lo único que el abanico exige de un punto: el mes y p5, p50 y p95. Las otras curvas (p25, p75, lo aportado) son de quien las tenga. */
export type PuntoDelAbanico = Pick<PuntoVista, "mes" | "p5" | "p50" | "p95"> & Partial<Pick<PuntoVista, "p25" | "p75" | "aportado">>;

/** De la vista, lo único que el abanico lee: el día de «Hoy» y los puntos (la hoja de vida de la acción arma solo esto). */
export interface VistaDelAbanico {
  readonly hoy: string;
  readonly puntos: readonly PuntoDelAbanico[];
}

/** El abanico de la historia y una proyección; `curvas` (de la interpolación) reemplaza los valores proyectados. */
export function armarAbanico(historia: readonly PuntoHistoria[], vista: VistaDelAbanico, curvas: Curvas = curvasDe(vista.puntos)): Abanico {
  const previa = historia.filter((p) => p.dia < vista.hoy);
  const enHoy = historia.find((p) => p.dia === vista.hoy) ?? null;
  const meses = vista.puntos.map((p) => p.mes);
  const dias = [...previa.map((p) => p.dia), ...meses.map((m) => sumarMeses(vista.hoy, m))];
  const antes = previa.length;
  const vacia = (): (number | null)[] => Array<number | null>(antes).fill(null);
  const proyectada = (c: NombreCurva): Curva => [...vacia(), ...meses.map((_, k) => curvas[c][k] ?? null)];
  const real = meses.length === 0 ? previa.map((p) => p.valor) : [...previa.map((p) => p.valor), enHoy?.valor ?? null, ...meses.slice(1).map(() => null)];
  return {
    dias, indiceHoy: antes, mes: [...vacia(), ...meses], real,
    p5: proyectada("p5"), p25: proyectada("p25"), p50: proyectada("p50"), p75: proyectada("p75"), p95: proyectada("p95"), aportado: proyectada("aportado"),
  };
}

export interface OpcionesDeCapas {
  /** La línea punteada de lo aportado (solo la proyección de una cartera con aportes). */
  readonly aportado: boolean;
  /** La banda interior P25–P75, además de P5–P95. */
  readonly interior: boolean;
  /** El tono de las bandas. */
  readonly tonoBanda: Tono;
  /** Cómo se llama la serie de la historia; por omisión «Valor real». */
  readonly nombreReal?: string;
}

/**
 * Lo que el abanico dibuja, en UN solo lugar (/proyecciones y la hoja de vida de la acción lo usan): la serie real, la mediana y, si se
 * pide, lo aportado; la banda P5–P95 y, si se pide, la interior P25–P75. Quien no pide lo aportado ni la interior no necesita
 * esas curvas en el abanico.
 */
export function capasDelAbanico(a: Abanico, { aportado, interior, tonoBanda, nombreReal = "Valor real" }: OpcionesDeCapas): { readonly series: SerieTiempo[]; readonly bandas: Banda[] } {
  const series: SerieTiempo[] = [
    { id: "real", nombre: nombreReal, tono: "valor", valores: a.real },
    { id: "p50", nombre: "Mediana", tono: "c1", valores: a.p50 },
    ...(aportado ? [{ id: "aportado", nombre: "Lo aportado", tono: "costo", valores: a.aportado, trazo: "punteado" } satisfies SerieTiempo] : []),
  ];
  const bandas: Banda[] = [
    { id: "p5-p95", nombre: "P5–P95", tono: tonoBanda, intensidad: "suave", bajo: a.p5, alto: a.p95, degradado: true },
    ...(interior ? [{ id: "p25-p75", nombre: "P25–P75", tono: tonoBanda, intensidad: "media", bajo: a.p25, alto: a.p75, degradado: true } satisfies Banda] : []),
  ];
  return { series, bandas };
}

export const MESES_PLANO = HORIZONTE_MAX_MESES + 1;

/** Las 6 curvas en un arreglo de tamaño fijo, cada una extendida con su último mes. Sin puntos, ceros. */
export function aPlano(puntos: readonly PuntoVista[]): number[] {
  const plano: number[] = [];
  for (const c of CURVAS) {
    const ultimo = puntos.at(-1)?.[c] ?? 0;
    for (let m = 0; m < MESES_PLANO; m += 1) plano.push(puntos[m]?.[c] ?? ultimo);
  }
  return plano;
}

/** Las curvas del horizonte pedido (0…horizonte) desde un plano. */
export function dePlano(plano: readonly number[], horizonte: number): Curvas {
  const n = Math.min(horizonte, MESES_PLANO - 1) + 1;
  return Object.fromEntries(CURVAS.map((c, k) => [c, plano.slice(k * MESES_PLANO, k * MESES_PLANO + n)])) as Record<NombreCurva, number[]>;
}
