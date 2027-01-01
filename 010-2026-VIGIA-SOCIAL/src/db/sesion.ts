/**
 * Validar, mirar, elegir cliente y cerrar, con el rol de la app. A la base va solo la huella del token; un token con mala
 * forma no llega a ella y responde igual que uno inventado. Ningún error lleva el token.
 */
import type { PrismaClient } from "@prisma/client";
import { ErrorMostrable } from "@/errores";
import { huellaDeToken, nuevoTokenConHuella } from "@/sesion/token";
import { esUuid, exigirUuid } from "@/validacion/uuid";
import { baseDe } from "./prisma";
import { esFecha, filasDe, RespuestaDeSesionInesperada, unaFila } from "./respuesta";

export { RespuestaDeSesionInesperada };

type Base = Pick<PrismaClient, "$queryRaw">;

/** Unión cerrada: solo la viva dice de quién es. */
export type EstadoDeSesion =
  | { readonly estado: "viva"; readonly usuarioId: string; readonly clienteId: string | null; readonly venceEn: Date }
  | { readonly estado: "inactividad" }
  | { readonly estado: "invalida" };

const INVALIDA: EstadoDeSesion = Object.freeze({ estado: "invalida" });
const INACTIVA: EstadoDeSesion = Object.freeze({ estado: "inactividad" });

/** Un solo mensaje para todos los casos: no dice si falló la sesión o el cliente. */
export class EleccionRechazada extends ErrorMostrable {
  constructor() {
    super("No se puede elegir ese cliente con esta sesión.");
    this.name = "EleccionRechazada";
  }
}

const baseDeLaApp = async (db: Base | undefined): Promise<Base> => db ?? (await baseDe("vs010_app"));

function estadoDe({ motivo, usuario, cliente, vence }: Record<string, unknown>): EstadoDeSesion {
  if (motivo === "inactividad" && usuario === null && cliente === null && vence === null) return INACTIVA;
  if (motivo === null && esUuid(usuario) && (cliente === null || esUuid(cliente)) && esFecha(vence)) {
    return Object.freeze({ estado: "viva", usuarioId: usuario, clienteId: cliente, venceEn: vence });
  }
  throw new RespuestaDeSesionInesperada();
}

/** Validar y mirar responden igual: solo cambia la función que se consulta. */
async function estadoSegun(
  token: string,
  db: Base | undefined,
  consulta: (base: Base, huella: Buffer) => Promise<unknown>,
): Promise<EstadoDeSesion> {
  const huella = huellaDeToken(token);
  if (!huella) return INVALIDA;
  const [fila] = filasDe(await consulta(await baseDeLaApp(db), huella));
  return fila ? estadoDe(fila) : INVALIDA;
}

/** Renueva el último uso: la llama lo que dispara la persona. */
export async function validarSesion(token: string, db?: Base): Promise<EstadoDeSesion> {
  return estadoSegun(
    token,
    db,
    (base, huella) =>
      base.$queryRaw`SELECT motivo, usuario::text AS usuario, cliente::text AS cliente, vence FROM public.vs010_sesion_validar(${huella}::bytea)`,
  );
}

/** No renueva nada: es para lo que se pide solo, sin que la persona haga algo. */
export async function mirarSesion(token: string, db?: Base): Promise<EstadoDeSesion> {
  return estadoSegun(
    token,
    db,
    (base, huella) =>
      base.$queryRaw`SELECT motivo, usuario::text AS usuario, cliente::text AS cliente, vence FROM public.vs010_sesion_mirar(${huella}::bytea)`,
  );
}

/**
 * Para dentro de una transacción que escribe: la misma sesión viva, del mismo usuario y cliente. La función de la base
 * exige READ COMMITTED, que es el de la envoltura.
 */
export async function sigueEnLaSesion(
  tx: Base,
  token: string,
  quien: { readonly usuarioId: string; readonly clienteId: string },
): Promise<boolean> {
  const sesion = await validarSesion(token, tx);
  return sesion.estado === "viva" && sesion.usuarioId === quien.usuarioId && sesion.clienteId === quien.clienteId;
}

function hechoDe(respuesta: unknown): boolean {
  const { hecho } = unaFila(respuesta);
  if (typeof hecho !== "boolean") throw new RespuestaDeSesionInesperada();
  return hecho;
}

/** Cambiar de cliente rota el token: el anterior deja de valer y el vencimiento no cambia. */
export async function elegirCliente(token: string, clienteId: string, db?: Base): Promise<{ readonly token: string }> {
  exigirUuid(clienteId, "cliente");
  const huella = huellaDeToken(token);
  if (!huella) throw new EleccionRechazada();
  const nuevo = nuevoTokenConHuella();
  const base = await baseDeLaApp(db);
  const hecho = hechoDe(
    await base.$queryRaw`SELECT public.vs010_sesion_fijar_cliente(${huella}::bytea, ${nuevo.huella}::bytea, ${clienteId}::uuid) AS hecho`,
  );
  if (!hecho) throw new EleccionRechazada();
  return Object.freeze({ token: nuevo.token });
}

/** `false` si no había una sesión viva que cerrar. */
export async function cerrarSesion(token: string, db?: Base): Promise<boolean> {
  const huella = huellaDeToken(token);
  if (!huella) return false;
  const base = await baseDeLaApp(db);
  return hechoDe(await base.$queryRaw`SELECT public.vs010_sesion_cerrar(${huella}::bytea) AS hecho`);
}
