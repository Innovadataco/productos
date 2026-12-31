/** Un corte a mitad de camino no pierde ni repite publicaciones: conector real contra el X simulado. */
import { describe, expect, test } from "vitest";
import { ErrorXNoDisponible } from "@/x/errores";
import { hoja, montarLector } from "../x/apoyo/leer-montaje";
import { AHORA as AHORA_X } from "../x/apoyo/x-simulado";
import { AJUSTES, fuenteCon } from "./apoyo/ajustes";
import { crearAlmacen } from "./apoyo/almacen";

// 400 publicaciones en 4 páginas, de la más nueva (1400) a la más vieja (1001).
const IDS = Array.from({ length: 400 }, (_, i) => String(1_400 - i));
const trozo = (n: number) => IDS.slice((n - 1) * 100, n * 100);
const conNueva = (n: number, token?: string) =>
  hoja(trozo(n), token, {
    meta: { newest_id: trozo(n)[0], result_count: 100, ...(token === undefined ? {} : { next_token: token }) },
  });
const CORTE = { corte: "ECONNRESET" };

describe("corte en la página 2 de 4", () => {
  test("reanuda con los mismos parámetros y no pierde ni repite ninguna", async () => {
    const almacen = crearAlmacen(fuenteCon("menciones", { marca: "900", marcaEn: AHORA_X }));
    const ajustes = { ...AJUSTES, porPagina: 100 };

    const primero = montarLector([conNueva(1, "p2"), CORTE, CORTE, CORTE]);
    await expect(almacen.leerMenciones(primero.lector, AHORA_X, ajustes)).rejects.toThrow(ErrorXNoDisponible);
    expect(almacen.estado()).toMatchObject({ marca: "900", recorrido: { cursor: "p2", candidata: "1400" } });
    expect(almacen.guardadas()).toEqual(trozo(1));

    const segundo = montarLector([conNueva(2, "p3"), conNueva(3, "p4"), conNueva(4)]);
    await almacen.leerMenciones(segundo.lector, new Date(AHORA_X.getTime() + 300_000), ajustes);

    expect(almacen.guardadas()).toEqual(IDS);
    expect(almacen.estado()).toMatchObject({ marca: "1400", marcaEn: AHORA_X, recorrido: null, posibleHueco: false });
    const pedidas = segundo.peticiones.map((p) => Object.fromEntries(p.url.searchParams));
    expect(pedidas.map((q) => [q.pagination_token, q.since_id, q.max_results])).toEqual([
      ["p2", "900", "100"],
      ["p3", "900", "100"],
      ["p4", "900", "100"],
    ]);
  });

  test("la primera lectura reanudada repite su start_time", async () => {
    // El simulador entrega páginas de 100.
    const ajustes = { ...AJUSTES, porPaginaHistoria: 100 };
    const almacen = crearAlmacen(fuenteCon("menciones"));
    const primero = montarLector([conNueva(1, "p2"), CORTE, CORTE, CORTE]);
    await expect(almacen.leerMenciones(primero.lector, AHORA_X, ajustes)).rejects.toThrow(ErrorXNoDisponible);
    const segundo = montarLector([conNueva(2)]);
    await almacen.leerMenciones(segundo.lector, new Date(AHORA_X.getTime() + 300_000), ajustes);
    expect(segundo.consulta().start_time).toBe(primero.consulta().start_time);
    expect(almacen.guardadas()).toEqual(IDS.slice(0, 200));
  });
});
