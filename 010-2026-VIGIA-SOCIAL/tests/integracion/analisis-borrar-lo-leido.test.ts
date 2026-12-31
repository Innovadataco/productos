/** R14b · «borrar lo leído» se lleva también lo analizado, aunque alguien esté encolando a la vez. */
import type { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { encolar } from "@/analisis/encolar";
import { conMigrador } from "@/db/migrador";
import {
  altaDePersona, altaDeTotal, CLASIFICADA, contarAnalisis, hayQuienEspera, sembrarAnalisis, sembrarPublicacion,
  SIN_VINCULO,
} from "./apoyo/analisis";
import { conectar } from "./apoyo/conexiones";
import { CLIENTE_A, CLIENTE_B, comoAgente, sembrarClientes, USUARIO } from "./apoyo/gasto";
import { contarLectura, sembrarLectura } from "./apoyo/lectura";
import { vaciarBase } from "./apoyo/limpieza";

const AHORA = new Date("2030-01-01T13:00:00Z");
const BORRAR = `SELECT vs010_borrar_lo_leido('${CLIENTE_A}')`;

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
});
afterAll(async () => {
  if (arranque) await vaciarBase(arranque);
  await Promise.all([arranque?.$disconnect(), agente?.$disconnect()]);
});

const esperar = () => expect.poll(() => hayQuienEspera(arranque), { timeout: 1_500, interval: 20 }).toBe(true);

test("vacía lo leído y lo analizado; quedan huellas, turno, persona y lo del otro cliente", async () => {
  for (const cliente of [CLIENTE_A, CLIENTE_B]) {
    await sembrarLectura(arranque, cliente, { propias: 1, menciones: 2 });
    await sembrarAnalisis(arranque, cliente);
    await sembrarAnalisis(arranque, cliente, { ...CLASIFICADA, ...SIN_VINCULO });
    await arranque.$executeRawUnsafe(altaDeTotal(cliente));
    await arranque.$executeRawUnsafe(altaDePersona(cliente, USUARIO));
  }
  const ajeno = [await contarLectura(arranque, CLIENTE_B), await contarAnalisis(arranque, CLIENTE_B)];
  await conMigrador((tx) => tx.$executeRawUnsafe(BORRAR));
  expect(await contarAnalisis(arranque, CLIENTE_A)).toEqual({
    analisis_mencion: 0, analisis_total_dia: 0, persona_vigilada: 1,
  });
  expect(await contarLectura(arranque, CLIENTE_A)).toMatchObject({
    publicacion: 0, lectura_fuente: 0, publicacion_huella: 2, lectura_cliente: 1,
  });
  expect([await contarLectura(arranque, CLIENTE_B), await contarAnalisis(arranque, CLIENTE_B)]).toEqual(ajeno);
});

describe("a la vez que se encola", () => {
  const correr = (alFinal: () => Promise<void> = async () => {}) =>
    comoAgente(agente, CLIENTE_A)(async (tx) => {
      const n = await encolar(tx, { ahora: AHORA, maximo: 10 });
      await alFinal();
      return n;
    });

  test("si encolar iba primero, el borrado lo espera y se lleva sus filas", async () => {
    await sembrarPublicacion(arranque, CLIENTE_A, { xId: "1" });
    let borrado: Promise<unknown> | undefined;
    const encoladas = await correr(async () => {
      borrado = conMigrador((tx) => tx.$executeRawUnsafe(BORRAR));
      await esperar();
    });
    expect(encoladas).toBe(1);
    await borrado;
    expect(await contarAnalisis(arranque, CLIENTE_A)).toMatchObject({ analisis_mencion: 0 });
  });

  test("si el borrado iba primero, no queda nada que encolar", async () => {
    await sembrarPublicacion(arranque, CLIENTE_A, { xId: "1" });
    let encoladas: Promise<number> | undefined;
    await conMigrador(async (tx) => {
      await tx.$executeRawUnsafe(BORRAR);
      encoladas = correr();
      await esperar();
    });
    expect(await encoladas).toBe(0);
    expect(await contarAnalisis(arranque, CLIENTE_A)).toMatchObject({ analisis_mencion: 0 });
  });
});
