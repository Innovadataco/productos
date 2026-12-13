/**
 * La estimación del presupuesto, calibrada con la medición real (27-11-2026, qwen2.5:14b, 55 casos inventados): la razón
 * medida mínima fue 3,03 caracteres por token. Los pedidos de REGLAS que caben con esa razón no se deben cortar antes de llamar.
 */
import { describe, expect, it } from "vitest";
import { NUM_CTX_LOCAL } from "@/ia/local/ollama";
import { RESERVA_SALIDA_TOKENS, cabeEnElContexto } from "@/ia/local/presupuesto";

const TOKENS_LIBRES = NUM_CTX_LOCAL - RESERVA_SALIDA_TOKENS;
const RAZON_MINIMA_MEDIDA = 3.03;
const RAZON_ESTIMADA = 2.8;

describe("presupuesto calibrado con la razón medida", () => {
  it.each([["REGLAS-05", 17_511], ["REGLAS-07", 16_006], ["REGLAS-09", 16_155]])("%s (%i caracteres) cabe", (_id, n) => {
    expect(cabeEnElContexto(n)).toBe(true);
  });
  it("el mayor pedido que la estimación de 2,8 deja pasar cabe, y con la razón mínima medida (3,03) ocupa menos de lo libre", () => {
    const mayor = Math.floor(TOKENS_LIBRES * RAZON_ESTIMADA);
    expect(cabeEnElContexto(mayor)).toBe(true);
    expect(Math.ceil(mayor / RAZON_MINIMA_MEDIDA)).toBeLessThan(TOKENS_LIBRES);
  });
  it("un pedido 3 caracteres por encima de la estimación de 2,8 no cabe", () => {
    expect(cabeEnElContexto(Math.floor(TOKENS_LIBRES * RAZON_ESTIMADA) + 3)).toBe(false);
  });
});
