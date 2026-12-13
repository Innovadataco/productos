// E3' T3 · MEDIO-4 y MEDIO-5 del type-design: `senalSinDato` y `SenalSinFilaDe` no dejan mezclar «sin fila» con un motivo de otra cosa. Las directivas
// `@ts-expect-error` son el candado: si el tipo vuelve a aceptar la mezcla, tsc da TS2578 (directiva sin usar). En ejecución, la mezcla lanza TypeError (segunda capa). Rojo primero: antes del arreglo, tsc lo da.
import { describe, expect, expectTypeOf, it } from "vitest";
import { senalSinDato, umbralDeFila } from "@/operar/senales/construir";
import type { MotivoSinDatoDe, SenalSinFilaDe } from "@/operar/senales/tipos";
import { FILA_FICTICIA } from "./apoyo/umbrales.ficticio";

const MARCA = umbralDeFila(FILA_FICTICIA, "comision").marca;

describe("senalSinDato · con umbral null solo acepta SIN_UMBRALES en las claves con umbral", () => {
  it("SIN_UMBRALES con null compila y sale sin umbral", () => {
    expect(senalSinDato("dividendo", "SIN_UMBRALES", null)).toMatchObject({ estado: "SIN_DATO", umbral: null, motivoSinDato: "SIN_UMBRALES" });
    expect(senalSinDato("comision", "SIN_UMBRALES", null).umbral).toBeNull();
    expect(senalSinDato("puntas", "SIN_UMBRALES", null).umbral).toBeNull();
  });
  it("otro motivo con null no compila", () => {
    // @ts-expect-error · SIN_DECRETO con umbral null: la mezcla que el tipo no debe aceptar
    expect(() => senalSinDato("dividendo", "SIN_DECRETO", null)).toThrow(TypeError);
    // @ts-expect-error · TARIFA con umbral null
    expect(() => senalSinDato("comision", "TARIFA", null)).toThrow(TypeError);
    // @ts-expect-error · PUNTAS_NO_ESCRITAS con umbral null
    expect(() => senalSinDato("puntas", "PUNTAS_NO_ESCRITAS", null)).toThrow(TypeError);
  });
});

describe("senalSinDato · con umbral no null excluye SIN_UMBRALES", () => {
  it("el motivo propio con su umbral compila", () => {
    expect(senalSinDato("comision", "TARIFA", MARCA)).toMatchObject({ estado: "SIN_DATO", motivoSinDato: "TARIFA", umbral: { valor: "1" } });
  });
  it("SIN_UMBRALES con un umbral no compila", () => {
    // @ts-expect-error · SIN_UMBRALES con umbral presente
    expect(() => senalSinDato("comision", "SIN_UMBRALES", MARCA)).toThrow(TypeError);
  });
});

describe("SenalSinFilaDe<C> · fijado al motivo SIN_UMBRALES", () => {
  it("el motivo de la señal sin fila es exactamente SIN_UMBRALES", () => {
    expectTypeOf<SenalSinFilaDe<"dividendo">["motivoSinDato"]>().toEqualTypeOf<"SIN_UMBRALES">();
    expectTypeOf<SenalSinFilaDe<"comision">["motivoSinDato"]>().toEqualTypeOf<"SIN_UMBRALES">();
    expectTypeOf<SenalSinFilaDe<"puntas">["motivoSinDato"]>().toEqualTypeOf<"SIN_UMBRALES">();
  });
  it("un motivo de otra cosa no se asigna a SenalSinFilaDe", () => {
    // @ts-expect-error · TARIFA no es el motivo de una señal sin fila
    const mal: SenalSinFilaDe<"comision"> = { clave: "comision", estado: "SIN_DATO", color: "NEUTRO", valor: null, umbral: null, motivoSinDato: "TARIFA" };
    expect(mal.estado).toBe("SIN_DATO");
    expectTypeOf<"SIN_UMBRALES">().toExtend<MotivoSinDatoDe<"comision">>();
  });
});
