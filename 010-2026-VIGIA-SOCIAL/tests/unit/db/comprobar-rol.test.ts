/** La comprobación del rol conectado, con una base falsa. Con los roles reales la prueba tests/integracion/arranque.test.ts. */
import { describe, expect, test, vi } from "vitest";
import { comprobarRol, RolInesperado } from "@/db/comprobar-rol";

const BIEN = { sesion: "vs010_app", actual: "vs010_app", superusuario: false, salta: false, membresias: false, candados: false };

const baseCon = (filas: unknown) => ({ $queryRaw: vi.fn(async () => filas) }) as never;

describe("comprobarRol", () => {
  test("acepta el rol esperado, sin superusuario ni BYPASSRLS", async () => {
    await expect(comprobarRol(baseCon([BIEN]), "vs010_app")).resolves.toBeUndefined();
  });

  test("consulta session_user, current_user, rolsuper y rolbypassrls", async () => {
    const consulta = vi.fn(async (_partes: TemplateStringsArray) => [BIEN]);

    await comprobarRol({ $queryRaw: consulta } as never, "vs010_app");

    const sql = consulta.mock.calls[0]![0].join("?");
    for (const pieza of ["session_user", "current_user", "rolsuper", "rolbypassrls", "pg_catalog.pg_roles", "pg_catalog.pg_auth_members"]) {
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
    ["tiene membresías", [{ ...BIEN, membresias: true }]],
    ["no dice si tiene membresías", [{ sesion: "vs010_app", actual: "vs010_app", superusuario: false, salta: false }]],
    ["sus candados no son los que le tocan", [{ ...BIEN, candados: true }]],
    ["no dice si sus candados son los suyos", [{ ...BIEN, candados: undefined }]],
    ["no devuelve filas", []],
    ["devuelve dos filas", [BIEN, BIEN]],
    ["no devuelve una lista", undefined],
  ])("rechaza si %s y nombra el rol esperado", async (_caso, filas) => {
    const intento = comprobarRol(baseCon(filas), "vs010_app");

    await expect(intento).rejects.toBeInstanceOf(RolInesperado);
    await expect(intento).rejects.toThrow(/vs010_app/);
  });

  const fallaCon = async (fallo: object) => {
    const db = { $queryRaw: vi.fn(async () => Promise.reject(fallo)) } as never;
    return (await comprobarRol(db, "vs010_app").catch((e: unknown) => e)) as Error;
  };
  const CON_CLAVE = "fallo en postgresql://vs010_app:clave-inventada@127.0.0.1:1/vigia_test";

  test.each([
    ["clave mala (errorCode, al conectar)", { errorCode: "P1000" }, "P1000"],
    ["base caída (errorCode, al conectar)", { errorCode: "P1001" }, "P1001"],
    ["consulta rechazada (code)", { code: "P2010" }, "P2010"],
  ])("%s: el error agrega solo el código de Prisma", async (_caso, campos, codigo) => {
    const error = await fallaCon(Object.assign(new Error(CON_CLAVE), campos));

    expect(error.message).toContain(`no se pudo consultar la base (${codigo}).`);
    expect(`${error.stack} ${JSON.stringify(error)}`).not.toMatch(/clave-inventada|postgresql:/);
    expect(error.cause).toBeUndefined();
  });

  test.each(["P100", "P10000", "p1001", "X1001", " P1001", "P1001\n", CON_CLAVE, 1001, null])(
    "un código sin la forma acordada no se muestra: %j",
    async (codigo) => {
      const error = await fallaCon(Object.assign(new Error(CON_CLAVE), { code: codigo, errorCode: codigo }));

      expect(error.message).toMatch(/no se pudo consultar la base\.$/);
    },
  );

  test.each([undefined, null, "P1001"])("un rechazo que no es un objeto (%j) no rompe", async (fallo) => {
    const db = { $queryRaw: vi.fn(async () => Promise.reject(fallo)) } as never;

    await expect(comprobarRol(db, "vs010_app")).rejects.toThrow(/no se pudo consultar la base\./);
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
