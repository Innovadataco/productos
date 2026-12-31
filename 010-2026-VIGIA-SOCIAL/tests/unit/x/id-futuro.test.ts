/** Un id con fecha implícita futura no puede ser el más nuevo: la marca no retrocede. Todo inventado. */
import { describe, expect, test } from "vitest";
import { leerPagina } from "@/x/esquema";
import { publicacion } from "./apoyo/leer-montaje";

const AHORA = new Date("2030-01-02T00:00:00.000Z");
const MARGEN_MS = 5 * 60_000;
/** Escrita aparte de la del código, para contrastarla. */
const EPOCA = BigInt("1288834974657");
const idDe = (ms: number) => String((BigInt(ms) - EPOCA) * BigInt(4_194_304));
const DENTRO = idDe(AHORA.getTime() + MARGEN_MS);
const FUERA = idDe(AHORA.getTime() + MARGEN_MS + 1);

function leer(data: unknown[]) {
  const pagina = leerPagina({ data, meta: {} }, { conCifras: false, conAutor: false, ahora: AHORA });
  if (!pagina.valida) throw new Error("se esperaba una página válida");
  return pagina;
}

describe("ids con fecha futura", () => {
  test("justo en el margen cuenta y un milisegundo después no", () => {
    expect(leer([publicacion(DENTRO)])).toMatchObject({ masNueva: DENTRO, idsFuturos: 0 });
    expect(leer([publicacion(FUERA)])).toMatchObject({ masNueva: null, idsFuturos: 1 });
  });

  test("gana el mayor de los creíbles, aunque su entrada se descarte", () => {
    expect(leer([{ id: FUERA }, { id: "90" }, publicacion("5")])).toMatchObject({ masNueva: "90", idsFuturos: 1 });
  });

  test("una publicación válida se entrega, pero su id no es el más nuevo", () => {
    const pagina = leer([publicacion(FUERA), publicacion("5")]);
    expect([pagina.publicaciones.length, pagina.masNueva]).toEqual([2, "5"]);
  });
});
