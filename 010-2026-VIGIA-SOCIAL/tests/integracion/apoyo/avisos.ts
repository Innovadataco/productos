/**
 * Dos clientes, dos personas en cada uno, una que además está en los dos y un administrador de IDC que no es miembro de
 * ninguno. Datos inventados.
 */
import { randomBytes } from "node:crypto";
import type { Prisma, PrismaClient } from "@prisma/client";
import { generarLlaveCliente } from "@/cifrado/llave-cliente";
import { CLIENTES, sembrarConexion } from "./conexion-x";
import { pasarARol, sinDejarRastro } from "./transacciones";

export const [A, B] = CLIENTES;
/** La persona que está en los dos clientes. */
export const DOBLE = A.usuarios[0];
export const OTRA = A.usuarios[1];
export const AJENA = B.usuarios[0];
export const ADMIN = "00000000-0000-4000-8000-0000000000ad";

export const llavero = { activa: "v1", claves: new Map([["v1", randomBytes(32)]]) };

export const SOBRE = `'{"v":1,"kid":"v1","iv":"aXY=","tag":"dGFn","ct":"x"}'::jsonb`;
export const HUELLA = (letra: string): string => `decode(repeat('${letra.repeat(2)}', 32), 'hex')`;
export const uuid = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

export async function sembrarAvisos(arranque: PrismaClient): Promise<void> {
  await sembrarConexion(arranque);
  await arranque.$executeRawUnsafe(
    `INSERT INTO usuario_cliente (cliente_id, usuario_id, rol) VALUES ('${B.id}', '${DOBLE}', 'ejecutivo')`,
  );
  await arranque.$executeRawUnsafe(`INSERT INTO usuario (id, correo) VALUES ('${ADMIN}', 'admin@ejemplo.example')`);
  await arranque.$executeRawUnsafe(`INSERT INTO administrador_idc (usuario_id) VALUES ('${ADMIN}')`);
  for (const c of CLIENTES) {
    const { sobre, kidMaestra } = generarLlaveCliente(c.id, 1, llavero);
    await arranque.$executeRaw`INSERT INTO llave_cliente (cliente_id, version, sobre, kid_maestra)
      VALUES (${c.id}::uuid, 1, ${JSON.stringify(sobre)}::jsonb, ${kidMaestra})`;
  }
}

export interface Quien {
  readonly cliente: string;
  readonly usuario: string;
}

export const DOBLE_EN_A: Quien = { cliente: A.id, usuario: DOBLE };

/** Siembra sin disparadores, pasa al rol pedido y revisa; todo se deshace. */
export function comoRol<T>(
  arranque: PrismaClient,
  rol: "vs010_app" | "vs010_agente" | "vs010_migrador" | null,
  quien: Quien,
  sembrar: string[],
  revisar: (tx: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  const antes = ["SET LOCAL session_replication_role = replica", ...sembrar, "SET LOCAL session_replication_role = origin"];
  return sinDejarRastro(arranque, antes, async (tx) => {
    if (rol) await pasarARol(tx, rol, quien);
    return revisar(tx);
  });
}

/** Una fila completa de cada tabla para una persona de un cliente (para sembrar sin disparadores). */
export function filasDe({ cliente, usuario }: Quien, n: number): string[] {
  const [aceptacion, solicitud] = [uuid(100 + n), uuid(200 + n)];
  const dueno = `'${cliente}', '${usuario}'`;
  return [
    `INSERT INTO aviso_aceptacion (id, cliente_id, usuario_id, texto_version, texto, aceptada_en)
      VALUES ('${aceptacion}', ${dueno}, 1, 'texto', now())`,
    `INSERT INTO aviso_solicitud (id, cliente_id, usuario_id, aceptacion_id, numero_sobre, llave_version, ultimos,
      numero_huella, codigo_huella, estado, restantes, pedida_en, emitida_en, vence_en)
      VALUES ('${solicitud}', ${dueno}, '${aceptacion}', ${SOBRE}, 1, '12', ${HUELLA("a")}, ${HUELLA("b")}, 'enviada',
      5, now(), now(), now() + interval '10 minutes')`,
    `INSERT INTO aviso_intento (id, cliente_id, usuario_id, solicitud_id, codigo_huella, escrito_en)
      VALUES ('${uuid(300 + n)}', ${dueno}, '${solicitud}', ${HUELLA("c")}, now())`,
    `INSERT INTO aviso_destino (cliente_id, usuario_id, numero_sobre, llave_version, ultimos, numero_huella,
      aceptacion_id, confirmado_en) VALUES (${dueno}, ${SOBRE}, 1, '12', ${HUELLA("a")}, '${aceptacion}', now())`,
    `INSERT INTO aviso_despedida (id, cliente_id, usuario_id, numero_sobre, llave_version, numero_huella, creada_en,
      vence_en) VALUES ('${uuid(400 + n)}', ${dueno}, ${SOBRE}, 1, ${HUELLA("d")}, now(), now() + interval '24 hours')`,
  ];
}
