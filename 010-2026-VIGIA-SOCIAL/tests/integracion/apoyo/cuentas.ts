/**
 * Los comandos `cuenta:*` contra la base real: el mismo camino que la entrada del proceso (argumentos, despacho y
 * conexión del migrador), o el proceso entero cuando importa el código de salida. Datos inventados.
 */
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import type { PrismaClient } from "@prisma/client";
import { leerArgumentos } from "@/comandos/argumentos";
import { despachar } from "@/comandos/despacho";
import type { Transaccion } from "@/db/con-cliente";
import { conMigrador } from "@/db/migrador";
import { entrar, entradaCon, fotoDelAcceso, sembrarLlave } from "./acceso";
import { urlDe } from "./conexiones";
import { huellaAlAzar } from "./sesiones";

const uuidDe = (digito: string): string => [8, 4, 4, 4, 12].map((largo) => digito.repeat(largo)).join("-");
export const OPERADORA = { id: uuidDe("8"), correo: "operadora@ejemplo.example" };
export const PERSONA = { id: uuidDe("f"), correo: "persona@ejemplo.example" };
export const NADIE = "nadie@ejemplo.example";

const llavero = { activa: "v1", claves: new Map([["v1", randomBytes(32)]]) };
const ENTORNO = { VIGIA_RP_ID: "localhost", VIGIA_ORIGEN: "http://localhost:5011" };

export async function sembrarCuentas(migrador: PrismaClient): Promise<void> {
  for (const sentencia of [
    `INSERT INTO usuario (id, correo) VALUES ('${OPERADORA.id}', '${OPERADORA.correo}'), ('${PERSONA.id}', '${PERSONA.correo}')`,
    `INSERT INTO administrador_idc (usuario_id) VALUES ('${OPERADORA.id}')`,
  ]) {
    await migrador.$executeRawUnsafe(sentencia);
  }
}

export type EnTransaccion = <T>(fn: (tx: Transaccion) => Promise<T>) => Promise<T>;
export type Corrida = { resultado: unknown; salida: string; avisos: string };

/** Corre la orden como la escribiría quien opera. Los fallos salen como excepción. */
export async function comando(argumentos: string[], transaccion: EnTransaccion = conMigrador): Promise<Corrida> {
  let salida = "";
  let avisos = "";
  await despachar(leerArgumentos(argumentos), {
    env: ENTORNO,
    transaccion,
    llavero: () => llavero,
    leerNumero: async () => "",
    escribir: (texto) => (salida += texto),
    avisar: (texto) => (avisos += texto),
  });
  const resultado: unknown = salida.startsWith("{") || salida.startsWith("[") ? JSON.parse(salida) : undefined;
  return { resultado, salida, avisos };
}

/** `cuenta:<orden> --correo … --operador operadora`, más lo que se agregue. */
export const sobre = (orden: string, correo: string, ...resto: string[]): string[] => [
  orden, "--correo", correo, "--operador", OPERADORA.correo, ...resto,
];
export const PURGAR = ["purgar", "--operador", OPERADORA.correo];

const RAIZ = fileURLToPath(new URL("../../..", import.meta.url));
const PLAZO_DEL_PROCESO_MS = 30_000;

export function proceso(argumentos: string[], entorno: Record<string, string> = {}) {
  const r = spawnSync("node_modules/.bin/tsx", ["src/comandos/principal.ts", ...argumentos], {
    cwd: RAIZ,
    encoding: "utf8",
    timeout: PLAZO_DEL_PROCESO_MS,
    env: { ...process.env, VIGIA_URL_MIGRADOR: urlDe("MIGRADOR"), ...ENTORNO, ...entorno },
  });
  return { codigo: r.status, salida: r.stdout, error: r.stderr };
}

/** El acceso y además las cuentas: para exigir que un rechazo no cambie nada. */
export async function foto(arranque: PrismaClient): Promise<string> {
  const [fila] = await arranque.$queryRaw<Array<{ foto: string }>>`
    SELECT concat_ws(E'\n',
      (SELECT string_agg(t::text, ';' ORDER BY t::text) FROM usuario AS t),
      (SELECT string_agg(t::text, ';' ORDER BY t::text) FROM administrador_idc AS t),
      (SELECT string_agg(t::text, ';' ORDER BY t::text) FROM cliente AS t),
      (SELECT string_agg(t::text, ';' ORDER BY t::text) FROM auditoria AS t)) AS foto`;
  return `${fila!.foto}\n${await fotoDelAcceso(arranque)}`;
}

/** Una llave y una sesión abierta entrando con ella, por el camino de la web. */
export async function llaveConSesion(migrador: PrismaClient, ingreso: PrismaClient, usuario = PERSONA.id) {
  const llave = await sembrarLlave(migrador, { usuario });
  const sesion = huellaAlAzar();
  await entrar(ingreso, entradaCon(llave.credencial, { sesion }));
  return { ...llave, sesion };
}

export async function cuantas(arranque: PrismaClient, tabla: string): Promise<number> {
  const [fila] = await arranque.$queryRawUnsafe<Array<{ n: number }>>(`SELECT count(*)::int AS n FROM ${tabla}`);
  return fila!.n;
}

/** Sesiones abiertas, llaves sin revocar y enlaces sin cerrar de una persona. */
export const vivo = async (arranque: PrismaClient, usuario = PERSONA.id) => ({
  sesiones: await cuantas(arranque, `sesion WHERE usuario_id = '${usuario}' AND cerrada_en IS NULL`),
  llaves: await cuantas(arranque, `llave_acceso WHERE usuario_id = '${usuario}' AND revocada_en IS NULL`),
  enlaces: await cuantas(arranque, `enlace_acceso WHERE usuario_id = '${usuario}' AND cerrado_en IS NULL`),
});
export const NADA_VIVO = { sesiones: 0, llaves: 0, enlaces: 0 };
