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
const MINUTO_MS = 60_000;

let arranque: PrismaClient;
let migrador: PrismaClient;
let app: PrismaClient;
let cookie: string;
vi.mock("@/db/prisma", async (original) => ({ ...(await original<object>()), baseDe: async () => app }));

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
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});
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

/** El tope de pedidos cuenta con `performance.now`: su minuto pasa junto con el de la base. */
async function cadaMinuto(pedir: () => Promise<Response>): Promise<number[]> {
  const codigos: number[] = [];
  const real = performance.now.bind(performance);
  for (let minuto = 1; minuto <= MINUTOS; minuto += 1) {
    await pasarUnMinuto();
    vi.spyOn(performance, "now").mockImplementation(() => real() + minuto * MINUTO_MS);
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
