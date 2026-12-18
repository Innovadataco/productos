// E3b (b) · B6a · T6 y T5 (parte de la forma) · las ligaduras de `formas-valor.ts` con el dominio, que el módulo hoja no puede importar en ejecución (cliente-imports.candado.test.ts: las hojas no traen imports de ejecución).
// - T6a · `MESES_DE_LOS_PLAZOS` (la lista de meses de los plazos de la 8 que escribe la hoja) es `PLAZOS_ESCENARIO` (tipos.ts): una prueba REAL que importa los dos y los compara, como dice el comentario de la hoja.
// - T6b · una hoja sin rama no pasa como booleano en silencio: el `switch` de `hojaCumple` es exhaustivo (en tsc) y, si en ejecución llegara una hoja que no conoce, rechaza (falla cerrado).
// - T5 · el plazo principal de la forma (el 3 meses que tiene que ser OK en una INFORMATIVA) es el del dominio y el de la pantalla (una sola fuente: minimo-cierres.ts).
import { describe, expect, it } from "vitest";
import { FORMAS_VALOR, MESES_DE_LOS_PLAZOS, MESES_DEL_PLAZO_PRINCIPAL, valorCumpleForma } from "@/operar/guardadas/formas-valor";
import { PLAZO_PRINCIPAL_ESCENARIOS } from "@/operar/senales/minimo-cierres";
import { PLAZOS_ESCENARIO } from "@/operar/senales/tipos";

describe("T6a · los meses de los plazos que escribe la hoja son los del dominio", () => {
  it("`MESES_DE_LOS_PLAZOS` es `PLAZOS_ESCENARIO`: los mismos valores en el mismo orden (si el dominio cambia un plazo, esta prueba avisa)", () => {
    expect([...MESES_DE_LOS_PLAZOS]).toEqual([...PLAZOS_ESCENARIO]);
    expect([...MESES_DE_LOS_PLAZOS]).toEqual([1, 3, 6, 12]);
  });
  it("el validador pide EXACTAMENTE esos plazos en ese orden: un plazo de más o de menos o en otro orden se rechaza, y con los de la lista se acepta (control)", () => {
    const plazo = (meses: number) => ({ meses, estado: "OK", probabilidadPct: "50.00", p5: "-1.00" });
    const valor = (meses: readonly number[]) => ({ lado: "COMPRA", referencia: "1.00", plazos: meses.map(plazo) });
    expect(valorCumpleForma("escenarios", valor(PLAZOS_ESCENARIO))).toBe(true);
    expect(valorCumpleForma("escenarios", valor([1, 3, 6]))).toBe(false);
    expect(valorCumpleForma("escenarios", valor([1, 3, 6, 12, 24]))).toBe(false);
    expect(valorCumpleForma("escenarios", valor([3, 1, 6, 12]))).toBe(false);
  });
});

describe("T6b · una hoja que `hojaCumple` no conoce NO pasa como booleano", () => {
  it("una forma con una hoja inventada rechaza un booleano, un texto y un número (antes caía en `typeof v === \"boolean\"`)", () => {
    const tabla = FORMAS_VALOR as Record<string, unknown>;
    tabla["__prueba_hoja_desconocida__"] = [[{ x: "hojaQueNoExiste" }]];
    try {
      for (const v of [true, false, "texto", 1, null]) expect(valorCumpleForma("__prueba_hoja_desconocida__", { x: v }), String(v)).toBe(false);
    } finally {
      delete tabla["__prueba_hoja_desconocida__"];
    }
    expect(Object.hasOwn(FORMAS_VALOR, "__prueba_hoja_desconocida__")).toBe(false);
  });
  it("control: las hojas que sí conoce siguen aceptando lo suyo (booleano para «booleano», texto para «texto»)", () => {
    const tabla = FORMAS_VALOR as Record<string, unknown>;
    tabla["__prueba_hojas_conocidas__"] = [[{ b: "booleano", t: "texto", n: "numero" }]];
    try {
      expect(valorCumpleForma("__prueba_hojas_conocidas__", { b: true, t: "a", n: 1 })).toBe(true);
      expect(valorCumpleForma("__prueba_hojas_conocidas__", { b: "true", t: "a", n: 1 })).toBe(false);
      expect(valorCumpleForma("__prueba_hojas_conocidas__", { b: true, t: 1, n: 1 })).toBe(false);
    } finally {
      delete tabla["__prueba_hojas_conocidas__"];
    }
  });
});

describe("T5 · el plazo principal de la forma es el del dominio y el de la pantalla", () => {
  it("`MESES_DEL_PLAZO_PRINCIPAL` (la hoja de formas) es `PLAZO_PRINCIPAL_ESCENARIOS` (minimo-cierres.ts, la fuente única) y es un plazo de la lista", () => {
    expect(MESES_DEL_PLAZO_PRINCIPAL).toBe(PLAZO_PRINCIPAL_ESCENARIOS);
    expect(PLAZO_PRINCIPAL_ESCENARIOS).toBe(3);
    expect(PLAZOS_ESCENARIO).toContain(PLAZO_PRINCIPAL_ESCENARIOS);
    expect(MESES_DE_LOS_PLAZOS).toContain(MESES_DEL_PLAZO_PRINCIPAL);
  });
});
