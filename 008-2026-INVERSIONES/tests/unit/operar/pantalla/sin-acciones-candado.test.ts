// E2' · ts #6 (candado barato) · el cliente decide «tiene la especie» comparando `cantidadAntes` con SIN_ACCIONES; esa cantidad llega escrita por `cantidadEs` en el servidor.
// Si el formato del cero cambia en uno y no en el otro, la posición se leería mal: este candado los ata. El arreglo de fondo (que el servidor mande `conPosicion`) va a E3'.
import { describe, expect, it } from "vitest";
import { cantidadEs } from "@/plan/edicion/formato";
import { readFileSync } from "node:fs";
import { SIN_ACCIONES } from "@/app/operar/sin-acciones";

describe("SIN_ACCIONES del simulador es el cero tal como lo escribe `cantidadEs`", () => {
  it("SIN_ACCIONES === cantidadEs(0n)", () => {
    expect(SIN_ACCIONES).toBe(cantidadEs(0n));
  });
  it("control: una cantidad con acciones no es SIN_ACCIONES", () => {
    expect(cantidadEs(1n)).not.toBe(SIN_ACCIONES);
  });
  it("MEDIO 3: Simulador.tsx («use client») ya no la exporta; la toma del módulo hoja, que no tiene imports en ejecución", () => {
    const sim = readFileSync("src/app/operar/Simulador.tsx", "utf8");
    expect(sim).not.toMatch(/export\s+const\s+SIN_ACCIONES/);
    expect(sim).toMatch(/import\s*\{\s*SIN_ACCIONES\s*\}\s*from\s*"\.\/sin-acciones"/);
    expect(readFileSync("src/app/operar/sin-acciones.ts", "utf8")).not.toMatch(/^import\s/m);
  });
});
