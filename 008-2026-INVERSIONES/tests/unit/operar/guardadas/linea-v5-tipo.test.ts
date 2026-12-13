// E3' T5a · ronda 2b · estado imposible 2 (type-design): la línea de la v5 no admite SIN_UMBRALES (una v5 guardada nunca lo trae); el tipo lo dice, y el compilador lo comprueba.
// ROJO con tsc: mientras `LineaDeV5` admita SIN_UMBRALES, la directiva `@ts-expect-error` sobra y tsc da TS2578. Datos inventados.
import { describe, expect, it } from "vitest";
import type { LineaSenalDueno, LineaSenalDuenoV5 } from "@/operar/guardadas/dto-dueno";

describe("el tipo de la línea v5 no admite SIN_UMBRALES", () => {
  it("las líneas v5 con un motivo de siempre compilan; con SIN_UMBRALES, no", () => {
    const buena: LineaSenalDuenoV5 = { clave: "dividendo", estado: "SIN_DATO", valor: null, umbral: null, motivoSinDato: "SIN_DECRETO" };
    // @ts-expect-error · una v5 guardada nunca trae SIN_UMBRALES
    const mala: LineaSenalDuenoV5 = { clave: "dividendo", estado: "SIN_DATO", valor: null, umbral: null, motivoSinDato: "SIN_UMBRALES" };
    // @ts-expect-error · lo mismo en la comisión y en las puntas
    const malaComision: LineaSenalDuenoV5 = { clave: "comision", estado: "SIN_DATO", valor: null, umbral: null, motivoSinDato: "SIN_UMBRALES" };
    // @ts-expect-error · lo mismo en las puntas
    const malaPuntas: LineaSenalDuenoV5 = { clave: "puntas", estado: "SIN_DATO", valor: null, umbral: null, motivoSinDato: "SIN_UMBRALES" };
    expect([buena.motivoSinDato, mala.motivoSinDato, malaComision.motivoSinDato, malaPuntas.motivoSinDato]).toEqual(["SIN_DECRETO", "SIN_UMBRALES", "SIN_UMBRALES", "SIN_UMBRALES"]);
  });
  it("la línea ancha (v5 o v6) SÍ admite SIN_UMBRALES con umbral null: es la variante v6 sin fila", () => {
    const sinFila: LineaSenalDueno = { clave: "dividendo", estado: "SIN_DATO", valor: null, umbral: null, motivoSinDato: "SIN_UMBRALES" };
    expect(sinFila.motivoSinDato).toBe("SIN_UMBRALES");
  });
});
