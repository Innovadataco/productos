/**
 * La dirección: el código va en el fragmento (`/primera-vez#<codigo>`), que no viaja al servidor. Lo aparta y lo borra
 * `codigo-del-enlace.ts` antes de que arranque Next; aquí solo se consume. No hay otra forma de leerlo.
 */
import type { Navegacion } from "../../pantallas/entrada/puertos";
import { consumirCodigo } from "./codigo-del-enlace";

/** Lo que se usa de `window`. */
export interface Ventana {
  readonly location: { readonly pathname: string; readonly hash: string; replace(url: string): void; reload(): void };
  readonly history: { readonly state: unknown; replaceState(estado: unknown, titulo: string, url: string): void };
  addEventListener(tipo: "hashchange", avisar: () => void): void;
  removeEventListener(tipo: "hashchange", avisar: () => void): void;
}

const codigoDe = (hash: string) => hash.slice(1) || null;

export function crearNavegacion(ventana: Ventana): Navegacion {
  return {
    tomarCodigo: consumirCodigo,
    irAInicio: () => ventana.location.replace("/"),
  };
}

/** Pegar otro enlace en la misma pestaña solo cambia el fragmento y no recarga: se recarga aquí. */
export function recargarSiLlegaOtroEnlace(ventana: Ventana): () => void {
  const avisar = () => {
    if (codigoDe(ventana.location.hash)) ventana.location.reload();
  };
  ventana.addEventListener("hashchange", avisar);
  return () => ventana.removeEventListener("hashchange", avisar);
}
