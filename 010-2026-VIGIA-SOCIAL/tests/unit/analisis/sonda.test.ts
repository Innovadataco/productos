import { describe, expect, test, vi } from "vitest";
import { crearSonda } from "@/analisis/sonda";
import type { Clasificador, Resultado } from "@/clasificador/clasificador";

const SENAL = new AbortController().signal;
const con = (clasificar: Clasificador["clasificar"]) => crearSonda({ clasificar });

describe("sonda", () => {
  test.each<[object, string | null]>([
    [{ estado: "clasificada" }, null],
    [{ estado: "descartada", motivo: "cortada" }, "descartada: cortada"],
    [{ estado: "sin_saldo" }, "sin_saldo"],
    [{ estado: "sin_analizar", motivo: "MODELO_NO_ENCONTRADO" }, "sin_analizar: MODELO_NO_ENCONTRADO"],
  ])("con %o, la falla es %s", async (resultado, falla) => {
    expect(await con(async () => resultado as Resultado)(SENAL)).toBe(falla);
  });

  test("una excepción es que no, y dice su clase sin su mensaje", async () => {
    const falla = await con(() => Promise.reject(new TypeError("secreto-inventado")))(SENAL);
    expect(falla).toContain("TypeError");
    expect(falla).not.toContain("secreto-inventado");
  });

  test("clasifica siempre el mismo texto, sin contexto y con la señal que recibe", async () => {
    const clasificar = vi.fn(async () => ({ estado: "clasificada" }) as Resultado);
    const sonda = con(clasificar);
    await sonda(SENAL);
    await sonda(SENAL);
    const [primera, segunda] = clasificar.mock.calls as unknown as [unknown, AbortSignal][];
    expect(primera).toEqual(segunda);
    expect(primera).toEqual([{ texto: expect.stringMatching(/\S/) }, SENAL]);
  });
});
