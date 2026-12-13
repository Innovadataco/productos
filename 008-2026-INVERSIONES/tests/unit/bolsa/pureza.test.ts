// Pureza de src/bolsa (reloj de la bolsa): sin reloj, azar, red, Intl, base ni consola; solo importa lo previsto.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { hallarImpurezas, SRC } from "../analisis/candados";

const ZONA = join(SRC, "bolsa");
const archivos = readdirSync(ZONA).filter((f) => f.endsWith(".ts"));
const IMPORTS_PERMITIDOS = new Set(["@/precios/horario", "@/precios/negociacion", "@prisma/client"]);

describe("src/bolsa es puro", () => {
  it("trae los cinco módulos del plan", () => {
    expect(archivos.sort()).toEqual(["estado-bolsa.ts", "horario-bvc.ts", "sincronia.ts", "textos-reloj.ts", "tick.ts"]);
  });

  it.each(archivos)("%s no tiene fuentes de impureza", (f) => {
    expect(hallarImpurezas(readFileSync(join(ZONA, f), "utf8"))).toEqual([]);
  });

  it.each(archivos)("%s solo importa módulos hermanos y de @/precios (solo importados)", (f) => {
    const texto = readFileSync(join(ZONA, f), "utf8");
    const especificadores = [...texto.matchAll(/^\s*(?:import|export)\s[^;]*?from\s+["']([^"']+)["']/gm)].map((m) => m[1]!);
    for (const e of especificadores) expect(e.startsWith("./") || IMPORTS_PERMITIDOS.has(e), `${f} importa ${e}`).toBe(true);
  });

  it("control positivo: el detector ve un reloj y un Intl", () => {
    expect(hallarImpurezas("const a = Date.now();")).toContain("Date.now");
    expect(hallarImpurezas("new Intl.DateTimeFormat()")).toContain("Intl o toLocale");
  });
});
