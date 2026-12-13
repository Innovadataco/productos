// E2' · H5 y #12 · UNA SOLA FUENTE de lo que el cliente copia del dominio. Que `vista-senales.ts` no traiga dominio en ejecución y que las hojas no tengan imports ya lo cubre
// `cliente-imports.candado.test.ts` (regla invertida, ronda 6); aquí queda solo lo que ese candado no prueba: los valores que el cliente toma de las hojas son los mismos que usa el dominio. Datos inventados.
import { describe, expect, it } from "vitest";
import { ORDEN_SENALES_DUENO } from "@/operar/guardadas/dto-dueno";
import { ORDEN_SENALES } from "@/operar/senales/orden-senales";
import { MINIMO_CIERRES_TENDENCIA } from "@/operar/senales/minimo-cierres";
import { MINIMO_CIERRES_TENDENCIA as DESDE_TENDENCIA } from "@/operar/senales/tendencia";

describe("las hojas del cliente y el dominio comparten una sola fuente", () => {
  it("el 250 de la tendencia y el orden de las seis señales son los mismos que usa el dominio", () => {
    expect(MINIMO_CIERRES_TENDENCIA).toBe(250);
    expect(DESDE_TENDENCIA).toBe(MINIMO_CIERRES_TENDENCIA);
    expect([...ORDEN_SENALES]).toEqual([...ORDEN_SENALES_DUENO]);
  });
});
