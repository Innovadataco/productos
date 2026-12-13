// «Mi plan» · «Empieza a frenar» · los lados en los que guardar la fila crea una prohibición sin condición que HOY no tiene
// efecto en el motor (un «No tocar» o «Mantener» del importador, NO_ACTUAR, no frena; al guardar se vuelve NO_TOCAR/NO_VENDER).
// Función pura gemela de `reglasQueSeQuitan`. Prueba de integración con la base falsa: lo que dice = el cambio real de
// `estadoDelPlan` (EN_REGLA → PLAN_PROHIBE) en ese lado. Datos inventados (FICT*), 2027.
import { describe, expect, it } from "vitest";
import { ladosQueEmpiezanAFrenar } from "@/plan/mi-plan/empieza-a-frenar";
import type { DatosRegla } from "@/plan/validar";
import { HOY, dia, fila, guardar, porEspecie, regla, veredicto } from "./base-falsa";

const noTocarViejo = regla({ accion: "NO_ACTUAR", detalle: "No tocar — ficticio" });
const mantenerViejo = regla({ accion: "NO_ACTUAR", detalle: "Mantener hasta su dividendo (ficticio)" });
const noVender = regla({ accion: "NO_VENDER", detalle: "Mi plan: no vender." });
const noVenderVencida = regla({ accion: "NO_VENDER", detalle: "Vencida (ficticia)", plazoHasta: dia("2027-01-31") });
const otraEspecie = regla({ accion: "NO_COMPRAR", detalle: "Mi plan: no comprar." }, "FICT-B");
const minimoGeneral = regla({ accion: "NO_ACTUAR", condicion: "MONTO_ORDEN_BAJO", nivel: "1000", detalle: "Mínimo por orden: $ 1.000" }, null);
const ventaSobre = regla({ accion: "VENDER", condicion: "CIERRE_SOBRE", nivel: "1200", cantidad: 50n, detalle: "Si cierra sobre el nivel, vender 50 (ficticia)" });

const CASOS: ReadonlyArray<readonly [string, DatosRegla[], ReturnType<typeof fila>, string[]]> = [
  ["«Mantener» + «Vender: No» → VENTA", [mantenerViejo, otraEspecie], fila({ vender: "NO" }), ["VENTA"]],
  ["«No tocar» + No/No → COMPRA y VENTA", [noTocarViejo, otraEspecie], fila({ comprar: "NO", vender: "NO" }), ["COMPRA", "VENTA"]],
  ["«No tocar» + «Sí/Sí» → nada (la fila no prohíbe)", [noTocarViejo, otraEspecie], fila(), []],
  ["si ya había NO_VENDER vigente → nada", [noVender, otraEspecie], fila({ vender: "NO" }), []],
  ["«Mantener» con un NO_VENDER vigente al lado → nada", [mantenerViejo, noVender], fila({ vender: "NO" }), []],
  ["un NO_VENDER vencido no frenaba: junto a un «Mantener», la fila lo crea → VENTA", [noVenderVencida, mantenerViejo], fila({ vender: "NO" }), ["VENTA"]],
  ["un «solo si» también escribe la prohibición base del lado (C9) → VENTA", [mantenerViejo, otraEspecie], fila({ vender: "SOLO_SI", soloSi: { tipo: "PRECIO", sentido: "SOBRE", nivel: "1200", cantidad: "50" } }), ["VENTA"]],
  ["una condicional vieja que queda sin prohibir no crea frenos → nada", [ventaSobre, otraEspecie], fila(), []],
];

describe("ladosQueEmpiezanAFrenar", () => {
  it.each(CASOS)("%s", (_t, reglas, f, esperado) => {
    expect(ladosQueEmpiezanAFrenar("FICT-A", reglas, HOY, f)).toEqual(esperado);
  });

  it("una especie técnica (solo lectura) no aparece", () => {
    const tecnica = [noVender, regla({ accion: "NO_COMPRAR", detalle: "otra" }), ventaSobre, mantenerViejo];
    expect(ladosQueEmpiezanAFrenar("FICT-A", tecnica, HOY, fila({ vender: "NO" }))).toEqual([]);
  });

  it("una fila «por definir» no se puede guardar: nada", () => {
    expect(ladosQueEmpiezanAFrenar("FICT-A", [mantenerViejo], HOY, fila({ comprar: null, vender: "NO" }))).toEqual([]);
  });

  it("no mira las reglas de otra especie", () => {
    const deB = regla({ accion: "NO_ACTUAR", detalle: "No tocar — ficticio" }, "FICT-B");
    expect(ladosQueEmpiezanAFrenar("FICT-A", [deB], HOY, fila({ vender: "NO" }))).toEqual([]);
  });

  it("elegir «No» en una especie sin ningún «No tocar»/«Mantener» es un acto del dueño, no una sorpresa: no se anuncia", () => {
    expect(ladosQueEmpiezanAFrenar("FICT-A", [otraEspecie], HOY, fila({ comprar: "NO" }))).toEqual([]);
  });

  it.each(CASOS)("%s · lo que dice = el cambio real del motor", async (_t, reglas, f, esperado) => {
    // Con un mínimo general el plan tiene reglas (EN_REGLA): sin ninguna regla real el motor diría SIN_REGLA, no EN_REGLA.
    const base = [...reglas, ...(reglas.some((r) => r.instrumentoId === "FICT-B") ? [] : [otraEspecie]), minimoGeneral];
    const g = await guardar(base, porEspecie(f));
    if (!g.ok) throw new Error(`rechazó: ${g.codigo}`);
    const cambian = (["COMPRAR", "VENDER"] as const).filter((lado) => veredicto(base, "FICT-A", lado, "500") === "EN_REGLA" && veredicto(g.reglas, "FICT-A", lado, "500") === "PLAN_PROHIBE");
    expect(cambian.map((l) => (l === "COMPRAR" ? "COMPRA" : "VENTA"))).toEqual(esperado);
  });
});
