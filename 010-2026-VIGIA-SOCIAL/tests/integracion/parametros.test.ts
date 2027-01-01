/**
 * Parámetros versionados contra la base real: versiones, aislamiento y solo inserción. Los escribe el superusuario: la web
 * no puede (parametros-base). Datos inventados.
 */
import type { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { conClienteDeAgente, type Transaccion } from "@/db/con-cliente";
import { leerParametro } from "@/parametros/leer";
import { conectar } from "./apoyo/conexiones";
import { problemasDeInmutabilidad } from "./apoyo/inmutabilidad";
import { vaciarBase } from "./apoyo/limpieza";
import { ponerDanado, ponerVersion } from "./apoyo/parametros";
import { intentar, pasarARol, sinDejarRastro } from "./apoyo/transacciones";
import { conCliente } from "./apoyo/web";

const uuidDe = (digito: string): string => [8, 4, 4, 4, 12].map((largo) => digito.repeat(largo)).join("-");

const CLIENTE_A = uuidDe("c");
const CLIENTE_B = uuidDe("d");
const AUTOR = uuidDe("f");
/** El mayor valor de la columna: con él nadie podría escribir la versión siguiente. */
const VERSION_MAXIMA = 2 ** 31 - 1;
/** Las restricciones de la tabla se prueban sin el disparador, que si no frena antes. */
const SIN_CONSECUTIVA = "ALTER TABLE parametro DISABLE TRIGGER parametro_version_consecutiva";

let arranque: PrismaClient;
let migrador: PrismaClient;
let app: PrismaClient;
let agente: PrismaClient;

beforeAll(() => {
  arranque = conectar("ARRANQUE");
  migrador = conectar("MIGRADOR");
  app = conectar("APP", 1);
  agente = conectar("AGENTE", 1);
});

beforeEach(async () => {
  await vaciarBase(arranque);
  for (const sentencia of [
    `INSERT INTO cliente (id, nombre) VALUES ('${CLIENTE_A}', 'Cliente Ficticio A'), ('${CLIENTE_B}', 'Cliente Ficticio B')`,
    `INSERT INTO usuario (id, correo) VALUES ('${AUTOR}', 'autor@ejemplo.example')`,
    `INSERT INTO usuario_cliente (cliente_id, usuario_id, rol)
     VALUES ('${CLIENTE_A}', '${AUTOR}', 'ejecutivo'), ('${CLIENTE_B}', '${AUTOR}', 'ejecutivo')`,
  ]) {
    await migrador.$executeRawUnsafe(sentencia);
  }
});

afterAll(async () => {
  if (arranque) await vaciarBase(arranque);
  await Promise.all([arranque, migrador, app, agente].map((db) => db?.$disconnect()));
});

const escribir = (cliente: string, valor: number) =>
  ponerVersion(arranque, cliente, "intervalo_lectura_min", valor, AUTOR);

const vigente = (tx: Transaccion) => leerParametro(tx, "intervalo_lectura_min", {});
const leer = (cliente: string) => conCliente(cliente, AUTOR, vigente, app);

const alta = (cliente: string, version: number): string =>
  `INSERT INTO parametro (cliente_id, clave, valor, version, autor_id, motivo)
   VALUES ('${cliente}', 'intervalo_lectura_min', '8', ${version}, '${AUTOR}', 'alta inventada')`;

describe("versiones", () => {
  test("cada cambio es una versión nueva con su autor, su motivo y la hora de la base; vale la mayor", async () => {
    expect(await leer(CLIENTE_A)).toEqual({ valor: 5, origen: "omision", version: null });
    expect(await escribir(CLIENTE_A, 9)).toBe(1);
    expect(await escribir(CLIENTE_A, 12)).toBe(2);
    expect(await leer(CLIENTE_A)).toEqual({ valor: 12, origen: "base", version: 2 });
    const filas = await arranque.$queryRaw`
      SELECT version, valor, autor_id::text AS autor, motivo, creado_en IS NOT NULL AS fechada
      FROM parametro ORDER BY version`;
    expect(filas).toEqual(
      [9, 12].map((valor, i) => ({ version: i + 1, valor, autor: AUTOR, motivo: "ajuste inventado", fechada: true })),
    );
  });

  test("un texto también va y vuelve", async () => {
    await ponerVersion(arranque, CLIENTE_A, "zona_horaria", "Europe/Madrid", AUTOR);
    expect((await conCliente(CLIENTE_A, AUTOR, (tx) => leerParametro(tx, "zona_horaria", {}), app)).valor).toBe("Europe/Madrid");
  });

  test("un valor inválido guardado no calla: rige la anterior o la omisión, y queda dicho", async () => {
    await ponerDanado(arranque, CLIENTE_A, "intervalo_lectura_min", "mucho", AUTOR);
    expect(await leer(CLIENTE_A)).toEqual({ valor: 5, origen: "omision", version: null, danado: { version: 1 } });
    await escribir(CLIENTE_A, 9);
    await ponerDanado(arranque, CLIENTE_A, "intervalo_lectura_min", "mucho", AUTOR);
    expect(await leer(CLIENTE_A)).toEqual({ valor: 9, origen: "base", version: 2, danado: { version: 3 } });
  });

  test("no se repite una versión ni se admite versión cero o motivo vacío, y el autor existe", async () => {
    const probar = (sentencia: string) =>
      sinDejarRastro(arranque, [alta(CLIENTE_A, 1), SIN_CONSECUTIVA], (tx) => intentar(tx, sentencia));
    expect((await probar(alta(CLIENTE_A, 1))).error).toMatch(/already exists/);
    expect((await probar(alta(CLIENTE_A, 0))).error).toMatch(/parametro_version_valida/);
    expect((await probar(alta(CLIENTE_A, 2).replace("alta inventada", ""))).error).toMatch(/parametro_motivo_valido/);
    expect((await probar(alta(CLIENTE_A, 2).replace(AUTOR, uuidDe("1")))).error).toMatch(/foreign key/);
    expect((await probar(alta(CLIENTE_B, 1))).filas).toBe(1);
  });
});

describe("versión consecutiva", () => {
  /** Como el superusuario: devuelve el error (vacío si entró). Se deshace. */
  const probar = async (sentencia: string, mutaciones: string[] = []) =>
    (await sinDejarRastro(arranque, mutaciones, (tx) => intentar(tx, sentencia))).error;

  test.each([2, VERSION_MAXIMA])("sin versiones previas no entra la %i: la primera es la 1", async (version) => {
    expect(await probar(alta(CLIENTE_A, version))).toMatch(/versión/);
  });

  test("después de la 1 entra la 2 y no se salta a otra", async () => {
    await escribir(CLIENTE_A, 9);
    expect(await probar(alta(CLIENTE_A, 2))).toBe("");
    expect(await probar(alta(CLIENTE_A, 3))).toMatch(/versión/);
    expect(await probar(alta(CLIENTE_A, 1))).toMatch(/versión/);
  });

  test("mutación: sin el disparador, entra la versión máxima y bloquea la clave", async () => {
    expect(await probar(alta(CLIENTE_A, VERSION_MAXIMA), [SIN_CONSECUTIVA])).toBe("");
  });
});

/** Cada cliente ve y escribe solo lo suyo, la app y el agente. */
async function problemasDeInquilino(tx: Transaccion): Promise<string[]> {
  const filas = await tx.parametro.findMany({ select: { clienteId: true } });
  const problemas = filas.some((f) => f.clienteId === CLIENTE_A) ? [] : ["no ve lo suyo"];
  return filas.some((f) => f.clienteId !== CLIENTE_A) ? [...problemas, "ve parámetros de otro cliente"] : problemas;
}

describe("aislamiento", () => {
  beforeEach(async () => {
    await escribir(CLIENTE_A, 9);
    await escribir(CLIENTE_B, 20);
    await escribir(CLIENTE_B, 21);
  });

  test("un cliente no ve los parámetros del otro, ni la app ni el agente", async () => {
    const lecturaDeA = { valor: 9, origen: "base", version: 1 };
    expect(await conCliente(CLIENTE_A, AUTOR, problemasDeInquilino, app)).toEqual([]);
    expect(await leer(CLIENTE_A)).toEqual(lecturaDeA);
    expect(await conClienteDeAgente(CLIENTE_A, problemasDeInquilino, agente)).toEqual([]);
    expect(await conClienteDeAgente(CLIENTE_A, vigente, agente)).toEqual(lecturaDeA);
    expect(await app.parametro.findMany({ select: { clienteId: true } })).toEqual([]);
  });

  test("la web y el agente no escriben", async () => {
    for (const [rol, cliente] of [["vs010_app", CLIENTE_A], ["vs010_app", CLIENTE_B], ["vs010_agente", CLIENTE_A]] as const) {
      const { error } = await sinDejarRastro(arranque, [], async (tx) => {
        await pasarARol(tx, rol, { cliente: CLIENTE_A, usuario: AUTOR });
        return intentar(tx, alta(cliente, 2));
      });
      expect(error).toMatch(/permission denied/);
    }
  });
});

describe("solo inserción", () => {
  const revisar = (mutaciones: string[]) =>
    sinDejarRastro(arranque, [alta(CLIENTE_A, 1), ...mutaciones], (tx) =>
      problemasDeInmutabilidad(tx, "parametro", "valor", CLIENTE_A),
    );

  test("UPDATE, DELETE y TRUNCATE fallan para todos", async () => {
    expect(await revisar([])).toEqual([]);
  });

  test("mutación DISABLE TRIGGER: el dueño la cambia", async () => {
    expect(await revisar(["ALTER TABLE parametro DISABLE TRIGGER USER"])).toContain(
      "vs010_migrador: UPDATE en parametro no lo frena lo esperado",
    );
  });
});
