/**
 * `cuenta:revocar-llaves` y `cuenta:baja`, el comando real, a la vez que un registro o una entrada, en los dos órdenes:
 * nada queda vivo. El orden lo fija la transacción abierta y se observa en pg_stat_activity. Datos inventados.
 */
import type { Prisma, PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { conMigrador } from "@/db/migrador";
import { entrar, entradaCon, registrar, registroPara, revocar, sembrarEnlace, sembrarLlave } from "./apoyo/acceso";
import { conectar } from "./apoyo/conexiones";
import { comando, NADA_VIVO, OPERADORA, PERSONA, sembrarCuentas, sobre, vivo, type EnTransaccion } from "./apoyo/cuentas";
import { vaciarBase } from "./apoyo/limpieza";
import { desenlace, hastaBloqueadaOTerminada } from "./apoyo/sesiones";

const PLAZO = { timeout: 30_000 };

let arranque: PrismaClient;
let migrador: PrismaClient;
let ingreso: PrismaClient;

beforeAll(() => {
  arranque = conectar("ARRANQUE");
  migrador = conectar("MIGRADOR");
  ingreso = conectar("INGRESO", 1);
});

beforeEach(async () => {
  await vaciarBase(arranque);
  await sembrarCuentas(migrador);
});

afterAll(async () => {
  if (arranque) await vaciarBase(arranque);
  await Promise.all([arranque, migrador, ingreso].map((db) => db?.$disconnect()));
});

/** Como quien está entrando: la fila de la persona en FOR SHARE y nada más. */
const ingresoRetiene = (mientras: () => Promise<void>) =>
  arranque.$transaction(async (tx) => {
    await tx.$queryRawUnsafe(`SELECT 1 AS uno FROM usuario WHERE id = '${PERSONA.id}' FOR SHARE`);
    await mientras();
  }, { timeout: 15_000 });

type Pedido = (db: Prisma.TransactionClient | PrismaClient) => Promise<Date>;

const PEDIDOS: ReadonlyArray<readonly [string, () => Promise<Pedido>]> = [
  ["una entrada", async () => {
    const { credencial } = await sembrarLlave(migrador, { usuario: PERSONA.id });
    return (db) => entrar(db, entradaCon(credencial));
  }],
  ["un registro", async () => {
    const { huella } = await sembrarEnlace(migrador, { usuario: PERSONA.id });
    return (db) => registrar(db, registroPara(huella));
  }],
];

const COMANDOS = [
  ["cuenta:revocar-llaves", sobre("revocar-llaves", PERSONA.correo, "--todas")],
  ["cuenta:baja", sobre("baja-cuenta", PERSONA.correo)],
] as const;

const CASOS = COMANDOS.flatMap(([nombre, argumentos]) =>
  PEDIDOS.map(([que, preparar]) => [nombre, que, argumentos, preparar] as const),
);

describe.each(CASOS)("%s a la vez que %s", (_nombre, _que, argumentos, preparar) => {
  test("el comando primero: el otro espera y se niega", PLAZO, async () => {
    const pedir = await preparar();
    let otro!: ReturnType<typeof desenlace<Date>>;
    const sinConfirmar: EnTransaccion = (fn) =>
      conMigrador(async (tx) => {
        const resultado = await fn(tx);
        otro = desenlace(pedir(ingreso));
        expect(await hastaBloqueadaOTerminada(arranque, "vs010_ingreso", otro)).toBe("bloqueada");
        return resultado;
      });

    await comando([...argumentos], sinConfirmar);

    expect((await otro).error).toMatch(/V1001/);
    expect(await vivo(arranque)).toEqual(NADA_VIVO);
  });

  test("el otro primero: el comando espera y no deja nada vivo", PLAZO, async () => {
    const pedir = await preparar();
    let hecho!: ReturnType<typeof desenlace<unknown>>;
    await ingreso.$transaction(async (tx) => {
      await pedir(tx);
      hecho = desenlace<unknown>(comando([...argumentos]));
      expect(await hastaBloqueadaOTerminada(arranque, "vs010_migrador", hecho)).toBe("bloqueada");
    }, { timeout: 15_000 });

    expect((await hecho).error).toBe("");
    expect(await vivo(arranque)).toEqual(NADA_VIVO);
  });
});

// Sin llaves, enlaces ni sesiones no hay otra fila que ordene: solo el candado sobre la persona puede hacerlos esperar.
// La baja no tiene prueba así: su UPDATE ya toma esa fila.
describe("el candado sobre la persona, sin nada más que lo frene", () => {
  test.each([
    ["vs010_llaves_revocar", (tx: Prisma.TransactionClient) => revocar(tx, PERSONA.id, null, OPERADORA.id)],
    ["el ascenso a administrador", (tx: Prisma.TransactionClient) =>
      tx.$executeRawUnsafe(`INSERT INTO administrador_idc (usuario_id) VALUES ('${PERSONA.id}')`)],
  ])("%s espera a quien tiene la fila en FOR SHARE", PLAZO, async (_caso, pedir) => {
    await ingresoRetiene(async () => {
      const otro = migrador.$transaction(async (tx) => {
        await tx.$executeRawUnsafe("SET LOCAL lock_timeout = '500ms'");
        await pedir(tx);
      });
      await expect(otro).rejects.toThrow(/55P03/);
    });
  });
});
