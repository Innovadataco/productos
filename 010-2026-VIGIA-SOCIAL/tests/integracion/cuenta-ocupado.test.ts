/**
 * «Ocupado»: con la tabla de administradores, la fila del operador o la de la persona retenidas por otra transacción,
 * cada comando falla pronto, con su mensaje y sin cambiar nada. Datos inventados.
 */
import type { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { CUENTAS_OCUPADAS } from "@/comandos/candado";
import { ErrorComando } from "@/comandos/errores";
import { sembrarEnlace } from "./apoyo/acceso";
import { conectar } from "./apoyo/conexiones";
import { comando, foto, llaveConSesion, OPERADORA, PERSONA, PURGAR, sembrarCuentas, sobre } from "./apoyo/cuentas";
import { vaciarBase } from "./apoyo/limpieza";
import { desenlace } from "./apoyo/sesiones";

/** El plazo es de 2 s; el del rol, de 10. Si tarda más que esto, no es el plazo del comando. */
const PRONTO_MS = 6_000;
const PLAZO = { timeout: 30_000 };
const RETENCION = { timeout: 25_000 };

const TABLA = "LOCK TABLE administrador_idc IN SHARE ROW EXCLUSIVE MODE";
const FILA_DEL_OPERADOR = `SELECT 1 AS uno FROM usuario WHERE id = '${OPERADORA.id}' FOR NO KEY UPDATE`;
const FILA_DE_LA_PERSONA = `SELECT 1 AS uno FROM usuario WHERE id = '${PERSONA.id}' FOR SHARE`;

const REVOCAR = ["cuenta:revocar-llaves", sobre("revocar-llaves", PERSONA.correo, "--todas")] as const;
const BAJA = ["cuenta:baja", sobre("baja-cuenta", PERSONA.correo)] as const;
const ACCESO = ["cuenta:acceso", sobre("acceso", PERSONA.correo)] as const;
const ALTA_ADMIN = ["cuenta:alta-admin", sobre("alta-admin", PERSONA.correo)] as const;
const LLAVES = ["cuenta:llaves", sobre("llaves", PERSONA.correo)] as const;
const PURGA = ["cuenta:purgar", PURGAR] as const;
const CLIENTE = [
  "cliente:alta con administrador",
  ["alta", "--nombre", "Cliente Ficticio", "--correo", "nueva@ejemplo.example", "--rol", "ejecutivo", "--administrador-idc"],
] as const;

const CON_OPERADOR = [LLAVES, REVOCAR, BAJA, PURGA, ACCESO, ALTA_ADMIN];
const PUNTOS = [
  ["la tabla de administradores", TABLA, [...CON_OPERADOR, CLIENTE]],
  ["la fila del operador", FILA_DEL_OPERADOR, CON_OPERADOR],
  ["la fila de la persona", FILA_DE_LA_PERSONA, [REVOCAR, BAJA, ACCESO, ALTA_ADMIN]],
] as const;
const CASOS = PUNTOS.flatMap(([punto, candado, comandos]) =>
  comandos.map(([nombre, argumentos]) => [punto, nombre, candado, argumentos] as const),
);

let arranque: PrismaClient;
let migrador: PrismaClient;
let ingreso: PrismaClient;

beforeAll(() => {
  arranque = conectar("ARRANQUE", 3);
  migrador = conectar("MIGRADOR");
  ingreso = conectar("INGRESO", 1);
});

beforeEach(async () => {
  await vaciarBase(arranque);
  await sembrarCuentas(migrador);
  await llaveConSesion(migrador, ingreso);
  await sembrarEnlace(migrador, { usuario: PERSONA.id });
  await migrador.$executeRawUnsafe(`INSERT INTO reto_gastado (huella, proposito, vence_en)
    VALUES (sha256('vencido'), 'entrada', now() - interval '2 days')`);
});

afterAll(async () => {
  if (arranque) await vaciarBase(arranque);
  await Promise.all([arranque, migrador, ingreso].map((db) => db?.$disconnect()));
});

/** Corre `mientras` con el candado retenido por otra transacción. */
const reteniendo = <T>(candado: string, mientras: () => Promise<T>): Promise<T> =>
  arranque.$transaction(async (tx) => {
    await tx.$executeRawUnsafe(candado);
    return mientras();
  }, RETENCION);

test.each(CASOS)("con %s retenida, %s avisa que está ocupado y no cambia nada", PLAZO, async (_p, _n, candado, args) => {
  const antes = await foto(arranque);

  const { error, ms } = await reteniendo(candado, async () => {
    const desde = Date.now();
    const hecho = await desenlace(comando([...args]));
    return { error: hecho.error, ms: Date.now() - desde };
  });

  expect(error).toBe(String(new ErrorComando(CUENTAS_OCUPADAS)));
  expect(ms).toBeLessThan(PRONTO_MS);
  expect(await foto(arranque)).toBe(antes);
});

describe("cómo entrega Prisma el candado ocupado", () => {
  test.each([
    ["LOCK TABLE", TABLA, (db: PrismaClient) => db.$transaction(async (tx) => {
      await tx.$queryRaw`SET LOCAL lock_timeout = '200ms'`;
      await tx.$executeRaw`LOCK TABLE public.administrador_idc IN SHARE ROW EXCLUSIVE MODE`;
    })],
    ["$queryRaw", FILA_DE_LA_PERSONA, (db: PrismaClient) => db.$transaction(async (tx) => {
      await tx.$queryRaw`SET LOCAL lock_timeout = '200ms'`;
      await tx.$queryRaw`SELECT id::text FROM usuario WHERE id = ${PERSONA.id}::uuid FOR NO KEY UPDATE`;
    })],
  ])("con %s: P2010 y 55P03 en meta.code", async (caso, candado, pedir) => {
    const error = await reteniendo(candado, () =>
      pedir(migrador).then(
        () => null,
        (fallo: unknown) => fallo as { name: string; code?: string; meta?: unknown },
      ),
    );
    process.stdout.write(`FORMA ${caso}: ${error?.name} ${error?.code} ${JSON.stringify(error?.meta)}\n`);
    expect(error).toMatchObject({ code: "P2010", meta: { code: "55P03" } });
  });
});
