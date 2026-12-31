/** La comprobación del rol conectado, con una base falsa. Con los roles reales la prueba tests/integracion/arranque.test.ts. */
import { describe, expect, test, vi } from "vitest";
import { comprobarRol, RolInesperado } from "@/db/comprobar-rol";

const BIEN = { sesion: "vs010_app", actual: "vs010_app", superusuario: false, salta: false };

const baseCon = (filas: unknown) => ({ $queryRaw: vi.fn(async () => filas) }) as never;

describe("comprobarRol", () => {
  test("acepta el rol esperado, sin superusuario ni BYPASSRLS", async () => {
    await expect(comprobarRol(baseCon([BIEN]), "vs010_app")).resolves.toBeUndefined();
  });

  test("consulta session_user, current_user, rolsuper y rolbypassrls", async () => {
    const consulta = vi.fn(async (_partes: TemplateStringsArray) => [BIEN]);

    await comprobarRol({ $queryRaw: consulta } as never, "vs010_app");

    const sql = consulta.mock.calls[0]![0].join("?");
    for (const pieza of ["session_user", "current_user", "rolsuper", "rolbypassrls", "pg_catalog.pg_roles"]) {
      expect(sql).toContain(pieza);
    }
  });

  test.each([
    ["session_user es otro (SET ROLE)", [{ ...BIEN, sesion: "vigia_ci" }]],
    ["current_user es otro", [{ ...BIEN, actual: "vs010_agente" }]],
    ["los dos son otro rol", [{ ...BIEN, sesion: "vs010_agente", actual: "vs010_agente" }]],
    ["es superusuario", [{ ...BIEN, superusuario: true }]],
    ["salta la seguridad por fila", [{ ...BIEN, salta: true }]],
    ["no dice si es superusuario", [{ ...BIEN, superusuario: null }]],
    ["no dice si salta la seguridad", [{ sesion: "vs010_app", actual: "vs010_app", superusuario: false }]],
    ["no devuelve filas", []],
    ["devuelve dos filas", [BIEN, BIEN]],
    ["no devuelve una lista", undefined],
  ])("rechaza si %s y nombra el rol esperado", async (_caso, filas) => {
    const intento = comprobarRol(baseCon(filas), "vs010_app");

    await expect(intento).rejects.toBeInstanceOf(RolInesperado);
    await expect(intento).rejects.toThrow(/vs010_app/);
  });

  test("si la base no responde, el error nombra el rol y no arrastra la URL ni la clave", async () => {
    const detalle = "no llego a postgresql://vs010_app:clave-inventada@127.0.0.1:1/vigia_test";
    const db = { $queryRaw: vi.fn(async () => Promise.reject(new Error(detalle))) } as never;

    const error = await comprobarRol(db, "vs010_agente").catch((e: unknown) => e as Error);

    expect(error).toBeInstanceOf(RolInesperado);
    expect((error as Error).message).toMatch(/vs010_agente/);
    expect(`${(error as Error).stack} ${JSON.stringify(error)}`).not.toMatch(/clave-inventada|postgresql:/);
    expect((error as Error).cause).toBeUndefined();
  });
});
