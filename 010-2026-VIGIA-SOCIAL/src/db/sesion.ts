/**
 * Validar, elegir cliente y cerrar, con el rol de la app. A la base va solo la huella del token; un token con mala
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

export async function validarSesion(token: string, db?: Base): Promise<EstadoDeSesion> {
  const huella = huellaDeToken(token);
  if (!huella) return INVALIDA;
  const base = await baseDeLaApp(db);
  const [fila] = filasDe(
    await base.$queryRaw`SELECT motivo, usuario::text AS usuario, cliente::text AS cliente, vence FROM public.vs010_sesion_validar(${huella}::bytea)`,
  );
  return fila ? estadoDe(fila) : INVALIDA;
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
