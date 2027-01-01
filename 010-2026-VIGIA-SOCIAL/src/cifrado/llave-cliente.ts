/**
 * Cada cliente tiene su llave de datos de 32 bytes, guardada solo envuelta con la clave maestra. El AAD lleva el
 * cliente y la versión, tanto en la llave envuelta como en los datos; en los datos, además, tabla, campo y fila. Destruir el sobre deja los datos ilegibles
 * (cuando además caduquen el WAL y los respaldos que aún lo traigan).
 */
import { randomBytes } from "node:crypto";
import { exigirUuid } from "@/validacion/uuid";
import { ErrorCifrado, ErrorClaveMaestraAusente } from "./errores";
import { LARGO_CLAVE, type Llavero } from "./llavero";
import { cifrar, descifrar, esSobre, type Sobre } from "./sobre";

function aad(uso: "llave_cliente" | "dato", clienteId: string, version: number): string {
  exigirUuid(clienteId, "cliente");
  if (!Number.isInteger(version) || version < 1) throw new ErrorCifrado("La versión de la llave va desde 1.");
  // En minúsculas, como lo devuelve la base.
  return `vs010|${uso}|${clienteId.toLowerCase()}|${version}`;
}

/** Sin el separador del AAD: así dos lugares distintos nunca dan la misma cadena. */
const IDENTIFICADOR = /^[a-z_][a-z0-9_]*$/;

function aadDeDato({ clienteId, version, tabla, campo, filaId }: LugarDelDato): string {
  if (!IDENTIFICADOR.test(tabla) || !IDENTIFICADOR.test(campo)) {
    throw new ErrorCifrado("La tabla y el campo del dato son identificadores en minúsculas.");
  }
  exigirUuid(filaId, "fila");
  return `${aad("dato", clienteId, version)}|${tabla}|${campo}|${filaId.toLowerCase()}`;
}

function maestra(llavero: Llavero, version: string): Buffer {
  const clave = llavero.claves.get(version);
  if (!clave) throw new ErrorClaveMaestraAusente(`La clave maestra ${version} no está cargada.`);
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

/** Dónde vive un dato cifrado: todo va en el AAD. */
export interface LugarDelDato {
  readonly clienteId: string;
  readonly version: number;
  readonly tabla: string;
  readonly campo: string;
  readonly filaId: string;
}

export function cifrarDato(texto: string, lugar: LugarDelDato, llave: Buffer): Sobre {
  return cifrar(Buffer.from(texto, "utf8"), aadDeDato(lugar), llave, `v${lugar.version}`);
}

export function descifrarDato(sobre: unknown, lugar: LugarDelDato, llave: Buffer): string {
  return descifrar(sobre, aadDeDato(lugar), llave).toString("utf8");
}
