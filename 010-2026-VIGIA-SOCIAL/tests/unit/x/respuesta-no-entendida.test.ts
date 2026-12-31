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
    ["data como objeto en una página", { data: { id: "1" } }],
    ["data vacía que dice traer 5", { data: [], meta: { result_count: 5 } }],
    ["una publicación que dice ser dos", { data: [{ id: "1" }], meta: { result_count: 2 } }],
    ["usuarios que no son lista", { data: [], includes: { users: { id: "9" } } }],
    ["publicaciones incluidas que no son lista", { data: [], includes: { tweets: "x" } }],
    ["posts incluidos que no son lista", { data: [], includes: { posts: {} } }],
    ["includes que no es un objeto", { data: [], includes: "x" }],
    ["data vacía sin meta", { data: [] }],
  ])("%s queda dudoso con el peor caso", async (_nombre, cuerpo) => {
    expect(await leer(cuerpo)).toEqual(["dudosa:25000"]);
  });

  test.each([
    ["página vacía", { meta: { result_count: 0 } }, 0],
    ["data vacía", { data: [], meta: { result_count: 0 } }, 0],
    ["data sin cuenta de resultados", { data: [{ id: "1" }], meta: {} }, 5_000],
    ["con incluidos en listas", { data: [{ id: "1" }], includes: { users: [{ id: "9" }] }, meta: { result_count: 1 } }, 15_000],
  ])("%s cuesta %s", async (_nombre, cuerpo, costo) => {
    expect(await leer(cuerpo)).toEqual([costo]);
  });

  test.each([
    ["una lista", { data: [usuario] }],
    ["vacío y sin data", { meta: { result_count: 0 } }],
    ["data vacía", { data: {} }],
    ["otra cosa dentro de data", { data: { items: [usuario] } }],
    ["username que no es texto", { data: { ...usuario, username: 5 } }],
  ])("en una lectura de un usuario, %s queda dudoso", async (_nombre, cuerpo) => {
    const m = montarLector([{ cuerpo }]);
    await quienEntro(m.lector).catch(() => {});
    expect(m.resumen()).toEqual(["dudosa:10000"]);
  });

  test("un usuario en data como objeto se cobra como usuario", async () => {
    const m = montarLector([{ cuerpo: { data: usuario } }]);
    await quienEntro(m.lector);
    expect(m.resumen()).toEqual([10_000]);
  });
});

/** Lo que el lector rechaza no se confirma nunca por debajo de lo reservado. */
describe("M3 · equivalencia con el lector de verdad", () => {
  const cuerpos: unknown[] = [
    null,
    "x",
    5,
    [],
    {},
    { data: [] },
    { data: {} },
    { data: { items: [1] } },
    { data: "x", meta: {} },
    { data: [], meta: "x" },
    { data: [], meta: { next_token: "" } },
    { data: [], meta: { next_token: 5 } },
    { data: [{ id: "1" }], meta: { result_count: 1, next_token: "t".repeat(2_049) } },
    { meta: {} },
    { meta: { result_count: 0 } },
    { data: [], meta: { result_count: 0 } },
    { errors: [{ title: "x" }] },
    { data: { username: "x" } },
    { data: { id: "200", name: "x" } },
    { data: usuario },
  ];
  const lecturas = {
    menciones: (m: ReturnType<typeof montarLector>) => menciones(m.lector, "7", { porPagina: 5 }).next(),
    quienEntro: (m: ReturnType<typeof montarLector>) => quienEntro(m.lector),
  };
  const casos = Object.entries(lecturas).flatMap(([nombre, leer]) =>
    cuerpos.map((cuerpo) => [nombre, JSON.stringify(cuerpo).slice(0, 60), cuerpo, leer] as const),
  );

  test.each(casos)("%s con %s", async (_nombre, _texto, cuerpo, leer) => {
    const m = montarLector([{ cuerpo }]);
    const rechazado = await leer(m).then(
      () => false,
      () => true,
    );
    const [apunte] = m.apuntes;
    const contado = apunte!.estado === "confirmada" ? apunte!.costo! : apunte!.peorCaso;
    if (rechazado) expect(contado).toBeGreaterThanOrEqual(apunte!.peorCaso);
  });
});
