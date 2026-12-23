// INV-SPEC-18 · F4 · ROJO · BAJO-1 de la revisión de seguridad (e6b779e8c, hallazgo 1): con `provisional=true` la unión solo exigía que `trmDesde` existiera en el mapa oficial y que `trmValor`
// igualara su valor; con la clave de inv_app se podía marcar provisional=true y usar CUALQUIER TRM oficial real (una posterior al pago, una lejana o la que ya cubre el pago).
// El cálculo real (contexto.ts `trmParaPago` + trm.ts) implica que un provisional LEGÍTIMO cumple dos cosas: trmDesde ≤ día de pago y la vigencia oficial de ese desde NO cubre el pago
// (hasta < día de pago; si la cubriera, valorVigenteEn daría esDelDia=true y provisional=false). Una vigencia abierta (hasta nulo) cubre todo día desde su desde: nunca es provisional.
// CONTRATO del VERDE (aprobado por Fábrica Inv), rama USD con provisional=true y trmDesde: TRM_INCOHERENTE si NO (desde ≤ pago Y hasta < pago); hasta nulo → descarta. USD sin TRM no cambia.
// Bordes: hasta = pago − 1 SE UNE · hasta = pago DESCARTA · desde = pago con hasta ≥ pago DESCARTA · desde = pago + 1 DESCARTA. La regla no mira `hoy`.
// Aquí: (1) la unión REAL contra cada caso (rojo hoy en los descartes; verde en los controles) y (2) el MODELO del verde con 8 mutantes que aflojan cada condición (cada uno debe MORIR con los casos).
// La tabla de casos y el modelo viven en apoyo-provisional-acotado.ts. SOLO datos ficticios.
import { describe, expect, it } from "vitest";
import { D, dia } from "./apoyo";
import { diaDe } from "./apoyo-montos-referencia";
import { CASOS, DESCARTADOS, LEGITIMOS, MUTACIONES_PROVISIONAL, casoDe, desacuerdosProvisional, entradaProvisional } from "./apoyo-provisional-acotado";
import { cargarUnion, unirEntrada } from "./apoyo-union";

const CON_NOMBRE = CASOS.map((c) => [c.nombre, c] as const);

describe("los casos son de verdad un provisional: provisional=true, con TRM, y los pesos coherentes con la TRM que dice (así solo falla la regla nueva)", () => {
  it.each(CON_NOMBRE)("%s", (_n, c) => {
    const e = entradaProvisional(c).esperados[0]!;
    expect([e.provisional, e.trmValor?.toFixed(), e.trmDesde === null ? null : diaDe(e.trmDesde)]).toEqual([true, D(c.valorGuardado).toFixed(), c.desde]);
    expect(e.brutoCop?.toFixed(2), "brutoCop = bruto × trmValor, a centavos").toBe(e.bruto!.mul(D(c.valorGuardado)).toDecimalPlaces(2, 4).toFixed(2));
  });
});

describe("la unión REAL acota el provisional: sin esa regla cualquier TRM oficial real sirve para un provisional=true", () => {
  it.each(CON_NOMBRE)("%s", async (_n, c) => {
    const r = unirEntrada(await cargarUnion(), entradaProvisional(c));
    if (c.une) expect([r.unidos.length, r.descartados], "el provisional legítimo se une").toEqual([1, []]);
    else expect([r.unidos.length, r.descartados], "el provisional incoherente se descarta con TRM_INCOHERENTE").toEqual([0, ["TRM_INCOHERENTE"]]);
  });

  it("el código de todo descartado es TRM_INCOHERENTE y no PESOS_INCOHERENTE (los pesos del descartado son coherentes con la TRM que dice)", async () => {
    const m = await cargarUnion();
    for (const c of DESCARTADOS) expect(unirEntrada(m, entradaProvisional(c)).descartados, c.nombre).toEqual(["TRM_INCOHERENTE"]);
  });

  it("la regla no mira `hoy`: el mismo esperado da lo mismo con hoy antes del pago, el día del pago y mucho después", async () => {
    const m = await cargarUnion();
    for (const c of [casoDe("(d) BORDE hasta = pago − 1: la vigencia"), casoDe("(a) BORDE desde = pago + 1"), casoDe("(b) BORDE hasta = pago:"), casoDe("(c) vigencia abierta desde el 10")]) {
      const base = entradaProvisional(c);
      for (const hoy of [dia("2028-03-01"), dia("2028-03-17"), dia("2028-12-31")]) {
        const r = unirEntrada(m, { ...base, hoy });
        expect([r.unidos.length, r.descartados], `${c.nombre} · hoy ${diaDe(hoy)}`).toEqual(c.une ? [1, []] : [0, ["TRM_INCOHERENTE"]]);
      }
    }
  });

  it("un descartado no deja salir ningún valor: solo el código", async () => {
    const r = unirEntrada(await cargarUnion(), entradaProvisional(casoDe("(a) BORDE desde = pago + 1")));
    expect(JSON.stringify(r.descartados)).toBe('["TRM_INCOHERENTE"]');
    expect(r.unidos).toEqual([]);
  });
});

describe("el modelo del verde es el contrato: sin mutar, da el veredicto de cada caso", () => {
  it("cero desacuerdos con los casos", () => {
    expect(desacuerdosProvisional(new Set())).toEqual([]);
  });
  it("hay casos de las dos clases, de cada letra del contrato y los cuatro bordes pedidos, con nombres distintos", () => {
    expect(LEGITIMOS.length).toBeGreaterThanOrEqual(5);
    for (const letra of ["(a)", "(b)", "(c)", "(d)"]) expect(CASOS.some((c) => c.nombre.startsWith(letra)), letra).toBe(true);
    for (const borde of ["BORDE hasta = pago − 1", "BORDE hasta = pago:", "BORDE desde = pago con hasta ≥ pago", "BORDE desde = pago + 1"]) expect(CASOS.some((c) => c.nombre.includes(borde)), borde).toBe(true);
    expect(CASOS.some((c) => c.hasta === null)).toBe(true);
    expect(new Set(CASOS.map((c) => c.nombre)).size).toBe(CASOS.length);
  });
});

describe("cada mutante del modelo muere: algún caso lo detecta (aflojar cualquier condición del verde se ve)", () => {
  it("hay 8 mutantes distintos", () => {
    expect(new Set(MUTACIONES_PROVISIONAL).size).toBe(8);
  });
  it.each(MUTACIONES_PROVISIONAL.map((m) => [m] as const))("%s", (m) => {
    expect(desacuerdosProvisional(new Set([m])).length, "el mutante sobrevivió: ningún caso lo detecta").toBeGreaterThan(0);
  });
});
