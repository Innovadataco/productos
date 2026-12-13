// R4 · «Dónde mirar»: hasta 3 puntos que cambian de rango, en palabras simples y con la importancia en texto. Una frase por
// clave y por tipo de cambio; sin ids; sin las reglas tocadas o en el nivel (van en «Su plan dice»). Barrido de lenguaje
// sobre todas las combinaciones, con control positivo. Datos inventados.
import { describe, expect, it } from "vitest";
import { itemsDondeMirar, MAX_ITEMS_MIRAR } from "@/app/operar/practico/donde-mirar";
import { CLAVES_PUNTO, type Importancia, type PuntoCambio, type Sujeto, type TipoCambio } from "@/analisis/puntos/tipos";
import { TRAMOS, importanciaDe } from "@/analisis/puntos/rangos";
import { prohibidasEn } from "../informe/lenguaje";

const NOMBRES = new Map([["id-interno-b", "FICTICIA-B"]]);
const sujetoDe = (clave: string): Sujeto =>
  clave.startsWith("REGLA_") ? { tipo: "ORDEN", reglaId: "regla-interna", instrumentoId: "id-interno-b" } : clave === "PUNTO_CONCENTRACION" || clave === "PROBABILIDAD_BAJO_APORTADO" ? { tipo: "PORTAFOLIO" } : { tipo: "ESPECIE", instrumentoId: "id-interno-b" };

function cambio(clave: (typeof CLAVES_PUNTO)[number], tipo: TipoCambio, importancia: Importancia = "MEDIA", rangoA = 0, rangoD = 0): PuntoCambio {
  const t = TRAMOS[clave];
  const l = (i: number) => ({ rango: t[Math.min(i, t.length - 1)]!.rango, importancia: importanciaDe(clave, t[Math.min(i, t.length - 1)]!.rango), medido: t[Math.min(i, t.length - 1)]!.limite });
  return { clave, sujeto: sujetoDe(clave), cambio: tipo, antes: tipo === "APARECE" ? null : l(rangoA), despues: tipo === "DESAPARECE" ? null : l(rangoD), importancia, pesoEspecie: 0.3 };
}
const NO_REGLAS = CLAVES_PUNTO.filter((c) => c !== "REGLA_TOCADA" && c !== "REGLA_EN_EL_NIVEL");

describe("itemsDondeMirar", () => {
  it("dice cada punto en palabras simples con la importancia en texto y el nivel para el borde", () => {
    const r = itemsDondeMirar([cambio("PESO_ESPECIE", "SUBE", "ALTA", 0, 1)], NOMBRES);
    expect(r.items).toEqual([{ nivel: "alta", importancia: "Importancia alta", frase: "«FICTICIA-B» pasaría de 25,00 % a 40,00 % de sus acciones" }]);
    expect(r.mas).toBeNull();
    expect(r.vacio).toBeNull();
  });

  it("muestra a lo más 3 y dice cuántos más hay en Ver detalle", () => {
    const cambios = [0, 1, 2, 3, 4].map(() => cambio("PESO_ESPECIE", "APARECE", "MEDIA"));
    const r = itemsDondeMirar(cambios, NOMBRES);
    expect(MAX_ITEMS_MIRAR).toBe(3);
    expect(r.items).toHaveLength(3);
    expect(r.mas).toBe("y 2 más en Ver detalle");
    expect(itemsDondeMirar(cambios.slice(0, 4), NOMBRES).mas).toBe("y 1 más en Ver detalle");
    expect(itemsDondeMirar(cambios.slice(0, 3), NOMBRES).mas).toBeNull();
  });

  it("deja el orden recibido (ya viene del más al menos importante)", () => {
    const r = itemsDondeMirar([cambio("PUNTO_CONCENTRACION", "APARECE", "ALTA"), cambio("PESO_ESPECIE", "APARECE", "BAJA")], NOMBRES);
    expect(r.items.map((i) => i.nivel)).toEqual(["alta", "baja"]);
  });

  it("excluye REGLA_TOCADA y REGLA_EN_EL_NIVEL: ya van en «Su plan dice»", () => {
    const r = itemsDondeMirar([cambio("REGLA_TOCADA", "APARECE", "ALTA"), cambio("REGLA_EN_EL_NIVEL", "APARECE", "ALTA"), cambio("REGLA_DISTANCIA", "APARECE", "BAJA")], NOMBRES);
    expect(r.items).toHaveLength(1);
    expect(r.items[0]!.frase).toMatch(/regla/);
    // Lo excluido sí cuenta en lo que está en Ver detalle.
    expect(r.mas).toBe("y 2 más en Ver detalle");
  });

  it("sin cambios dice que ningún punto cambia; solo con reglas excluidas, lo dice con esa salvedad", () => {
    const sin = itemsDondeMirar([], NOMBRES);
    expect(sin).toEqual({ items: [], mas: null, vacio: "Con esta operación ninguna medida cambia de nivel" });
    const soloReglas = itemsDondeMirar([cambio("REGLA_TOCADA", "APARECE", "ALTA")], NOMBRES);
    expect(soloReglas.items).toEqual([]);
    expect(soloReglas.vacio).toBe("Fuera de las reglas de su plan, ninguna medida cambia de nivel con esta operación");
  });

  it("nunca lleva ids internos y una especie desconocida se dice «otra especie»", () => {
    const todos = itemsDondeMirar(NO_REGLAS.map((c) => cambio(c, "APARECE")), NOMBRES);
    expect(JSON.stringify(todos)).not.toMatch(/id-interno|regla-interna/);
    const r = itemsDondeMirar([cambio("PESO_ESPECIE", "APARECE")], new Map());
    expect(r.items[0]!.frase).toContain("«otra especie»");
  });

  it("sin comillas del propio nombre que rompan la etiqueta", () => {
    const r = itemsDondeMirar([cambio("PESO_ESPECIE", "APARECE")], new Map([["id-interno-b", "A«B»"]]));
    expect(r.items[0]!.frase).toContain("«AB»");
  });

  it("candado de lenguaje: ninguna combinación de clave, rango y cambio trae consejo (con control positivo)", () => {
    const frases: string[] = [];
    for (const clave of CLAVES_PUNTO) {
      for (const a of TRAMOS[clave].keys()) {
        for (const d of TRAMOS[clave].keys()) {
          for (const tipo of ["APARECE", "DESAPARECE", "SUBE", "BAJA"] as const) {
            const r = itemsDondeMirar([cambio(clave, tipo, "MEDIA", a, d)], NOMBRES);
            frases.push(...r.items.flatMap((i) => [i.frase, i.importancia]), r.mas ?? "", r.vacio ?? "");
          }
        }
      }
    }
    expect(frases.filter((f) => f !== "").length).toBeGreaterThan(40);
    expect(frases.flatMap(prohibidasEn)).toEqual([]);
    expect(prohibidasEn("Le conviene vigilar este punto")).not.toEqual([]);
    // Ni palabras de juicio: peor, mejor, riesgoso, atención.
    expect(frases.join(" ")).not.toMatch(/\b(peor|mejor|riesgos[oa]|atenci[oó]n|cuidado)\b/i);
  });

  it("no hay dos frases iguales entre tipos de cambio distintos de la misma clave (la tabla distingue)", () => {
    const f = (t: TipoCambio, a: number, d: number) => itemsDondeMirar([cambio("PROBABILIDAD_BAJO_APORTADO", t, "MEDIA", a, d)], NOMBRES).items[0]?.frase;
    expect(new Set([f("APARECE", 0, 1), f("DESAPARECE", 0, 1), f("SUBE", 0, 1), f("BAJA", 1, 0)]).size).toBe(4);
  });
});

describe("un rango que no es de la clave", () => {
  it("lanza un RangeError claro (como `importanciaDe`), no un fallo oscuro", () => {
    const malo: PuntoCambio = { clave: "PESO_ESPECIE", sujeto: { tipo: "ESPECIE", instrumentoId: "id-interno-b" }, cambio: "APARECE", antes: null, despues: { rango: "GRANDE", importancia: "ALTA", medido: 0.5 }, importancia: "ALTA", pesoEspecie: 0.5 };
    expect(() => itemsDondeMirar([malo], NOMBRES)).toThrow(RangeError);
    expect(() => itemsDondeMirar([malo], NOMBRES)).toThrow("El rango GRANDE no es de PESO_ESPECIE.");
  });
});
