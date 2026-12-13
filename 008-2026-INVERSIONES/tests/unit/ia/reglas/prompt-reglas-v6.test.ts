/**
 * Prompt REGLAS v6 (validador-v9, revisión de REGLAS-SUJETO H1): el v5 decía que el sistema escribe «el número de la regla», y desde H1 el sistema nombra la regla por su dato
 * (su nivel o su plazo), no por un número. El v6 cambia solo esa frase: «de qué regla se trata». El v5 queda como histórico, recalculable byte a byte (su hash no cambia).
 * Datos ficticios.
 */
import { describe, expect, it } from "vitest";
import { HISTORIAL_REGLAS, PROMPTS, PROMPTS_HISTORICOS_REGLAS, VERSIONES_PROMPT, promptDe } from "@/ia/prompts/prompts";

const HASH_REGLAS_V4 = "bb9f0ccbbe7dd3570fe5e4027ee61c58e0ae1817787d5afeb55e378a3544a200";
const HASH_REGLAS_V5 = "2354ea17596ffefff3cca60b618dafa07afb4c194793ddbfd656453b808ad023";
const digitosFueraDeIds = (t: string): readonly string[] => t.replace(/H0[1-4]/g, "").match(/\p{N}/gu) ?? [];

describe("prompt resumen-reglas-v6", () => {
  const v6 = PROMPTS.REGLAS;
  const v5 = PROMPTS_HISTORICOS_REGLAS["resumen-reglas-v5"];

  it("la versión vigente de REGLAS es la v6 y promptDe la entrega", () => {
    expect(VERSIONES_PROMPT.REGLAS).toBe("resumen-reglas-v6");
    expect(v6.version).toBe("resumen-reglas-v6");
    expect(promptDe("REGLAS")).toBe(v6);
    expect(HISTORIAL_REGLAS["resumen-reglas-v6"]).toBe(v6.hash);
    expect(v6.hash).not.toBe(HASH_REGLAS_V5);
  });

  it("el v5 es histórico: su hash de siempre, y el v4 y el v3 siguen en la historia", () => {
    expect(v5?.version).toBe("resumen-reglas-v5");
    expect(v5?.hash).toBe(HASH_REGLAS_V5);
    expect(HISTORIAL_REGLAS["resumen-reglas-v5"]).toBe(HASH_REGLAS_V5);
    expect(HISTORIAL_REGLAS["resumen-reglas-v4"]).toBe(HASH_REGLAS_V4);
    expect(Object.isFrozen(PROMPTS_HISTORICOS_REGLAS)).toBe(true);
  });

  it("ya no dice que el sistema escribe «el número de la regla»: dice que escribe de qué regla se trata", () => {
    expect(v6.texto).not.toMatch(/n[uú]mero de la regla/iu);
    expect(v6.texto).toContain("de qué regla se trata cuando una especie tiene varias");
    expect(v5?.texto).toContain("el número de la regla cuando una especie tiene varias");
  });

  it("es el v5 con solo esa frase cambiada (el resto del texto, byte a byte)", () => {
    const cambiada = (v5?.texto ?? "").replace("el número de la regla cuando una especie tiene varias", "de qué regla se trata cuando una especie tiene varias");
    expect(v6.texto).toBe(cambiada);
  });

  it("sin dígitos fuera de H01 a H04", () => {
    expect(digitosFueraDeIds(v6.texto)).toEqual([]);
  });
});
