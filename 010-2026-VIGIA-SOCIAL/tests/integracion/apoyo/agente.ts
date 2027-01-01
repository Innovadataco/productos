/** Un cliente inventado listo para que el agente lo atienda: llave de verdad, nombres, temas y permiso de mentira. */
import type { LlaveroVigente } from "@/agente/vigilante-de-clave";
import { randomUUID } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { guardarPersona, type CuentaConectada } from "@/analisis/persona";
import { abrirLlaveCliente, generarLlaveCliente } from "@/cifrado/llave-cliente";
import type { Persona } from "@/clasificador/nombres";
import { abrirCifradorDePermiso } from "@/conexion-x/cifrar-permiso";
import { conMigrador } from "@/db/migrador";
import { sellarPermiso, type PiezaPermiso } from "@/lectura/permiso";
import { Secreto } from "@/x/secreto";
import { USUARIO } from "./gasto";

const CLAVE = Buffer.alloc(32, 7);
export const LLAVERO: LlaveroVigente = { activa: "v1", claves: new Map([["v1", CLAVE]]), tandas: new Map() };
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

/**
 * Una conexión con X ya confirmada, con el permiso cifrado de verdad. La siembra el superusuario sin disparadores: los
 * pasos hasta aquí los prueban los almacenes. Devuelve el id de la fila.
 */
export async function sembrarAutorizacion(
  arranque: PrismaClient,
  cliente: string,
  sobre: unknown,
  { acceso, renovacion, venceEn }: { acceso: string; renovacion: string; venceEn: Date },
): Promise<string> {
  const id = randomUUID();
  const cifrador = abrirCifradorDePermiso({ clienteId: cliente, version: 1, sobre, llavero: LLAVERO });
  const permiso = cifrador.cifrarPermiso(id, { acceso: new Secreto(acceso), renovacion: new Secreto(renovacion) });
  await arranque.$transaction([
    arranque.$executeRawUnsafe("SET LOCAL session_replication_role = replica"),
    arranque.$executeRaw`INSERT INTO x_cuenta (cliente_id, cuenta_x_id) VALUES (${cliente}::text::uuid, ${CUENTA.xId})`,
    arranque.$executeRaw`INSERT INTO x_autorizacion (id, cliente_id, iniciada_por, creada_en, orden, estado,
      permiso_sobre, llave_version, permisos, acceso_vence_en, acceso_emitido_en, cuenta_x_id, cuenta_usuario,
      cuenta_nombre, confirmada_en)
      VALUES (${id}::text::uuid, ${cliente}::text::uuid, ${USUARIO}::text::uuid, now(), 1, 'vigente',
        ${JSON.stringify(permiso)}::text::jsonb, 1, ARRAY['tweet.read','users.read','offline.access'],
        ${venceEn.toISOString()}::text::timestamptz, now() - interval '2 hours', ${CUENTA.xId}, ${CUENTA.usuario},
        'Cuenta inventada', now() - interval '2 hours')`,
  ]);
  return id;
}

/** El permiso tal como quedó guardado, ya abierto. */
export async function permisoGuardado(arranque: PrismaClient, cliente: string, sobre: unknown) {
  const [fila] = await arranque.$queryRaw<Array<{ id: string; estado: string; version: number; permiso: unknown }>>`
    SELECT id::text AS id, estado, token_version AS version, permiso_sobre AS permiso FROM x_autorizacion
    WHERE cliente_id = ${cliente}::text::uuid`;
  const cifrador = abrirCifradorDePermiso({ clienteId: cliente, version: 1, sobre, llavero: LLAVERO });
  const { acceso, renovacion } = cifrador.abrirPermiso(fila!.id, fila!.permiso);
  return { estado: fila!.estado, version: fila!.version, acceso: acceso.revelar(), renovacion: renovacion.revelar() };
}
