/**
 * Marcas de hechos (compra, venta, dividendo) y líneas de nivel sobre la gráfica de tiempo. Puro: ubica cada hecho en su
 * rueda y arma sus textos; el componente solo los pinta. El color dice el tipo (verde, rojo, gris) y la forma y el texto
 * también, para que nunca dependa solo del color.
 */
import type { DiaIso, LineaNivel, LineaVertical, MarcaEvento, Tono, TipoMarca } from "./tipos";

export const FORMA: Readonly<Record<TipoMarca, string>> = { compra: "▲", venta: "▼", dividendo: "●" };
export const TONO_MARCA: Readonly<Record<TipoMarca, Tono>> = { compra: "gana", venta: "pierde", dividendo: "neutro" };
const NOMBRE: Readonly<Record<TipoMarca, string>> = { compra: "Compra", venta: "Venta", dividendo: "Dividendo, fecha ex" };

const DIA_ISO = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Índice de la rueda de `dias` (ascendente) donde cae un día: la del mismo día o, si no hubo rueda, la siguiente.
 * null = fuera de la serie (antes de la primera rueda, después de la última, serie vacía o día que no es AAAA-MM-DD).
 */
export function indiceDeRueda(dias: readonly DiaIso[], dia: DiaIso): number | null {
  if (!DIA_ISO.test(dia) || dias.length === 0 || dia < dias[0]! || dia > dias[dias.length - 1]!) return null;
  let lo = 0;
  let hi = dias.length - 1;
  while (lo < hi) {
    const medio = (lo + hi) >> 1;
    if (dias[medio]! < dia) lo = medio + 1;
    else hi = medio;
  }
  return lo;
}

export interface MarcaUbicada { readonly marca: MarcaEvento; readonly indice: number }

/** Las marcas que caen en la serie (con su índice) y las que quedan fuera, cada grupo en el orden recibido. */
export function ubicarMarcas(dias: readonly DiaIso[], marcas: readonly MarcaEvento[] | undefined): { readonly ubicadas: readonly MarcaUbicada[]; readonly fuera: readonly MarcaEvento[] } {
  const ubicadas: MarcaUbicada[] = [];
  const fuera: MarcaEvento[] = [];
  for (const marca of marcas ?? []) {
    const indice = indiceDeRueda(dias, marca.dia);
    if (indice === null) fuera.push(marca);
    else ubicadas.push({ marca, indice });
  }
  return { ubicadas, fuera };
}

const ETIQUETA_PRECIO = "precio";

/** Cómo se rotula el valor de la marca: «precio» salvo que traiga su `etiquetaPrecio` («por acción» en el dividendo). */
export const etiquetaDe = (m: MarcaEvento): string => m.etiquetaPrecio ?? ETIQUETA_PRECIO;

/** Lo mismo con la primera letra en mayúscula, para el detalle («Por acción», «Precio»). */
export const etiquetaDetalle = (m: MarcaEvento): string => {
  const e = etiquetaDe(m);
  return e.charAt(0).toUpperCase() + e.slice(1);
};

export const nombreMarca = (tipo: TipoMarca): string => NOMBRE[tipo];

/** «Venta del 6-jun-2026: cantidad 40, precio $ 1.110, resultado +$ 350» (lo que no hay, no se escribe). */
export function textoMarca(m: MarcaEvento, formatoDia: (dia: DiaIso) => string): string {
  const partes = [
    m.cantidad === undefined ? null : `cantidad ${m.cantidad}`,
    m.precio === undefined ? null : `${etiquetaDe(m)} ${m.precio}`,
    m.resultado === undefined ? null : `resultado ${m.resultado}`,
  ].filter((x): x is string => x !== null);
  const cabeza = `${NOMBRE[m.tipo]} del ${formatoDia(m.dia)}`;
  return partes.length === 0 ? cabeza : `${cabeza}: ${partes.join(", ")}`;
}

/** Separación vertical entre dos hechos de la misma rueda (cuando no se conoce el ancho), en px: el área de toque de una marca. */
export const APILADO = 24;
/** A menos de esto en x (px), dos marcas se agrupan en una con contador. */
export const MINIMO_ENTRE_MARCAS_PX = 24;

/** Una marca que cae dentro de la ventana: su sitio (x en % del ancho, y en px sin apilar) y cuántas hay antes en su rueda. */
export interface MarcaVisible { readonly marca: MarcaEvento; readonly indice: number; readonly x: number; readonly y: number; readonly apilado: number }

/** Una o varias marcas que se pintan como un solo botón. */
export interface GrupoMarcas { readonly id: string; readonly marcas: readonly MarcaVisible[]; readonly x: number; readonly y: number }

/**
 * Junta las marcas que quedan a menos de 24 px en x (se mide desde la primera de cada grupo, de izquierda a derecha). Sin el
 * ancho (primer pintado, servidor), no se junta nada: las de una misma rueda se apilan 24 px, sin montarse.
 */
export function agruparMarcas(visibles: readonly MarcaVisible[], anchoPx: number | null): GrupoMarcas[] {
  const alGrupo = (marcas: readonly MarcaVisible[], y: number): GrupoMarcas => ({ id: marcas.map((u) => u.marca.id).join("+"), marcas, x: marcas[0]!.x, y });
  if (anchoPx === null) return visibles.map((u) => alGrupo([u], u.y - u.apilado * APILADO));
  const grupos: MarcaVisible[][] = [];
  for (const u of [...visibles].sort((a, b) => a.x - b.x)) {
    const actual = grupos[grupos.length - 1];
    if (actual && ((u.x - actual[0]!.x) * anchoPx) / 100 < MINIMO_ENTRE_MARCAS_PX) actual.push(u);
    else grupos.push([u]);
  }
  return grupos.map((g) => alGrupo(g, g[0]!.y));
}

/** Las marcas ubicadas en cada rueda: índice → marcas, en el orden recibido. */
export function marcasPorIndice(ubicadas: readonly MarcaUbicada[]): ReadonlyMap<number, readonly MarcaEvento[]> {
  const por = new Map<number, MarcaEvento[]>();
  for (const u of ubicadas) por.set(u.indice, [...(por.get(u.indice) ?? []), u.marca]);
  return por;
}

/** Separación mínima entre dos rótulos de línea, en px. */
const SEPARACION = 16;

/**
 * De qué lado de su línea va cada rótulo (en el orden de `ys`, las posiciones en px): arriba, salvo que quede muy cerca
 * del borde de arriba o de la línea de arriba, y entonces abajo. Así dos rótulos cercanos no se montan.
 */
export function ladosDeRotulos(ys: readonly number[]): readonly ("arriba" | "abajo")[] {
  const orden = ys.map((y, i) => ({ y, i })).sort((a, b) => a.y - b.y);
  const lados: ("arriba" | "abajo")[] = ys.map(() => "arriba");
  let previa = Number.NEGATIVE_INFINITY;
  for (const { y, i } of orden) {
    if (y < SEPARACION || y - previa < SEPARACION) lados[i] = "abajo";
    previa = y;
  }
  return lados;
}

export const textosNiveles = (lineas: readonly LineaNivel[] | undefined): string => (lineas ?? []).map((l) => l.texto).join(" · ");

export type SitioNivel = "dentro" | "arriba" | "abajo";
export interface NivelClasificado { readonly linea: LineaNivel; readonly sitio: SitioNivel }

/**
 * Dónde cae cada línea frente a lo que se ve (y0–y1): dentro se dibuja; fuera no mueve la escala y se rotula en el borde.
 * Una línea cuyo valor no es una cifra (NaN, ±Infinity) se descarta: no se dibuja ni se rotula.
 */
export function clasificarNiveles(lineas: readonly LineaNivel[] | undefined, y0: number, y1: number): NivelClasificado[] {
  return (lineas ?? [])
    .filter((linea) => Number.isFinite(linea.valor))
    .map((linea) => ({ linea, sitio: linea.valor > y1 ? "arriba" : linea.valor < y0 ? "abajo" : "dentro" }));
}

export interface VerticalUbicada { readonly vertical: LineaVertical; readonly indice: number }

/** Las líneas verticales que caen en la serie (en la rueda de su día o la siguiente); las de fuera no se dibujan. */
export function ubicarVerticales(dias: readonly DiaIso[], verticales: readonly LineaVertical[] | undefined): VerticalUbicada[] {
  return (verticales ?? []).flatMap((vertical) => {
    const indice = indiceDeRueda(dias, vertical.dia);
    return indice === null ? [] : [{ vertical, indice }];
  });
}

/** Desde dónde (% del ancho) la palabra de una vertical ya no cabe a la derecha de su raya y se voltea a la izquierda. */
const BORDE_DERECHO_PCT = 75;

/** De qué lado de su raya va la palabra de una vertical: a la derecha, salvo cerca del borde derecho (como el detalle, `data-lado`). */
export const ladoDeVertical = (posicionPct: number): "der" | "izq" => (posicionPct > BORDE_DERECHO_PCT ? "izq" : "der");

export const textoVertical = (v: LineaVertical, formatoDia: (dia: DiaIso) => string): string => `${v.texto} del ${formatoDia(v.dia)}`;
