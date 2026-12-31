/**
 * Huella de una publicación ya leída: permite no volver a guardarla sin conservar su id. Va con una subllave
 * de la llave del cliente; al destruir esa llave deja de ser comprobable.
 */
import { createHmac, hkdfSync } from "node:crypto";
import { ErrorMostrable } from "@/errores";
import { esId } from "@/x/esquema";

const LARGO = 32;
// La etiqueta separa esta subllave de cualquier otro uso de la llave del cliente.
const USO = "vs010|huella|v1";

export function huellaDe(xId: string, llave: Buffer): Buffer {
  if (llave.length !== LARGO || !esId(xId)) throw new ErrorMostrable("No se puede calcular la huella.");
  const subllave = Buffer.from(hkdfSync("sha256", llave, Buffer.alloc(0), USO, LARGO));
  return createHmac("sha256", subllave).update(xId).digest();
}
