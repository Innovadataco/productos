/**
 * Llaves por cliente y comandos de alta y baja contra la base real, conectados como vs010_migrador (nunca el
 * superusuario, que salta la seguridad por fila y daría un verde falso). La clave maestra se genera al vuelo y los
 * datos son inventados.
 */
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import type { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { abrirLlaveCliente, cifrarDato, descifrarDato } from "@/cifrado/llave-cliente";
import { altaEnTransaccion, type DatosDeAlta } from "@/comandos/alta";
import { bajaEnTransaccion } from "@/comandos/baja";
import { conCliente, type Transaccion } from "@/db/con-cliente";
import { conMigrador } from "@/db/migrador";
import { conectar, urlDe } from "./apoyo/conexiones";
import { vaciarBase } from "./apoyo/limpieza";
import { intentar, sinDejarRastro } from "./apoyo/transacciones";

const RAIZ = fileURLToPath(new URL("../..", import.meta.url));
const MAESTRA = randomBytes(32);
const llavero = { activa: "v1", claves: new Map([["v1", MAESTRA]]) };

const datos = (letra: string, administrador = false): DatosDeAlta => ({
  nombre: `Cliente Ficticio ${letra}`,
  correo: `${letra}@ejemplo.example`,
  rol: "ejecutivo",
  administrador,
});

let arranque: PrismaClient;
let migrador: PrismaClient;
let app: PrismaClient;
let agente: PrismaClient;
let urlAnterior: string | undefined;

beforeAll(() => {
  arranque = conectar("ARRANQUE");
  migrador = conectar("MIGRADOR");
  app = conectar("APP", 1);
  agente = conectar("AGENTE", 1);
  urlAnterior = process.env.VIGIA_URL_MIGRADOR;
});

beforeEach(async () => {
  await vaciarBase(arranque);
});

afterAll(async () => {
  process.env.VIGIA_URL_MIGRADOR = urlAnterior;
  if (arranque) await vaciarBase(arranque);
  await Promise.all([arranque, migrador, app, agente].map((db) => db?.$disconnect()));
});

const alta = (d: DatosDeAlta) => conMigrador((tx) => altaEnTransaccion(tx, d, llavero));
const baja = (cliente: string) => conMigrador((tx) => bajaEnTransaccion(tx, cliente));

type FilaDeLlave = { cliente: string; version: number; sobre: unknown; vacia: boolean; destruida: boolean };

const llaves = (cliente: string) =>
  arranque.$queryRaw<FilaDeLlave[]>`
    SELECT cliente_id::text AS cliente, version, sobre, sobre IS NULL AS vacia, destruida_en IS NOT NULL AS destruida
    FROM llave_cliente WHERE cliente_id = ${cliente}::uuid ORDER BY version`;

const abrir = async (cliente: string): Promise<Buffer> => {
  const [fila] = await llaves(cliente);
  return abrirLlaveCliente(cliente, fila!.version, fila!.sobre, llavero);
};

const estadoDe = async (cliente: string) => {
  const [fila] = await arranque.$queryRaw<Array<{ estado: string; fechada: boolean }>>`
    SELECT estado, baja_en IS NOT NULL AS fechada FROM cliente WHERE id = ${cliente}::uuid`;
  return fila;
};

const cuantas = async (tabla: string): Promise<number> => {
  const [fila] = await arranque.$queryRawUnsafe<Array<{ n: number }>>(`SELECT count(*)::int AS n FROM ${tabla}`);
  return fila!.n;
};

const TABLAS = ["cliente", "llave_cliente", "usuario", "usuario_cliente", "administrador_idc", "auditoria"];
const contenido = () => Promise.all(TABLAS.map(cuantas));

describe("alta", () => {
  test("como vs010_migrador crea cliente, llave, usuario, relación y administrador, y audita", async () => {
    const { clienteId, usuarioId } = await alta(datos("a", true));
    expect(await contenido()).toEqual([1, 1, 1, 1, 1, 3]);
    expect(await llaves(clienteId)).toMatchObject([{ version: 1, vacia: false, destruida: false }]);
    expect(await abrir(clienteId)).toHaveLength(32);
    const huellas = await arranque.$queryRaw`SELECT accion, cliente_id::text AS cliente, detalle FROM auditoria ORDER BY accion`;
    expect(huellas).toEqual([
      { accion: "ALTA_ADMIN", cliente: clienteId, detalle: { usuario_id: usuarioId } },
      { accion: "ALTA_CLIENTE", cliente: clienteId, detalle: null },
      { accion: "ALTA_USUARIO", cliente: clienteId, detalle: { usuario_id: usuarioId, rol: "ejecutivo" } },
    ]);
  });

  test("sin pedirlo no hay administrador; un correo repetido no deja nada a medias", async () => {
    await alta(datos("a"));
    expect(await contenido()).toEqual([1, 1, 1, 1, 0, 2]);
    await expect(alta(datos("a"))).rejects.toThrow(/No se pudo dar el alta/);
    expect(await contenido()).toEqual([1, 1, 1, 1, 0, 2]);
  });

  test("mutación: sin FOR INSERT del migrador en administrador_idc, el alta falla", async () => {
    await sinDejarRastro(arranque, "DROP POLICY administrador_idc_migrador_alta ON administrador_idc", async (tx) => {
      await tx.$executeRawUnsafe("SET LOCAL ROLE vs010_migrador");
      await expect(altaEnTransaccion(tx, datos("a", true), llavero)).rejects.toThrow(/row-level security/);
    });
    expect(await contenido()).toEqual([0, 0, 0, 0, 0, 0]);
  });
});

describe("prueba 5: la llave de un cliente no abre lo del otro", () => {
  test("cada uno tiene la suya, atada a su id, y solo él la lee", async () => {
    const a = (await alta(datos("a"))).clienteId;
    const b = (await alta(datos("b"))).clienteId;
    const [llaveA, llaveB] = [await abrir(a), await abrir(b)];
    const dato = cifrarDato("dato inventado de A", a, 1, llaveA);
    expect(descifrarDato(dato, a, 1, llaveA)).toBe("dato inventado de A");
    expect(() => descifrarDato(dato, a, 1, llaveB)).toThrow(/autenticar/);
    const [filaDeA] = await llaves(a);
    expect(() => abrirLlaveCliente(b, 1, filaDeA!.sobre, llavero)).toThrow(/autenticar/);
    for (const db of [app, agente]) {
      const vistas = await conCliente(a, (tx) => tx.llaveCliente.findMany(), db);
      expect(vistas.map((l) => l.clienteId)).toEqual([a]);
      expect(await db.llaveCliente.findMany()).toEqual([]);
    }
  });
});

describe("baja", () => {
  test("deja el sobre en NULL en todas las versiones, marca el cliente y lo audita; el otro queda intacto", async () => {
    const a = (await alta(datos("a"))).clienteId;
    const b = (await alta(datos("b"))).clienteId;
    await arranque.$executeRawUnsafe(
      `INSERT INTO llave_cliente (cliente_id, version, sobre, kid_maestra)
       SELECT cliente_id, 2, sobre, kid_maestra FROM llave_cliente WHERE cliente_id = '${a}'`,
    );
    const llaveDeB = await llaves(b);

    expect(await baja(a)).toEqual({ llavesDestruidas: 2 });

    const filas = await llaves(a);
    expect(filas).toMatchObject([1, 2].map((version) => ({ version, vacia: true, destruida: true })));
    for (const fila of filas) {
      expect(() => abrirLlaveCliente(a, fila.version, fila.sobre, llavero)).toThrow(/destruida/);
    }
    expect(await estadoDe(a)).toEqual({ estado: "baja", fechada: true });
    expect(await estadoDe(b)).toEqual({ estado: "activo", fechada: false });
    expect(await llaves(b)).toEqual(llaveDeB);
    const [huella] = await arranque.$queryRaw<Array<{ cliente: string; detalle: unknown }>>`
      SELECT cliente_id::text AS cliente, detalle FROM auditoria WHERE accion = 'BAJA_CLIENTE'`;
    expect(huella).toEqual({ cliente: a, detalle: { llaves_destruidas: 2 } });
  });

  test("no se repite, y un cliente que no existe da error", async () => {
    const a = (await alta(datos("a"))).clienteId;
    await baja(a);
    for (const cliente of [a, [8, 4, 4, 4, 12].map((largo) => "1".repeat(largo)).join("-")]) {
      await expect(baja(cliente)).rejects.toThrow(/cliente activo/);
    }
  });

  test("si no hay llave viva que destruir, falla y deshace también el cambio del cliente", async () => {
    const a = (await alta(datos("a"))).clienteId;
    await arranque.$executeRawUnsafe("DELETE FROM llave_cliente");
    await expect(baja(a)).rejects.toThrow(/llave/);
    expect(await estadoDe(a)).toEqual({ estado: "activo", fechada: false });
  });

  test.each([
    ["FOR SELECT en llave_cliente", "llave_cliente_migrador_lee ON llave_cliente", /llave/],
    ["FOR UPDATE en llave_cliente", "llave_cliente_migrador_baja ON llave_cliente", /llave/],
    ["FOR UPDATE en cliente", "cliente_migrador_baja ON cliente", /cliente activo/],
  ])("mutación: sin la política %s del migrador, la baja falla con error", async (_caso, politica, motivo) => {
    const a = (await alta(datos("a"))).clienteId;
    await sinDejarRastro(arranque, `DROP POLICY ${politica}`, async (tx) => {
      await tx.$executeRawUnsafe("SET LOCAL ROLE vs010_migrador");
      await expect(bajaEnTransaccion(tx, a)).rejects.toThrow(motivo);
    });
    expect(await llaves(a)).toMatchObject([{ vacia: false, destruida: false }]);
  });

  test("ni la llave destruida revive ni la baja se revierte, tampoco para el superusuario", async () => {
    const a = (await alta(datos("a"))).clienteId;
    const [viva] = await llaves(a);
    await baja(a);
    const probar = (tx: Transaccion, sql: string) => intentar(tx, sql);
    await sinDejarRastro(arranque, [], async (tx) => {
      for (const rol of ["vs010_migrador", "superusuario"]) {
        if (rol === "superusuario") await tx.$executeRawUnsafe("RESET ROLE");
        else await tx.$executeRawUnsafe(`SET LOCAL ROLE ${rol}`);
        for (const cambio of [`sobre = '${JSON.stringify(viva!.sobre)}'`, "destruida_en = NULL"]) {
          expect((await probar(tx, `UPDATE llave_cliente SET ${cambio}`)).error).toMatch(/no revive|sin_sobre/);
        }
        for (const cambio of ["estado = 'activo'", "baja_en = NULL"]) {
          expect((await probar(tx, `UPDATE cliente SET ${cambio}`)).error).toMatch(/no se revierte/);
        }
      }
    });
  });

  test("una fila destruida no puede conservar el sobre", async () => {
    const a = (await alta(datos("a"))).clienteId;
    const { error } = await sinDejarRastro(arranque, [], (tx) => intentar(tx, "UPDATE llave_cliente SET destruida_en = now()"));
    expect(error).toMatch(/llave_cliente_destruida_sin_sobre/);
    expect(await abrir(a)).toHaveLength(32);
  });
});

describe("quién puede", () => {
  test("los mismos comandos como vs010_app fallan y no escriben nada", async () => {
    const a = (await alta(datos("a"))).clienteId;
    const antes = await contenido();
    process.env.VIGIA_URL_MIGRADOR = urlDe("APP");
    try {
      await expect(alta(datos("b"))).rejects.toThrow(/vs010_migrador/);
      await expect(baja(a)).rejects.toThrow(/vs010_migrador/);
    } finally {
      process.env.VIGIA_URL_MIGRADOR = urlAnterior;
    }
    expect(await contenido()).toEqual(antes);
    expect(await llaves(a)).toMatchObject([{ vacia: false }]);
  });

  test("con el superusuario también se niegan", async () => {
    process.env.VIGIA_URL_MIGRADOR = urlDe("ARRANQUE");
    try {
      await expect(alta(datos("a"))).rejects.toThrow(/vs010_migrador/);
    } finally {
      process.env.VIGIA_URL_MIGRADOR = urlAnterior;
    }
  });

  test.each([
    ["vs010_app", () => app],
    ["vs010_agente", () => agente],
  ])("%s no actualiza cliente ni llave_cliente, ni crea llaves", async (_rol, db) => {
    const a = (await alta(datos("a"))).clienteId;
    await conCliente(
      a,
      async (tx) => {
        for (const sql of [
          "UPDATE cliente SET estado = 'baja'",
          "UPDATE llave_cliente SET sobre = NULL",
          "DELETE FROM llave_cliente",
          `INSERT INTO llave_cliente (cliente_id, version, sobre, kid_maestra) VALUES ('${a}', 2, '{}', 'v1')`,
        ]) {
          expect((await intentar(tx, sql)).error).toMatch(/permission denied/);
        }
      },
      db(),
    );
  });

  test("el migrador solo actualiza las columnas de la baja", async () => {
    await alta(datos("a"));
    for (const sql of ["UPDATE cliente SET nombre = 'otro'", "UPDATE llave_cliente SET kid_maestra = 'v2'"]) {
      await expect(migrador.$executeRawUnsafe(sql)).rejects.toThrow(/permission denied/);
    }
  });
});

describe("por línea de comandos", () => {
  const correr = (argumentos: string[], url = urlAnterior) =>
    spawnSync("node_modules/.bin/tsx", ["src/comandos/principal.ts", ...argumentos], {
      cwd: RAIZ,
      encoding: "utf8",
      env: {
        ...process.env,
        VIGIA_URL_MIGRADOR: url,
        VIGIA_CLAVE_MAESTRA_ACTIVA: "v1",
        VIGIA_CLAVE_MAESTRA_V1: MAESTRA.toString("base64"),
      },
    });
  const ALTA = ["alta", "--nombre", "Cliente Ficticio", "--correo", "cli@ejemplo.example", "--rol", "ejecutivo"];

  test("alta y baja, sin mostrar claves", async () => {
    const creado = correr(ALTA);
    expect(creado.status).toBe(0);
    const { clienteId } = JSON.parse(creado.stdout) as { clienteId: string };
    expect(await abrir(clienteId)).toHaveLength(32);
    const borrado = correr(["baja", "--cliente", clienteId]);
    expect([borrado.status, JSON.parse(borrado.stdout)]).toEqual([0, { llavesDestruidas: 1 }]);
    const salida = creado.stdout + creado.stderr + borrado.stdout + borrado.stderr;
    expect(salida).not.toContain(MAESTRA.toString("base64"));
    expect(salida).not.toContain(new URL(urlAnterior!).password);
  });

  test("como la app, sale con error, no escribe y no muestra la URL", async () => {
    const r = correr(ALTA, urlDe("APP"));
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/vs010_migrador/);
    expect(r.stdout + r.stderr).not.toContain("postgresql://");
    expect(await cuantas("cliente")).toBe(0);
  });
});
