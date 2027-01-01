/**
 * La ronda de la conexión de un cliente tal como la arma el agente, contra PostgreSQL con sus roles. X es de mentira.
 * Aquí no se enciende ningún agente: se llama a la ronda directamente.
 */
import { randomBytes, randomUUID } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { crearConexion } from "@/agente/conexion";
import { relojReal } from "@/agente/reloj";
import { crearVigilanteDeClave } from "@/agente/vigilante-de-clave";
import { generarLlaveCliente } from "@/cifrado/llave-cliente";
import type { Llavero } from "@/cifrado/llavero";
import { abrirCifradorDePermiso } from "@/conexion-x/cifrar-permiso";
import { comprobacionesDeClave, conClienteDeAgente } from "@/db/con-cliente";
import { crearRegistro } from "@/registro/log";
import { Secreto } from "@/x/secreto";
import { dependencias, xQueRetira } from "../unit/x/apoyo/x-simulado";
import { LLAVERO, sembrarLlave } from "./apoyo/agente";
import { conexionAMediasVencida, ejecutarSinDisparadores, sembrarComprobacion } from "./apoyo/clave";
import { conectar } from "./apoyo/conexiones";
import { CLIENTES, sembrarConexion } from "./apoyo/conexion-x";
import { vaciarBase } from "./apoyo/limpieza";

const [A, B] = CLIENTES;
const UN_DIA = 24 * 3_600_000;
const OCHO_DIAS = 8 * UN_DIA;
const ENTORNO = {
  VIGIA_CICLO_X_DIA: "1", VIGIA_X_ID_CLIENTE: "app-inventada", VIGIA_X_SECRETO_CLIENTE: "secreto-inventado",
};
let arranque: PrismaClient;
let agente: PrismaClient;

beforeAll(() => {
  arranque = conectar("ARRANQUE");
  agente = conectar("AGENTE", 1);
});
afterAll(async () => {
  if (arranque) await vaciarBase(arranque);
  await Promise.all([arranque, agente].map((db) => db?.$disconnect()));
});

beforeEach(async () => {
  await sembrarConexion(arranque);
  const sobre = await sembrarLlave(arranque, A.id);
  const id = randomUUID();
  const cifrador = abrirCifradorDePermiso({ clienteId: A.id, version: 1, sobre, llavero: LLAVERO });
  const tokens = { acceso: new Secreto("acceso-inventado"), renovacion: new Secreto("renovacion-inventada") };
  await arranque.$transaction([
    arranque.$executeRawUnsafe("SET LOCAL session_replication_role = replica"),
    arranque.$executeRaw`INSERT INTO x_autorizacion (id, cliente_id, iniciada_por, creada_en, orden, estado,
      permiso_sobre, llave_version, permisos, acceso_vence_en, acceso_emitido_en, motivo, retiro_pedido_en)
      VALUES (${id}::text::uuid, ${A.id}::text::uuid, ${A.usuarios[0]}::text::uuid, now(), 1, 'por_retirar',
        ${JSON.stringify(cifrador.cifrarPermiso(id, tokens))}::text::jsonb, 1,
        ARRAY['tweet.read','users.read','offline.access'], now() + interval '30 days', now(), 'pedido', now())`,
  ]);
});

const fila = async () => {
  const [f] = await arranque.$queryRawUnsafe<Array<Record<string, unknown>>>(
    `SELECT estado, intentos, retiros_enviados AS enviados, revisar_en_x AS revisar, turno_id::text AS turno
    FROM x_autorizacion WHERE cliente_id = '${A.id}'`,
  );
  return f!;
};

function montar(llavero: Llavero = LLAVERO) {
  let adelanto = 0;
  const llamadas: string[] = [];
  const retira = xQueRetira();
  const fetch = (async (...args: Parameters<typeof globalThis.fetch>) => {
    llamadas.push(String(args[0]));
    return retira(...args);
  }) as typeof globalThis.fetch;
  const conexion = crearConexion({
    enCliente: (cliente) => (fn) => conClienteDeAgente(cliente, fn, agente),
    registro: crearRegistro({ nivel: "info", escribir: () => {} }),
    entorno: ENTORNO,
    llavero: () => ({ ...llavero, tandas: new Map() }),
    x: dependencias(fetch, { ahora: () => new Date(Date.now() + adelanto) }).d,
  });
  const atender = () => conexion.atender(A.id, new AbortController().signal);
  return { atender, llamadas, adelantar: (ms: number) => void (adelanto += ms) };
}

describe("la ronda de un cliente", () => {
  test("retira con la llave del cliente y lo cierra comprobado", async () => {
    await montar().atender();
    expect(await fila()).toMatchObject({ estado: "cerrada", revisar: false, enviados: 1 });
  });

  test("si la llave del cliente no abre, no toca nada 24 h; después no llama a X y a los 7 días cierra a revisar", async () => {
    // De otro cliente: tiene forma de sobre y no se autentica.
    const { sobre } = generarLlaveCliente(B.id, 1, LLAVERO);
    await arranque.$transaction([
      arranque.$executeRawUnsafe("SET LOCAL session_replication_role = replica"),
      arranque.$executeRaw`UPDATE llave_cliente SET sobre = ${JSON.stringify(sobre)}::text::jsonb
        WHERE cliente_id = ${A.id}::text::uuid`,
    ]);
    const m = montar();
    const antes = await fila();
    await m.atender();
    expect(await fila()).toEqual(antes);
    m.adelantar(UN_DIA);
    await m.atender();
    expect(await fila()).toMatchObject({ estado: "por_retirar", intentos: 1, enviados: 0, turno: null });
    m.adelantar(OCHO_DIAS);
    await m.atender();
    expect(await fila()).toMatchObject({ estado: "cerrada", revisar: true, enviados: 0 });
    expect(m.llamadas).toEqual([]);
  });

  test("si falta la clave maestra no toca la fila, ni pasados los 7 días", async () => {
    const m = montar({ activa: "v2", claves: new Map([["v2", randomBytes(32)]]) });
    const antes = await fila();
    m.adelantar(OCHO_DIAS);
    await m.atender();
    expect(await fila()).toEqual(antes);
    expect(m.llamadas).toEqual([]);
  });
});

test("lo vencido de las conexiones espera a que la clave esté comprobada; la ronda siguiente lo limpia", async () => {
  await sembrarLlave(arranque, B.id);
  await ejecutarSinDisparadores(arranque, conexionAMediasVencida(B));
  const deB = async () => {
    const [f] = await arranque.$queryRawUnsafe<Array<Record<string, unknown>>>(
      `SELECT estado, motivo, revisar_en_x AS revisar,
        (SELECT count(*)::int FROM x_intento WHERE cliente_id = '${B.id}') AS intentos
      FROM x_autorizacion WHERE cliente_id = '${B.id}'`,
    );
    return f!;
  };
  const registro = crearRegistro({ nivel: "info", escribir: () => {} });
  const vigilante = crearVigilanteDeClave({
    llavero: LLAVERO, leer: () => comprobacionesDeClave(agente), reloj: relojReal, registro,
  });
  const conexion = crearConexion({
    enCliente: (cliente) => (fn) => conClienteDeAgente(cliente, fn, agente),
    registro, entorno: ENTORNO, llavero: vigilante.llavero, x: dependencias(xQueRetira()).d,
  });
  const ronda = () => conexion.atender(B.id, new AbortController().signal);

  await vigilante.mirar();
  await ronda();
  expect(await deB()).toEqual({ estado: "canjeando", motivo: null, revisar: false, intentos: 1 });

  await sembrarComprobacion(arranque, LLAVERO);
  await vigilante.mirar();
  await ronda();
  expect(await deB()).toEqual({ estado: "cerrada", motivo: "canje_incierto", revisar: true, intentos: 0 });
});
