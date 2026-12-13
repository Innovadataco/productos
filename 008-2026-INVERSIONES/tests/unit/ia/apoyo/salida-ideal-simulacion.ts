/**
 * La salida IDEAL de SIMULACION armada con los moldes del prompt v2: lo que un modelo perfecto escribiría si siguiera el
 * texto al pie de la letra. Sirve para la prueba clave (el validador acepta la salida de cada caso): si un molde no pasa, el
 * defecto está en el molde. Datos ficticios, ningún dato real.
 */
import type { Hecho, PaqueteHechos } from "@/ia/contrato";
import { especieDe } from "@/ia/paquete";
import { CLAVES_CON_MOLDE, MARCADOR_NOMBRE, MARCADOR_PUNTO, moldeDeFrase, moldeDeItem, type ClaveMolde } from "@/ia/prompts/moldes-simulacion";

type Segmento = { readonly texto: string } | { readonly ref: string };
const ORDEN: Readonly<Record<string, number>> = { ALTA: 0, MEDIA: 1, BAJA: 2 };
const MAX_FRASES = 4;
const MAX_ITEMS = 2;

const esPunto = (h: Hecho): boolean => (CLAVES_CON_MOLDE as readonly string[]).includes(h.clave);

/** El molde con los marcadores cambiados por los segmentos de referencia: [nombre] por el id del nombre y [punto] por el id del punto. */
export function segmentosDelMolde(molde: string, idNombre: string | null, idPunto: string): readonly Segmento[] {
  return molde
    .split(/(\[nombre\]|\[punto\])/u)
    .filter((p) => p !== "")
    .map((p): Segmento => (p === MARCADOR_NOMBRE ? { ref: idNombre ?? "H00" } : p === MARCADOR_PUNTO ? { ref: idPunto } : { texto: p }));
}

/** Los puntos del paquete, de mayor a menor importancia (estable). */
export function puntosOrdenados(paquete: PaqueteHechos): readonly Hecho[] {
  return paquete.hechos.filter(esPunto).map((h, i) => ({ h, i })).sort((a, b) => (ORDEN[a.h.importancia ?? "BAJA"] ?? 2) - (ORDEN[b.h.importancia ?? "BAJA"] ?? 2) || a.i - b.i).map((x) => x.h);
}

/**
 * El reparto del prompt: en las frases los puntos en orden (hasta cuatro); en «Para revisar» los que no cupieron (hasta dos) o, si
 * caben todos, los dos de mayor importancia.
 */
export function repartoIdeal(paquete: PaqueteHechos): { readonly frases: readonly Hecho[]; readonly revisar: readonly Hecho[] } {
  const puntos = puntosOrdenados(paquete);
  const frases = puntos.slice(0, MAX_FRASES);
  const resto = puntos.slice(MAX_FRASES, MAX_FRASES + MAX_ITEMS);
  return { frases, revisar: resto.length > 0 ? resto : puntos.slice(0, MAX_ITEMS) };
}

export function salidaIdealObjeto(paquete: PaqueteHechos): { readonly frases: readonly { readonly segmentos: readonly Segmento[] }[]; readonly revisar: readonly { readonly segmentos: readonly Segmento[] }[] } {
  const { frases, revisar } = repartoIdeal(paquete);
  const nombreDe = (h: Hecho): string | null => especieDe(paquete, h.id)?.id ?? null;
  return {
    frases: frases.map((h) => ({ segmentos: segmentosDelMolde(moldeDeFrase(h.clave as ClaveMolde, h.rango ?? ""), nombreDe(h), h.id) })),
    revisar: revisar.map((h) => ({ segmentos: segmentosDelMolde(moldeDeItem(h.clave as ClaveMolde), nombreDe(h), h.id) })),
  };
}

export const salidaIdeal = (paquete: PaqueteHechos): string => JSON.stringify(salidaIdealObjeto(paquete));
