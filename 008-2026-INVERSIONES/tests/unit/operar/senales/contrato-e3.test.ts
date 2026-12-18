/** E3' T2 · el contrato de umbrales tiene UNA fuente: `UmbralesSenales` de tipos.ts es el de umbrales.ts (con id y version). */
import { describe, expectTypeOf, it } from "vitest";
import type { LineaSenalDueno, VersionesDuenoV6 } from "@/operar/guardadas/dto-dueno";
import type { MotivoSinDatoDe, UmbralesSenales as DeTipos } from "@/operar/senales/tipos";
import type { RefUmbralesSenales, UmbralesSenales as DeUmbrales } from "@/operar/senales/umbrales";

describe("contrato E3' · umbrales", () => {
  it("el tipo de tipos.ts es idéntico al de umbrales.ts", () => {
    expectTypeOf<DeTipos>().toEqualTypeOf<DeUmbrales>();
  });
  it("la referencia a la fila es { id, version }", () => {
    expectTypeOf<RefUmbralesSenales>().toEqualTypeOf<{ readonly id: string; readonly version: number }>();
  });
});

describe("contrato E3' · motivo SIN_UMBRALES", () => {
  it("lo incluyen dividendo, comisión, historia (E3b) y puntas", () => {
    expectTypeOf<"SIN_UMBRALES">().toExtend<MotivoSinDatoDe<"dividendo">>();
    expectTypeOf<"SIN_UMBRALES">().toExtend<MotivoSinDatoDe<"comision">>();
    expectTypeOf<"SIN_UMBRALES">().toExtend<MotivoSinDatoDe<"historia">>();
    expectTypeOf<"SIN_UMBRALES">().toExtend<MotivoSinDatoDe<"puntas">>();
  });
  it("no lo incluyen las otras cuatro, que no tienen umbral", () => {
    expectTypeOf<"SIN_UMBRALES">().not.toExtend<MotivoSinDatoDe<"no-perder">>();
    expectTypeOf<"SIN_UMBRALES">().not.toExtend<MotivoSinDatoDe<"ganancia-real">>();
    expectTypeOf<"SIN_UMBRALES">().not.toExtend<MotivoSinDatoDe<"tendencia">>();
    expectTypeOf<"SIN_UMBRALES">().not.toExtend<MotivoSinDatoDe<"escenarios">>();
  });
});

describe("contrato E3' · DTO v6 (solo tipos)", () => {
  it("la línea admite AVISO y SIN_AVISO con su umbral", () => {
    expectTypeOf<Extract<LineaSenalDueno, { estado: "AVISO" }>>().not.toBeNever();
    expectTypeOf<Extract<LineaSenalDueno, { estado: "SIN_AVISO" }>>().not.toBeNever();
  });
  it("la VersionesDueno v6 trae `umbrales`", () => {
    expectTypeOf<VersionesDuenoV6["umbrales"]>().toEqualTypeOf<RefUmbralesSenales>();
  });
});
