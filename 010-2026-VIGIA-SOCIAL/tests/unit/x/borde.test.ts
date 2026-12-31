/** Lo que llega de X y no se cree: ids, tamaños, cursores y respuestas sin forma. Todo inventado. */
import { describe, expect, test } from "vitest";
import { ErrorXConfiguracion, ErrorXRespuestaInvalida } from "@/x/errores";
import { esCursor, esId, leerPagina } from "@/x/esquema";
import { menciones } from "@/x/leer";
import { hoja, montarLector, publicacion, recoger } from "./apoyo/leer-montaje";

const opciones = { conCifras: false, conAutor: false, ahora: new Date("2030-01-02T00:00:00Z") };
const leer = (data: unknown[], meta: Record<string, unknown> = {}) => {
  const pagina = leerPagina({ data, meta }, opciones);
  if (!pagina.valida) throw new Error("se esperaba una página válida");
  return pagina;
};
const MAXIMO = "9223372036854775807";

describe("masNueva sale de los datos", () => {
  test("es el mayor id, comparado como número, y no lo que diga meta", () => {
    const pagina = leer([publicacion("999"), publicacion("1000"), publicacion("5")], { newest_id: "5000" });
    expect(pagina.masNueva).toBe("1000");
  });

  test("cuenta las descartadas que traen id", () => {
    expect(leer([{ id: "90" }, publicacion("5")]).masNueva).toBe("90");
  });

  test("sin ningún id válido es nula", () => {
    expect(leer([{ id: "abc" }, {}, "texto"], { newest_id: "9" }).masNueva).toBeNull();
    expect(leer([], { newest_id: "9" }).masNueva).toBeNull();
  });
});

describe("ids", () => {
  test("hasta 2^63-1", () => {
    expect([esId(MAXIMO), esId("9223372036854775808"), esId("9".repeat(19))]).toEqual([true, false, false]);
  });

  test("uno mayor no puede quedar como el más nuevo", () => {
    expect(leer([publicacion("9".repeat(19)), publicacion("5")]).masNueva).toBe("5");
  });
});

describe("republicación", () => {
  test.each(["retweeted", "reposted"])("«%s» se reconoce", (type) => {
    const cruda = { ...publicacion("1"), referenced_tweets: [{ type, id: "9" }] };
    expect(leer([cruda]).publicaciones[0]?.tipo).toBe("republicacion");
  });
});

describe("tamaños", () => {
  test("un texto de 125.000 pasa y uno más largo se descarta, con su id contado", () => {
    const de = (largo: number) => ({ ...publicacion("7"), text: "a".repeat(largo) });
    expect(leer([de(125_000)]).publicaciones).toHaveLength(1);
    expect(leer([de(125_001)])).toMatchObject({ publicaciones: [], descartadas: 1, masNueva: "7" });
  });

  test("el texto largo también se mide", () => {
    const cruda = { ...publicacion("7"), note_tweet: { text: "a".repeat(125_001) } };
    expect(leer([cruda]).descartadas).toBe(1);
  });

  test("más elementos que los pedidos: inválida, y lo recibido se cobra", async () => {
    const x = montarLector([hoja(["1", "2", "3", "4", "5", "6"])]);
    await expect(recoger(menciones(x.lector, "7", { porPagina: 5 }))).rejects.toThrow(ErrorXRespuestaInvalida);
    expect(x.resumen()).toEqual([30_000]);
  });
});

describe("cursor", () => {
  test.each(["a b", "a\n", "ñ", "a\u0000", "a\u007f", "\u200b"])("%j no vale", async (cursor) => {
    expect(esCursor(cursor)).toBe(false);
    const x = montarLector([]);
    await expect(menciones(x.lector, "7", { cursor }).next()).rejects.toThrow(ErrorXConfiguracion);
    expect(leerPagina({ data: [], meta: { next_token: cursor } }, opciones)).toEqual({ valida: false });
  });

  test("los visibles de ASCII valen", () => {
    expect(esCursor("!abc-_=~123")).toBe(true);
  });
});

describe("un 2xx sin la forma esperada no se da por gratis", () => {
  test.each<[string, unknown]>([
    ["{}", {}],
    ["null", null],
    ["meta vacía", { meta: {} }],
    ["una lista", []],
  ])("%s queda dudoso", async (_caso, cuerpo) => {
    const x = montarLector([{ texto: JSON.stringify(cuerpo) }]);
    await expect(recoger(menciones(x.lector, "7", { porPagina: 10 }))).rejects.toThrow(ErrorXRespuestaInvalida);
    expect(x.resumen()).toEqual(["dudosa:50000"]);
  });

  test.each<[string, unknown]>([
    ["vacía legítima", { meta: { result_count: 0 } }],
    ["vacía que sigue", { meta: { result_count: 0, next_token: "a" } }],
  ])("la %s cuesta 0", async (_caso, cuerpo) => {
    const x = montarLector([{ cuerpo }]);
    await menciones(x.lector, "7").next();
    expect(x.resumen()).toEqual([0]);
  });
});
