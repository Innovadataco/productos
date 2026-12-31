/**
 * El camino de la web a los datos de un cliente: valida la sesión (una sentencia, ya confirmada) y abre la envoltura
 * con el usuario y el cliente DE LA SESIÓN. Quien llama no puede decir cuáles.
 */
import type { PrismaClient } from "@prisma/client";
import { ErrorMostrable } from "@/errores";
import { conCliente, type Transaccion } from "./con-cliente";
import { validarSesion } from "./sesion";

/** El mismo para inactiva, cerrada, vencida, de un usuario de baja o inventada. */
export class SesionInvalida extends ErrorMostrable {
  constructor() {
    super("La sesión no es válida: vuelva a entrar.");
    this.name = "SesionInvalida";
  }
}

export class SesionSinCliente extends ErrorMostrable {
  constructor() {
    super("La sesión no tiene un cliente elegido.");
    this.name = "SesionSinCliente";
  }
}

/** `base` es para las pruebas. */
export async function conSesion<T>(
  token: string,
  fn: (tx: Transaccion) => Promise<T>,
  { base }: { readonly base?: Pick<PrismaClient, "$queryRaw" | "$transaction"> } = {},
): Promise<T> {
  const sesion = await validarSesion(token, base);
  if (sesion.estado !== "viva") throw new SesionInvalida();
  if (sesion.clienteId === null) throw new SesionSinCliente();
  return conCliente(sesion.clienteId, sesion.usuarioId, fn, base);
}
