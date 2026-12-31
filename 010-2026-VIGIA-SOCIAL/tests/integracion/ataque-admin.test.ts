/**
 * El ataque completo, con los roles reales: la app inscribe como miembro a un administrador de IDC para que sus
 * entradas dejen de auditarse. Se frena en los dos extremos: la app no puede inscribir, y el administrador deja huella
 * aunque sea miembro. Datos inventados.
 */
import type { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { conCliente } from "@/db/con-cliente";
import { entrar, entradaCon, sembrarLlave } from "./apoyo/acceso";
import { conectar } from "./apoyo/conexiones";
import { vaciarBase } from "./apoyo/limpieza";
import { fijar, huellaAlAzar } from "./apoyo/sesiones";
import { intentar } from "./apoyo/transacciones";

const uuidDe = (digito: string): string => [8, 4, 4, 4, 12].map((largo) => digito.repeat(largo)).join("-");
const CLIENTE = uuidDe("c");
const ADMIN = uuidDe("8");

let arranque: PrismaClient;
let migrador: PrismaClient;
let app: PrismaClient;
let ingreso: PrismaClient;

beforeAll(() => {
  arranque = conectar("ARRANQUE");
  migrador = conectar("MIGRADOR");
  app = conectar("APP", 1);
  ingreso = conectar("INGRESO", 1);
});

beforeEach(async () => {
  await vaciarBase(arranque);
  for (const sentencia of [
    `INSERT INTO cliente (id, nombre) VALUES ('${CLIENTE}', 'Cliente Ficticio A')`,
    `INSERT INTO usuario (id, correo) VALUES ('${ADMIN}', 'admin@ejemplo.example')`,
    `INSERT INTO administrador_idc (usuario_id) VALUES ('${ADMIN}')`,
  ]) {
    await migrador.$executeRawUnsafe(sentencia);
  }
});

afterAll(async () => {
  if (arranque) await vaciarBase(arranque);
  await Promise.all([arranque, migrador, app, ingreso].map((db) => db?.$disconnect()));
});

const inscribirAlAdmin = `INSERT INTO usuario_cliente (cliente_id, usuario_id, rol) VALUES ('${CLIENTE}', '${ADMIN}', 'ejecutivo')`;

const huellas = () =>
  arranque.$queryRaw<Array<{ cliente: string; actor: string; accion: string }>>`
    SELECT cliente_id::text AS cliente, actor_id::text AS actor, accion FROM auditoria`;

/** De punta a punta con los roles reales: el ingreso abre la sesión con una llave y la app elige el cliente. */
async function entrarComoAdmin(): Promise<void> {
  const huella = huellaAlAzar();
  const { credencial } = await sembrarLlave(migrador, { usuario: ADMIN });
  await entrar(ingreso, entradaCon(credencial, { sesion: huella }));
  expect(await fijar(app, huella, huellaAlAzar(), CLIENTE)).toBe(true);
}

const ENTRADA = [{ cliente: CLIENTE, actor: ADMIN, accion: "ENTRADA_ADMIN" }];

describe("ataque: borrar la huella del administrador inscribiéndolo como miembro", () => {
  test("(1) con el cliente fijado, la app no inscribe a un administrador de IDC", async () => {
    const { error } = await conCliente(CLIENTE, ADMIN, (tx) => intentar(tx, inscribirAlAdmin), app);
    expect(error).toMatch(/permission denied/);
  });

  test("(2) un administrador que además es miembro entra y queda ENTRADA_ADMIN", async () => {
    await migrador.$executeRawUnsafe(inscribirAlAdmin);
    await entrarComoAdmin();
    expect(await huellas()).toEqual(ENTRADA);
  });

  test("de punta a punta: la app intenta inscribirlo y, pase lo que pase, la entrada queda auditada", async () => {
    await conCliente(CLIENTE, ADMIN, (tx) => tx.$executeRawUnsafe(inscribirAlAdmin), app).catch(() => undefined);
    await entrarComoAdmin();
    expect(await huellas()).toEqual(ENTRADA);
  });
});
