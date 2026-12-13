// E3' T5b · `versionesDeDueno` no tiene valor por omisión para `umbrales`: o la fila marcada, o null (sin fila), dicho a propósito en cada llamada.
// Prueba de TIPOS: la llamada sin el argumento no compila. Si alguien vuelve a poner `= null`, la directiva queda sin uso y tsc da rojo (TS2578). Datos inventados.
import { describe, expect, it } from "vitest";
import { versionesDeDueno, type EntradaVersionesDueno } from "@/operar/guardadas/versiones";

const BASE: EntradaVersionesDueno = { instanteCalculo: new Date("2027-03-02T15:26:40.000Z"), hoy: new Date("2027-03-02T00:00:00Z"), cierre: null, tarifas: {}, semilla: 1, trayectorias: 2 };

describe("versionesDeDueno · `umbrales` es obligatorio", () => {
  it("omitir el argumento no compila (la prueba corre en tsc)", () => {
    // @ts-expect-error `umbrales` es obligatorio: no hay valor por omisión
    void (() => versionesDeDueno(BASE));
    expect(true).toBe(true);
  });
  it("CONTROL POSITIVO: con null explícito sí compila y corre", () => {
    expect((versionesDeDueno(BASE, null) as unknown as { umbrales: unknown }).umbrales).toBeNull();
  });
});
