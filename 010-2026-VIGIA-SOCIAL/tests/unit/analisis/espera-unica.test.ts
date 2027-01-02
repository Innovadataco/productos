/** Cuándo una vuelta deja de esperar el candado del análisis: solo cuando venció una espera, no con cualquier falla. */
import { describe, expect, test, vi } from "vitest";
import { crearEsperaUnica, esperandoPoco } from "@/analisis/espera-unica";
import type { EnTransaccion } from "@/gasto/transaccion";

describe("la espera única", () => {
  test.each([
    ["el candado ocupado", { code: "P2010", meta: { code: "55P03" } }, true],
    ["el candado ocupado, sin meta", { code: "P2010", message: "Raw query failed. Code: `55P03`." }, true],
    ["otra falla de la base", { code: "P2010", meta: { code: "23514" } }, false],
    ["la transacción vencida", { code: "P2028" }, false],
    ["un error cualquiera", new Error("55P03"), false],
    ["nada", undefined, false],
  ])("%s: ¿venció? %s", (_caso, error, vencio) => {
    const espera = crearEsperaUnica();
    espera.anotar(error);
    expect(espera.vencio()).toBe(vencio);
  });

  test("una vez vencida, otra falla no la borra", () => {
    const espera = crearEsperaUnica();
    espera.anotar({ meta: { code: "55P03" } });
    espera.anotar(new Error("otra"));
    expect(espera.vencio()).toBe(true);
  });

  test("el plazo corto se pone antes de lo demás, en la misma transacción", async () => {
    const orden: string[] = [];
    const tx = { $queryRaw: vi.fn(async (p: TemplateStringsArray) => void orden.push(p.join("?"))) };
    const enTransaccion = ((fn: (t: unknown) => Promise<unknown>) => fn(tx)) as unknown as EnTransaccion;
    await esperandoPoco(enTransaccion)(async () => void orden.push("lo suyo"));
    expect(orden).toEqual(["SET LOCAL lock_timeout = '2s'", "lo suyo"]);
  });
});
