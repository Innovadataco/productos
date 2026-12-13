// PUNTA-REV · candados de código: lo que no debe volver a escribirse (copias de la lectura del precio, el patrón repetido de la punta leída, el
// comentario viejo de la ruta, el cast a ciegas de la vista y el armado enredado del pedido). Leen el texto de las fuentes.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, expectTypeOf, it } from "vitest";
import type { ResultadoCalculo } from "@/operar/decision/calcular";
import type { Punta, PuntaCalculada } from "@/operar/decision/punta";

const fuente = (ruta: string): string => readFileSync(resolve(process.cwd(), ruta), "utf8");

describe("security B2 · una sola lectura del precio", () => {
  it("ni entrada.ts ni punta.ts repiten la regla (decimales y tope) y las dos usan precio-es", () => {
    for (const ruta of ["src/operar/pantalla/entrada.ts", "src/operar/pantalla/punta.ts"]) {
      const f = fuente(ruta);
      expect(f, ruta).not.toMatch(/decimalPlaces\(\)/);
      expect(f, ruta).toMatch(/from "\.\/precio-es"/);
    }
    expect(fuente("src/operar/pantalla/precio-es.ts")).toMatch(/decimalPlaces\(\)/);
  });
});

describe("code B3 · puntaLeida", () => {
  it("el patrón `punta?.estado === \"OK\"` vive solo en punta.ts", () => {
    for (const ruta of ["src/operar/pantalla/simular-servidor.ts", "src/app/operar/practico/entrada.ts"]) {
      const f = fuente(ruta);
      expect(f, ruta).not.toMatch(/punta\?\.estado === "OK"/);
      expect(f, ruta).toMatch(/puntaLeida\(pedido\)/);
    }
  });
});

describe("security B5 · el comentario de la ruta", () => {
  it("ya no dice «Cinco campos» y dice, en una línea, que son siete, ocho, diez u once (D-038 R5: 8 y 11 con el puntero de Yahoo)", () => {
    const f = fuente("src/app/api/operar/simular/route.ts");
    expect(f).not.toMatch(/Cinco campos/);
    expect(f).toMatch(/Siete campos[^\n]*ocho[^\n]*diez[^\n]*once/);
  });
  // D-038 R3: el contrato suma `instanteYahoo` (8 y 11 claves). El comentario de entrada.ts, que es donde vive el contrato, lo dice en UNA línea
  // (como el de la ruta, para que el candado no se pueda cumplir con dos frases sueltas) y no deja de decir «Siete campos» ni «diez».
  it("D-038 · el comentario del contrato dice, en una línea, siete, ocho, diez y once", () => {
    const f = fuente("src/operar/pantalla/entrada.ts");
    expect(f).toMatch(/Siete campos[^\n]*ocho[^\n]*diez[^\n]*once/);
    expect(f).not.toMatch(/EXACTAMENTE siete claves/);
  });
});

describe("M3 · `punta` tipada en ResultadoCalculo, con una sola definición", () => {
  it("la vista no la redefine ni la convierte a ciegas", () => {
    const f = fuente("src/app/operar/decision/vista.ts");
    expect(f).not.toMatch(/PuntaLlega/);
    expect(f).not.toMatch(/r\.punta as unknown/);
  });
  it("ResultadoCalculo.punta es PuntaCalculada | undefined, y esa sale de Punta y del costo (no es una copia a mano)", () => {
    expectTypeOf<ResultadoCalculo["punta"]>().toEqualTypeOf<PuntaCalculada | undefined>();
    expectTypeOf<PuntaCalculada["compra"]>().toEqualTypeOf<string>();
    expectTypeOf<PuntaCalculada["costoTotal"]>().toEqualTypeOf<string>();
    expectTypeOf<PuntaCalculada["hora"]>().toEqualTypeOf<Punta["hora"]>();
    expect(fuente("src/operar/decision/punta.ts")).toMatch(/PuntaCalculada/);
  });
});

describe("code B2 · enviar del simulador", () => {
  it("no arma la punta con fromEntries ni una lista de claves aparte", () => {
    const f = fuente("src/app/operar/Simulador.tsx");
    expect(f).not.toMatch(/Object\.fromEntries/);
    expect(f).not.toMatch(/CAMPOS_PUNTA/);
  });
});
