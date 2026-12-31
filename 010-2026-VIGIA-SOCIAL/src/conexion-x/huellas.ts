/**
 * Lo que se guarda en vez del `state` y del token de sesión. Cada huella lleva su prefijo: la de sesión no
 * coincide con la que valida una sesión, así que tenerla no deja entrar.
 */
import { createHash } from "node:crypto";
import { ErrorMostrable } from "@/errores";

function huella(prefijo: string, valor: string): Buffer {
  if (valor === "") throw new ErrorMostrable("No se puede calcular la huella de un valor vacío.");
  return createHash("sha256").update(`vs010|${prefijo}|${valor}`).digest();
}

export function huellaDeState(state: string): Buffer {
  return huella("conexion-x-state", state);
}

export function huellaDeSesionParaX(token: string): Buffer {
  return huella("conexion-x", token);
}
