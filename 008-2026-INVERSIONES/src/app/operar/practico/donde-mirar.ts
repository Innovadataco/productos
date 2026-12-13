/**
 * «Dónde mirar» del resultado práctico: los puntos que cambian de rango con la operación, en palabras simples, con la
 * importancia en TEXTO (el borde de color solo la apoya). A lo más MAX_ITEMS_MIRAR; el resto está en «Ver detalle». Las
 * reglas tocadas o en su nivel van en «Su plan dice», no aquí. Cada frase es un dato (qué cambia y de qué rango a cuál), sin
 * valorar la operación ni indicar qué hacer; no lleva ids. La palabra de cada rango es la del catálogo (ETIQUETA_RANGO). Puro.
 */
import { ETIQUETA_RANGO } from "@/analisis/puntos/etiquetas";
import { TRAMOS, type Tramo } from "@/analisis/puntos/rangos";
import type { ClavePunto, Importancia, LadoDelCambio, PuntoCambio, Rango } from "@/analisis/puntos/tipos";
import { redondear } from "@/analisis/numeros";
import { pctEs, porcentajeEs } from "@/operar/analisis/texto";
import { Prisma } from "@prisma/client";
import type { ItemMirar, NivelMirar } from "./tipos";

export const MAX_ITEMS_MIRAR = 3;
const OTRA = "otra especie";
const OTRO_RANGO = "otro rango";
const VACIO = "Con esta operación ninguna medida cambia de nivel";
/** El vacío cuando solo hubo cambios de reglas del plan (la familia lo ve; el dueño ya no lo recibe ni lo guarda: `claves-del-plan.ts` lo vigila con este mismo texto). */
export const VACIO_SOLO_REGLAS = "Fuera de las reglas de su plan, ninguna medida cambia de nivel con esta operación";
const DE_SU_PLAN: ReadonlySet<ClavePunto> = new Set(["REGLA_TOCADA", "REGLA_EN_EL_NIVEL"]);
/** D-039 fase 1 · todo cambio que sale de las reglas del plan: al DUEÑO no se le cuenta ni se le guarda (la familia los sigue viendo). */
export const CAMBIOS_DE_REGLAS: ReadonlySet<ClavePunto> = new Set(["REGLA_TOCADA", "REGLA_EN_EL_NIVEL", "REGLA_DISTANCIA"]);
const NIVEL: Readonly<Record<Importancia, NivelMirar>> = { ALTA: "alta", MEDIA: "media", BAJA: "baja" };
const IMPORTANCIA: Readonly<Record<Importancia, string>> = { ALTA: "Importancia alta", MEDIA: "Importancia media", BAJA: "Importancia baja" };

/** Entre « »: sin las comillas del propio nombre, que romperían la etiqueta. */
const entreComillas = (nombre: string): string => `«${nombre.replace(/[«»]/g, "")}»`;

const palabra = (clave: ClavePunto, lado: LadoDelCambio | null): string => (lado === null ? OTRO_RANGO : (ETIQUETA_RANGO[clave][lado.rango] ?? OTRO_RANGO));

// ───────────── Cifras: las del punto (`medido`) y los bordes de los tramos; nada se inventa ─────────────
/** La cifra del lado, redondeada con la misma función que `rangoDe` (así no cae en otro tramo al mostrarla). */
const cifra = (l: LadoDelCambio): number => redondear(l.medido);
function tramoDe(clave: ClavePunto, l: LadoDelCambio): Tramo {
  const tramo = TRAMOS[clave].find((t) => t.rango === l.rango);
  if (tramo === undefined) throw new RangeError(`El rango ${l.rango} no es de ${clave}.`);
  return tramo;
}
const primerTramo = (clave: ClavePunto): Tramo => TRAMOS[clave][0]!;
const sinCeros = (x: number): string => porcentajeEs(String(Number(x.toFixed(2))));
/** Un borde de tramo en % sin decimales de más: «25 %», «2,5 %». */
const pctBorde = (fraccion: number): string => `${sinCeros(redondear(fraccion) * 100)} %`;
const vecesDe = (x: number): string => `${porcentajeEs(x.toFixed(2))} veces`;
/** «N de cada 100»: la mitad hacia arriba, sobre la cifra ya redondeada. */
const deCada100 = (x: number): string => new Prisma.Decimal(x).mul(100).toDecimalPlaces(0, Prisma.Decimal.ROUND_HALF_UP).toFixed(0);
/** Lo que queda por debajo del primer tramo: «25 %» (el borde cuenta: «o menos») o «menos de 5 %» (el borde ya es del tramo). */
const bajoElBorde = (t: Tramo, texto: string): string => (t.estricto ? `${texto} o menos` : `menos de ${texto}`);

const CONCENTRADAS: Readonly<Partial<Record<Rango, string>>> = { MODERADA: "algo concentradas", ELEVADA: "muy concentradas" };
const concentradas = (l: LadoDelCambio): string => CONCENTRADAS[l.rango] ?? OTRO_RANGO;

function fraseDePeso(c: PuntoCambio, n: string): string {
  const clave = c.clave;
  const primero = primerTramo(clave);
  const a = c.antes;
  const d = c.despues;
  switch (c.cambio) {
    case "APARECE":
      return `${n} sería más del ${pctBorde(tramoDe(clave, d!).limite)} de sus acciones (hoy está en ${bajoElBorde(primero, pctBorde(primero.limite))})`;
    case "DESAPARECE":
      return `${n} quedaría en ${bajoElBorde(primero, pctBorde(primero.limite))} de sus acciones (hoy ${pctEs(cifra(a!))})`;
    default:
      return `${n} pasaría de ${pctEs(cifra(a!))} a ${pctEs(cifra(d!))} de sus acciones`;
  }
}

function fraseDeConcentracion(c: PuntoCambio): string {
  switch (c.cambio) {
    case "APARECE":
      return `Sus acciones quedarían ${concentradas(c.despues!)} en pocas especies`;
    case "DESAPARECE":
      return `Sus acciones dejarían de estar ${concentradas(c.antes!)} en pocas especies`;
    default:
      return `Sus acciones pasarían de ${concentradas(c.antes!)} a ${concentradas(c.despues!)} en pocas especies`;
  }
}

function fraseDeContribucion(c: PuntoCambio, n: string): string {
  const primero = primerTramo(c.clave);
  switch (c.cambio) {
    case "APARECE":
      return `${n} movería su portafolio ${vecesDe(cifra(c.despues!))} lo que pesa (hoy, ${bajoElBorde(primero, vecesDe(primero.limite))})`;
    case "DESAPARECE":
      return `${n} dejaría de mover su portafolio ${vecesDe(primero.limite)} o más lo que pesa (hoy ${vecesDe(cifra(c.antes!))})`;
    default:
      return `${n} pasaría de mover su portafolio ${vecesDe(cifra(c.antes!))} lo que pesa a ${vecesDe(cifra(c.despues!))}`;
  }
}

function fraseDeCaida(c: PuntoCambio, n: string): string {
  const primero = primerTramo(c.clave);
  const inicio = `Si ${n} cae como en su mayor caída registrada,`;
  switch (c.cambio) {
    case "APARECE":
      return `${inicio} usted perdería ${pctEs(cifra(c.despues!))} del total de sus acciones (hoy, ${bajoElBorde(primero, pctBorde(primero.limite))})`;
    case "DESAPARECE":
      return `${inicio} usted perdería ${bajoElBorde(primero, pctBorde(primero.limite))} del total de sus acciones (hoy ${pctEs(cifra(c.antes!))})`;
    default:
      return `${inicio} pasaría de perder ${pctEs(cifra(c.antes!))} a perder ${pctEs(cifra(c.despues!))} del total de sus acciones`;
  }
}

/** Contra lo que tiene HOY en su portafolio (el valor de partida de los escenarios, a 12 meses), nunca contra «lo aportado». */
function fraseDeProbabilidad(c: PuntoCambio): string {
  const primero = primerTramo(c.clave);
  const fin = "escenarios, a 12 meses terminaría con menos de lo que tiene hoy en su portafolio";
  const hoy = c.antes === null ? bajoElBorde(primero, deCada100(primero.limite)) : deCada100(cifra(c.antes));
  const cuantos = c.despues === null ? bajoElBorde(primero, deCada100(primero.limite)) : deCada100(cifra(c.despues));
  return `En ${cuantos} de cada 100 ${fin} (hoy, ${hoy} de cada 100)`;
}

function fraseDeRegla(c: PuntoCambio, n: string): string {
  const s = `El precio límite frente al nivel de la regla de ${n}`;
  const antes = palabra(c.clave, c.antes);
  const despues = palabra(c.clave, c.despues);
  switch (c.cambio) {
    case "APARECE":
      return `${s} queda ${despues}`;
    case "DESAPARECE":
      return `${s} deja de quedar ${antes}`;
    case "SUBE":
      return `${s} sube de ${antes} a ${despues}`;
    default:
      return `${s} baja de ${antes} a ${despues}`;
  }
}

function frase(c: PuntoCambio, nombres: ReadonlyMap<string, string>): string {
  const id = c.sujeto.tipo === "PORTAFOLIO" ? undefined : nombres.get(c.sujeto.instrumentoId);
  const n = entreComillas(id ?? OTRA);
  switch (c.clave) {
    case "PESO_ESPECIE":
      return fraseDePeso(c, n);
    case "PUNTO_CONCENTRACION":
      return fraseDeConcentracion(c);
    case "PUNTO_CONTRIBUCION_RIESGO":
      return fraseDeContribucion(c, n);
    case "PUNTO_EFECTO_CAIDA":
      return fraseDeCaida(c, n);
    case "PROBABILIDAD_BAJO_APORTADO":
      return fraseDeProbabilidad(c);
    default:
      return fraseDeRegla(c, n);
  }
}

export interface DondeMirar {
  readonly items: readonly ItemMirar[];
  readonly mas: string | null;
  readonly vacio: string | null;
}

/** En el orden recibido (ya viene del más al menos importante de `cambiosDeLaOperacion`). */
export function itemsDondeMirar(cambios: readonly PuntoCambio[], nombres: ReadonlyMap<string, string>): DondeMirar {
  const propios = cambios.filter((c) => !DE_SU_PLAN.has(c.clave));
  const items = propios.slice(0, MAX_ITEMS_MIRAR).map((c): ItemMirar => ({ nivel: NIVEL[c.importancia], importancia: IMPORTANCIA[c.importancia], frase: frase(c, nombres) }));
  // «Ver detalle» lista todos los cambios, también los de las reglas de su plan: el número cuenta lo que no se muestra aquí.
  const resto = cambios.length - items.length;
  const vacio = items.length > 0 ? null : cambios.length === 0 ? VACIO : VACIO_SOLO_REGLAS;
  return { items, mas: resto > 0 ? `y ${resto} más en Ver detalle` : null, vacio };
}
