/** Pedir el permiso puede gastar su renovación: se pide desde dentro del ciclo, que solo llama si la pausa deja. */
import { ErrorXCancelado } from "@/x/errores";
import type { PermisoVigente, PiezaPermiso } from "./permiso";

/**
 * Para el ciclo es neutro, como una cancelación: no salió nada hacia X, la pausa queda como estaba y el error
 * vuelve a quien llamó.
 */
export class ErrorSinPermisoVigente extends ErrorXCancelado {}

export async function pedirPermiso(pieza: PiezaPermiso, senal?: AbortSignal): Promise<PermisoVigente> {
  const permiso = await pieza.obtener(senal);
  if (permiso === null) throw new ErrorSinPermisoVigente();
  return permiso;
}
