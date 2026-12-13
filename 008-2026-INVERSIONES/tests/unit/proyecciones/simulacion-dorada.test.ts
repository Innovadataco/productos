// R-S2 · prueba DORADA del refactor de `simular` (se extrae `simularTrayectorias`): la salida completa con 3 semillas y 3
// configuraciones quedó fijada ANTES de tocar el motor. Si cambia un solo bit, el refactor no fue puro. Datos inventados.
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { simular } from "@/proyecciones/simulacion";
import type { ParametrosProyeccion } from "@/proyecciones/tipos";
import { azarDePrueba, historiaDe } from "./ficticio";

function historia(T: number, K: number, semilla: number) {
  const azar = azarDePrueba(semilla);
  const f = Array.from({ length: T }, () => Array.from({ length: K }, () => 1 + (azar() - 0.49) * 0.05));
  const y = Array.from({ length: T }, (_, t) => Array.from({ length: K }, () => (t % 61 === 7 ? 0.013 : 0)));
  return historiaDe(f, 20.37, y);
}
const P = (c: Partial<ParametrosProyeccion>): ParametrosProyeccion => ({
  horizonteMeses: 13, aportePeriodico: 0, frecuenciaAporte: "MENSUAL", reinvertirDividendos: false, caidaInicialPct: 0, trayectorias: 53, semilla: 1, ...c,
});
const huella = (v: unknown): string => createHash("sha256").update(JSON.stringify(v)).digest("hex");

const h = historia(311, 3, 17);
const cartera = { valores: Float64Array.from([1237.4, 3311.9, 907.13]), fijo: 211.5 };
const CONFIGS: readonly Partial<ParametrosProyeccion>[] = [
  {},
  { aportePeriodico: 150.25, frecuenciaAporte: "TRIMESTRAL", reinvertirDividendos: true, caidaInicialPct: 7 },
  { horizonteMeses: 24, trayectorias: 40, aportePeriodico: 90 },
];
const SEMILLAS = [4613, 90210, 7] as const;
const ESPERADO = "69606aec8317960223d6507ae774305360de5e7c5620a6c17d26c7b68a4067fe";

describe("simular · prueba dorada del refactor", () => {
  it("la salida con 3 semillas y 3 configuraciones es idéntica bit a bit", () => {
    const salida = CONFIGS.flatMap((c) => SEMILLAS.map((semilla) => simular(h, cartera, P({ ...c, semilla }))));
    expect(salida).toHaveLength(9);
    expect(huella(salida)).toBe(ESPERADO);
  });
});
