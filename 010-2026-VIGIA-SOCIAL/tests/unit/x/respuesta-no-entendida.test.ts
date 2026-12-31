/** M3 · un 200 que no se entiende se da por gastado con lo reservado, nunca en cero. */
import { describe, expect, test } from "vitest";
import { menciones, quienEntro } from "@/x/leer";
import { montarLector, usuario } from "./apoyo/leer-montaje";

const leer = async (cuerpo: unknown) => {
  const m = montarLector([{ cuerpo }]);
  await menciones(m.lector, "7", { porPagina: 5 }).next().catch(() => {});
  return m.resumen();
};

describe("M3 · cuerpos inesperados", () => {
  test.each([
    ["objeto vacío", {}],
    ["solo errores", { errors: [{ title: "x" }] }],
    ["data de texto", { data: "x" }],
    ["data nula", { data: null }],
    ["una lista suelta", [1, 2]],
    ["un texto", "x"],
    ["otra cuenta de resultados", { meta: { result_count: 3 } }],
  ])("%s queda dudoso con el peor caso", async (_nombre, cuerpo) => {
    expect(await leer(cuerpo)).toEqual(["dudosa:25000"]);
  });

  test.each([
    ["página vacía", { meta: { result_count: 0 } }, 0],
    ["data vacía", { data: [], meta: { result_count: 0 } }, 0],
  ])("%s cuesta %s", async (_nombre, cuerpo, costo) => {
    expect(await leer(cuerpo)).toEqual([costo]);
  });

  test("un usuario en data como objeto se cobra como usuario", async () => {
    const m = montarLector([{ cuerpo: { data: usuario } }]);
    await quienEntro(m.lector);
    expect(m.resumen()).toEqual([10_000]);
  });
});
