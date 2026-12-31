/** Lectura incremental: desde qué fecha se pide y cuál es la publicación más nueva que X vio. */
import { describe, expect, test } from "vitest";
import { ErrorXConfiguracion } from "@/x/errores";
import { conversacion, menciones, publicacionesPropias, type OpcionesLectura } from "@/x/leer";
import type { Lector } from "@/x/lectura";
import { hoja, montarLector, publicacion, recoger } from "./apoyo/leer-montaje";
import { AHORA } from "./apoyo/x-simulado";

const CRONOLOGIAS = {
  propias: (l: Lector, o?: OpcionesLectura) => publicacionesPropias(l, "7", o),
  menciones: (l: Lector, o?: OpcionesLectura) => menciones(l, "7", o),
};
const NOMBRES = Object.keys(CRONOLOGIAS) as (keyof typeof CRONOLOGIAS)[];
const cuenta = { cuentaPropia: { id: "7" } };
const desdeFecha = new Date("2029-12-30T08:15:42.987Z");

/** Ni reserva ni envío: falla el argumento. */
async function noSale(leer: (l: Lector) => AsyncGenerator<unknown, void>) {
  const x = montarLector([], cuenta);
  await expect(leer(x.lector).next()).rejects.toThrow(ErrorXConfiguracion);
  expect([x.apuntes, x.peticiones]).toEqual([[], []]);
}

describe.each(NOMBRES)("desdeFecha en %s", (nombre) => {
  const leer = CRONOLOGIAS[nombre];

  async function enviado(o: OpcionesLectura) {
    const x = montarLector([hoja(["1"])], cuenta);
    await recoger(leer(x.lector, o));
    return x.consulta();
  }

  test("va como start_time en ISO sin milisegundos", async () => {
    const consulta = await enviado(Object.freeze({ desdeFecha }));
    expect(consulta.start_time).toBe("2029-12-30T08:15:42Z");
    expect(consulta).not.toHaveProperty("since_id");
  });

  test("sin desdeFecha no se manda start_time", async () => {
    expect(await enviado({})).not.toHaveProperty("start_time");
    expect(await enviado({ desdeId: "5" })).not.toHaveProperty("start_time");
  });

  test.each([
    ["el mínimo de X", new Date("2010-11-06T00:00:00.000Z"), "2010-11-06T00:00:00Z"],
    ["ahora mismo", AHORA, "2030-01-02T00:00:00Z"],
  ])("admite %s", async (_caso, fecha, esperado) => {
    expect((await enviado({ desdeFecha: fecha })).start_time).toBe(esperado);
  });

  test.each<[string, unknown]>([
    ["una fecha inválida", new Date("no es fecha")],
    ["una fecha futura por 1 ms", new Date(AHORA.getTime() + 1)],
    ["una anterior al mínimo por 1 ms", new Date("2010-11-05T23:59:59.999Z")],
    ["un texto", "2029-12-30T08:15:42Z"],
    ["un número", 1_000],
    ["nulo", null],
  ])("con %s: ni reserva ni envío", async (_caso, fecha) => {
    await noSale((l) => leer(l, { desdeFecha: fecha as Date }));
  });

  test("junto con desdeId: ni reserva ni envío", async () => {
    await noSale((l) => leer(l, { desdeFecha, desdeId: "5" }));
  });

  test("se repite en cada página, también al reanudar con cursor", async () => {
    const x = montarLector([hoja(["2"], "b"), hoja(["1"])], cuenta);
    await recoger(leer(x.lector, { desdeFecha, cursor: "a" }));
    expect([x.consulta(0), x.consulta(1)].map((c) => [c.pagination_token, c.start_time])).toEqual([
      ["a", "2029-12-30T08:15:42Z"],
      ["b", "2029-12-30T08:15:42Z"],
    ]);
  });
});

describe("desdeFecha en la conversación", () => {
  test.each(["reciente", "completa"] as const)("«%s» no la admite", async (alcance) => {
    await noSale((l) => conversacion(l, "7", alcance, { desdeFecha }));
  });
});

describe("masNueva", () => {
  const conMeta = (ids: readonly string[], meta: Record<string, unknown>) => ({
    cuerpo: { data: ids.map(publicacion), meta: { result_count: ids.length, ...meta } },
  });

  async function masNuevas(...guion: Parameters<typeof montarLector>[0]) {
    const x = montarLector(guion);
    return (await recoger(menciones(x.lector, "7"))).map((p) => p.masNueva);
  }

  test("sale de meta.newest_id aunque esa publicación se haya descartado", async () => {
    const cuerpo = { data: [{ id: "9" }, publicacion("5")], meta: { result_count: 2, newest_id: "9" } };
    const x = montarLector([{ cuerpo }]);
    const [pagina] = await recoger(menciones(x.lector, "7"));
    expect(pagina?.publicaciones.map((p) => p.id)).toEqual(["5"]);
    expect([pagina?.masNueva, pagina?.descartadas]).toEqual(["9", 1]);
  });

  test("cada página entrega la suya", async () => {
    const paginas = await masNuevas(
      conMeta(["5"], { newest_id: "5", next_token: "a" }),
      conMeta(["3"], { newest_id: "3" }),
    );
    expect(paginas).toEqual(["5", "3"]);
  });

  test("sin newest_id es nula aunque haya publicaciones", async () => {
    expect(await masNuevas(conMeta(["5"], {}))).toEqual([null]);
    expect(await masNuevas(conMeta([], {}))).toEqual([null]);
  });

  test.each<unknown>(["", "abc", "7/likes", "1".repeat(20), 9, null, ["9"]])("newest_id %j es nula", async (valor) => {
    expect(await masNuevas(conMeta(["5"], { newest_id: valor }))).toEqual([null]);
  });
});
