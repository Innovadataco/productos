/**
 * `vs010_cliente_actual()` falla cerrado: el cliente fijado solo cuenta si está activo y, salvo para el agente, si el
 * usuario activo existe, está activo y es miembro o administrador de IDC. Con los roles reales; las mutaciones se
 * aplican en transacciones que se deshacen. Datos inventados.
 */
import type { Prisma, PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { bajaEnTransaccion } from "@/comandos/baja";
import { conCliente, conClienteDeAgente, type Transaccion } from "@/db/con-cliente";
import { conMigrador } from "@/db/migrador";
import { conectar } from "./apoyo/conexiones";
import { vaciarBase } from "./apoyo/limpieza";
import { intentar, pasarARol, sinDejarRastro } from "./apoyo/transacciones";

const uuidDe = (digito: string): string => [8, 4, 4, 4, 12].map((largo) => digito.repeat(largo)).join("-");

const CLIENTE = uuidDe("c");
const MIEMBRO = uuidDe("f");
/** Administrador de IDC que no es miembro. */
const ADMIN = uuidDe("8");
const SUELTO = uuidDe("7");
const ROL_INVENTADO = "vs010_inventado";

let arranque: PrismaClient;
let migrador: PrismaClient;
let app: PrismaClient;
let agente: PrismaClient;

beforeAll(() => {
  arranque = conectar("ARRANQUE");
  migrador = conectar("MIGRADOR");
  app = conectar("APP");
  agente = conectar("AGENTE", 1);
});

beforeEach(async () => {
  await vaciarBase(arranque);
  for (const sentencia of [
    `INSERT INTO cliente (id, nombre) VALUES ('${CLIENTE}', 'Cliente Ficticio A')`,
    `INSERT INTO usuario (id, correo) VALUES ('${MIEMBRO}', 'miembro@ejemplo.example'), ('${ADMIN}', 'admin@ejemplo.example'),
       ('${SUELTO}', 'suelto@ejemplo.example')`,
    `INSERT INTO usuario_cliente (cliente_id, usuario_id, rol) VALUES ('${CLIENTE}', '${MIEMBRO}', 'ejecutivo')`,
    `INSERT INTO administrador_idc (usuario_id) VALUES ('${ADMIN}')`,
    `INSERT INTO llave_cliente (cliente_id, version, sobre, kid_maestra) VALUES ('${CLIENTE}', 1, '{}', 'v1')`,
    `INSERT INTO auditoria (cliente_id, accion) VALUES ('${CLIENTE}', 'ALTA_CLIENTE')`,
  ]) {
    await migrador.$executeRawUnsafe(sentencia);
  }
  await arranque.$executeRawUnsafe(
    `INSERT INTO parametro (cliente_id, clave, valor, version, autor_id, motivo)
     VALUES ('${CLIENTE}', 'intervalo_lectura_min', '8', 1, '${MIEMBRO}', 'alta inventada')`,
  );
});

afterAll(async () => {
  if (arranque) await vaciarBase(arranque);
  await Promise.all([arranque, migrador, app, agente].map((db) => db?.$disconnect()));
});

const TABLAS = ["cliente", "parametro", "auditoria", "llave_cliente"] as const;

/** Las tablas en las que la conexión ve alguna fila. */
async function visibles(tx: Transaccion, tablas: readonly string[] = TABLAS): Promise<string[]> {
  const vistas: string[] = [];
  for (const tabla of tablas) {
    const [fila] = await tx.$queryRawUnsafe<Array<{ n: number }>>(`SELECT count(*)::int AS n FROM ${tabla}`);
    if (fila!.n > 0) vistas.push(tabla);
  }
  return vistas;
}

const activo = async (tx: Transaccion): Promise<string | null> => {
  const [fila] = await tx.$queryRaw<Array<{ id: string | null }>>`SELECT vs010_cliente_actual()::text AS id`;
  return fila!.id;
};

/** Todo lo que la app alcanza con ese usuario: lo que lee y en qué tablas logra insertar. */
const alcance = (usuario: string) => async (tx: Transaccion): Promise<string[]> => {
  const alcanzado = (await visibles(tx)).map((tabla) => `lee ${tabla}`);
  for (const [tabla, sentencia] of [
    [
      "parametro",
      `INSERT INTO parametro (cliente_id, clave, valor, version, autor_id, motivo)
       VALUES ('${CLIENTE}', 'zona_horaria', '"America/Bogota"', 1, '${usuario}', 'cambio inventado')`,
    ],
    [
      "auditoria",
      `INSERT INTO auditoria (cliente_id, actor_id, accion) VALUES ('${CLIENTE}', '${usuario}', 'CAMBIO_PARAMETRO')`,
    ],
  ] as const) {
    const { error } = await intentar(tx, sentencia);
    if (!/row-level security/.test(error)) alcanzado.push(error === "" ? `inserta ${tabla}` : `${tabla}: ${error}`);
  }
  return alcanzado;
};

const TODO = [...TABLAS.map((tabla) => `lee ${tabla}`), "inserta parametro", "inserta auditoria"];

const comoApp = (usuario: string) => conCliente(CLIENTE, usuario, alcance(usuario), app);

const BAJA_DE_CLIENTE = `UPDATE cliente SET estado = 'baja', baja_en = now() WHERE id = '${CLIENTE}'`;
const bajaDeUsuario = (usuario: string) => `UPDATE usuario SET estado = 'baja' WHERE id = '${usuario}'`;
const QUITAR_RELACION = `DELETE FROM usuario_cliente WHERE usuario_id = '${MIEMBRO}'`;

describe("entre dos transacciones, el cambio confirmado corta el acceso", () => {
  test("control: el miembro y el administrador activos leen e insertan", async () => {
    expect(await comoApp(MIEMBRO)).toEqual(TODO);
    expect(await comoApp(ADMIN)).toEqual(TODO);
  });

  test("(a) baja del cliente: ni el miembro ni el administrador ni el agente leen o escriben", async () => {
    expect(await comoApp(MIEMBRO)).toEqual(TODO);
    await conMigrador((tx) => bajaEnTransaccion(tx, CLIENTE));
    expect(await comoApp(MIEMBRO)).toEqual([]);
    expect(await comoApp(ADMIN)).toEqual([]);
    expect(await conClienteDeAgente(CLIENTE, (tx) => visibles(tx, ["parametro", "llave_cliente"]), agente)).toEqual([]);
  });

  test.each([
    ["el miembro", MIEMBRO],
    ["el administrador", ADMIN],
  ])("(b) baja del usuario: %s deja de leer y escribir", async (_quien, usuario) => {
    expect(await comoApp(usuario)).toEqual(TODO);
    await arranque.$executeRawUnsafe(bajaDeUsuario(usuario));
    expect(await comoApp(usuario)).toEqual([]);
  });

  test("(c) usuario activo pero ya sin relación con el cliente: 0 filas", async () => {
    expect(await comoApp(MIEMBRO)).toEqual(TODO);
    await arranque.$executeRawUnsafe(QUITAR_RELACION);
    expect(await comoApp(MIEMBRO)).toEqual([]);
  });

  test.each([
    ["que no es miembro", SUELTO],
    ["que no existe", uuidDe("1")],
  ])("un usuario %s no alcanza nada", async (_caso, usuario) => {
    expect(await comoApp(usuario)).toEqual([]);
  });

  test("sin usuario fijado, la app y el migrador quedan sin cliente", async () => {
    for (const db of [app, migrador]) {
      expect(await conClienteDeAgente(CLIENTE, activo, db)).toBeNull();
    }
    expect(await conClienteDeAgente(CLIENTE, (tx) => visibles(tx, TABLAS), app)).toEqual([]);
  });
});

describe("(e) el agente", () => {
  test("lee su cliente activo sin usuario", async () => {
    expect(await conClienteDeAgente(CLIENTE, activo, agente)).toBe(CLIENTE);
    expect(await conClienteDeAgente(CLIENTE, (tx) => visibles(tx, ["parametro", "llave_cliente"]), agente)).toEqual([
      "parametro",
      "llave_cliente",
    ]);
  });

  test("con un cliente que no existe no tiene cliente", async () => {
    expect(await conClienteDeAgente(uuidDe("2"), activo, agente)).toBeNull();
  });
});

/** La definición vigente de una función con un trozo cambiado; falla si el trozo no está. */
async function mutada(firma: string, trozo: string | RegExp, cambio: string): Promise<string> {
  const [fila] = await arranque.$queryRawUnsafe<Array<{ definicion: string }>>(
    `SELECT pg_get_functiondef('public.${firma}'::regprocedure) AS definicion`,
  );
  const nueva = fila!.definicion.replace(trozo, cambio);
  expect(nueva).not.toBe(fila!.definicion);
  return nueva;
}

/** La función de la migración inicial: solo lee la variable. */
const FUNCION_0001 = `CREATE OR REPLACE FUNCTION vs010_cliente_actual() RETURNS uuid LANGUAGE sql STABLE
  AS $$ SELECT NULLIF(pg_catalog.current_setting('app.cliente_id', true), '')::uuid $$`;

/** Cambios y lectura en una sola transacción que se deshace. */
const comoAppTras = (cambios: string[], usuario = MIEMBRO) =>
  sinDejarRastro(arranque, cambios, async (tx) => {
    await pasarARol(tx, "vs010_app", { cliente: CLIENTE, usuario });
    return alcance(usuario)(tx);
  });

describe("mutaciones de vs010_cliente_actual", () => {
  test.each([
    ["la baja del cliente", BAJA_DE_CLIENTE],
    ["la baja del usuario", bajaDeUsuario(MIEMBRO)],
    ["la relación borrada", QUITAR_RELACION],
  ])("con la función de 0001 se sigue leyendo tras %s", async (_caso, cambio) => {
    expect(await comoAppTras([cambio])).toEqual([]);
    expect(await comoAppTras([cambio, FUNCION_0001])).toContain("lee llave_cliente");
  });

  test("sin mirar el estado del usuario, el de baja sigue leyendo", async () => {
    const sinEstado = await mutada("vs010_cliente_actual()", "u.estado = 'activo'", "true");
    expect(await comoAppTras([bajaDeUsuario(MIEMBRO)])).toEqual([]);
    expect(await comoAppTras([bajaDeUsuario(MIEMBRO), sinEstado])).toContain("lee llave_cliente");
  });
});

/** (d) Un rol que una migración futura pudiera sumar a una política: fija el cliente y no dice usuario. */
function comoRolNuevo(mutaciones: string[], usuario?: string): Promise<string[]> {
  const preparar = [
    `CREATE ROLE ${ROL_INVENTADO} NOLOGIN`,
    `GRANT USAGE ON SCHEMA public TO ${ROL_INVENTADO}`,
    `GRANT SELECT ON parametro TO ${ROL_INVENTADO}`,
    `GRANT EXECUTE ON FUNCTION vs010_cliente_actual() TO ${ROL_INVENTADO}`,
    `ALTER POLICY parametro_inquilino_lee ON parametro TO vs010_app, vs010_agente, ${ROL_INVENTADO}`,
  ];
  return sinDejarRastro(arranque, [...preparar, ...mutaciones], async (tx: Prisma.TransactionClient) => {
    await tx.$executeRawUnsafe(`SET LOCAL SESSION AUTHORIZATION ${ROL_INVENTADO}`);
    await tx.$executeRaw`SELECT set_config('app.cliente_id', ${CLIENTE}::text, true)`;
    await tx.$executeRaw`SELECT set_config('app.usuario_id', ${usuario ?? ""}::text, true)`;
    return visibles(tx, ["parametro"]);
  });
}

describe("(d) un rol nuevo no está exento", () => {
  test("sin usuario no ve nada; con un miembro, sí (la política lo alcanza)", async () => {
    expect(await comoRolNuevo([])).toEqual([]);
    expect(await comoRolNuevo([], MIEMBRO)).toEqual(["parametro"]);
  });

  test("mutación: exigir usuario solo a vs010_app deja exento al rol nuevo", async () => {
    const soloLaApp = await mutada("vs010_cliente_actual()", "session_user IN ('vs010_agente')", "session_user <> 'vs010_app'");
    expect(await comoRolNuevo([soloLaApp])).toEqual(["parametro"]);
  });
});

describe("el autor de un parámetro tiene que estar activo", () => {
  const habilitado = (usuario: string, cambios: string[]) =>
    sinDejarRastro(arranque, cambios, async (tx) => {
      await pasarARol(tx, "vs010_app", { cliente: CLIENTE, usuario });
      const [fila] = await tx.$queryRaw<Array<{ si: boolean }>>`SELECT vs010_autor_habilitado() AS si`;
      return fila!.si;
    });

  test.each([
    ["miembro", MIEMBRO],
    ["administrador", ADMIN],
  ])("un %s de baja no está habilitado", async (_quien, usuario) => {
    expect(await habilitado(usuario, [])).toBe(true);
    expect(await habilitado(usuario, [bajaDeUsuario(usuario)])).toBe(false);
  });

  test("mutación: sin la condición de estado, el administrador de baja queda habilitado", async () => {
    const sinEstado = await mutada("vs010_autor_habilitado()", "u.estado = 'activo'", "true");
    expect(await habilitado(ADMIN, [bajaDeUsuario(ADMIN), sinEstado])).toBe(true);
  });
});

describe("(f) una transacción ya abierta", () => {
  /** Lee, deja que otra conexión confirme la baja del usuario y vuelve a leer en la misma transacción. */
  const antesYDespues = (isolationLevel: Prisma.TransactionIsolationLevel) =>
    app.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT set_config('app.cliente_id', ${CLIENTE}::text, true)`;
        await tx.$executeRaw`SELECT set_config('app.usuario_id', ${MIEMBRO}::text, true)`;
        const antes = await visibles(tx, ["llave_cliente"]);
        await arranque.$executeRawUnsafe(bajaDeUsuario(MIEMBRO));
        return [antes, await visibles(tx, ["llave_cliente"])];
      },
      { isolationLevel },
    );

  test("en READ COMMITTED la sentencia siguiente ya no ve nada", async () => {
    expect(await antesYDespues("ReadCommitted")).toEqual([["llave_cliente"], []]);
  });

  test("en REPEATABLE READ sigue viendo hasta terminar, y la siguiente transacción no", async () => {
    expect(await antesYDespues("RepeatableRead")).toEqual([["llave_cliente"], ["llave_cliente"]]);
    expect(await conCliente(CLIENTE, MIEMBRO, (tx) => visibles(tx), app)).toEqual([]);
  });
});
