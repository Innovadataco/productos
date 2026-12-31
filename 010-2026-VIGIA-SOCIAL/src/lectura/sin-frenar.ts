/**
 * Los seguidores y las cifras son secundarios: una falla suya no sube al ciclo, para que la pausa común no frene
 * las menciones. Si fallan de verdad la base, el saldo o el permiso, lo dirá la lectura de menciones.
 */
import { ErrorXCancelado, ErrorXTokenNoAceptado } from "@/x/errores";
import { ErrorTurnoPerdido } from "./almacen";
import type { DepsFuente } from "./leer-fuente";

/** Lo que cambia lo que el ciclo entero debe hacer. */
const SUBEN = [ErrorTurnoPerdido, ErrorXCancelado, ErrorXTokenNoAceptado];

export async function sinFrenar(d: DepsFuente, que: string, accion: () => Promise<void>): Promise<void> {
  try {
    await accion();
  } catch (error) {
    if (SUBEN.some((clase) => error instanceof clase)) throw error;
    // Solo la clase: el mensaje puede traer datos.
    const clase = error instanceof Error ? error.constructor.name : typeof error;
    d.registro.error(`no se pudo leer ${que}`, { error: clase });
  }
}
