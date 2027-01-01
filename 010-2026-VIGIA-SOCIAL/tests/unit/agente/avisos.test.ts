import { describe, expect, it } from "vitest";
import { crearLimiteDeAvisos } from "@/agente/avisos";

const INICIO = Date.parse("2026-01-10T12:00:00Z");
const MINUTO = 60_000;

describe("límite de avisos", () => {
  const conReloj = () => {
    const reloj = { ms: INICIO };
    return { reloj, toca: crearLimiteDeAvisos(() => new Date(reloj.ms)) };
  };

  it("repite la misma clave solo pasada una hora y no esconde otra", () => {
    const { reloj, toca } = conReloj();
    expect([toca("a"), toca("a"), toca("b")]).toEqual([true, false, true]);
    reloj.ms = INICIO + 59 * MINUTO;
    expect(toca("a")).toBe(false);
    reloj.ms = INICIO + 60 * MINUTO;
    expect(toca("a")).toBe(true);
  });

  it("si el reloj retrocede no se queda mudo", () => {
    const { reloj, toca } = conReloj();
    toca("a");
    reloj.ms = INICIO - 600 * MINUTO;
    expect([toca("a"), toca("a")]).toEqual([true, false]);
  });
});
