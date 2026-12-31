/**
 * Elegir el cliente de una sesión: la huella rota en la misma fila, el vencimiento no se mueve y de dos cambios con la
 * misma huella solo gana uno. La auditoría de la entrada está en auditoria.test.ts. Datos inventados.
 */
import type { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { conectar } from "./apoyo/conexiones";
import { vaciarBase } from "./apoyo/limpieza";
import {
  desenlace,
  fijar,
  hastaBloqueadaOTerminada,
  huellaAlAzar,
  INACTIVIDAD_MAXIMA_MIN,
  sembrarSesion,
  sesionesDe,
  validar,
  VIDA_MAXIMA_MIN,
  type Siembra,
} from "./apoyo/sesiones";

const uuidDe = (digito: string): string => [8, 4, 4, 4, 12].map((largo) => digito.repeat(largo)).join("-");
const CLIENTE = uuidDe("c");
const OTRO_CLIENTE = uuidDe("d");
const USUARIO = uuidDe("f");
const ADMIN = uuidDe("8");

let arranque: PrismaClient;
let migrador: PrismaClient;
let app: PrismaClient;
let otraApp: PrismaClient;
let agente: PrismaClient;
let ingreso: PrismaClient;

beforeAll(() => {
  arranque = conectar("ARRANQUE");
  migrador = conectar("MIGRADOR");
  app = conectar("APP", 1);
  otraApp = conectar("APP", 1);
  agente = conectar("AGENTE", 1);
  ingreso = conectar("INGRESO", 1);
});

beforeEach(async () => {
  await vaciarBase(arranque);
  for (const sentencia of [
    `INSERT INTO cliente (id, nombre) VALUES ('${CLIENTE}', 'Cliente Ficticio A'), ('${OTRO_CLIENTE}', 'Cliente Ficticio B')`,
    `INSERT INTO usuario (id, correo) VALUES ('${USUARIO}', 'uno@ejemplo.example'), ('${ADMIN}', 'admin@ejemplo.example')`,
    `INSERT INTO usuario_cliente (cliente_id, usuario_id, rol) VALUES ('${CLIENTE}', '${USUARIO}', 'ejecutivo')`,
    `INSERT INTO administrador_idc (usuario_id) VALUES ('${ADMIN}')`,
  ]) {
    await migrador.$executeRawUnsafe(sentencia);
  }
});

afterAll(async () => {
  if (arranque) await vaciarBase(arranque);
  await Promise.all([arranque, migrador, app, otraApp, agente, ingreso].map((db) => db?.$disconnect()));
});

const sembrar = (cambios: Partial<Siembra> = {}) => sembrarSesion(migrador, { usuario: USUARIO, ...cambios });
const entradas = () => arranque.auditoria.count();

describe("elegir el cliente", () => {
  test("el token viejo muere, el nuevo lleva el cliente y la sesión no se alarga", async () => {
    const vieja = await sembrar({ creadaHace: 60, usoHace: 0 });
    const nueva = huellaAlAzar();
    const [antes] = await sesionesDe(arranque, USUARIO);
    expect(await fijar(app, vieja, nueva, CLIENTE)).toBe(true);
    const [despues, ...otras] = await sesionesDe(arranque, USUARIO);
    expect(otras).toEqual([]);
    expect(despues).toMatchObject({ id: antes!.id, creada: antes!.creada, vence: antes!.vence, cliente: CLIENTE });
    expect(await validar(app, vieja)).toEqual([]);
    expect(await validar(app, nueva)).toEqual([{ motivo: null, usuario: USUARIO, cliente: CLIENTE, vence: antes!.vence }]);
  });

  test.each([
    ["sin derecho sobre el cliente", OTRO_CLIENTE],
    ["sin cliente", null],
    ["un cliente que no existe", uuidDe("2")],
  ])("%s: falso, y la sesión queda como estaba", async (_caso, cliente) => {
    const huella = await sembrar();
    const antes = await sesionesDe(arranque, USUARIO);
    expect(await fijar(app, huella, huellaAlAzar(), cliente)).toBe(false);
    expect(await sesionesDe(arranque, USUARIO)).toEqual(antes);
  });

  test("sin una huella nueva y distinta: falso, sin huella de administrador", async () => {
    const huella = await sembrarSesion(migrador, { usuario: ADMIN });
    expect(await fijar(app, huella, huella, CLIENTE)).toBe(false);
    expect(await fijar(app, huella, null, CLIENTE)).toBe(false);
    expect(await entradas()).toBe(0);
  });

  test("una huella nueva que no es de 32 bytes falla, y no queda la entrada", async () => {
    const huella = await sembrarSesion(migrador, { usuario: ADMIN });
    await expect(fijar(app, huella, Buffer.alloc(31, 1), CLIENTE)).rejects.toThrow(/sesion_huella_32/);
    expect(await entradas()).toBe(0);
    expect(await validar(app, huella)).toHaveLength(1);
  });

  test.each([
    ["vencida", { creadaHace: VIDA_MAXIMA_MIN + 1, usoHace: 1 }],
    ["inactiva", { creadaHace: 60, usoHace: INACTIVIDAD_MAXIMA_MIN + 1 }],
    ["cerrada", { cerrada: true }],
  ])("con una sesión %s: falso y sin huella", async (_caso, cambios) => {
    const huella = await sembrarSesion(migrador, { usuario: ADMIN, ...cambios });
    expect(await fijar(app, huella, huellaAlAzar(), CLIENTE)).toBe(false);
    expect(await entradas()).toBe(0);
  });

  test.each([
    ["vs010_agente", () => agente],
    ["vs010_ingreso", () => ingreso],
  ])("%s no la ejecuta", async (_rol, db) => {
    await expect(fijar(db(), await sembrar(), huellaAlAzar(), CLIENTE)).rejects.toThrow(/permission denied/);
  });
});

describe("dos cambios a la vez con la misma huella", () => {
  test("solo uno gana: el segundo espera y ya no encuentra la huella", async () => {
    const huella = await sembrarSesion(migrador, { usuario: ADMIN });
    const [delPrimero, delSegundo] = [huellaAlAzar(), huellaAlAzar()];
    let segundo!: ReturnType<typeof desenlace<boolean>>;
    await app.$transaction(async (tx) => {
      expect(await fijar(tx, huella, delPrimero, CLIENTE)).toBe(true);
      segundo = desenlace(fijar(otraApp, huella, delSegundo, OTRO_CLIENTE));
      await hastaBloqueadaOTerminada(arranque, "vs010_app", segundo);
    });
    expect(await segundo).toEqual({ valor: false, error: "" });
    expect(await validar(app, delPrimero)).toMatchObject([{ cliente: CLIENTE }]);
    expect(await validar(app, delSegundo)).toEqual([]);
    expect(await entradas()).toBe(1);
  });
});
