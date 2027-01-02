/**
 * La web y el ingreso no pueden tomar candados por nombre: con uno retenido frenarían el borrado, la baja, el análisis y
 * el gasto de cualquier cliente. El de la conexión con X lo toma una función que no recibe a qué cliente. Conexiones
 * reales de cada rol; datos inventados.
 */
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { borrarLoLeidoEnTransaccion } from "@/comandos/x/borrar-lo-leido";
import { comprobarRol, type RolDeBase } from "@/db/comprobar-rol";
import { conClienteDeAgente, type Transaccion } from "@/db/con-cliente";
import { candadosPorNombre, permisosAPublic, permisosDeLosRolesDeServicio } from "./apoyo/catalogo";
import { bajaConReloj, sembrarTodo } from "./apoyo/comandos-x";
import { conectar, type Rol, urlDe } from "./apoyo/conexiones";
import { CLIENTES } from "./apoyo/conexion-x";
import { vaciarBase } from "./apoyo/limpieza";
import { intentar, pasarARol, sinDejarRastro } from "./apoyo/transacciones";
import { conCliente } from "./apoyo/web";

const [A, B] = CLIENTES;
const PLAZO = { timeout: 120_000 };
const RAIZ = fileURLToPath(new URL("../..", import.meta.url));
const NUEVA = "vigia_candados_comprobacion";

/** Las que toman un candado, con cada una de sus dos firmas. */
const QUE_TOMAN = [
  "pg_advisory_lock", "pg_advisory_lock_shared", "pg_try_advisory_lock", "pg_try_advisory_lock_shared",
  "pg_advisory_xact_lock", "pg_advisory_xact_lock_shared", "pg_try_advisory_xact_lock", "pg_try_advisory_xact_lock_shared",
].flatMap((nombre) => [`${nombre}(1::bigint)`, `${nombre}(1::integer, 1::integer)`]);

let arranque: PrismaClient;
let migrador: PrismaClient;
let agente: PrismaClient;
let web: PrismaClient;
let ingreso: PrismaClient;

beforeAll(async () => {
  arranque = conectar("ARRANQUE");
  migrador = conectar("MIGRADOR");
  agente = conectar("AGENTE");
  web = conectar("APP");
  ingreso = conectar("INGRESO");
  await arranque.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${NUEVA}" WITH (FORCE)`);
});
afterAll(async () => {
  if (arranque) {
    await vaciarBase(arranque);
    await arranque.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${NUEVA}" WITH (FORCE)`);
  }
  await Promise.all([arranque, migrador, agente, web, ingreso].map((db) => db?.$disconnect()));
});

const probar = (db: PrismaClient, llamada: string) =>
  db.$transaction(async (tx) => (await intentar(tx, `SELECT pg_catalog.${llamada}::text`)).error);
const clave = (nombre: string, cliente: string) => `hashtextextended('vs010:${nombre}:${cliente}', 0)`;

describe("quién toma candados por nombre", () => {
  test("son dieciséis, y esta versión de PostgreSQL no trae otra", async () => {
    const [f] = await arranque.$queryRaw<Array<{ n: number }>>`
      SELECT count(*)::int AS n FROM pg_catalog.pg_proc
      WHERE proname LIKE '%advisory%' AND proname NOT LIKE '%unlock%'`;
    expect([f!.n, QUE_TOMAN.length]).toEqual([16, 16]);
  });

  test.each(QUE_TOMAN)("ni la web ni el ingreso: %s", async (llamada) => {
    for (const db of [web, ingreso]) expect(await probar(db, llamada)).toMatch(/permission denied/);
  });

  test("el agente, solo el de transacción; el migrador, además, el que usa Prisma al migrar", async () => {
    const puede = async (db: PrismaClient) => {
      const si: string[] = [];
      for (const llamada of QUE_TOMAN) if ((await probar(db, llamada)) === "") si.push(llamada);
      // El de sesión queda en la conexión: se suelta.
      await db.$disconnect();
      return si;
    };
    expect(await puede(agente)).toEqual(["pg_advisory_xact_lock(1::bigint)"]);
    expect(await puede(migrador)).toEqual(["pg_advisory_lock(1::bigint)", "pg_advisory_xact_lock(1::bigint)"]);
  });
});

describe("si alguien las recupera, se nota", () => {
  const FIRMAS = QUE_TOMAN.map((l) => l.replace(/1::/g, ""));
  const arranca = (tx: Transaccion, rol: RolDeBase) =>
    comprobarRol(tx, rol).then(() => "arranca", (e: Error) => e.message);

  test.each(FIRMAS)("%s devuelta a la web, al ingreso o a todos: no arranca y el catálogo lo ve", async (firma) => {
    for (const [aQuien, rol] of [["vs010_app", "vs010_app"], ["vs010_ingreso", "vs010_ingreso"],
      ["PUBLIC", "vs010_app"], ["PUBLIC", "vs010_ingreso"]] as const) {
      const visto = await sinDejarRastro(arranque, `GRANT EXECUTE ON FUNCTION pg_catalog.${firma} TO ${aQuien}`,
        async (tx) => {
          const catalogo = await candadosPorNombre(tx);
          await pasarARol(tx, rol);
          return [catalogo.length, await arranca(tx, rol)];
        });
      expect(visto, `${aQuien}, ${rol}`).toEqual([4, expect.stringContaining("preparar-base.mjs")]);
    }
  });

  test.each([
    ["con uno de más", "GRANT EXECUTE ON FUNCTION pg_catalog.pg_advisory_lock(bigint) TO vs010_agente"],
    ["sin el suyo", "REVOKE EXECUTE ON FUNCTION pg_catalog.pg_advisory_xact_lock(bigint) FROM vs010_agente"],
  ])("el agente tampoco arranca %s", async (_caso, cambio) => {
    const dicho = await sinDejarRastro(arranque, cambio, async (tx) => {
      await pasarARol(tx, "vs010_agente");
      return arranca(tx, "vs010_agente");
    });
    expect(dicho).toContain("preparar-base.mjs");
  });

  test("sin tocar nada, los tres arrancan", async () => {
    for (const rol of ["vs010_app", "vs010_ingreso", "vs010_agente"] as const) {
      const dicho = await sinDejarRastro(arranque, [], async (tx) => {
        await pasarARol(tx, rol);
        return arranca(tx, rol);
      });
      expect(dicho).toBe("arranca");
    }
  });
});

/**
 * Con la web en una transacción abierta que intentó retener ese candado. Sin `intentar`: vuelve a un punto de guardado y
 * soltaría el candado, con lo que esto pasaría aunque la web pudiera tomarlo.
 */
async function conLaWebReteniendo(nombre: string, mientras: () => Promise<unknown>): Promise<void> {
  let corrio: Promise<unknown> = Promise.reject(new Error("no llegó a correr"));
  corrio.catch(() => undefined);
  await web.$transaction(async (tx) => {
    await tx.$executeRawUnsafe(`SELECT pg_catalog.pg_advisory_xact_lock(${clave(nombre, A.id)})`).catch(() => undefined);
    corrio = mientras();
    await corrio.catch(() => undefined);
  }, { timeout: 60_000 }).catch(() => undefined);
  await corrio;
}

describe("la web no frena a los demás", PLAZO, () => {
  test.each(["lectura", "analisis"])("intenta retener «%s» y borrar lo leído y la baja terminan", async (nombre) => {
    await sembrarTodo(arranque, "cerrada");
    await conLaWebReteniendo(nombre, async () => {
      await migrador.$transaction((tx) => borrarLoLeidoEnTransaccion(tx, { clienteId: A.id, confirmar: A.id }),
        { timeout: 15_000 });
      await expect(bajaConReloj(migrador).correr()).resolves.toBeDefined();
    });
  });

  test("intenta retener «gasto» y el agente lo toma igual", async () => {
    await sembrarTodo(arranque, "cerrada");
    await conLaWebReteniendo("gasto", () =>
      conClienteDeAgente(A.id, (tx) => tx.$executeRawUnsafe(
        `SELECT pg_catalog.pg_advisory_xact_lock(${clave("gasto", A.id)})`), agente));
  });
});

describe("el candado de la conexión con X", PLAZO, () => {
  const TOMAR = "SELECT public.vs010_x_candado()::text";
  const libre = async (cliente: string): Promise<boolean> =>
    arranque.$transaction(async (tx) => {
      const [f] = await tx.$queryRawUnsafe<Array<{ libre: boolean }>>(
        `SELECT pg_catalog.pg_try_advisory_xact_lock(${clave("conexion-x", cliente)}) AS libre`);
      return f!.libre;
    });
  const tomarYMirar = async (tx: Transaccion) => {
    await tx.$executeRawUnsafe(TOMAR);
    return [await libre(A.id), await libre(B.id)];
  };

  test("la web y el agente toman el de su cliente y solo ese", async () => {
    await sembrarTodo(arranque, "cerrada");
    expect(await conCliente(A.id, A.usuarios[0], tomarYMirar, web)).toEqual([false, true]);
    expect(await conClienteDeAgente(A.id, tomarYMirar, agente)).toEqual([false, true]);
  });

  test("la web no lo toma nombrando a otro: manda su sesión", async () => {
    await sembrarTodo(arranque, "cerrada");
    const visto = await conCliente(A.id, A.usuarios[0], async (tx) => {
      await tx.$executeRawUnsafe(`SELECT set_config('app.cliente_id', '${B.id}', true)`);
      return tomarYMirar(tx);
    }, web);
    expect(visto).toEqual([false, true]);
  });

  test("el agente lo toma también de un cliente ya inactivo: guardar tiene que decir «turno_perdido»", async () => {
    await sembrarTodo(arranque, "cerrada");
    await arranque.$transaction([
      arranque.$executeRawUnsafe("SET LOCAL session_replication_role = replica"),
      arranque.$executeRawUnsafe(`UPDATE cliente SET estado = 'baja', baja_en = now() WHERE id = '${A.id}'`),
    ]);
    expect(await conClienteDeAgente(A.id, tomarYMirar, agente)).toEqual([false, true]);
  });

  test("sin cliente es un error, no un candado que no toma nada", async () => {
    for (const db of [web, agente]) {
      const { error } = await db.$transaction((tx) => intentar(tx, TOMAR));
      expect(error).toMatch(/falta el cliente/);
    }
  });

  test("el ingreso no la ejecuta", async () => {
    expect((await ingreso.$transaction((tx) => intentar(tx, TOMAR))).error).toMatch(/permission denied/);
  });
});

describe("una base sin preparar, como la que deja una restauración sin permisos", PLAZO, () => {
  const ROLES: Array<[RolDeBase, Rol]> = [["vs010_app", "APP"], ["vs010_ingreso", "INGRESO"], ["vs010_agente", "AGENTE"]];
  const enLaNueva = (rol: Rol): URL => {
    const url = new URL(urlDe(rol));
    url.pathname = `/${NUEVA}`;
    return url;
  };
  const comprobar = async (esperado: RolDeBase, rol: Rol): Promise<string> => {
    const db = new PrismaClient({ datasourceUrl: enLaNueva(rol).toString() });
    try {
      return await comprobarRol(db, esperado).then(() => "arranca", (e: Error) => e.message);
    } finally {
      await db.$disconnect();
    }
  };
  const todos = async (): Promise<string[]> => {
    const dichos: string[] = [];
    for (const [esperado, rol] of ROLES) dichos.push(await comprobar(esperado, rol));
    return dichos;
  };

  test("ninguno arranca hasta correr preparar-base.mjs", async () => {
    await arranque.$executeRawUnsafe(`CREATE DATABASE "${NUEVA}"`);
    for (const dicho of await todos()) expect(dicho).toMatch(/candados.*preparar-base\.mjs/);

    const preparar = (): string => {
      const r = spawnSync(process.execPath, ["scripts/preparar-base.mjs"], {
        cwd: RAIZ,
        encoding: "utf8",
        timeout: PLAZO.timeout,
        env: { ...process.env, VIGIA_URL_PREPARAR: enLaNueva("ARRANQUE").toString(), VIGIA_ENTORNO: "desarrollo" },
      });
      return `${r.stdout}${r.stderr}`;
    };
    const quedo = async () => {
      const db = new PrismaClient({ datasourceUrl: enLaNueva("ARRANQUE").toString() });
      try {
        return [await candadosPorNombre(db), await permisosDeLosRolesDeServicio(db), await permisosAPublic(db)];
      } finally {
        await db.$disconnect();
      }
    };
    // Migra con el migrador ya recortado: primero una base vacía y después una migrada.
    expect(preparar()).toContain("preparada");
    expect(await todos()).toEqual(["arranca", "arranca", "arranca"]);
    const primera = await quedo();
    expect(preparar()).toMatch(/No pending migrations[^]*preparada/);
    expect(await quedo()).toEqual(primera);
    expect(await todos()).toEqual(["arranca", "arranca", "arranca"]);
  });
});
