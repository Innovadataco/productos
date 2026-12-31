/** Una pasada de borrado: lotes hasta que no quede nada o hasta su máximo. */
import { describe, expect, test } from "vitest";
import type { Almacen, Borradas } from "@/lectura/almacen";
import { borrarVencido } from "@/lectura/borrar";
import { AJUSTES } from "./apoyo/ajustes";

const lote = (menciones: number, terceros = 0, huellas = 0): Borradas => ({ menciones, terceros, huellas });

function doble(lotes: readonly Borradas[]) {
  const pedidos: number[] = [];
  const almacen: Pick<Almacen, "borrarVencido"> = {
    async borrarVencido(maximo) {
      pedidos.push(maximo);
      return lotes[pedidos.length - 1] ?? lote(0);
    },
  };
  return { almacen, pedidos };
}

const ajustes = { ...AJUSTES, borradoPorLote: 10, borradoLotesPorPasada: 3 };

describe("borrar lo vencido", () => {
  test("un lote incompleto termina la pasada", async () => {
    const d = doble([lote(4, 2, 9)]);
    expect(await borrarVencido(d.almacen, ajustes)).toEqual({ menciones: 4, terceros: 2, huellas: 9, quedan: false });
    expect(d.pedidos).toEqual([10]);
  });

  test.each<[string, Borradas]>([
    ["menciones", lote(10)],
    ["terceros", lote(0, 10)],
    ["huellas", lote(0, 0, 10)],
  ])("un lote lleno de %s pide otro y suma", async (_clase, lleno) => {
    const d = doble([lleno, lote(1, 1, 1)]);
    const r = await borrarVencido(d.almacen, ajustes);
    expect([r.menciones + r.terceros + r.huellas, r.quedan, d.pedidos.length]).toEqual([13, false, 2]);
  });

  test("para en el máximo de lotes y dice que puede quedar", async () => {
    const d = doble(Array.from({ length: 9 }, () => lote(10)));
    expect(await borrarVencido(d.almacen, ajustes)).toEqual({ menciones: 30, terceros: 0, huellas: 0, quedan: true });
    expect(d.pedidos).toHaveLength(3);
  });

  test.each<[number, number]>([
    [0, 3],
    [10, 0],
    [1.5, 3],
    [10, -1],
  ])("con lote %s y %s lotes no borra: lanza", async (borradoPorLote, borradoLotesPorPasada) => {
    const d = doble([]);
    const malos = { ...ajustes, borradoPorLote, borradoLotesPorPasada };
    await expect(borrarVencido(d.almacen, malos)).rejects.toThrow(RangeError);
    expect(d.pedidos).toEqual([]);
  });
});

test("con la señal cortada no empieza otro lote, y dice que puede quedar", async () => {
  const corte = new AbortController();
  let lotes = 0;
  const almacen = {
    borrarVencido: async (maximo: number) => {
      lotes += 1;
      corte.abort();
      return { menciones: maximo, terceros: 0, huellas: 0 };
    },
  };
  const r = await borrarVencido(almacen, { borradoPorLote: 10, borradoLotesPorPasada: 5 }, corte.signal);
  expect([lotes, r.quedan]).toEqual([1, true]);
});
