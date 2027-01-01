/**
 * Clave comprobada y la llave del cliente dañada, contra la base: lo vencido se purga aunque la llave no abra, y lo
 * vivo queda como estaba. Datos inventados.
 */
import { randomBytes } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, expect, test } from "vitest";
import { emitirCodigos } from "@/agente/aviso-destino/codigos";
import { generarLlaveCliente } from "@/cifrado/llave-cliente";
import { purgarAvisos } from "@/db/con-cliente";
import { LLAVERO } from "./apoyo/agente";
import { avisosPorVencer, ejecutarSinDisparadores, INTENTO_VIVO, sembrarComprobacion } from "./apoyo/clave";
import { conectar } from "./apoyo/conexiones";
import { CLIENTES, sembrarConexion } from "./apoyo/conexion-x";
import { vaciarBase } from "./apoyo/limpieza";

const [A, B] = CLIENTES;

let arranque: PrismaClient;
let agente: PrismaClient;

beforeAll(() => {
  arranque = conectar("ARRANQUE");
  agente = conectar("AGENTE", 4);
});
afterAll(async () => {
  if (arranque) await vaciarBase(arranque);
  await Promise.all([arranque?.$disconnect(), agente?.$disconnect()]);
});

const filas = async (tabla: string) => {
  const f = await arranque.$queryRawUnsafe<Array<{ fila: Record<string, unknown> }>>(
    `SELECT to_jsonb(t) AS fila FROM ${tabla} t ORDER BY to_jsonb(t)::text`,
  );
  return f.map((x) => x.fila);
};

test("se purga lo vencido; la solicitud viva sigue pedida, sin intento gastado ni señuelo", async () => {
  await sembrarConexion(arranque);
  await sembrarComprobacion(arranque, LLAVERO);
  // La llave de A es el sobre de otro cliente: no se autentica.
  const danada = JSON.stringify(generarLlaveCliente(B.id, 1, LLAVERO).sobre);
  await arranque.$executeRaw`INSERT INTO llave_cliente (cliente_id, version, sobre, kid_maestra)
    VALUES (${A.id}::text::uuid, 1, ${danada}::text::jsonb, 'v1')`;
  await ejecutarSinDisparadores(arranque, avisosPorVencer(A));
  const solicitudes = await filas("aviso_solicitud");
  const intentos = await filas("aviso_intento");

  // La purga va aparte y no abre ninguna llave.
  await purgarAvisos(agente);
  const dichas: string[] = [];
  await expect(emitirCodigos({
    clienteId: A.id, llavero: LLAVERO, llaveDeNumero: randomBytes(32), db: agente,
    registrar: (evento) => void dichas.push(evento),
  })).resolves.toEqual([]);

  expect(dichas).toEqual(["aviso_llave_no_disponible"]);
  const viva = solicitudes.find((s) => s.usuario_id === A.usuarios[1]);
  expect(viva).toMatchObject({ estado: "pedida", codigo_huella: null, ultimos: null, restantes: 5 });
  expect(await filas("aviso_solicitud")).toEqual([viva]);
  expect(await filas("aviso_intento")).toEqual(intentos.filter((i) => i.id === INTENTO_VIVO));
  expect(await filas("aviso_despedida")).toHaveLength(1);
  expect(await filas("aviso_tope")).toEqual([]);
});
