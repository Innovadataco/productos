/**
 * Candado: las variantes de las palabras distintivas de las etiquetas (ETIQUETA.SIN_HECHO) salen de `conVariantes` del vocabulario,
 * no de una copia. Cada palabra distintiva y cada una de sus variantes está en `VARIANTES_DE_ETIQUETA`, con la clave de su etiqueta
 * (la palabra exacta de otra clave manda sobre una variante).
 */
import { describe, expect, it } from "vitest";
import { PALABRAS_DE_ETIQUETA, VARIANTES_DE_ETIQUETA } from "@/ia/validador/etiquetas-simulacion";
import { conVariantes } from "@/ia/validador/vocabulario";

describe("VARIANTES_DE_ETIQUETA coincide con conVariantes del vocabulario", () => {
  it("hay palabras distintivas que revisar", () => {
    expect(PALABRAS_DE_ETIQUETA.size).toBeGreaterThan(0);
  });

  it.each([...PALABRAS_DE_ETIQUETA])("%s: cada variante de conVariantes está con la clave de su palabra", (palabra, clave) => {
    for (const variante of conVariantes(palabra)) {
      expect(VARIANTES_DE_ETIQUETA.get(variante)).toBe(PALABRAS_DE_ETIQUETA.get(variante) ?? clave);
    }
  });

  it("no hay entradas de más: toda clave del mapa es una palabra distintiva o una variante de una", () => {
    const esperadas = new Set([...PALABRAS_DE_ETIQUETA.keys()].flatMap((p) => [p, ...conVariantes(p)]));
    expect([...VARIANTES_DE_ETIQUETA.keys()].filter((k) => !esperadas.has(k))).toEqual([]);
  });

  it("control positivo: una palabra suelta que no es distintiva no está en el mapa", () => {
    expect(VARIANTES_DE_ETIQUETA.has("plan")).toBe(false);
  });
});
