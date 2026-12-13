// HOJA-SEC M2 · `capasDelAbanico(a, {aportado, interior, tonoBanda})`: las series y las bandas del abanico en UN solo lugar
// (src/app/proyecciones/abanico.ts), que usan GraficaAbanico (/proyecciones) y ProyeccionHoja (hoja de vida). /proyecciones no
// cambia: con {aportado, interior, tonoBanda: "c1"} sale EXACTAMENTE lo que GraficaAbanico armaba antes. Inventado.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { armarAbanico, capasDelAbanico } from "@/app/proyecciones/abanico";
import { aVistaProyeccion } from "@/app/proyecciones/vista";
import { resultadoFicticio } from "./ficticio";

const historia = [{ dia: "2027-01-29", valor: 44_701.13 }, { dia: "2027-02-26", valor: 45_793.29 }];
const a = armarAbanico(historia, aVistaProyeccion(resultadoFicticio()));
const fuente = (ruta: string) => readFileSync(new URL(`../../../src/app/${ruta}`, import.meta.url), "utf8");

describe("capasDelAbanico · lo de /proyecciones (con lo aportado y la banda interior)", () => {
  const capas = capasDelAbanico(a, { aportado: true, interior: true, tonoBanda: "c1" });

  it("las tres series de antes: valor real, mediana y lo aportado punteado", () => {
    expect(capas.series.map((s) => [s.id, s.nombre, s.tono, s.trazo])).toEqual([
      ["real", "Valor real", "valor", undefined], ["p50", "Mediana", "c1", undefined], ["aportado", "Lo aportado", "costo", "punteado"],
    ]);
    expect(capas.series.map((s) => s.valores)).toEqual([a.real, a.p50, a.aportado]);
  });

  it("las dos bandas de antes: P5–P95 suave y P25–P75 media, con degradado y en el tono pedido", () => {
    expect(capas.bandas.map((b) => [b.id, b.nombre, b.tono, b.intensidad, b.degradado])).toEqual([
      ["p5-p95", "P5–P95", "c1", "suave", true], ["p25-p75", "P25–P75", "c1", "media", true],
    ]);
    expect([capas.bandas[0]!.bajo, capas.bandas[0]!.alto, capas.bandas[1]!.bajo, capas.bandas[1]!.alto]).toEqual([a.p5, a.p95, a.p25, a.p75]);
  });
});

describe("capasDelAbanico · lo de la hoja de vida (sin lo aportado, sin banda interior, tono neutro)", () => {
  const capas = capasDelAbanico(a, { aportado: false, interior: false, tonoBanda: "neutro", nombreReal: "Cierre" });

  it("solo la serie real (con el nombre que se le da) y la mediana: nada de lo aportado", () => {
    expect(capas.series.map((s) => [s.id, s.nombre, s.tono])).toEqual([["real", "Cierre", "valor"], ["p50", "Mediana", "c1"]]);
  });

  it("solo la banda P5–P95, neutra y suave, con degradado", () => {
    expect(capas.bandas).toEqual([{ id: "p5-p95", nombre: "P5–P95", tono: "neutro", intensidad: "suave", bajo: a.p5, alto: a.p95, degradado: true }]);
  });

  it("cada opción actúa por separado: lo aportado sin interior y el interior sin lo aportado", () => {
    expect(capasDelAbanico(a, { aportado: true, interior: false, tonoBanda: "c1" }).series.map((s) => s.id)).toEqual(["real", "p50", "aportado"]);
    expect(capasDelAbanico(a, { aportado: true, interior: false, tonoBanda: "c1" }).bandas.map((b) => b.id)).toEqual(["p5-p95"]);
    expect(capasDelAbanico(a, { aportado: false, interior: true, tonoBanda: "c1" }).series.map((s) => s.id)).toEqual(["real", "p50"]);
    expect(capasDelAbanico(a, { aportado: false, interior: true, tonoBanda: "c1" }).bandas.map((b) => b.id)).toEqual(["p5-p95", "p25-p75"]);
  });

  it("sin nombre para la serie real, se llama «Valor real»", () => {
    expect(capasDelAbanico(a, { aportado: false, interior: false, tonoBanda: "neutro" }).series[0]!.nombre).toBe("Valor real");
  });
});

describe("las dos pantallas usan la misma función (no hay otra copia de las capas)", () => {
  it.each(["proyecciones/GraficaAbanico.tsx", "operar/hoja/ProyeccionHoja.tsx"])("%s llama a capasDelAbanico y no arma sus propias series ni bandas", (ruta) => {
    const t = fuente(ruta);
    expect(t).toMatch(/\bcapasDelAbanico\s*\(/);
    expect(t).not.toMatch(/id:\s*["']p5-p95["']|id:\s*["']p50["']|nombre:\s*["']Mediana["']|nombre:\s*["']P5–P95["']/);
  });
});
