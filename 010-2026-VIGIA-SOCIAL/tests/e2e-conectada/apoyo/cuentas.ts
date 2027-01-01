/**
 * Siembra con los comandos de verdad. Cada prueba crea su propia persona. Lo que imprime `cuenta:acceso` (el enlace)
 * se queda en memoria: ningún error de aquí lleva la salida estándar de un comando.
 */
import { execFile } from "node:child_process";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { PrismaClient } from "@prisma/client";
import { ORIGEN, RP_ID, urlDeRol } from "./entorno";

const RAIZ = resolve(__dirname, "../../..");
const OPERADOR = "operador@ejemplo.example";
/**
 * Solo envuelve las llaves de los clientes inventados. Siempre la misma: la base guarda la comprobación de la primera, y
 * Playwright abre otro proceso después de cada falla. Con una al azar, una falla haría caer a todas las siguientes.
 */
const CLAVE_MAESTRA = createHash("sha256").update("clave inventada del recorrido de 010").digest("base64");

function comando(...args: string[]): Promise<string> {
  const env = {
    ...process.env,
    VIGIA_URL_MIGRADOR: urlDeRol("migrador"),
    VIGIA_RP_ID: RP_ID,
    VIGIA_ORIGEN: ORIGEN,
    VIGIA_CLAVE_MAESTRA_ACTIVA: "v1",
    VIGIA_CLAVE_MAESTRA_V1: CLAVE_MAESTRA,
  };
  return new Promise((listo, fallo) => {
    execFile("node_modules/.bin/tsx", ["src/comandos/principal.ts", ...args], { cwd: RAIZ, env }, (error, salida, errores) => {
      if (error) fallo(new Error(`El comando «${args[0]}» falló: ${errores.trim()}`));
      else listo(salida);
    });
  });
}

let operador: Promise<unknown> | null = null;

/** Si ya existe, el primer intento no cambia nada; si no hay ningún administrador, se crea sin operador. */
function exigirOperador(): Promise<unknown> {
  operador ??= comando("alta-admin", "--correo", OPERADOR, "--operador", OPERADOR).catch(() =>
    comando("alta-admin", "--correo", OPERADOR),
  );
  return operador;
}

export interface Persona {
  readonly correo: string;
  readonly usuarioId: string;
  readonly clienteId: string;
}

/** Una persona nueva, ejecutiva de un solo cliente. */
export async function crearPersona(cliente = "Cliente Ficticio A"): Promise<Persona> {
  await exigirOperador();
  const correo = `persona-${randomUUID()}@ejemplo.example`;
  const salida = await comando("alta", "--nombre", cliente, "--correo", correo, "--rol", "ejecutivo");
  const { clienteId, usuarioId } = JSON.parse(salida) as { clienteId: string; usuarioId: string };
  return { correo, usuarioId, clienteId };
}

/** Se queda sin cliente porque el suyo se da de baja (no hay comando para crear a alguien sin cliente). */
export async function crearPersonaSinCliente(): Promise<Persona> {
  const persona = await crearPersona();
  await comando("baja", "--cliente", persona.clienteId);
  return persona;
}

/** Ningún comando suma un usuario a otro cliente: esa relación se inserta como vs010_migrador. */
export async function crearPersonaConDosClientes(): Promise<Persona> {
  const persona = await crearPersona();
  const otra = await crearPersona("Cliente Ficticio B");
  const db = new PrismaClient({ datasourceUrl: urlDeRol("migrador") });
  try {
    await db.$executeRaw`INSERT INTO usuario_cliente (cliente_id, usuario_id, rol)
      VALUES (${otra.clienteId}::uuid, ${persona.usuarioId}::uuid, 'ejecutivo')`;
  } finally {
    await db.$disconnect();
  }
  return persona;
}

/** El enlace de registro. No se escribe en ningún sitio. */
export async function crearEnlace({ correo }: Persona): Promise<string> {
  const [enlace] = (await comando("acceso", "--correo", correo, "--operador", OPERADOR)).split("\n");
  if (!enlace?.startsWith(`${ORIGEN}/primera-vez#`)) throw new Error("El comando no entregó un enlace con la forma esperada.");
  return enlace;
}

/** Con la forma de un código, pero que la base no conoce. */
export const enlaceInventado = () => `${ORIGEN}/primera-vez#${randomBytes(32).toString("base64url")}`;
