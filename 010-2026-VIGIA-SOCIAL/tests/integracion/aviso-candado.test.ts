/** El candado de los topes no es de nombre: quien retenga aquel (hoy solo el agente puede) no frena a nadie. */
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import {
  AJENA, B, comoRol, conectarRoles, consultar, cruzar, DOBLE_EN_A, emitir, evaluar, forzar, pedir, type Quien, type Roles,
  sembrarAvisos, soltarRoles, vaciarAvisos,
} from "./apoyo/avisos";
import { conectar } from "./apoyo/conexiones";
import { intentar } from "./apoyo/transacciones";

const AJENA_EN_B: Quien = { cliente: B.id, usuario: AJENA };

let roles: Roles;
const migrador = conectar("MIGRADOR");

beforeAll(async () => {
  roles = conectarRoles();
  await sembrarAvisos(roles.arranque);
});
beforeEach(() => vaciarAvisos(roles.arranque));
afterAll(async () => {
  await migrador.$disconnect();
  await soltarRoles(roles);
});

describe("el agente retiene el candado de antes, el de nombre", () => {
  /** Con la transacción de `vs010_agente` abierta mientras corre `mientras`. */
  const reteniendo = <T>(mientras: () => Promise<T>): Promise<T> =>
    roles.agente.$transaction(async (tx) => {
      await tx.$executeRawUnsafe("SELECT pg_advisory_xact_lock(hashtextextended('vs010:aviso-topes', 0))");
      return mientras();
    }, { timeout: 20_000 });

  test("el código de otro cliente sale igual", async () => {
    await pedir(roles, AJENA_EN_B, 12);
    expect(await reteniendo(() => emitir(roles, B.id, { registrar: () => {} }))).toHaveLength(1);
  }, 30_000);
});

const FILA = "SELECT id FROM aviso_candado WHERE id = 1 FOR UPDATE";

describe("el candado es una fila que solo el migrador alcanza", () => {
  test.each(["vs010_app", "vs010_agente"] as const)("%s no la lee, no la toma ni la cambia", async (rol) => {
    await comoRol(roles.arranque, rol, DOBLE_EN_A, [], async (tx) => {
      for (const sql of ["SELECT id FROM aviso_candado", FILA, "DELETE FROM aviso_candado",
        "UPDATE aviso_candado SET id = 1", "INSERT INTO aviso_candado (id) VALUES (1)",
        "SELECT public.vs010_aviso_candado()"]) {
        expect((await intentar(tx, sql)).error, sql).toMatch(/permission denied/);
      }
    });
  });

  test("ni el migrador le agrega, le quita ni le pone otra", async () => {
    await comoRol(roles.arranque, "vs010_migrador", DOBLE_EN_A, [], async (tx) => {
      expect(await intentar(tx, "DELETE FROM aviso_candado")).toEqual({ filas: 0, error: "" });
      expect((await intentar(tx, "INSERT INTO aviso_candado (id) VALUES (1)")).error).toMatch(/row-level security/);
    });
    await expect(forzar(roles.arranque, "INSERT INTO aviso_candado (id) VALUES (2)")).rejects.toThrow(/aviso_candado/);
  });

  test.each([
    ["emitir", () => emitir(roles, B.id)],
    ["evaluar", () => evaluar(roles, B.id)],
  ])("%s espera al que la tiene", async (_caso, llamada) => {
    await pedir(roles, AJENA_EN_B, 12);
    const espero = await cruzar(
      (sostener) => migrador.$transaction(async (tx) => {
        expect(await tx.$queryRawUnsafe(FILA)).toHaveLength(1);
        await sostener();
      }),
      llamada,
    );
    expect(espero).toBe(true);
  });

  const LLAMADAS = [
    "public.vs010_aviso_evaluar()",
    "public.vs010_aviso_emitir(gen_random_uuid(), NULL, NULL, decode(repeat('aa', 32), 'hex'))",
  ];

  test.each(LLAMADAS)("sin la fila, %s es un error: nunca sigue sin candado", async (llamada) => {
    await forzar(roles.arranque, "DELETE FROM aviso_candado");
    try {
      await expect(roles.agente.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT set_config('app.cliente_id', ${B.id}::text, true)`;
        await tx.$queryRawUnsafe(`SELECT ${llamada}::text`);
      })).rejects.toThrow(/falta la fila del candado/);
    } finally {
      await forzar(roles.arranque, "INSERT INTO aviso_candado (id) VALUES (1)");
    }
    expect(await consultar(roles.arranque, "SELECT id::int AS id FROM aviso_candado")).toEqual([{ id: 1 }]);
  });

  test.each(LLAMADAS)("fuera de READ COMMITTED, %s se niega", async (llamada) => {
    await expect(roles.agente.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.cliente_id', ${B.id}::text, true)`;
      await tx.$queryRawUnsafe(`SELECT ${llamada}::text`);
    }, { isolationLevel: "RepeatableRead" })).rejects.toThrow(/READ COMMITTED/);
  });
});
