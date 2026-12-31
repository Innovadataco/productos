/** Un cliente inventado listo para que el agente lo atienda: llave de verdad, nombres, temas y permiso de mentira. */
import type { PrismaClient } from "@prisma/client";
import { guardarPersona, type CuentaConectada } from "@/analisis/persona";
import { abrirLlaveCliente, generarLlaveCliente } from "@/cifrado/llave-cliente";
import type { Llavero } from "@/cifrado/llavero";
import type { Persona } from "@/clasificador/nombres";
import { conMigrador } from "@/db/migrador";
import { sellarPermiso, type PiezaPermiso } from "@/lectura/permiso";
import { Secreto } from "@/x/secreto";
import { USUARIO } from "./gasto";

const CLAVE = Buffer.alloc(32, 7);
export const LLAVERO: Llavero = { activa: "v1", claves: new Map([["v1", CLAVE]]) };
/** El mismo llavero, como lo lee el proceso. */
export const ENTORNO_DE_LLAVES = Object.freeze({
  VIGIA_CLAVE_MAESTRA_ACTIVA: "v1",
  VIGIA_CLAVE_MAESTRA_V1: CLAVE.toString("base64"),
});
export const CUENTA: CuentaConectada = Object.freeze({ xId: "7", usuario: "cuenta_ejemplo" });
export const TOKEN = "token-inventado";

/** Devuelve el sobre de la llave. */
export async function sembrarLlave(arranque: PrismaClient, cliente: string): Promise<unknown> {
  const { sobre, kidMaestra } = generarLlaveCliente(cliente, 1, LLAVERO);
  await arranque.$executeRaw`INSERT INTO llave_cliente (cliente_id, version, sobre, kid_maestra)
    VALUES (${cliente}::text::uuid, 1, ${JSON.stringify(sobre)}::text::jsonb, ${kidMaestra})`;
  return sobre;
}

export async function cargarPersona(cliente: string, sobre: unknown, persona: Persona): Promise<void> {
  const llave = { clienteId: cliente, version: 1, llave: abrirLlaveCliente(cliente, 1, sobre, LLAVERO) };
  await conMigrador((tx) => guardarPersona(tx, { llave, cuentaXId: CUENTA.xId, autorId: USUARIO, persona }));
}

export const cargarTemas = (arranque: PrismaClient, cliente: string, temas: readonly string[]) => arranque.$executeRaw`
  INSERT INTO parametro (cliente_id, clave, valor, version, autor_id, motivo)
  VALUES (${cliente}::text::uuid, 'temas', ${JSON.stringify(temas)}::text::jsonb, 1, ${USUARIO}::text::uuid, 'prueba')`;

export function permisoDeMentira(clienteId: string): PiezaPermiso {
  const permiso = sellarPermiso({ token: new Secreto(TOKEN), cuenta: { id: CUENTA.xId, esDuenoDeLaApp: true }, version: "1" });
  return { clienteId, obtener: async () => permiso, renovar: async () => permiso };
}
