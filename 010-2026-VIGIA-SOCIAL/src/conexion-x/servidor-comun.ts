/**
 * Lo común de las seis rutas de X. No importa nada que renueve la sesión: la ruta del estado pasa por aquí. Nada sale
 * como excepción, y al registro no va el mensaje de un error ajeno.
 */
import "server-only";
import { registrarAveria } from "@/acceso/averias";
import { leerCookieDeSesion } from "@/acceso/cookies";
import { NO_DISPONIBLE, OCUPADO } from "@/acceso/rechazos";
import { responder } from "@/acceso/resultado";
import { entornoDeAcceso } from "@/acceso/tramite";
import { SesionInvalida, SesionSinCliente } from "@/db/con-sesion";
import { motivoMostrable } from "@/errores";
import { huellaDeToken } from "@/sesion/token";
import type { CuerpoDeX } from "./contrato";
import { cupoDeX } from "./cupos";

const contestar = (cuerpo: CuerpoDeX): Response => responder({ codigo: 200, cuerpo, cookies: [] });

export const esSinSesion = (error: unknown): boolean =>
  error instanceof SesionInvalida || error instanceof SesionSinCliente;

export function tokenDeLaCookie(cookies: string | null): string | null {
  const token = leerCookieDeSesion(cookies);
  return token !== null && huellaDeToken(token) ? token : null;
}

export const anotarAveria = (error: unknown): void => registrarAveria("conexion_x", motivoMostrable(error));

/** En su propio lugar: el registro escribe una línea por minuto y lugar, y no debe callar el fallo que venga después. */
export const anotarPlazo = (): void => registrarAveria("conexion_x_plazo", "el pedido venció el plazo");

/** Corre el trabajo anotando su fallo si llega tarde: a tiempo lo anota quien espera; después ya no espera nadie. */
export async function anotandoSiLlegaTarde<T>(senal: AbortSignal, trabajo: () => Promise<T>): Promise<T> {
  try {
    return await trabajo();
  } catch (error) {
    if (senal.aborted && !esSinSesion(error)) anotarAveria(error);
    throw error;
  }
}

const sinSesion = (): Response => contestar({ estado: "sin_sesion" });

/** Configuración (503), cupo (429) y sesión, en ese orden. El origen y la forma los mira antes quien llama. */
export async function conSesionDelPedido(
  cookies: string | null,
  trabajo: (token: string) => Promise<CuerpoDeX>,
): Promise<Response> {
  if (!entornoDeAcceso()) return responder(NO_DISPONIBLE);
  try {
    const turno = await cupoDeX((senal) =>
      anotandoSiLlegaTarde(senal, async () => {
        const token = tokenDeLaCookie(cookies);
        return token === null ? sinSesion() : contestar(await trabajo(token));
      }),
    );
    if (turno.estado === "ocupado") return responder(OCUPADO);
    if (turno.estado === "hecho") return turno.valor;
    anotarPlazo();
    return responder(NO_DISPONIBLE);
  } catch (error) {
    if (esSinSesion(error)) return sinSesion();
    anotarAveria(error);
    return responder(NO_DISPONIBLE);
  }
}
