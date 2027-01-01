/** R25 · el ciclo de leer contra PostgreSQL, con X de mentira: cada cliente con su llave, su permiso y su cadencia. */
import type { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { crearTareaLeer, FalloAntesDeLeer } from "@/agente/leer";
import { cadenciaDe, crearLectorDeCliente, encolarLeidas, type DepsLector } from "@/agente/lector-de-cliente";
import type { Reloj } from "@/agente/reloj";
import { crearRegistro } from "@/registro/log";
import { crearXCronologia } from "../unit/lectura/apoyo/x-cronologia";
import { dependencias } from "../unit/x/apoyo/x-simulado";
import { LLAVERO, permisoDeMentira, sembrarLlave } from "./apoyo/agente";
import { conectar } from "./apoyo/conexiones";
import { CLIENTE_A, CLIENTE_B, comoAgente, ponerParametro, registrarPrevio, sembrarClientes } from "./apoyo/gasto";
import { vaciarBase } from "./apoyo/limpieza";

const MIN = 60_000;
const ENTORNO = { VIGIA_CICLO_X_DIA: "1" };

let arranque: PrismaClient;
let agente: PrismaClient;

beforeAll(() => {
  arranque = conectar("ARRANQUE");
  agente = conectar("AGENTE");
});
beforeEach(async () => {
  await sembrarClientes(arranque);
  for (const cliente of [CLIENTE_A, CLIENTE_B]) await sembrarLlave(arranque, cliente);
});
afterAll(async () => {
  if (arranque) await vaciarBase(arranque);
  await Promise.all([arranque?.$disconnect(), agente?.$disconnect()]);
});

/** Las horas son de verdad: la base decide con las suyas qué está vencido. */
function montar(entorno: Record<string, string> = ENTORNO) {
  let corrido = 0;
  const reloj: Reloj = { ahora: () => new Date(Date.now() + corrido), esperar: () => new Promise(() => {}) };
  const hace = (min: number) => new Date(Date.now() - min * MIN);
  const x = crearXCronologia({
    menciones: [
      { id: "1001", autorId: "200", creadaEn: hace(50), texto: "mención inventada una" },
      { id: "1002", autorId: "201", creadaEn: hace(40), texto: "mención inventada dos" },
    ],
    propias: [{ id: "2001", autorId: "7", creadaEn: hace(60), texto: "propia inventada" }],
  });
  const lineas: Array<Record<string, unknown>> = [];
  const enCliente = (cliente: string) => comoAgente(agente, cliente);
  const deps: DepsLector = {
    enCliente,
    permisoDe: permisoDeMentira,
    llavero: () => LLAVERO,
    x: dependencias(x.fetch, { ahora: reloj.ahora }).d,
    reloj,
    registro: crearRegistro({ nivel: "info", escribir: (l) => lineas.push(JSON.parse(l)) }),
    entorno,
  };
  const nueva = (clientes: readonly string[]) =>
    crearTareaLeer({
      clientes: async () => clientes,
      cadencia: cadenciaDe(deps),
      leer: crearLectorDeCliente(deps),
      trasLeer: encolarLeidas(deps),
      reloj,
      registro: deps.registro,
    });
  /** Un vistazo y sus lecturas hasta el final. */
  const tarea = (clientes: readonly string[]) => {
    const t = nueva(clientes);
    return async (senal: AbortSignal) => {
      await t(senal);
      await t.reposo();
    };
  };
  const senal = new AbortController().signal;
  return { x, lineas, deps, tarea, senal, correr: (ms: number) => void (corrido += ms) };
}

const conPrevio = async (...clientes: string[]) => {
  // El ciclo de cobro nace en la primera lectura, que sin el gasto previo no llama a X.
  const m = montar();
  await m.tarea(clientes)(m.senal);
  for (const cliente of clientes) await registrarPrevio(arranque, cliente, 0);
  return m;
};
const encoladas = (cliente: string) => arranque.$queryRaw<Array<{ x_id: string; estado: string }>>`
  SELECT p.x_id, a.estado FROM analisis_mencion a JOIN publicacion p ON p.id = a.publicacion_id
  WHERE a.cliente_id = ${cliente}::text::uuid ORDER BY p.x_id`;

describe("leer a un cliente", () => {
  test("guarda lo leído y las menciones quedan en la cola; lo propio, no", async () => {
    await conPrevio(CLIENTE_A);
    const m = montar();
    await m.tarea([CLIENTE_A])(m.senal);
    expect(await encoladas(CLIENTE_A)).toEqual([
      { x_id: "1001", estado: "pendiente" },
      { x_id: "1002", estado: "pendiente" },
    ]);
    const [propias] = await arranque.$queryRaw<Array<{ n: number }>>`
      SELECT count(*)::int AS n FROM publicacion WHERE origen = 'propia'`;
    expect(propias!.n).toBe(1);
    expect(m.lineas).toContainEqual(expect.objectContaining({ msg: "lectura terminada", ciclo_x: "leido" }));
  });

  test("el agente que vuelve a arrancar no paga otra lectura antes del intervalo", async () => {
    await conPrevio(CLIENTE_A);
    const primero = montar();
    await primero.tarea([CLIENTE_A])(primero.senal);
    const segundo = montar();
    const tarea = segundo.tarea([CLIENTE_A]);
    await tarea(segundo.senal);
    expect(segundo.x.peticiones).toEqual([]);
    segundo.correr(6 * MIN);
    await tarea(segundo.senal);
    expect(segundo.x.peticiones.length).toBeGreaterThan(0);
  });

  test("el intervalo es el del cliente", async () => {
    await ponerParametro(arranque, CLIENTE_A, "intervalo_lectura_min", 30);
    const m = montar();
    expect((await cadenciaDe(m.deps)(CLIENTE_A)).intervaloMs).toBe(30 * MIN);
    expect((await cadenciaDe(m.deps)(CLIENTE_B)).intervaloMs).not.toBe(30 * MIN);
  });
});

describe("cuando no se debe llamar a X", () => {
  test("sin el día del ciclo de cobro", async () => {
    const m = montar({});
    await m.tarea([CLIENTE_A])(m.senal);
    expect(m.x.peticiones).toEqual([]);
    expect(m.lineas).toContainEqual(expect.objectContaining({ msg: "lectura terminada", motivo: "sin_dia_de_ciclo" }));
  });

  test("sin el gasto previo registrado", async () => {
    const m = await conPrevio(CLIENTE_A);
    expect(m.x.peticiones).toEqual([]);
    expect(m.lineas).toContainEqual(expect.objectContaining({ msg: "lectura terminada", motivo: "sin_gasto_previo" }));
  });

  test("con la señal ya abortada", async () => {
    await conPrevio(CLIENTE_A);
    const m = montar();
    await crearLectorDeCliente(m.deps)(CLIENTE_A, AbortSignal.abort()).catch(() => {});
    expect(m.x.peticiones).toEqual([]);
  });
});

test("un cliente sin llave no detiene al otro, y se dice sin nada de su contenido", async () => {
  await conPrevio(CLIENTE_A, CLIENTE_B);
  await arranque.$executeRaw`UPDATE llave_cliente SET sobre = NULL, destruida_en = now() WHERE cliente_id = ${CLIENTE_A}::text::uuid`;
  const m = montar();
  await m.tarea([CLIENTE_A, CLIENTE_B])(m.senal);
  expect(await encoladas(CLIENTE_A)).toEqual([]);
  expect(await encoladas(CLIENTE_B)).toHaveLength(2);
  expect(m.lineas).toContainEqual(expect.objectContaining({ msg: "falló la lectura", cliente: CLIENTE_A, motivo: "El cliente no tiene una llave vigente." }));
  expect(JSON.stringify(m.lineas)).not.toMatch(/inventada|token-inventado/);
});

test("lo que falla antes de llamar a X se distingue: se reintenta pronto", async () => {
  await arranque.$executeRaw`UPDATE llave_cliente SET sobre = NULL, destruida_en = now() WHERE cliente_id = ${CLIENTE_A}::text::uuid`;
  const m = montar();
  await expect(crearLectorDeCliente(m.deps)(CLIENTE_A, m.senal)).rejects.toBeInstanceOf(FalloAntesDeLeer);
  expect(m.x.peticiones).toEqual([]);
});
