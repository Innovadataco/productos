// E2' · B3 · deuda de E1 con fecha en E2' (MEDIO R1 de typescript, BAJOS 3 y 6 de react, M7 de type-design): la unión VistaSimulacion se discrimina por una etiqueta, no por la
// presencia de `decision`. Rojo primero:
//  - `VistaFamilia` ya NO tiene `decision`, `condiciones` ni `avisoPunta` (los tres sobran: son del dueño). Esto lo falla `tsc` (`npm run typecheck`), no vitest: `expectTypeOf` no
//    corre en ejecución; por eso la segunda parte es de ejecución y falla en vitest.
//  - una vista de la familia con una `decision` inyectada NO se toma por la del dueño (hoy `esVistaDueno` mira solo `decision`, tipos-simulador.ts:81).
// Datos inventados (FICTICIA-*, 2027).
import { describe, expect, expectTypeOf, it } from "vitest";
import { aVistaDecision } from "@/app/operar/decision/vista";
import { esVistaDueno, type VistaDueno, type VistaFamilia, type VistaSimulacion } from "@/app/operar/tipos-simulador";
import { compra } from "../decision/apoyo/calculos.ficticio";
import { vistaDuenoFicticia, vistaFicticia } from "../apoyo/guardada.ficticio";

describe("tipos · VistaFamilia no tiene lo del dueño (se mide con tsc)", () => {
  it("sin `decision`", () => {
    expectTypeOf<VistaFamilia>().not.toHaveProperty("decision");
  });
  it("sin `condiciones` (BAJO 3 de react); el aviso de la punta ignorada SÍ lo conserva (Fábrica 11:36: la ruta también se lo da a la familia)", () => {
    expectTypeOf<VistaFamilia>().not.toHaveProperty("condiciones");
    expectTypeOf<VistaFamilia>().toHaveProperty("avisoPunta");
  });
  it("control: VistaDueno sí los tiene, y la unión los junta", () => {
    expectTypeOf<VistaDueno>().toHaveProperty("decision");
    expectTypeOf<VistaDueno>().toHaveProperty("condiciones");
    expectTypeOf<VistaSimulacion>().toEqualTypeOf<VistaFamilia | VistaDueno>();
  });
});

describe("esVistaDueno · se discrimina por la etiqueta de la vista, no por `decision` (se mide en ejecución)", () => {
  // `decision` real, armada con el motor, inyectada en una vista de la familia: un cuerpo de la familia con esa clave de más.
  const inyectada = (): VistaSimulacion => ({ ...vistaFicticia(), decision: aVistaDecision(compra(), null) }) as unknown as VistaSimulacion;
  it("una vista de la familia con `decision` inyectada NO es la del dueño", () => {
    const v = inyectada();
    expect((v as { decision?: unknown }).decision).toBeDefined(); // control: la clave sí está
    expect(esVistaDueno(v)).toBe(false);
  });
  it("una vista de la familia con `decision` y `condiciones` inyectadas tampoco", () => {
    const v = { ...vistaFicticia(), decision: aVistaDecision(compra(), null), condiciones: "FICTICIA-A · comprar 3" } as unknown as VistaSimulacion;
    expect(esVistaDueno(v)).toBe(false);
  });
  it("control positivo: la vista real del dueño sí lo es", () => {
    expect(esVistaDueno(vistaDuenoFicticia())).toBe(true);
  });
  it("la vista de la familia de siempre (sin `decision`) no lo es", () => {
    expect(esVistaDueno(vistaFicticia())).toBe(false);
  });
});
