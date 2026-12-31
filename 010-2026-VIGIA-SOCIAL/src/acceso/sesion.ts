import "server-only";
import { clientesDeToken } from "@/db/clientes-de-sesion";
import { cerrarSesion, elegirCliente, EleccionRechazada, validarSesion } from "@/db/sesion";
import { motivoMostrable } from "@/errores";
import { huellaDeToken } from "@/sesion/token";
import { esUuid } from "@/validacion/uuid";
import { registrarAveria } from "./averias";
import type { CuerpoClientes, CuerpoElegirCliente, CuerpoSalir } from "./contrato";
import { borrarCookieDeSesion, cookieDeSesion, leerCookieDeSesion } from "./cookies";
import { origenPermitido } from "./origen";
import type { PedidoDePost } from "./pedido";
import { NO_DISPONIBLE, ORIGEN_NO_PERMITIDO, type Rechazado } from "./rechazos";
import type { Resultado } from "./resultado";
import { entornoDeAcceso } from "./tramite";

/** La sesión desde la web (§1.3 y §1.4). Ningún error sale de aquí ni se registra con su mensaje. */
export type EstadoDeSesion =
  | { estado: "abierta"; clienteId: string | null; venceEn: Date }
  | { estado: "cerrada"; motivo: "inactividad" }
  | { estado: "ninguna" } // nunca hubo, venció, salió, se revocó o es inventada
  | { estado: "no_disponible" };

/** Para entregarlo a `conSesion`. */
export function tokenDeSesion(cookies: string | null): string | null {
  const valor = leerCookieDeSesion(cookies);
  return valor !== null && huellaDeToken(valor) ? valor : null;
}

function averia(error: unknown): void {
  registrarAveria("sesion", motivoMostrable(error));
}

/**
 * Cierra la sesión que traía la cookie de este navegador, sea de quien sea: la nueva la reemplaza. Se llama solo con la
 * nueva ya abierta y corre aparte, así que no retiene la respuesta ni la cambia. Con el plazo de la operación vencido no
 * cierra nada: la cookie nueva no llegó.
 */
export function cerrarSesionReemplazada(cookies: string | null, senal: AbortSignal): void {
  const token = tokenDeSesion(cookies);
  if (!token || senal.aborted) return;
  void cerrarSesion(token).catch(averia);
}

const conEstado = <C>(cuerpo: C, cookies: readonly string[] = []): Resultado<C> => ({ codigo: 200, cuerpo, cookies });

async function oNoDisponible<C>(trabajo: () => Promise<Resultado<C>>): Promise<Resultado<C>> {
  try {
    return await trabajo();
  } catch (error) {
    averia(error);
    return NO_DISPONIBLE;
  }
}

/** Para lo que cambia algo: configuración (503) y después origen (403), antes de tocar la base. */
function puerta(p: PedidoDePost): Rechazado | null {
  if (!entornoDeAcceso()) return NO_DISPONIBLE;
  return origenPermitido(p.origen) ? null : ORIGEN_NO_PERMITIDO;
}

/** Renueva el uso de la sesión: no se llama por reloj (§1.4). */
export async function estadoDeSesion(cookies: string | null): Promise<EstadoDeSesion> {
  const token = tokenDeSesion(cookies);
  if (!token) return { estado: "ninguna" };
  try {
    const sesion = await validarSesion(token);
    if (sesion.estado === "viva") return { estado: "abierta", clienteId: sesion.clienteId, venceEn: sesion.venceEn };
    return sesion.estado === "inactividad" ? { estado: "cerrada", motivo: "inactividad" } : { estado: "ninguna" };
  } catch (error) {
    averia(error);
    return { estado: "no_disponible" };
  }
}

export function clientesDeSesion(cookies: string | null): Promise<Resultado<CuerpoClientes>> {
  return oNoDisponible(async () => {
    const token = tokenDeSesion(cookies);
    // La lista vacía no dice si hay sesión: primero se valida.
    if (!token || (await validarSesion(token)).estado !== "viva") {
      return conEstado<CuerpoClientes>({ estado: "sin_sesion" });
    }
    return conEstado<CuerpoClientes>({ estado: "clientes", clientes: await clientesDeToken(token) });
  });
}

const NO_SE_PUDO: CuerpoElegirCliente = Object.freeze({ estado: "no_se_pudo" });

/** `clienteId` sale de la lista de `clientesDeSesion`, no del navegador. */
export async function elegirClienteDeSesion(
  p: PedidoDePost,
  clienteId: string,
): Promise<Resultado<CuerpoElegirCliente>> {
  return (
    puerta(p) ??
    oNoDisponible(async () => {
      const token = tokenDeSesion(p.cookies);
      if (!token || !esUuid(clienteId)) return conEstado(NO_SE_PUDO);
      // Elegir no devuelve el vencimiento, que no cambia: se toma ANTES. Validar después, con el token ya rotado, dejaría
      // fuera a la persona si fallara.
      const sesion = await validarSesion(token);
      if (sesion.estado !== "viva") return conEstado(NO_SE_PUDO);
      try {
        const { token: nuevo } = await elegirCliente(token, clienteId);
        return conEstado<CuerpoElegirCliente>({ estado: "elegido" }, [cookieDeSesion(nuevo, sesion.venceEn)]);
      } catch (error) {
        if (error instanceof EleccionRechazada) return conEstado(NO_SE_PUDO);
        throw error;
      }
    })
  );
}

/** Si la base falla, 503 y la cookie se conserva para reintentar. */
export async function salir(p: PedidoDePost): Promise<Resultado<CuerpoSalir>> {
  return (
    puerta(p) ??
    oNoDisponible(async () => {
      const token = tokenDeSesion(p.cookies);
      if (token) await cerrarSesion(token);
      return conEstado<CuerpoSalir>({ estado: "fuera" }, [borrarCookieDeSesion()]);
    })
  );
}
