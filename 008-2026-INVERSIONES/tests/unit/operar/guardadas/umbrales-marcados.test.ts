// E3' T5b · la fila de umbrales MARCADA (A6) llega a la fila guardada: `copiarVersionesDueno` la exige (o null, sin fila) y `versionesDeDueno` se la pasa. ROJO primero.
// Un literal {id, version}, un spread o una copia por JSON no pasan; omitir el argumento tampoco (MEDIO-2). Datos inventados.
import { describe, expect, it } from "vitest";
import { copiarVersionesDueno } from "@/operar/guardadas/dto-dueno";
import { versionesDeDueno } from "@/operar/guardadas/versiones";
import { filaDelLector } from "../senales/apoyo/lector-umbrales.ficticio";

const BASE = { instanteCalculo: new Date("2027-03-02T15:26:40.000Z"), hoy: new Date("2027-03-02T00:00:00Z"), cierre: null, tarifas: {}, semilla: 1, trayectorias: 2 };
const crudas = () => ({ ...versionesDeDueno(BASE, null) }) as never;
const llamar = (umbrales: unknown) => (copiarVersionesDueno as unknown as (v: never, u: unknown) => unknown)(crudas(), umbrales);

describe("copiarVersionesDueno · exige la fila marcada", () => {
  it("CONTROL POSITIVO · la fila que entregó el lector sale como {id, version} sin los valores", async () => {
    const fila = await filaDelLector({ id: "umbrales-ficticio-7", version: 7 });
    const v = llamar(fila) as { umbrales: unknown };
    expect(v.umbrales).toEqual({ id: "umbrales-ficticio-7", version: 7 });
    expect(Object.keys(v.umbrales as object).sort()).toEqual(["id", "version"]);
  });
  it("sin fila: null explícito, `umbrales` en null", () => {
    expect((llamar(null) as { umbrales: unknown }).umbrales).toBeNull();
  });
  it("un literal {id, version} lanza", () => {
    expect(() => llamar({ id: "umbrales-ficticio-1", version: 1 })).toThrow(/umbrales/i);
  });
  it("un spread o una copia por JSON de la fila marcada lanza", async () => {
    const fila = await filaDelLector();
    expect(() => llamar({ ...fila })).toThrow(/umbrales/i);
    expect(() => llamar(JSON.parse(JSON.stringify(fila)))).toThrow(/umbrales/i);
  });
  it("omitir el argumento (undefined) lanza: no hay valor por omisión", () => {
    expect(() => llamar(undefined)).toThrow(/umbrales/i);
  });
});

describe("versionesDeDueno · pasa la fila marcada", () => {
  it("con la fila marcada, `umbrales` es su {id, version}", async () => {
    const fila = await filaDelLector({ id: "umbrales-ficticio-9", version: 9 });
    expect((versionesDeDueno(BASE, fila) as unknown as { umbrales: unknown }).umbrales).toEqual({ id: "umbrales-ficticio-9", version: 9 });
  });
  it("con null, `umbrales` en null; con un literal, lanza", () => {
    expect((versionesDeDueno(BASE, null) as unknown as { umbrales: unknown }).umbrales).toBeNull();
    expect(() => versionesDeDueno(BASE, { id: "x", version: 1 } as never)).toThrow(/umbrales/i);
  });
});
