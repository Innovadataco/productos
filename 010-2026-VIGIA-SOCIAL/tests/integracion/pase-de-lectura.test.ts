/**
 * La web presenta un pase de su sesión y la base dice con él quién es y en qué cliente está (0059). Con los roles
 * reales. Datos inventados.
 */
import { type Prisma, PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { conCliente } from "@/db/con-cliente";
import { conSesion, conSesionSinRenovar, SesionInvalida } from "@/db/con-sesion";
import { huellaDeToken, nuevoToken, paseDeHuella, paseDeToken } from "@/sesion/token";
import { conectar, urlDe } from "./apoyo/conexiones";
import { vaciarBase } from "./apoyo/limpieza";
import {
  cerrar, fijar, huellaAlAzar, INACTIVIDAD_MAXIMA_MIN, sembrarSesion, type Siembra, validar, VIDA_MAXIMA_MIN,
} from "./apoyo/sesiones";

const uuidDe = (digito: string): string => [8, 4, 4, 4, 12].map((largo) => digito.repeat(largo)).join("-");
const CLIENTE_A = uuidDe("a");
const CLIENTE_B = uuidDe("b");
/** Miembro de los dos clientes. */
const DOBLE = uuidDe("d");
const SOLO_B = uuidDe("e");
/** Para que recorrer la tabla salga más caro que el índice. */
const SESIONES_DE_VOLUMEN = 5_000;

let arranque: PrismaClient;
let app: PrismaClient;

beforeAll(() => {
  arranque = conectar("ARRANQUE");
  app = conectar("APP", 1);
});

beforeEach(async () => {
  await vaciarBase(arranque);
  for (const sentencia of [
    `INSERT INTO cliente (id, nombre) VALUES ('${CLIENTE_A}', 'Cliente Ficticio A'), ('${CLIENTE_B}', 'Cliente Ficticio B')`,
    `INSERT INTO usuario (id, correo) VALUES ('${DOBLE}', 'doble@ejemplo.example'), ('${SOLO_B}', 'b@ejemplo.example')`,
    `INSERT INTO usuario_cliente (cliente_id, usuario_id, rol) VALUES ('${CLIENTE_A}', '${DOBLE}', 'ejecutivo'),
       ('${CLIENTE_B}', '${DOBLE}', 'ejecutivo'), ('${CLIENTE_B}', '${SOLO_B}', 'ejecutivo')`,
    `INSERT INTO auditoria (cliente_id, accion) VALUES ('${CLIENTE_A}', 'ALTA_CLIENTE'), ('${CLIENTE_B}', 'ALTA_CLIENTE')`,
  ]) {
    await arranque.$executeRawUnsafe(sentencia);
  }
});

afterAll(async () => {
  if (arranque) await vaciarBase(arranque);
  await Promise.all([arranque?.$disconnect(), app?.$disconnect()]);
});

/** Una sesión sembrada, con su huella y su pase. */
async function sesion(cambios: Partial<Siembra> = {}) {
  const huella = await sembrarSesion(arranque, { usuario: DOBLE, cliente: CLIENTE_A, ...cambios });
  return { huella, pase: paseDeHuella(huella) };
}

/** Una sesión con token de verdad, para entrar por `conSesion`. */
async function conToken() {
  const token = nuevoToken();
  const huella = huellaDeToken(token)!;
  await sembrarSesion(arranque, { usuario: DOBLE, cliente: CLIENTE_A, huella });
  return { token, huella, pase: paseDeToken(token)! };
}

const cerrarPorFuera = (huella: Buffer) =>
  arranque.$executeRaw`UPDATE sesion SET cerrada_en = now() WHERE huella = ${huella}`;

/** Una transacción de la web con las variables que se digan, y ninguna más. */
const comoWeb = <T>(variables: Record<string, string>, fn: (tx: Prisma.TransactionClient) => Promise<T>) =>
  app.$transaction(async (tx) => {
    for (const [nombre, valor] of Object.entries(variables)) {
      await tx.$executeRaw`SELECT set_config(${nombre}::text, ${valor}::text, true)`;
    }
    return fn(tx);
  });

type Visto = { usuario: string | null; cliente: string | null; clientes: number; auditoria: number };

const mirarLoVisible = async (db: Prisma.TransactionClient): Promise<Visto> => {
  const [fila] = await db.$queryRaw<Visto[]>`
    SELECT vs010_usuario_actual()::text AS usuario, vs010_cliente_actual()::text AS cliente,
      (SELECT count(*)::int FROM cliente) AS clientes, (SELECT count(*)::int FROM auditoria) AS auditoria`;
  return fila!;
};

const NADA: Visto = { usuario: null, cliente: null, clientes: 0, auditoria: 0 };
const DE_A: Visto = { usuario: DOBLE, cliente: CLIENTE_A, clientes: 1, auditoria: 1 };

const VARIABLES_DE_B = { "app.cliente_id": CLIENTE_B, "app.usuario_id": SOLO_B };

describe("quién es y de qué cliente lo dice el pase", () => {
  test("con su sesión ve su cliente", async () => {
    const { pase } = await sesion();
    expect(await comoWeb({ "app.sesion": pase }, mirarLoVisible)).toEqual(DE_A);
  });

  test("escribir las variables viejas de otro no da nada", async () => {
    expect(await comoWeb(VARIABLES_DE_B, mirarLoVisible)).toEqual(NADA);
  });

  test("con su pase, las variables de otro no cambian nada", async () => {
    const { pase } = await sesion();
    expect(await comoWeb({ ...VARIABLES_DE_B, "app.sesion": pase }, mirarLoVisible)).toEqual(DE_A);
  });

  test("sin pase no hay usuario, cliente ni filas, y no es un error", async () => {
    await sesion();
    expect(await mirarLoVisible(app)).toEqual(NADA);
    expect(await comoWeb({ "app.sesion": "" }, mirarLoVisible)).toEqual(NADA);
  });

  test("no escribe en otro cliente", async () => {
    const { pase } = await sesion();
    await expect(comoWeb({ ...VARIABLES_DE_B, "app.sesion": pase }, (tx) =>
      tx.$executeRaw`INSERT INTO auditoria (cliente_id, actor_id, accion)
        VALUES (${CLIENTE_B}::text::uuid, ${DOBLE}::text::uuid, 'CAMBIO_PARAMETRO')`)).rejects.toThrow(/row-level security/);
  });

  test.each([
    ["cerrada", { cerrada: true }],
    ["vencida", { creadaHace: VIDA_MAXIMA_MIN + 1, usoHace: 1 }],
    ["inactiva", { creadaHace: 60, usoHace: INACTIVIDAD_MAXIMA_MIN + 1 }],
  ])("el pase de una sesión %s es un error propio, no un vacío", async (_caso, cambios) => {
    const { pase } = await sesion(cambios);
    await expect(comoWeb({ "app.sesion": pase }, mirarLoVisible)).rejects.toThrow(/VS001/);
  });

  test("el de una persona de baja, también", async () => {
    const { pase } = await sesion({ usuario: SOLO_B, cliente: CLIENTE_B });
    // Sin disparadores: la sesión queda abierta y lo único que la para es el estado de la persona.
    await arranque.$transaction([
      arranque.$executeRawUnsafe("SET LOCAL session_replication_role = replica"),
      arranque.$executeRawUnsafe(`UPDATE usuario SET estado = 'baja' WHERE id = '${SOLO_B}'`),
    ]);
    await expect(comoWeb({ "app.sesion": pase }, mirarLoVisible)).rejects.toThrow(/VS001/);
  });

  test.each([
    ["inventado", "ab".repeat(32)],
    ["corto", "ab".repeat(31)],
    ["con mayúsculas", "AB".repeat(32)],
    ["con otra cosa", "zz".repeat(32)],
  ])("un pase %s es un error propio", async (_caso, pase) => {
    await sesion();
    await expect(comoWeb({ "app.sesion": pase }, mirarLoVisible)).rejects.toThrow(/VS001/);
  });

  test("en REPEATABLE READ el pase se rechaza", async () => {
    const { pase } = await sesion();
    await expect(app.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.sesion', ${pase}::text, true)`;
      return mirarLoVisible(tx);
    }, { isolationLevel: "RepeatableRead" })).rejects.toThrow(/solo se valida en READ COMMITTED/);
  });

  test("vale en una transacción de solo lectura", async () => {
    const { token } = await conToken();
    await expect(conSesionSinRenovar(token, mirarLoVisible, { base: app })).resolves.toEqual(DE_A);
  });

  test("al elegir otro cliente, el pase viejo deja de valer", async () => {
    const vieja = await sesion();
    const nueva = huellaAlAzar();
    expect(await fijar(app, vieja.huella, nueva, CLIENTE_B)).toBe(true);
    await expect(comoWeb({ "app.sesion": vieja.pase }, mirarLoVisible)).rejects.toThrow(/VS001/);
    expect(await comoWeb({ "app.sesion": paseDeHuella(nueva) }, mirarLoVisible)).toMatchObject({ cliente: CLIENTE_B });
  });

  test.each([
    ["a quien se retira del cliente", `DELETE FROM usuario_cliente WHERE cliente_id = '${CLIENTE_A}'`],
    ["con el cliente de baja", `UPDATE cliente SET estado = 'baja', baja_en = now() WHERE id = '${CLIENTE_A}'`],
  ])("%s le queda el usuario y no el cliente", async (_caso, cambio) => {
    const { pase } = await sesion();
    await arranque.$executeRawUnsafe(cambio);
    expect(await comoWeb({ "app.sesion": pase }, mirarLoVisible)).toMatchObject({
      usuario: DOBLE, cliente: null, auditoria: 0,
    });
  });
});

describe("el pase no es la huella", () => {
  test("la web y la base calculan lo mismo, y el índice busca por ese cálculo", async () => {
    const { huella, pase } = await sesion();
    const [fila] = await arranque.$queryRaw<Array<{ calculado: string }>>`
      SELECT encode(sha256('\\x76733031307c706173657c'::bytea || ${huella}::bytea), 'hex') AS calculado`;
    expect(fila!.calculado).toBe(pase);
    expect(pase).not.toBe(huella.toString("hex"));
    const [indice] = await arranque.$queryRaw<Array<{ definicion: string }>>`
      SELECT pg_get_indexdef('public.sesion_pase_key'::regclass) AS definicion`;
    expect(indice!.definicion).toMatch(/UNIQUE INDEX[\s\S]*sha256[\s\S]*76733031307c706173657c[\s\S]*huella/);
  });

  test("no sirve para validar, mirar, elegir cliente, listar ni cerrar", async () => {
    const { huella, pase } = await sesion();
    const como = Buffer.from(pase, "hex");
    expect(await validar(app, como)).toEqual([]);
    expect(await app.$queryRaw<unknown[]>`SELECT * FROM public.vs010_sesion_mirar(${como})`).toEqual([]);
    expect(await app.$queryRaw<unknown[]>`SELECT * FROM public.vs010_sesion_clientes(${como})`).toEqual([]);
    expect(await fijar(app, como, huellaAlAzar(), CLIENTE_B)).toBe(false);
    expect(await cerrar(app, como)).toBe(false);
    expect(await validar(app, huella)).toHaveLength(1);
  });

  test("ninguna función de la web recibe usuario ni cliente, salvo elegir cliente, que pide la huella", async () => {
    const filas = await arranque.$queryRaw<Array<{ funcion: string }>>`
      SELECT p.oid::regprocedure::text AS funcion FROM pg_proc p
      WHERE p.pronamespace = 'public'::regnamespace AND has_function_privilege('vs010_app', p.oid, 'EXECUTE')
        AND 'uuid'::regtype::oid = ANY (p.proargtypes::oid[])`;
    expect(filas).toEqual([{ funcion: "vs010_sesion_fijar_cliente(bytea,bytea,uuid)" }]);
  });

  test("ni pg_stats, ni pg_stat_activity, ni las sentencias preparadas muestran el pase o la huella", async () => {
    const { token, huella, pase } = await conToken();
    for (let i = 0; i < 20; i += 1) await sesion();
    await arranque.$executeRawUnsafe("ANALYZE sesion");
    // Sin lo que la web pone en su URL: así quedan sentencias preparadas que mirar, que es el peor caso.
    const url = new URL(urlDe("APP"));
    url.searchParams.set("connection_limit", "1");
    const queConserva = new PrismaClient({ datasourceUrl: url.toString() });
    try {
      await conSesion(token, async (tx) => {
        await tx.cliente.findMany();
        const preparadas = await tx.$queryRaw<Array<{ texto: string }>>`SELECT statement AS texto FROM pg_prepared_statements`;
        expect(preparadas.length).toBeGreaterThan(1);
        const visto = JSON.stringify(preparadas);
        expect(visto).not.toContain(pase);
        expect(visto).not.toContain(huella.toString("hex"));
      }, { base: queConserva });
    } finally {
      await queConserva.$disconnect();
    }
    // La transacción sigue abierta y lo último que corrió su conexión es lo que fijó el pase; se mira desde otra.
    await conCliente(CLIENTE_A, DOBLE, pase, async () => {
      const activas = await arranque.$queryRaw<Array<{ texto: string }>>`
        SELECT query AS texto FROM pg_stat_activity WHERE usename = 'vs010_app' AND state = 'idle in transaction'`;
      const visto = JSON.stringify(activas);
      expect(visto).toContain("app.sesion");
      expect(visto).not.toContain(pase);
      expect(visto).not.toContain(huella.toString("hex"));
    }, app);
    const estadisticas = "SELECT count(*)::int AS n FROM pg_stats WHERE tablename IN ('sesion', 'sesion_pase_key')";
    const [delSuperusuario] = await arranque.$queryRawUnsafe<Array<{ n: number }>>(estadisticas);
    const [deLaWeb] = await app.$queryRawUnsafe<Array<{ n: number }>>(estadisticas);
    expect(delSuperusuario!.n).toBeGreaterThan(0);
    expect(deLaWeb!.n).toBe(0);
  });

  test("con volumen en `sesion`, la búsqueda que hay en la función del pase va por `sesion_pase_key`", async () => {
    const { pase } = await sesion();
    await arranque.$executeRaw`
      INSERT INTO sesion (usuario_id, huella, cliente_activo, creada_en, ultimo_uso, vence_en, inactividad_min)
      SELECT ${DOBLE}::text::uuid, sha256(convert_to('volumen-' || n, 'UTF8')), ${CLIENTE_A}::text::uuid,
        now(), now(), now() + interval '8 hours', ${INACTIVIDAD_MAXIMA_MIN}::int
      FROM generate_series(1, ${SESIONES_DE_VOLUMEN}::int) AS n`;
    await arranque.$executeRawUnsafe("ANALYZE sesion");
    expect(pase).toMatch(/^[0-9a-f]{64}$/);
    // La consulta se toma del cuerpo de la función instalada; solo se quita el `INTO` y se pone un pase en su variable.
    const [funcion] = await arranque.$queryRaw<Array<{ cuerpo: string }>>`
      SELECT prosrc AS cuerpo FROM pg_proc WHERE oid = 'public.vs010_sesion_del_pase()'::regprocedure`;
    const busqueda = /SELECT v\.de_usuario[^;]*/.exec(funcion!.cuerpo)![0]
      .replace(/ INTO [^\n]*/, "")
      .replaceAll("v_pase", `'${pase}'`);
    expect(busqueda).toContain("NOT v.inactiva");
    const migrador = conectar("MIGRADOR", 1);
    try {
      const plan = await migrador.$queryRawUnsafe<Array<Record<string, string>>>(`EXPLAIN ${busqueda}`);
      expect(JSON.stringify(plan)).toContain("sesion_pase_key");
    } finally {
      await migrador.$disconnect();
    }
  });
});

/** Lo que se intenta después de que la sesión se cierre: las dos clases de consulta de Prisma. */
const DESPUES: Array<[string, (tx: Prisma.TransactionClient) => Promise<unknown>]> = [
  ["consulta cruda que lee", (tx) => tx.$queryRaw`SELECT id::text AS id FROM cliente`],
  ["consulta cruda que escribe", (tx) => tx.$executeRaw`INSERT INTO auditoria (cliente_id, actor_id, accion)
    VALUES (${CLIENTE_A}::text::uuid, ${DOBLE}::text::uuid, 'CAMBIO_PARAMETRO')`],
  ["consulta de modelo que lee", (tx) => tx.cliente.findMany()],
  ["consulta de modelo que escribe", (tx) => tx.auditoria.createMany({
    data: { clienteId: CLIENTE_A, actorId: DOBLE, accion: "CAMBIO_PARAMETRO" },
  })],
];

describe("una sesión que se cierra a mitad", () => {
  test.each(DESPUES)("%s: llega como «sin sesión», no como vacío", async (_caso, consulta) => {
    const { token, huella } = await conToken();
    const trabajo = conSesion(token, async (tx) => {
      expect(await tx.cliente.findMany()).toHaveLength(1);
      await cerrarPorFuera(huella);
      return consulta(tx);
    }, { base: app });
    await expect(trabajo).rejects.toBeInstanceOf(SesionInvalida);
  });

  test.each(DESPUES)("%s: el error de la base no lleva el pase ni la huella", async (_caso, consulta) => {
    const { huella, pase } = await conToken();
    await cerrarPorFuera(huella);
    const error = await conCliente(CLIENTE_A, DOBLE, pase, consulta, app).then(
      () => { throw new Error("no falló"); },
      (e: Error & { meta?: unknown }) => e,
    );
    const todo = `${String(error)} ${error.stack ?? ""} ${JSON.stringify(error.meta ?? {})}`;
    expect(todo).toContain("VS001");
    expect(todo).not.toContain(pase);
    expect(todo).not.toContain(huella.toString("hex"));
  });
});
