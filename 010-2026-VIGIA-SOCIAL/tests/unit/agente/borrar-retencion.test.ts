/** Cuántos días usa el borrado para pasar a totales cuando lo guardado no vale o no se puede leer. Transacción fingida. */
import { beforeEach, describe, expect, test, vi } from "vitest";
import { crearTareaBorrar } from "@/agente/borrar";
import { pasarATotales } from "@/analisis/barrido";
import type { EnTransaccion } from "@/gasto/transaccion";
import { crearRegistro } from "@/registro/log";

vi.mock("@/analisis/barrido", () => ({
  pasarATotales: vi.fn(async () => 0),
  vencer: vi.fn(async () => ({ cortadas: 0, vencidas: 0 })),
}));
vi.mock("@/analisis/encolar", () => ({ encolar: vi.fn(async () => 0), quitarOlvidadas: vi.fn(async () => 0) }));
vi.mock("@/lectura/borrar", () => ({ borrarVencido: vi.fn(async () => ({ quedan: false })) }));

const CLIENTE = "00000000-0000-4000-8000-00000000000a";

async function correr(findFirst: () => Promise<unknown>) {
  const tx = { $queryRaw: async () => [], parametro: { findFirst, findMany: async () => [] } };
  const tarea = crearTareaBorrar({
    purgarAvisos: async () => 0,
    clientes: async () => [CLIENTE],
    enCliente: () => ((fn: (t: unknown) => Promise<unknown>) => fn(tx)) as unknown as EnTransaccion,
    reloj: { ahora: () => new Date(0), esperar: async () => {} },
    registro: crearRegistro({ nivel: "info", escribir: () => true }),
    entorno: {},
  });
  await tarea(new AbortController().signal);
}

describe("pasar a totales", () => {
  beforeEach(() => vi.mocked(pasarATotales).mockClear());

  test("con la retención dañada usa el máximo del catálogo", async () => {
    await correr(async () => ({ valor: "texto-danado", version: 1 }));
    expect(vi.mocked(pasarATotales).mock.calls[0]?.[1]).toMatchObject({ dias: 365 });
  });

  test("con la base caída no se pasa nada", async () => {
    await correr(async () => Promise.reject(new Error("sin base")));
    expect(pasarATotales).not.toHaveBeenCalled();
  });
});
