/** Los intentos de conectar con X: la web los gasta solo con sus dos funciones, y solo los de su sesión. */
import { readFileSync } from "node:fs";
import type { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { CLIENTES, sembrarConexion, sembrarFilasX } from "./apoyo/conexion-x";
import { conectar } from "./apoyo/conexiones";
import { vaciarBase } from "./apoyo/limpieza";
import { intentar, pasarARol, sinDejarRastro } from "./apoyo/transacciones";
import { conCliente } from "./apoyo/web";

type Transaccion = Parameters<typeof intentar>[0];
const PLAZO = { timeout: 30_000 };
const [A, B] = CLIENTES;
/** `sembrarFilasX` pone la misma huella de estado y de sesión: 01… al de A y 02… al de B. */
const huella = (n: number) => `decode(repeat('0${n}', 32), 'hex')`;
const tomar = (n: number, sesion = n) =>
  `SELECT id::text AS id FROM public.vs010_x_tomar_intento(${huella(n)}, ${huella(sesion)}, now())`;
const OLVIDAR = "SELECT public.vs010_x_olvidar_intento()::text";

let arranque: PrismaClient;
let web: PrismaClient;
let ingreso: PrismaClient;
let agente: PrismaClient;

beforeAll(() => {
  [arranque, web, ingreso, agente] = [conectar("ARRANQUE"), conectar("APP"), conectar("INGRESO"), conectar("AGENTE")];
});
beforeEach(async () => {
  await sembrarConexion(arranque);
  await arranque.$transaction(async (tx) => {
    // Filas en cualquier estado, sin el camino que exigen los disparadores.
    await tx.$executeRawUnsafe("SET LOCAL session_replication_role = replica");
    await sembrarFilasX(tx, A, 1, "cerrada");
    await sembrarFilasX(tx, B, 2, "cerrada");
  });
});
afterAll(async () => {
  await vaciarBase(arranque);
  await Promise.all([arranque, web, ingreso, agente].map((db) => db.$disconnect()));
});

const quedan = async () =>
  (await arranque.$queryRawUnsafe<Array<{ c: string }>>("SELECT cliente_id::text AS c FROM x_intento ORDER BY 1")).map((f) => f.c);
const ids = (tx: Transaccion, sql: string) => tx.$queryRawUnsafe<Array<{ id: string }>>(sql);
const TODOS = [A.id, B.id].sort();

describe("los intentos de X", PLAZO, () => {
  test("con su sesión, toma el suyo una sola vez", async () => {
    expect(await conCliente(A.id, A.usuarios[0], (tx) => ids(tx, tomar(1)), web)).toHaveLength(1);
    expect(await conCliente(A.id, A.usuarios[0], (tx) => ids(tx, tomar(1)), web)).toEqual([]);
    expect(await quedan()).toEqual([B.id]);
  });

  test("con su sesión, olvida el suyo; si ya no existe, no pasa nada", async () => {
    for (let vez = 0; vez < 2; vez++) await conCliente(A.id, A.usuarios[0], (tx) => ids(tx, OLVIDAR), web);
    expect(await quedan()).toEqual([B.id]);
  });

  test("con la sesión de un cliente no se toca el de otro, ni sabiendo sus huellas ni nombrándolo", async () => {
    const tomado = await conCliente(A.id, A.usuarios[0], async (tx) => {
      await tx.$executeRawUnsafe(`SELECT set_config('app.cliente_id', '${B.id}', true),
        set_config('app.usuario_id', '${B.usuarios[0]}', true)`);
      return ids(tx, tomar(2));
    }, web);
    expect(tomado).toEqual([]);
    expect(await quedan()).toEqual(TODOS);
  });

  test("quien está en dos clientes, con la sesión en uno no toca su intento del otro", async () => {
    const [persona] = A.usuarios;
    await arranque.$executeRawUnsafe(
      `INSERT INTO usuario_cliente (cliente_id, usuario_id, rol) VALUES ('${B.id}', '${persona}', 'ejecutivo')`);
    await arranque.$executeRawUnsafe(`UPDATE x_intento SET usuario_id = '${persona}' WHERE cliente_id = '${B.id}'`);
    expect(await conCliente(A.id, persona, (tx) => ids(tx, tomar(2)), web)).toEqual([]);
    await conCliente(A.id, persona, (tx) => ids(tx, OLVIDAR), web);
    expect(await quedan()).toEqual([B.id]);
    expect(await conCliente(B.id, persona, (tx) => ids(tx, tomar(2)), web)).toHaveLength(1);
  });

  test("tampoco el de otra persona del mismo cliente", async () => {
    expect(await conCliente(A.id, A.usuarios[1], (tx) => ids(tx, tomar(1)), web)).toEqual([]);
    await conCliente(A.id, A.usuarios[1], (tx) => ids(tx, OLVIDAR), web);
    expect(await quedan()).toEqual(TODOS);
  });

  test("no lo toma con la huella de otra sesión, ni vencido", async () => {
    const vencido = `SELECT id::text AS id FROM public.vs010_x_tomar_intento(${huella(1)}, ${huella(1)}, now() + interval '1 hour')`;
    const visto = await conCliente(A.id, A.usuarios[0], async (tx) => [await ids(tx, tomar(1, 2)), await ids(tx, vencido)], web);
    expect(visto).toEqual([[], []]);
    expect(await quedan()).toEqual(TODOS);
  });

  test("sin sesión no se borra nada, aunque se nombre al cliente y a la persona", async () => {
    await web.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(`SELECT set_config('app.cliente_id', '${A.id}', true),
        set_config('app.usuario_id', '${A.usuarios[0]}', true)`);
      expect(await ids(tx, tomar(1))).toEqual([]);
      await ids(tx, OLVIDAR);
    });
    expect(await quedan()).toEqual(TODOS);
  });

  test("la web no los borra por su cuenta ni lee lo que guardan", async () => {
    await conCliente(A.id, A.usuarios[0], async (tx) => {
      for (const sql of ["DELETE FROM x_intento", "SELECT verificador_sobre FROM x_intento", "SELECT state_huella FROM x_intento"]) {
        expect((await intentar(tx, sql)).error, sql).toMatch(/permission denied/);
      }
    }, web);
  });

  test("la reversa escrita en AGENTS.md le devuelve a la web anterior lo que usaba, y solo de su cliente", async () => {
    const PERMISOS = [
      "GRANT EXECUTE ON FUNCTION pg_catalog.pg_advisory_xact_lock(bigint) TO vs010_app",
      "GRANT SELECT, DELETE ON TABLE public.x_intento TO vs010_app",
    ];
    const guia = readFileSync("AGENTS.md", "utf8");
    for (const permiso of PERMISOS) expect(guia).toContain(`\n${permiso};\n`);
    const visto = await sinDejarRastro(arranque, PERMISOS, async (tx) => {
      await pasarARol(tx, "vs010_app", { cliente: A.id, usuario: A.usuarios[0] });
      await tx.$executeRawUnsafe("SELECT pg_catalog.pg_advisory_xact_lock(1)");
      return ids(tx, "DELETE FROM x_intento RETURNING cliente_id::text AS id, verificador_sobre, llave_version");
    });
    expect(visto.map((f) => f.id)).toEqual([A.id]);
  });

  test("el ingreso y el agente no ejecutan ninguna", async () => {
    for (const db of [ingreso, agente]) {
      for (const sql of [tomar(1), OLVIDAR]) {
        expect((await db.$transaction((tx) => intentar(tx, sql))).error, sql).toMatch(/permission denied/);
      }
    }
  });
});
