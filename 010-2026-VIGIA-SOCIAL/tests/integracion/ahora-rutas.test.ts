/**
 * La pestaña que se queda abierta: pide `GET /api/ahora` cada minuto y aun así la sesión vence por inactividad. Con la
 * base de verdad. El tiempo no se espera: se atrasan las horas de la fila. Datos inventados.
 */
import type { PrismaClient } from "@prisma/client";
import { afterAll, afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { GET } from "@/app/api/ahora/route";
import { POST } from "@/app/api/ahora/pregunta/route";
import { nuevoTokenConHuella } from "@/sesion/token";
import { COOKIE_DE_SESION, ORIGEN, ponerEntorno } from "../apoyo/recorrido-de-acceso";
import { conectar } from "./apoyo/conexiones";
import { vaciarBase } from "./apoyo/limpieza";
import { INACTIVIDAD_MAXIMA_MIN, sembrarSesion } from "./apoyo/sesiones";

const CLIENTE = "cccccccc-cccc-cccc-cccc-cccccccccccc";
const USUARIO = "ffffffff-ffff-ffff-ffff-ffffffffffff";
const MINUTOS = 31;

let arranque: PrismaClient;
let migrador: PrismaClient;
let app: PrismaClient;
let cookie: string;
vi.mock("@/db/prisma", () => ({ baseDe: async () => app }));
/** Aquí se mide la sesión, no los datos: el lector de prueba responde siempre lo mismo. */
vi.mock("@/conexion/ahora/lector", () => ({
  leerAhora: async () => ({ tipo: "sin_datos", lectura: { tipo: "primera_lectura" } }),
  responderSugerida: async () => ({ tipo: "no_reconocida" }),
}));

beforeAll(() => {
  arranque = conectar("ARRANQUE");
  migrador = conectar("MIGRADOR");
  app = conectar("APP", 1);
});
beforeEach(async () => {
  ponerEntorno();
  await vaciarBase(arranque);
  await migrador.$executeRawUnsafe(`INSERT INTO cliente (id, nombre) VALUES ('${CLIENTE}', 'Cliente Ficticio')`);
  await migrador.$executeRawUnsafe(`INSERT INTO usuario (id, correo) VALUES ('${USUARIO}', 'uno@ejemplo.example')`);
  await migrador.$executeRawUnsafe(
    `INSERT INTO usuario_cliente (cliente_id, usuario_id, rol) VALUES ('${CLIENTE}', '${USUARIO}', 'ejecutivo')`,
  );
  const { token, huella } = nuevoTokenConHuella();
  await sembrarSesion(migrador, { usuario: USUARIO, cliente: CLIENTE, huella });
  cookie = `${COOKIE_DE_SESION}=${token}`;
});
afterEach(() => vi.unstubAllEnvs());
afterAll(async () => {
  if (arranque) await vaciarBase(arranque);
  await Promise.all([arranque, migrador, app].map((db) => db?.$disconnect()));
});

/** Sin disparadores: el que impide alargar tampoco deja retroceder. */
const pasarUnMinuto = () =>
  arranque.$transaction([
    arranque.$executeRawUnsafe("SET LOCAL session_replication_role = replica"),
    arranque.$executeRawUnsafe(`UPDATE sesion SET creada_en = creada_en - interval '1 minute',
      ultimo_uso = ultimo_uso - interval '1 minute', vence_en = vence_en - interval '1 minute'`),
  ]);

async function cadaMinuto(pedir: () => Promise<Response>): Promise<number[]> {
  const codigos: number[] = [];
  for (let minuto = 1; minuto <= MINUTOS; minuto += 1) {
    await pasarUnMinuto();
    codigos.push((await pedir()).status);
  }
  return codigos;
}

test("31 minutos con un GET por minuto: al cumplirse la inactividad, 401", async () => {
  const codigos = await cadaMinuto(() => GET(new Request(`${ORIGEN}/api/ahora`, { headers: { cookie } })));

  expect(codigos).toEqual(Array.from({ length: MINUTOS }, (_, i) => (i + 1 < INACTIVIDAD_MAXIMA_MIN ? 200 : 401)));
});

test("preguntar sí es usar la aplicación: con una pregunta por minuto, sigue dentro", async () => {
  const codigos = await cadaMinuto(() =>
    POST(
      new Request(`${ORIGEN}/api/ahora/pregunta`, {
        method: "POST",
        headers: { cookie, origin: ORIGEN, "content-type": "application/json" },
        body: JSON.stringify({ opcionId: "hora-pico" }),
      }),
    ),
  );

  expect(new Set(codigos)).toEqual(new Set([200]));
});
