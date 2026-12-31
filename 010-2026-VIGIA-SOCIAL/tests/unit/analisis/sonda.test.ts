import { describe, expect, test, vi } from "vitest";
import { crearSonda } from "@/analisis/sonda";
import type { Clasificador, Resultado } from "@/clasificador/clasificador";

const SENAL = new AbortController().signal;
const con = (clasificar: Clasificador["clasificar"]) => crearSonda({ clasificar });

describe("sonda", () => {
  test.each<[string, boolean]>([
    ["clasificada", true],
    ["descartada", false],
    ["sin_saldo", false],
    ["sin_analizar", false],
  ])("con «%s» dice %s", async (estado, vivo) => {
    expect(await con(async () => ({ estado }) as Resultado)(SENAL)).toBe(vivo);
  });

  test("una excepción es que no", async () => {
    expect(await con(() => Promise.reject(new Error("ajeno")))(SENAL)).toBe(false);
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
