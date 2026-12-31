/**
 * Cada espera del ingreso tiene su límite en la conexión o en la base, así que ninguna consulta queda viva sin dueño:
 * una fila tomada por otra conexión, una base que no contesta y un pool ocupado. «No contesta» es un servidor propio de
 * la prueba: mudo, o un intermediario hacia la base que deja de pasar bytes. Datos inventados.
 */
import { createServer, connect, type AddressInfo, type Server, type Socket } from "node:net";
import type { PrismaClient } from "@prisma/client";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { huellaDeToken, nuevoToken } from "@/sesion/token";
import { crearCredencial, respuestaDeRegistro } from "../apoyo/autenticador";
import { cabeceraDe, capturarRegistro, contextoDe, ponerEntorno, post } from "../apoyo/recorrido-de-acceso";
import { sembrarEnlace } from "./apoyo/acceso";
import { conectar, urlDe } from "./apoyo/conexiones";
import { vaciarBase } from "./apoyo/limpieza";

const uuidDe = (digito: string): string => [8, 4, 4, 4, 12].map((largo) => digito.repeat(largo)).join("-");
const USUARIO = uuidDe("f");

let arranque: PrismaClient;
let migrador: PrismaClient;
let mudo: Server;
let intermediario: Server;
let congelado = false;
const abiertos = new Set<Socket>();

const seguir = (socket: Socket): Socket => {
  abiertos.add(socket);
  socket.on("error", () => {});
  return socket;
};
const escuchar = (servidor: Server) => new Promise<Server>((si) => servidor.listen(0, "127.0.0.1", () => si(servidor)));

/** La URL del ingreso, pero hacia un servidor de la prueba. */
function urlHacia(servidor: Server, parametros: Record<string, string> = {}): string {
  const url = new URL(urlDe("INGRESO"));
  url.hostname = "127.0.0.1";
  url.port = String((servidor.address() as AddressInfo).port);
  for (const [nombre, valor] of Object.entries(parametros)) url.searchParams.set(nombre, valor);
  return url.toString();
}

beforeAll(async () => {
  arranque = conectar("ARRANQUE");
  migrador = conectar("MIGRADOR");
  const destino = new URL(urlDe("INGRESO"));
  mudo = await escuchar(createServer((socket) => void seguir(socket)));
  intermediario = await escuchar(
    createServer((cliente) => {
      const base = seguir(connect(Number(destino.port), destino.hostname));
      seguir(cliente).on("data", (bytes) => void (congelado || base.write(bytes)));
      base.on("data", (bytes) => void (congelado || cliente.write(bytes)));
    }),
  );
});

beforeEach(async () => {
  // El cliente de Prisma del proceso se recuerda por módulo: cada prueba trae el suyo, con su URL.
  vi.resetModules();
  congelado = false;
  ponerEntorno();
  vi.stubEnv("DATABASE_URL", urlDe("APP"));
  capturarRegistro();
  await vaciarBase(arranque);
  await migrador.$executeRawUnsafe(`INSERT INTO usuario (id, correo) VALUES ('${USUARIO}', 'uno@ejemplo.example')`);
});

afterEach(() => {
  for (const socket of abiertos) socket.destroy();
  abiertos.clear();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

afterAll(async () => {
  mudo?.close();
  intermediario?.close();
  if (arranque) await vaciarBase(arranque);
  await Promise.all([arranque, migrador].map((db) => db?.$disconnect()));
});

const registro = () => import("@/acceso/registro");

async function cronometrar<T>(trabajo: Promise<T>): Promise<{ valor: T; ms: number }> {
  const inicio = performance.now();
  const valor = await trabajo;
  return { valor, ms: performance.now() - inicio };
}

async function enlaceSembrado(): Promise<string> {
  const codigo = nuevoToken();
  await sembrarEnlace(migrador, { usuario: USUARIO, huella: huellaDeToken(codigo)! });
  return codigo;
}

const consultasVivas = () =>
  arranque.$queryRaw<Array<{ n: number }>>`
    SELECT count(*)::int AS n FROM pg_stat_activity
    WHERE datname = current_database() AND usename = 'vs010_ingreso' AND state = 'active'`;

const NO_DISPONIBLE = { codigo: 503 };

describe("una fila tomada por otra conexión", () => {
  test("la base corta la espera antes del plazo de la operación, no queda consulta viva y el enlace sirve después", async () => {
    const { empezarRegistro, terminarRegistro } = await registro();
    const codigo = await enlaceSembrado();
    const inicio = await empezarRegistro(post({ codigo }));
    const respuesta = respuestaDeRegistro(crearCredencial(), contextoDe(inicio));
    const pedido = post({ respuesta, equipo: "celular" }, cabeceraDe(inicio));

    const { valor, ms } = await arranque.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT 1 FROM usuario WHERE id = ${USUARIO}::uuid FOR UPDATE`;
        const terminado = await cronometrar(terminarRegistro(pedido));
        await expect(consultasVivas()).resolves.toEqual([{ n: 0 }]);
        return terminado;
      },
      { timeout: 15_000 },
    );

    expect(valor).toMatchObject(NO_DISPONIBLE);
    expect(ms).toBeGreaterThan(2_500);
    expect(ms).toBeLessThan(4_500);
    await expect(terminarRegistro(pedido)).resolves.toMatchObject({ cuerpo: { estado: "registrado" } });
  });
});

describe("una base que no contesta", () => {
  test("al conectar: 503 por el límite de conexión, y los lugares quedan libres", async () => {
    vi.stubEnv("VIGIA_URL_INGRESO", urlHacia(mudo));
    const { mirarEnlace } = await registro();
    const codigo = nuevoToken();

    const { valor, ms } = await cronometrar(Promise.all(Array.from({ length: 8 }, () => mirarEnlace(post({ codigo })))));

    for (const resultado of valor) expect(resultado).toMatchObject(NO_DISPONIBLE);
    expect(ms).toBeGreaterThan(2_500);
    // Por debajo de los 4 s del pool: si no, sería ese límite el que corta y no el de conexión.
    expect(ms).toBeLessThan(3_800);
    // 503 y no 429: ningún lugar quedó tomado.
    await expect(mirarEnlace(post({ codigo }))).resolves.toMatchObject(NO_DISPONIBLE);
  });

  test("con la conexión ya abierta: la consulta se corta antes del plazo de la operación y libera su lugar", async () => {
    vi.stubEnv("VIGIA_URL_INGRESO", urlHacia(intermediario, { connection_limit: "8" }));
    const { mirarEnlace } = await registro();
    const codigo = await enlaceSembrado();
    const abrir = () => Promise.all(Array.from({ length: 8 }, () => mirarEnlace(post({ codigo }))));
    for (const resultado of await abrir()) expect(resultado).toMatchObject({ cuerpo: { estado: "sirve" } });

    congelado = true;
    const { valor, ms } = await cronometrar(abrir());

    for (const resultado of valor) expect(resultado).toMatchObject(NO_DISPONIBLE);
    expect(ms).toBeLessThan(9_000);
    congelado = false;
    // Si alguna siguiera viva con su lugar, aquí saldría 429.
    const despues = await Promise.all(Array.from({ length: 8 }, () => mirarEnlace(post({ codigo }))));
    for (const resultado of despues) expect(resultado.codigo).not.toBe(429);
  });

  test("con el pool ocupado: la espera por una conexión también tiene límite", async () => {
    vi.stubEnv("VIGIA_URL_INGRESO", urlHacia(intermediario, { connection_limit: "1" }));
    const { mirarEnlace } = await registro();
    const codigo = await enlaceSembrado();
    await expect(mirarEnlace(post({ codigo }))).resolves.toMatchObject({ cuerpo: { estado: "sirve" } });

    congelado = true;
    const primera = mirarEnlace(post({ codigo }));
    await new Promise((resolver) => setTimeout(resolver, 100));
    const { valor, ms } = await cronometrar(mirarEnlace(post({ codigo })));

    expect(valor).toMatchObject(NO_DISPONIBLE);
    expect(ms).toBeGreaterThan(3_000);
    expect(ms).toBeLessThan(5_500);
    await expect(primera).resolves.toMatchObject(NO_DISPONIBLE);
  });
});
