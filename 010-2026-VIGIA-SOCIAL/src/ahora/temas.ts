/**
 * La clave de un tema en `tema:<clave>`: sale del nombre, así que no cambia al reordenar la lista ni pasa a señalar otro
 * tema. Si dos dan la misma, ambas llevan además la huella de su nombre.
 */
import { huella } from "./huella";
import type { TemaDeHoy } from "./resumen";
import { sinArticulo } from "./textos";

const LARGO_DE_HUELLA = 8;

export function claveDeTema(nombre: string): string {
  const clave = sinArticulo(nombre)
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return clave || "tema";
}

export function temasConClave(temas: readonly TemaDeHoy[]): readonly (TemaDeHoy & { readonly clave: string })[] {
  const claves = temas.map((t) => claveDeTema(t.nombre));
  return temas.map((t, i) => {
    const clave = claves[i]!;
    const chocan = claves.indexOf(clave) !== claves.lastIndexOf(clave);
    // «~» no sale nunca de `claveDeTema`: no puede chocar con la de otro tema.
    return { ...t, clave: chocan ? `${clave}~${huella(t.nombre, LARGO_DE_HUELLA)}` : clave };
  });
}
