import "server-only";
import { registrarAveria } from "@/acceso/averias";
import { tokenDeSesion } from "@/acceso/sesion";
import { conSesion, SesionInvalida, SesionSinCliente } from "@/db/con-sesion";
import { motivoMostrable } from "@/errores";
import type { CargaAhora } from "./cuerpos";
import { leerAhora } from "./lector";
import { limpiarCarga } from "./servidor";
import { conTope, DemasiadosPedidos } from "./tope";

/** `null`: no se pudo leer. La página abre igual y ofrece intentar otra vez. */
export type Apertura = { readonly tipo: "abierta"; readonly inicial: CargaAhora | null } | { readonly tipo: "sin_sesion" };

/** Lo primero que ve la persona, leído al abrir la página. Renueva la sesión: la abrió ella. */
export async function abrirAhora(cookies: string | null): Promise<Apertura> {
  const token = tokenDeSesion(cookies);
  if (!token) return { tipo: "sin_sesion" };
  try {
    const carga = await conSesion(token, conTope((tx) => leerAhora(tx, { ahora: new Date() })));
    return { tipo: "abierta", inicial: limpiarCarga(carga) };
  } catch (error) {
    // Se cerró entre la consulta de la página y esta.
    if (error instanceof SesionInvalida || error instanceof SesionSinCliente) return { tipo: "sin_sesion" };
    // Pasarse del tope no es una avería: la página abre sin datos y vuelve a pedir al minuto.
    if (!(error instanceof DemasiadosPedidos)) registrarAveria("ahora", motivoMostrable(error));
    return { tipo: "abierta", inicial: null };
  }
}
