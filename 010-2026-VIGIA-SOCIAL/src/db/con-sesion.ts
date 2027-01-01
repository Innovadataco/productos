/**
 * El camino de la web a los datos de un cliente: valida (o solo mira) la sesión (una sentencia, ya confirmada) y abre la envoltura
 * con el usuario, el cliente y el pase DE LA SESIÓN. Quien llama no puede decir cuáles, y la función recibe usuario y
 * cliente para escribir con ellos (p. ej., quien confirma una conexión). Si la sesión deja de estar en uso a mitad, la
 * base lo rechaza y sale como `SesionInvalida`.
 */
import type { PrismaClient } from "@prisma/client";
import { ErrorMostrable } from "@/errores";
import { paseDeToken } from "@/sesion/token";
import { conCliente, type Transaccion } from "./con-cliente";
import { mirarSesion, validarSesion, type EstadoDeSesion } from "./sesion";
import { esSesionSinUso } from "./sesion-sin-uso";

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

/** Con quién trabaja la función: lo dice la sesión. */
export interface ContextoDeSesion {
  readonly usuarioId: string;
  readonly clienteId: string;
}

type Base = Pick<PrismaClient, "$queryRaw" | "$transaction">;
type Trabajo<T> = (tx: Transaccion, contexto: ContextoDeSesion) => Promise<T>;

/** `base` es para las pruebas. */
export async function conSesion<T>(token: string, fn: Trabajo<T>, { base }: { readonly base?: Base } = {}): Promise<T> {
  return enLaSesion(token, await validarSesion(token, base), fn, base);
}

/**
 * Como `conSesion`, para lo que se pide solo: no renueva la sesión y la transacción es de solo lectura en la base, de
 * modo que ya no se puede volver a escritura. Solo la usan los GET de «Ahora» y del estado de X (lo exige el candado).
 */
export async function conSesionSinRenovar<T>(
  token: string,
  fn: Trabajo<T>,
  { base }: { readonly base?: Base } = {},
): Promise<T> {
  const soloLectura: Trabajo<T> = async (tx, contexto) => {
    await tx.$executeRaw`SET TRANSACTION READ ONLY`;
    return fn(tx, contexto);
  };
  return enLaSesion(token, await mirarSesion(token, base), soloLectura, base);
}

async function enLaSesion<T>(
  token: string,
  sesion: EstadoDeSesion,
  fn: Trabajo<T>,
  base: Base | undefined,
): Promise<T> {
  const pase = paseDeToken(token);
  if (sesion.estado !== "viva" || pase === null) throw new SesionInvalida();
  if (sesion.clienteId === null) throw new SesionSinCliente();
  const contexto: ContextoDeSesion = Object.freeze({ usuarioId: sesion.usuarioId, clienteId: sesion.clienteId });
  try {
    return await conCliente(contexto.clienteId, contexto.usuarioId, pase, (tx) => fn(tx, contexto), base);
  } catch (error) {
    // Sin `cause`: el error de Prisma no tiene por qué llegar a nadie.
    if (esSesionSinUso(error)) throw new SesionInvalida();
    throw error;
  }
}
