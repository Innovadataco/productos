/**
 * La huella de un número, para contar sus topes entre clientes. Con una llave que solo tiene el agente: la web y la base
 * no pueden calcularla. Sin omisión en ningún entorno.
 */
import { createHmac } from "node:crypto";
import { decodificarBase64Estricta } from "@/cifrado/base64";
import { ErrorMostrable } from "@/errores";

export const VARIABLE_LLAVE_DE_NUMERO = "VIGIA_LLAVE_AVISO_NUMERO";
const LARGO = 32;

export function leerLlaveDeNumero(env: Readonly<Record<string, string | undefined>>): Buffer {
  const bytes = decodificarBase64Estricta(env[VARIABLE_LLAVE_DE_NUMERO]?.trim() ?? "");
  if (!bytes || bytes.length !== LARGO) {
    throw new ErrorMostrable(`Falta ${VARIABLE_LLAVE_DE_NUMERO} o no es base64 estricta de ${LARGO} bytes.`);
  }
  return bytes;
}

export const huellaDeNumero = (numero: string, llave: Buffer): Buffer =>
  createHmac("sha256", llave).update(numero).digest();
