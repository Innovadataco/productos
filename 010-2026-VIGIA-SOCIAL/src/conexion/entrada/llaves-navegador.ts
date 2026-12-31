/**
 * Las llaves del equipo sobre @simplewebauthn/browser. La librería llega a `navigator.credentials` sin ningún `await`
 * antes (salvo el autorrelleno, que aquí no se usa), y aquí tampoco se pone uno: Safari exige abrir dentro del toque.
 * De un error solo sale el nombre, a la tabla y, si no es corriente, a la consola.
 */
import {
  browserSupportsWebAuthn,
  startAuthentication,
  startRegistration,
  WebAuthnAbortService,
  type PublicKeyCredentialCreationOptionsJSON,
  type PublicKeyCredentialRequestOptionsJSON,
} from "@simplewebauthn/browser";
import type { DelEquipo, LlavesDelEquipo } from "../../pantallas/entrada/puertos";

/** Lo corriente: cancelar, cortar o repetir un registro. Lo demás se anota, que en un celular no se ve de otro modo. */
const CORRIENTES = ["NotAllowedError", "AbortError", "InvalidStateError"];

const CANCELADO = { ok: false, error: "AbortError" } as const;

/** Por el nombre y no por la clase: un `DOMException` no siempre cuenta como `Error`. */
const nombreDe = (error: unknown): string =>
  typeof error === "object" && error !== null && "name" in error ? String(error.name) : "Error";

function enVentana(abrir: () => Promise<object>, senal: AbortSignal): Promise<DelEquipo> {
  if (senal.aborted) return Promise.resolve(CANCELADO);
  // Solo hay una ventana a la vez: la que se cancela es esta.
  const cancelar = () => WebAuthnAbortService.cancelCeremony();
  senal.addEventListener("abort", cancelar);
  return abrir()
    .then(
      (respuesta): DelEquipo => ({ ok: true, respuesta }),
      (error: unknown): DelEquipo => {
        const nombre = nombreDe(error);
        // Solo el nombre, nunca el mensaje: un identificador de sitio mal puesto se vería igual que cancelar.
        if (!CORRIENTES.includes(nombre)) console.warn(nombre);
        return { ok: false, error: nombre };
      },
    )
    .finally(() => senal.removeEventListener("abort", cancelar));
}

export function crearLlaves(): LlavesDelEquipo {
  return {
    disponibles: () => browserSupportsWebAuthn(),
    registrar: (opciones, senal) =>
      enVentana(() => startRegistration({ optionsJSON: opciones as PublicKeyCredentialCreationOptionsJSON }), senal),
    entrar: (opciones, senal) =>
      enVentana(() => startAuthentication({ optionsJSON: opciones as PublicKeyCredentialRequestOptionsJSON }), senal),
  };
}
