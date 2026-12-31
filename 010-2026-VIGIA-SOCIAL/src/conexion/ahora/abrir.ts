import "server-only";
import { registrarAveria } from "@/acceso/averias";
import { tokenDeSesion } from "@/acceso/sesion";
import { conSesion, SesionInvalida, SesionSinCliente } from "@/db/con-sesion";
import { motivoMostrable } from "@/errores";
import type { CargaAhora } from "./cuerpos";
import { leerAhora } from "./lector";
import { limpiarCarga } from "./servidor";

/** `null`: no se pudo leer. La página abre igual y ofrece intentar otra vez. */
export type Apertura = { readonly tipo: "abierta"; readonly inicial: CargaAhora | null } | { readonly tipo: "sin_sesion" };

/** Lo primero que ve la persona, leído al abrir la página. Renueva la sesión: la abrió ella. */
export async function abrirAhora(cookies: string | null): Promise<Apertura> {
  const token = tokenDeSesion(cookies);
  if (!token) return { tipo: "sin_sesion" };
  try {
    return { tipo: "abierta", inicial: limpiarCarga(await conSesion(token, (tx) => leerAhora(tx, { ahora: new Date() }))) };
  } catch (error) {
    // Se cerró entre la consulta de la página y esta.
    if (error instanceof SesionInvalida || error instanceof SesionSinCliente) return { tipo: "sin_sesion" };
    registrarAveria("ahora", motivoMostrable(error));
    return { tipo: "abierta", inicial: null };
  }
}
