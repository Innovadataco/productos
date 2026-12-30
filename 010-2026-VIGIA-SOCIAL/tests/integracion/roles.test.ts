/**
 * Prueba 4 de aceptación: los roles con los que corren la app y el agente no pueden saltarse la seguridad por fila.
 * Se conecta con los roles reales. Las mutaciones las aplica el superusuario de arranque y las revierte al salir.
 */
import type { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { conectar } from "./apoyo/conexiones";
import { tablasSinCubrir, vaciarBase } from "./apoyo/limpieza";
import {
  problemasDePropiedad,
  problemasDelRolConectado,
  problemasDeRls,
  ROLES_SIN_PROPIEDAD,
  rolesQueSaltanRls,
} from "./apoyo/revisiones";
import { sinDejarRastro } from "./apoyo/transacciones";

const CLIENTES = ["a", "b"].map((letra) => [8, 4, 4, 4, 12].map((largo) => letra.repeat(largo)).join("-"));
const [PRIMERO] = CLIENTES as [string, string];
const MIEMBRO = [8, 4, 4, 4, 12].map((largo) => "f".repeat(largo)).join("-");

let arranque: PrismaClient;
let migrador: PrismaClient;
let app: PrismaClient;
let agente: PrismaClient;
let superusuarioDeArranque: string;
let permisosAntes: string;

beforeAll(async () => {
  arranque = conectar("ARRANQUE");
  migrador = conectar("MIGRADOR");
  // Una sola conexión: así la consulta siguiente a una transacción reutiliza la misma sesión.
  app = conectar("APP", 1);
  agente = conectar("AGENTE", 1);
  const [fila] = await arranque.$queryRaw<Array<{ actual: string }>>`SELECT current_user::text AS actual`;
  superusuarioDeArranque = fila!.actual;
  permisosAntes = await permisosDeCliente();
});

afterAll(async () => {
  await Promise.all([arranque, migrador, app, agente].map((db) => db?.$disconnect()));
});

/** Dueño y permisos de `cliente`, tal como los guarda el catálogo. */
async function permisosDeCliente(): Promise<string> {
  const [fila] = await arranque.$queryRaw<Array<{ permisos: string }>>`
    SELECT pg_get_userbyid(relowner)::text || ' ' || relacl::text AS permisos
    FROM pg_class WHERE oid = 'public.cliente'::regclass`;
  return fila!.permisos;
}

/** Para atributos de rol, que la sesión del rol debe ver confirmados: aplica, revisa y revierte aunque falle. */
async function conMutacion<T>(aplicar: string, revertir: string, revisar: () => Promise<T>): Promise<T> {
  await arranque.$executeRawUnsafe(aplicar);
  try {
    return await revisar();
  } finally {
    await arranque.$executeRawUnsafe(revertir);
  }
}

const roles = () =>
  [
    ["vs010_app", () => app],
    ["vs010_agente", () => agente],
    ["vs010_migrador", () => migrador],
  ] as const;

describe("roles reales", () => {
  test.each(roles())("%s entra con su nombre, sin superusuario, BYPASSRLS, creación ni membresías", async (rol, db) => {
    expect(await problemasDelRolConectado(db(), rol)).toEqual([]);
  });

  test("todo en public es del migrador; la app y el agente no son dueños de nada", async () => {
    expect(await problemasDePropiedad(arranque)).toEqual([]);
  });

  // Lista cerrada. El rol de respaldo de la fase F (BYPASSRLS, solo lectura) se agregará aquí, con su motivo.
  test("solo el superusuario de arranque puede saltar la seguridad por fila", async () => {
    expect(await rolesQueSaltanRls(arranque)).toEqual([superusuarioDeArranque]);
    expect(ROLES_SIN_PROPIEDAD).not.toContain(superusuarioDeArranque);
  });

  test("cliente tiene la seguridad por fila activa y forzada", async () => {
    expect(await problemasDeRls(arranque, "cliente")).toEqual([]);
  });
});

describe("la seguridad por fila en cliente", () => {
  afterAll(async () => {
    await vaciarBase(arranque);
  });

  beforeAll(async () => {
    await vaciarBase(arranque);
    for (const id of CLIENTES) {
      await migrador.$executeRawUnsafe(`INSERT INTO cliente (id, nombre) VALUES ('${id}', 'Cliente Ficticio') ON CONFLICT DO NOTHING`);
    }
    await migrador.$executeRawUnsafe(`INSERT INTO usuario (id, correo) VALUES ('${MIEMBRO}', 'miembro@ejemplo.example')`);
    await migrador.$executeRawUnsafe(
      `INSERT INTO usuario_cliente (cliente_id, usuario_id, rol) VALUES ('${PRIMERO}', '${MIEMBRO}', 'ejecutivo')`,
    );
  });

  test("el migrador ve los dos clientes que inserta", async () => {
    expect(await migrador.cliente.count()).toBe(CLIENTES.length);
  });

  test("vs010_app sin cliente fijado no ve ninguno", async () => {
    expect(await app.cliente.findMany()).toEqual([]);
  });

  test("vs010_app con un cliente fijado ve solo ese, y después ninguno", async () => {
    const vistos = await app.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT set_config('app.cliente_id', ${PRIMERO}::text, true)`;
      await tx.$queryRaw`SELECT set_config('app.usuario_id', ${MIEMBRO}::text, true)`;
      return tx.cliente.findMany();
    });
    expect(vistos.map((c) => c.id)).toEqual([PRIMERO]);
    // Misma conexión: la variable queda en '' y NULLIF la vuelve nula (sin error y sin filas).
    expect(await app.cliente.findMany()).toEqual([]);
  });

  // El agente lista los clientes solo con la función; la tabla (con los nombres) no la lee.
  test("vs010_agente no lee cliente, pero sí lista los activos con la función", async () => {
    await expect(agente.cliente.findMany()).rejects.toThrow(/permission denied/);
    const activos = await agente.$queryRaw<Array<{ id: string }>>`SELECT vs010_clientes_activos()::text AS id`;
    expect(activos.map((c) => c.id).sort()).toEqual(CLIENTES);
  });

  test.each(roles().slice(0, 2))("%s no puede escribir en cliente", async (_rol, db) => {
    await expect(db().$executeRawUnsafe("INSERT INTO cliente DEFAULT VALUES")).rejects.toThrow(/permission denied/);
    await expect(db().$executeRawUnsafe("UPDATE cliente SET estado = 'baja'")).rejects.toThrow(/permission denied/);
    await expect(db().$executeRawUnsafe("DELETE FROM cliente")).rejects.toThrow(/permission denied/);
  });
});

describe("plazos por rol", () => {
  test.each([
    ["vs010_app", "15s", "5s", "30s"],
    ["vs010_agente", "30s", "5s", "60s"],
    ["vs010_migrador", "5min", "10s", "60s"],
  ])("%s: sentencia %s, candado %s, transacción quieta %s", async (rol, sentencia, candado, quieta) => {
    const [fila] = await arranque.$queryRaw<Array<{ config: string[] | null }>>`
      SELECT rolconfig AS config FROM pg_roles WHERE rolname = ${rol}`;
    expect([...(fila?.config ?? [])].sort()).toEqual([
      `idle_in_transaction_session_timeout=${quieta}`,
      `lock_timeout=${candado}`,
      `statement_timeout=${sentencia}`,
    ]);
  });

  test("la sesión de la app los tiene puestos", async () => {
    const [fila] = await app.$queryRaw<Array<{ plazo: string }>>`SELECT current_setting('statement_timeout') AS plazo`;
    expect(fila?.plazo).toBe("15s");
  });
});

describe("la limpieza de las pruebas", () => {
  test("cubre todas las tablas de public", async () => {
    expect(await tablasSinCubrir(arranque)).toEqual([]);
  });

  test("mutación: con una tabla que no conoce, la ve y vaciarBase falla", async () => {
    await arranque.$executeRawUnsafe("CREATE TABLE intrusa_sin_limpieza (x int)");
    try {
      expect(await tablasSinCubrir(arranque)).toEqual(["intrusa_sin_limpieza"]);
      await expect(vaciarBase(arranque)).rejects.toThrow(/intrusa_sin_limpieza/);
    } finally {
      await arranque.$executeRawUnsafe("DROP TABLE intrusa_sin_limpieza");
    }
  });
});

describe("mínimos privilegios", () => {
  test.each(roles().slice(0, 2))("%s no crea tablas, ni temporales", async (_rol, db) => {
    await expect(db().$executeRawUnsafe("CREATE TABLE intrusa (x int)")).rejects.toThrow(/permission denied/);
    await expect(db().$executeRawUnsafe("CREATE TEMP TABLE intrusa (x int)")).rejects.toThrow(/permission denied/);
  });

  test("una función nueva del migrador no la ejecuta nadie por omisión", async () => {
    await migrador.$executeRawUnsafe("CREATE OR REPLACE FUNCTION vs010_prueba() RETURNS int LANGUAGE sql AS 'SELECT 1'");
    try {
      for (const db of [app, agente]) {
        await expect(db.$queryRawUnsafe("SELECT vs010_prueba()")).rejects.toThrow(/permission denied/);
      }
    } finally {
      await migrador.$executeRawUnsafe("DROP FUNCTION vs010_prueba()");
    }
  });
});

describe("mutaciones que las revisiones deben ver", () => {
  test("ALTER ROLE vs010_app BYPASSRLS", async () => {
    const problemas = await conMutacion("ALTER ROLE vs010_app BYPASSRLS", "ALTER ROLE vs010_app NOBYPASSRLS", async () => [
      ...(await problemasDelRolConectado(app, "vs010_app")),
      ...(await rolesQueSaltanRls(arranque)),
    ]);
    expect(problemas).toContain("vs010_app tiene rolbypassrls");
    expect(problemas).toContain("vs010_app");
  });

  test("ALTER TABLE cliente OWNER TO vs010_app", async () => {
    const problemas = await sinDejarRastro(arranque, "ALTER TABLE cliente OWNER TO vs010_app", problemasDePropiedad);
    expect(problemas).toEqual(["cliente es de vs010_app"]);
  });

  test("ALTER TABLE cliente NO FORCE ROW LEVEL SECURITY", async () => {
    const problemas = await sinDejarRastro(arranque, "ALTER TABLE cliente NO FORCE ROW LEVEL SECURITY", (tx) =>
      problemasDeRls(tx, "cliente"),
    );
    expect(problemas).toEqual(["cliente sin FORCE ROW LEVEL SECURITY"]);
  });

  test("después de revertir, las revisiones vuelven a salir limpias", async () => {
    expect(await problemasDelRolConectado(app, "vs010_app")).toEqual([]);
    expect(await problemasDePropiedad(arranque)).toEqual([]);
    expect(await problemasDeRls(arranque, "cliente")).toEqual([]);
    // Las mutaciones no dejan rastro: ni el dueño ni los permisos cambian.
    expect(await permisosDeCliente()).toBe(permisosAntes);
  });
});
