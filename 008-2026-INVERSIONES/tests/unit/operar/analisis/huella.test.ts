// La huella de los cambios (frente C, C5): el hash de los puntos que cambian con la operación. La pantalla lo recibe con la
// simulación y lo devuelve al pedir «Explicar con IA»; el servidor recalcula la simulación y compara: si no coincide,
// «vuelva a simular». No es un secreto (no firma nada): detecta que lo mostrado ya no es lo que el servidor calcula.
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { puntosExplicables } from "@/ia/hechos/simulacion";
import { huellaCambios } from "@/operar/analisis/huella";
import { aVistaAnalisis } from "@/operar/analisis/vista";
import { DESAPARECE, ID_ESPECIE, NOMBRES, cambio } from "../explicar/apoyo.ficticio";

describe("huellaCambios", () => {
  it("es un sha256 en hexadecimal, el mismo para los mismos cambios (aunque el objeto sea otro)", () => {
    const h = huellaCambios([cambio()]);
    expect(h).toMatch(/^[0-9a-f]{64}$/);
    expect(huellaCambios([cambio()])).toBe(h);
    expect(huellaCambios(JSON.parse(JSON.stringify([cambio()])))).toBe(h);
  });

  it("no depende del orden de las claves de cada objeto", () => {
    const c = cambio();
    const al_reves = Object.fromEntries(Object.entries(c).reverse()) as unknown as typeof c;
    expect(huellaCambios([al_reves])).toBe(huellaCambios([c]));
  });

  it.each([
    ["el rango del después", cambio({ despues: { rango: "ELEVADO", importancia: "MEDIA", medido: 0.45 } })],
    ["la cifra medida", cambio({ despues: { rango: "MUY_ELEVADO", importancia: "ALTA", medido: 0.4501 } })],
    ["el tipo de cambio", cambio({ cambio: "APARECE", antes: null })],
    ["la especie", cambio({ sujeto: { tipo: "ESPECIE", instrumentoId: "otra-especie-ficticia" } })],
    ["el peso de la especie", cambio({ pesoEspecie: 0.46 })],
  ])("cambia si cambia %s", (_n, otro) => {
    expect(huellaCambios([otro])).not.toBe(huellaCambios([cambio()]));
  });

  it("cambia con un cambio de más y con otro orden de los cambios; sin cambios también tiene huella", () => {
    expect(huellaCambios([cambio(), DESAPARECE])).not.toBe(huellaCambios([cambio()]));
    expect(huellaCambios([cambio(), DESAPARECE])).not.toBe(huellaCambios([DESAPARECE, cambio()]));
    expect(huellaCambios([])).toMatch(/^[0-9a-f]{64}$/);
    expect(huellaCambios([])).not.toBe(huellaCambios([cambio()]));
  });

  it("un valor que no es un cambio (undefined, función, ciclo) no se hashea en silencio: lanza", () => {
    expect(() => huellaCambios(undefined as never)).toThrow();
  });
});

describe("la vista usa el predicado único `puntosExplicables` (el del armador)", () => {
  it("solo APARECE, SUBE y BAJA cuentan: DESAPARECE no pasa por la IA", () => {
    expect(puntosExplicables([cambio(), cambio({ cambio: "BAJA" }), cambio({ cambio: "APARECE", antes: null }), DESAPARECE])).toBe(true);
    expect(puntosExplicables([DESAPARECE])).toBe(false);
    expect(puntosExplicables([])).toBe(false);
  });

  it("`huella.ts` ya no trae su propio contador de puntos del después", () => {
    expect(readFileSync(path.join(__dirname, "..", "..", "..", "..", "src", "operar", "analisis", "huella.ts"), "utf8")).not.toContain("puntosDelDespues");
    expect(readFileSync(path.join(__dirname, "..", "..", "..", "..", "src", "operar", "analisis", "vista.ts"), "utf8")).toContain("puntosExplicables");
  });
});

describe("la vista del análisis lleva la huella y si hay algo que explicar", () => {
  const comparacion = {
    concentracion: { antes: null, despues: null }, volatilidad: { antes: null, despues: null }, pesoOperada: { antes: 0.2, despues: 0.3 },
    contribucionOperada: { antes: null, despues: null }, puntos: { aparecen: [], desaparecen: [] },
  };
  const datos = (cambios: ReturnType<typeof cambio>[]) => ({ comparacion, escenarios: null, nombres: NOMBRES, operadaId: ID_ESPECIE, lado: "COMPRAR" as const, plan: null, caja: "AV" as const, cambios });

  it("con puntos del después: la huella de los cambios y puedeExplicar", () => {
    const v = aVistaAnalisis(datos([cambio(), DESAPARECE]));
    expect(v.huellaCambios).toBe(huellaCambios([cambio(), DESAPARECE]));
    expect(v.puedeExplicar).toBe(true);
  });

  it("solo con puntos que desaparecen, o sin cambios: no hay nada que explicar", () => {
    expect(aVistaAnalisis(datos([DESAPARECE])).puedeExplicar).toBe(false);
    expect(aVistaAnalisis(datos([])).puedeExplicar).toBe(false);
    expect(aVistaAnalisis(datos([])).huellaCambios).toBe(huellaCambios([]));
  });
});
