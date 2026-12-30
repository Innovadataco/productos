/**
 * Cada cliente tiene su llave de datos de 32 bytes, guardada solo envuelta con la clave maestra. El AAD lleva el
 * cliente y la versión, tanto en la llave envuelta como en los datos. Destruir el sobre deja los datos ilegibles
 * (cuando además caduquen el WAL y los respaldos que aún lo traigan).
 */
import { randomBytes } from "node:crypto";
import { exigirUuid } from "@/validacion/uuid";
import { ErrorCifrado } from "./errores";
import { LARGO_CLAVE, type Llavero } from "./llavero";
import { cifrar, descifrar, esSobre, type Sobre } from "./sobre";

function aad(uso: "llave_cliente" | "dato", clienteId: string, version: number): string {
  exigirUuid(clienteId, "cliente");
  if (!Number.isInteger(version) || version < 1) throw new ErrorCifrado("La versión de la llave va desde 1.");
  // En minúsculas, como lo devuelve la base.
  return `vs010|${uso}|${clienteId.toLowerCase()}|${version}`;
}

function maestra(llavero: Llavero, version: string): Buffer {
  const clave = llavero.claves.get(version);
  if (!clave) throw new ErrorCifrado(`La clave maestra ${version} no está cargada.`);
  return clave;
}

export function generarLlaveCliente(
  clienteId: string,
  version: number,
  llavero: Llavero,
): { sobre: Sobre; kidMaestra: string } {
  const contexto = aad("llave_cliente", clienteId, version);
  const sobre = cifrar(randomBytes(LARGO_CLAVE), contexto, maestra(llavero, llavero.activa), llavero.activa);
  return { sobre, kidMaestra: llavero.activa };
}

/** `sobre` es lo que hay en la fila: nulo si la llave se destruyó. */
export function abrirLlaveCliente(clienteId: string, version: number, sobre: unknown, llavero: Llavero): Buffer {
  if (sobre === null) throw new ErrorCifrado("La llave del cliente fue destruida.");
  if (!esSobre(sobre)) throw new ErrorCifrado("El valor no es un sobre cifrado válido.");
  return descifrar(sobre, aad("llave_cliente", clienteId, version), maestra(llavero, sobre.kid));
}

export function cifrarDato(texto: string, clienteId: string, version: number, llave: Buffer): Sobre {
  return cifrar(Buffer.from(texto, "utf8"), aad("dato", clienteId, version), llave, `v${version}`);
}

export function descifrarDato(sobre: unknown, clienteId: string, version: number, llave: Buffer): string {
  return descifrar(sobre, aad("dato", clienteId, version), llave).toString("utf8");
}
