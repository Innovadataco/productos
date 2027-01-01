/**
 * Pregunta a X con el acceso que se acaba de retirar: si todavía responde, no se retiró. Es un solo envío. Se anota
 * en el gasto, pero ni el tope ni un fallo del gasto lo frenan: un permiso vivo es peor que un centavo de más.
 */
import type { Reserva } from "@/x/contador";
import { resolverAjustes } from "@/x/parametros";
import type { Secreto } from "@/x/secreto";
import { enviarLectura, type Intento } from "@/x/transporte";
import { ajustesOAuth, claseDe } from "./comun";
import type { DepsRetiro } from "./deps";

async function sinFrenar<T>(d: DepsRetiro, apuntar: () => Promise<T>): Promise<T | null> {
  try {
    return await apuntar();
  } catch (error) {
    d.registro.warn("no se pudo anotar el gasto de comprobar un retiro", { error: claseDe(error) });
    return null;
  }
}

/** X cobra lo que entrega; un error no lo cobra. */
async function cerrarGasto(reserva: Reserva, intento: Intento, costoMicroUsd: number): Promise<void> {
  if (intento.clase === "incierto") return reserva.darPorGastado();
  if (intento.clase === "no_salio" || intento.estado >= 300) return reserva.liberar();
  return reserva.confirmar(costoMicroUsd);
}

/** El estado HTTP, o `null` si no se supo. */
export async function comprobarRetiro(d: DepsRetiro, acceso: Secreto): Promise<number | null> {
  const ajustes = resolverAjustes(ajustesOAuth(d.ajustesX));
  const costo = ajustes.tarifaUsuarioMicroUsd;
  const reserva = await sinFrenar(d, () => d.contador.para("retiro").reservar(costo, "menciones"));
  let intento: Intento;
  try {
    intento = await enviarLectura(d.x, "/2/users/me", new URLSearchParams(), acceso, ajustes);
  } catch (error) {
    // No se pudo armar: no salió nada.
    if (reserva) await sinFrenar(d, () => reserva.liberar());
    throw error;
  }
  if (reserva) await sinFrenar(d, () => cerrarGasto(reserva, intento, costo));
  return intento.clase === "respuesta" || intento.clase === "ilegible" ? intento.estado : null;
}
