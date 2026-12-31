import { describe, expect, test } from "vitest";
import { ErrorDelContador, vigilarContador } from "@/analisis/contador-vigilado";
import { crearContadorEnMemoria, esContador } from "@/ia/contador";

const SENUELO = "postgresql://senuelo-del-contador";
const roto = () => Promise.reject(new Error(SENUELO));

describe("contador vigilado", () => {
  test("lo que sale bien pasa igual", async () => {
    const real = crearContadorEnMemoria({ gasto: 100 });
    const contador = vigilarContador(real);
    const reserva = await contador.reservar(40);
    if (!reserva.ok) throw new Error("se esperaba una reserva");
    await contador.liquidar(reserva.id, { costo: 10, duracionMs: 5 });
    expect(real.resumen()).toEqual({ gastado: 10, llamadas: 1, duracionMs: 5 });
    expect(esContador(contador)).toBe(true);
  });

  test.each([
    ["reservar", () => vigilarContador({ reservar: roto, liquidar: roto }).reservar(1)],
    ["liquidar", () => vigilarContador({ reservar: roto, liquidar: roto }).liquidar("x", { costo: 0, duracionMs: 0 })],
  ])("un fallo al %s sale como error del contador y sin texto ajeno", async (_nombre, llamar) => {
    const error = await llamar().then(() => null, (e: unknown) => e);
    expect(error).toBeInstanceOf(ErrorDelContador);
    expect(`${(error as Error).message} ${(error as Error).stack}`).not.toContain("senuelo");
  });
});
