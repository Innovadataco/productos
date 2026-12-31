/** R14 · la baja borra todo lo analizado o no se confirma, sin contar con que otro disparador lo haya hecho. */
import type { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { crearColaBase } from "@/analisis/cola-base";
import { bajaEnTransaccion } from "@/comandos/baja";
import { conMigrador } from "@/db/migrador";
import {
  altaDePersona, altaDeTotal, CLASIFICADA, contarAnalisis, hayQuienEspera, sembrarAnalisis, TABLAS_DE_ANALISIS,
} from "./apoyo/analisis";
import { conectar } from "./apoyo/conexiones";
import { CLIENTE_A, CLIENTE_B, comoAgente, sembrarClientes, USUARIO } from "./apoyo/gasto";
import { vaciarBase } from "./apoyo/limpieza";
import { intentar, pasarARol, sinDejarRastro } from "./apoyo/transacciones";

const NADA = Object.fromEntries(TABLAS_DE_ANALISIS.map((t) => [t, 0]));
const TODO = { analisis_mencion: 2, analisis_total_dia: 1, persona_vigilada: 1 };
const BAJA = `UPDATE cliente SET estado = 'baja', baja_en = now() WHERE id = '${CLIENTE_A}'`;

let arranque: PrismaClient;
let agente: PrismaClient;

beforeAll(() => {
  arranque = conectar("ARRANQUE");
  agente = conectar("AGENTE", 3);
});
beforeEach(async () => {
  await sembrarClientes(arranque);
  await arranque.$executeRawUnsafe(
    `INSERT INTO llave_cliente (cliente_id, version, sobre, kid_maestra) VALUES ('${CLIENTE_A}', 1, '{}', 'ficticia')`,
  );
  for (const cliente of [CLIENTE_A, CLIENTE_B]) {
    await sembrarAnalisis(arranque, cliente);
    await sembrarAnalisis(arranque, cliente, CLASIFICADA);
    await arranque.$executeRawUnsafe(altaDeTotal(cliente));
    await arranque.$executeRawUnsafe(altaDePersona(cliente, USUARIO));
  }
});
afterAll(async () => {
  if (arranque) await vaciarBase(arranque);
  await Promise.all([arranque?.$disconnect(), agente?.$disconnect()]);
});

const estado = async () =>
  (await arranque.$queryRawUnsafe<Array<{ estado: string }>>(`SELECT estado FROM cliente WHERE id = '${CLIENTE_A}'`))[0]!.estado;

describe("la baja", () => {
  test("deja en cero las tres tablas del cliente y no toca las del otro", async () => {
    await conMigrador((tx) => bajaEnTransaccion(tx, CLIENTE_A));
    expect(await estado()).toBe("baja");
    expect(await contarAnalisis(arranque, CLIENTE_A)).toEqual(NADA);
    expect(await contarAnalisis(arranque, CLIENTE_B)).toEqual(TODO);
  });

  test.each(["analisis_mencion", "analisis_total_dia", "persona_vigilada"])(
    "si no puede borrar %s, no se confirma",
    async (tabla) => {
      const r = await sinDejarRastro(arranque, `DROP POLICY ${tabla}_migrador_borra ON ${tabla}`, async (tx) => {
        await pasarARol(tx, "vs010_migrador");
        return intentar(tx, BAJA);
      });
      expect(r.error).toMatch(/quedó algo analizado del cliente/);
    },
  );

  test("fuera de READ COMMITTED se niega", async () => {
    const intento = arranque.$transaction(
      async (tx) => {
        // Sin el disparador de lo leído, que ya se niega por su cuenta: aquí se mira el del análisis.
        await tx.$executeRawUnsafe("ALTER TABLE cliente DISABLE TRIGGER cliente_baja_borra_lectura");
        await pasarARol(tx, "vs010_migrador");
        await tx.$executeRawUnsafe(BAJA);
      },
      { isolationLevel: "RepeatableRead" },
    );
    await expect(intento).rejects.toThrow(/recién analizado/);
    expect(await estado()).toBe("activo");
  });
});

describe("a la vez que otra escritura", () => {
  const TOMA = { ahora: new Date("2030-01-01T13:00:00Z"), turnoMs: 180_000 };
  const cola = (leerSobre: () => Promise<unknown>) =>
    crearColaBase({ clientes: async () => [CLIENTE_A], enCliente: (c) => comoAgente(agente, c), leerSobre, leerSello: async () => "sello inventado" });
  const esperar = () => expect.poll(() => hayQuienEspera(arranque), { timeout: 1_500, interval: 20 }).toBe(true);

  test("la baja espera a quien está escribiendo y se lleva también lo suyo", async () => {
    let baja: Promise<unknown> | undefined;
    const tomada = await cola(async () => {
      baja = conMigrador((tx) => bajaEnTransaccion(tx, CLIENTE_A));
      await esperar();
      return null;
    }).tomar(CLIENTE_A, TOMA);
    expect(tomada).not.toBeNull();
    await baja;
    expect(await contarAnalisis(arranque, CLIENTE_A)).toEqual(NADA);
  });

  test("quien escribe después de la baja no encuentra nada", async () => {
    let tomada: Promise<unknown> | undefined;
    await conMigrador(async (tx) => {
      await bajaEnTransaccion(tx, CLIENTE_A);
      tomada = cola(async () => null).tomar(CLIENTE_A, TOMA);
      await esperar();
    });
    expect(await tomada).toBeNull();
    expect(await contarAnalisis(arranque, CLIENTE_A)).toEqual(NADA);
  });
});

describe("borrar lo analizado", () => {
  const borrar = `SELECT vs010_analisis_borrar('${CLIENTE_A}')`;
  test("se lleva filas y totales de ese cliente, y deja la persona", async () => {
    await conMigrador((tx) => tx.$executeRawUnsafe(borrar));
    expect(await contarAnalisis(arranque, CLIENTE_A)).toEqual({ ...NADA, persona_vigilada: 1 });
    expect(await contarAnalisis(arranque, CLIENTE_B)).toEqual(TODO);
  });
  test.each(["vs010_app", "vs010_agente", "vs010_ingreso"] as const)("%s no la puede ejecutar", async (rol) => {
    const r = await sinDejarRastro(arranque, [], async (tx) => {
      await pasarARol(tx, rol, { cliente: CLIENTE_A, usuario: "" });
      return intentar(tx, borrar);
    });
    expect(r.error).toMatch(/permission denied/);
  });
});
