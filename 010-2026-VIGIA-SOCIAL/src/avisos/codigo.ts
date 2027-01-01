/**
 * La huella del código de confirmación, como la escribe la web. Va con una subllave de la llave del cliente y atada a la
 * persona y a la solicitud: sirve para una sola. La base le suma la del número, que la web no conoce.
 */
import { createHmac, hkdfSync } from "node:crypto";
import { ErrorMostrable } from "@/errores";
import { exigirUuid } from "@/validacion/uuid";

const LARGO = 32;
const USO = "vs010|aviso-codigo|v1";
const CODIGO = /^[0-9]{6}$/;

export const CODIGO_MAL_ESCRITO = "El código son 6 números.";

export interface DatosDelCodigo {
  readonly clienteId: string;
  readonly usuarioId: string;
  readonly solicitudId: string;
  readonly codigo: string;
}

export function huellaDeCodigo({ clienteId, usuarioId, solicitudId, codigo }: DatosDelCodigo, llave: Buffer): Buffer {
  if (!CODIGO.test(codigo)) throw new ErrorMostrable(CODIGO_MAL_ESCRITO);
  if (llave.length !== LARGO) throw new ErrorMostrable("No se puede comprobar el código.");
  const ids = [clienteId, usuarioId, solicitudId];
  for (const id of ids) exigirUuid(id, "dato del código");
  const subllave = Buffer.from(hkdfSync("sha256", llave, Buffer.alloc(0), USO, LARGO));
  return createHmac("sha256", subllave).update([...ids.map((id) => id.toLowerCase()), codigo].join("|")).digest();
}
