/** La tabla de comprobaciones y quién la llena, contra PostgreSQL con sus roles. Datos inventados. */
import { randomBytes, randomUUID } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { abreComprobacion, sellarComprobacion } from "@/cifrado/comprobacion";
import { generarLlaveCliente } from "@/cifrado/llave-cliente";
import type { Llavero } from "@/cifrado/llavero";
import { altaEnTransaccion } from "@/comandos/alta";
import { bloquearComprobacion, comprobarClaveEnTransaccion } from "@/comandos/clave";
import { comprobacionesDeClave } from "@/db/con-cliente";
import { conMigrador } from "@/db/migrador";
import { sembrarComprobacion } from "./apoyo/clave";
import { conectar } from "./apoyo/conexiones";
import { vaciarBase } from "./apoyo/limpieza";
import { intentar, pasarARol } from "./apoyo/transacciones";

const llaveroDe = (clave = randomBytes(32)): Llavero => ({ activa: "v1", claves: new Map([["v1", clave]]) });
const LLAVERO = llaveroDe();
const OTRO = llaveroDe();
const TABLA = "clave_maestra_comprobacion";

let arranque: PrismaClient;
let agente: PrismaClient;

beforeAll(() => {
  arranque = conectar("ARRANQUE");
  agente = conectar("AGENTE");
});
beforeEach(() => vaciarBase(arranque));
afterAll(async () => {
  if (arranque) await vaciarBase(arranque);
  await Promise.all([arranque?.$disconnect(), agente?.$disconnect()]);
});

const insertar = (version: string, sobre: unknown): string =>
  `INSERT INTO ${TABLA} (version, sobre) VALUES ('${version}', '${JSON.stringify(sobre)}'::jsonb)`;

const alta = (nombre: string, llavero: Llavero) =>
  conMigrador((tx) =>
    altaEnTransaccion(tx, { nombre, correo: `${nombre}@ejemplo.example`, rol: "ejecutivo" }, llavero),
  );
const comprobar = (llavero: Llavero) => conMigrador((tx) => comprobarClaveEnTransaccion(tx, {}, llavero));

/** Qué clase de candado espera cada transacción detenida. */
async function enEspera(): Promise<string[]> {
  const filas = await arranque.$queryRaw<Array<{ locktype: string }>>`
    SELECT locktype FROM pg_locks WHERE NOT granted ORDER BY locktype`;
  return filas.map((f) => f.locktype);
}

async function sembrarCliente(llavero: Llavero, destruida = false): Promise<string> {
  const id = randomUUID();
  await arranque.$executeRawUnsafe(`INSERT INTO cliente (id, nombre) VALUES ('${id}', 'Cliente Ficticio')`);
  const sobre = destruida ? null : JSON.stringify(generarLlaveCliente(id, 1, llavero).sobre);
  await arranque.$executeRaw`INSERT INTO llave_cliente (cliente_id, version, sobre, kid_maestra, destruida_en)
    VALUES (${id}::text::uuid, 1, ${sobre}::text::jsonb, 'v1', CASE WHEN ${destruida} THEN now() END)`;
  return id;
}

const cuantas = async (tabla: string): Promise<number> => {
  const [fila] = await arranque.$queryRawUnsafe<Array<{ n: number }>>(`SELECT count(*)::int AS n FROM ${tabla}`);
  return fila!.n;
};

describe("la tabla", () => {
  test("el agente solo lee; la web y el ingreso, nada; nadie cambia, borra ni vacía", async () => {
    await arranque.$executeRawUnsafe(insertar("v1", sellarComprobacion("v1", LLAVERO)));
    const otra = insertar("v2", { ...sellarComprobacion("v1", LLAVERO), kid: "v2" });
    const cambios = [`UPDATE ${TABLA} SET version = version`, `DELETE FROM ${TABLA}`, `TRUNCATE ${TABLA}`];
    await arranque.$transaction(async (tx) => {
      for (const rol of ["vs010_app", "vs010_agente", "vs010_ingreso", "vs010_migrador"] as const) {
        await pasarARol(tx, rol);
        for (const sentencia of cambios) expect((await intentar(tx, sentencia)).error).toMatch(/permission denied/);
        const lee = await intentar(tx, `SELECT 1 FROM ${TABLA}`);
        if (rol === "vs010_app" || rol === "vs010_ingreso") expect(lee.error).toMatch(/permission denied/);
        else expect(lee).toEqual({ filas: 1, error: "" });
        const alta = await intentar(tx, otra);
        if (rol === "vs010_migrador") expect(alta).toEqual({ filas: 1, error: "" });
        else expect(alta.error).toMatch(/permission denied/);
      }
      await tx.$executeRawUnsafe("RESET SESSION AUTHORIZATION");
      for (const sentencia of cambios) expect((await intentar(tx, sentencia)).error).toMatch(/solo inserción/);
    });
  });

  const bueno = sellarComprobacion("v1", LLAVERO);
  const { tag: _, ...sinEtiqueta } = bueno;
  test.each([
    ["otra versión en el kid", "v2", bueno],
    ["sin un campo", "v1", sinEtiqueta],
    ["con un campo de más", "v1", { ...bueno, x: 1 }],
    ["kid nulo", "v1", { ...bueno, kid: null }],
    ["no es un objeto", "v1", [bueno]],
    ["versión mal escrita", "1", { ...bueno, kid: "1" }],
  ])("rechaza un sobre o versión sin forma: %s", async (_caso, version, sobre) => {
    await expect(arranque.$executeRawUnsafe(insertar(version as string, sobre))).rejects.toThrow(/check constraint/);
  });

  test("el agente la lee sin cliente fijado", async () => {
    await arranque.$executeRawUnsafe(insertar("v1", sellarComprobacion("v1", LLAVERO)));
    const filas = await comprobacionesDeClave(agente);
    expect(filas.map((f) => [f.version, abreComprobacion(f.version, f.sobre, LLAVERO)])).toEqual([["v1", true]]);
  });
});

type Mundo = "sin_nada" | "con_llaves" | "comprobacion_que_abre" | "comprobacion_que_no_abre";

/** Deja la base como pide la casilla y dice con qué clave se corre. */
async function preparar(mundo: Mundo): Promise<Llavero> {
  if (mundo === "sin_nada") return LLAVERO;
  await sembrarCliente(LLAVERO);
  if (mundo === "con_llaves") return LLAVERO;
  await sembrarComprobacion(arranque, LLAVERO);
  return mundo === "comprobacion_que_abre" ? LLAVERO : OTRO;
}

/** Cuántas filas hay en todo lo que el alta o el comando pueden escribir; la comprobación, la última. */
const escrito = () =>
  Promise.all(["cliente", "usuario", "usuario_cliente", "llave_cliente", "auditoria", TABLA].map(cuantas));

describe("las ocho casillas", () => {
  test.each([
    ["sin_nada", null],
    ["con_llaves", /clave:comprobar/],
    ["comprobacion_que_abre", null],
    ["comprobacion_que_no_abre", /no abre/],
  ] as const)("cliente:alta, %s", async (mundo, negativa) => {
    const llavero = await preparar(mundo);
    const antes = await escrito();
    if (negativa) {
      await expect(alta("uno", llavero)).rejects.toThrow(negativa);
      expect(await escrito()).toEqual(antes);
      return;
    }
    await alta("uno", llavero);
    expect([await cuantas("cliente"), await cuantas(TABLA)]).toEqual([antes[0]! + 1, 1]);
  });

  test.each([
    ["sin_nada", "sin_llaves", 0],
    ["con_llaves", "creada", 1],
    ["comprobacion_que_abre", "ya_comprobada", 0],
    ["comprobacion_que_no_abre", "comprobacion_no_abre", 0],
  ] as const)("clave:comprobar, %s: %s", async (mundo, resultado, nuevas) => {
    const llavero = await preparar(mundo);
    const antes = await escrito();
    await expect(comprobar(llavero)).resolves.toMatchObject({ resultado });
    expect(await escrito()).toEqual([...antes.slice(0, -1), antes.at(-1)! + nuevas]);
  });
});

describe("alrededor de las casillas", () => {
  test("las llaves destruidas no cuentan", async () => {
    await sembrarCliente(OTRO, true);
    await expect(comprobar(LLAVERO)).resolves.toMatchObject({ resultado: "sin_llaves" });
    await alta("uno", LLAVERO);
    expect(await cuantas(TABLA)).toBe(1);
  });

  test("con una llave que no abre no crea nada y da el id", async () => {
    await sembrarCliente(LLAVERO);
    const mala = await sembrarCliente(OTRO);
    await expect(comprobar(LLAVERO)).resolves.toEqual({
      version: "v1", resultado: "llaves_que_no_abren", llavesQueAbren: 1, clientesQueNoAbren: [mala],
    });
    expect(await cuantas(TABLA)).toBe(0);
  });

  // Sin administrador las dos llegan a `vs010:clave_maestra`. Con administrador las serializa antes el bloqueo de
  // `administrador_idc`: solo una llega al candado de la clave y la otra espera esa tabla.
  test.each([
    [false, ["advisory", "advisory"]],
    [true, ["advisory", "relation"]],
  ])("dos altas a la vez con claves distintas: pasa una (administrador: %s)", async (admin, esperas) => {
    const una = (nombre: string, llavero: Llavero) =>
      conMigrador((tx) =>
        altaEnTransaccion(
          tx, { nombre, correo: `${nombre}@ejemplo.example`, rol: "ejecutivo", administrador: admin }, llavero,
        ),
      );
    // El candado se retiene desde otra transacción hasta ver a las dos esperando: así se cruzan siempre.
    const { dos } = await arranque.$transaction(async (tx) => {
      await bloquearComprobacion(tx);
      const altas = Promise.allSettled([una("uno", LLAVERO), una("dos", OTRO)]);
      await expect.poll(enEspera, { interval: 20, timeout: 1_500 }).toEqual(esperas);
      return { dos: altas };
    });
    const resultados = await dos;
    expect(resultados.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    const perdedora = resultados.find((r) => r.status === "rejected") as PromiseRejectedResult;
    expect(String(perdedora.reason)).toMatch(/no abre/);
    expect([await cuantas("cliente"), await cuantas(TABLA)]).toEqual([1, 1]);
  });
});
