// @vitest-environment jsdom
// D-038 · criterio 7, por rol (D1 de Fábrica): al DUEÑO su «Simular» se le guarda, y nada de lo que ve dice «no se guarda»; la FAMILIA
// sigue simulando sin guardar y ve los textos de hoy. Se valida por RENDER según el rol (no por la fuente, que conserva los textos de
// la familia), con control positivo. La caja del dueño dice su FUENTE: saldo escrito, certificación de A&V con fecha, o sin certificación.
import { createElement } from "react";
import { describe, expect, it } from "vitest";
import { aRespuestaSimulacion } from "@/app/operar/serializar-simulacion";
import { aVistaPractica } from "@/app/operar/practico/vista";
import { Simulador } from "@/app/operar/Simulador";
import { simularOperacion } from "@/operar/simulador/simular";
import { montar, texto } from "../../graficas/dom";
import { A, CONTEXTO, D, ESTADO, idDe, operacion } from "../simulador/apoyo/estado.ficticio";
import { dia, entradaCompleta } from "../practico/apoyo/entrada-vista";
import { prohibidasEn } from "../informe/lenguaje";
import { aVistaDueno } from "@/app/operar/serializar-dueno";
import { aVistaDecision } from "@/app/operar/decision/vista";
import { compra } from "../decision/apoyo/calculos.ficticio";

const NO_SE_GUARDA = /no\s+se\s+guard(a|an)\b/i;
const ESPECIES = [{ id: "id-ficticia-a", nemotecnico: "FICTICIA-A", cantidad: "1.237" }];
const CAJAS = { ESCRITA: "Caja: saldo que usted escribió", AV: "Caja: certificación de A&V del 12-mar-2027", SIN: "Caja: sin certificación de A&V, se toma 0" } as const;

async function pintarSimulador(esDueno: boolean): Promise<string> {
  const m = montar();
  try {
    await m.pintar(createElement(Simulador, { especies: ESPECIES, ...(esDueno ? { esDueno: true } : {}) }));
    return `${texto(m.contenedor)}\n${[...m.contenedor.querySelectorAll("[id^=sim-mas-]")].map((n) => n.textContent).join("\n")}`;
  } finally {
    m.desmontar();
  }
}
const respuesta = (cajaAl: Date | null | "ESCRITA") => {
  const op = operacion(A, "VENDER", 100n, "4613.27");
  return JSON.stringify(aRespuestaSimulacion(simularOperacion(ESTADO, op, CONTEXTO), idDe(A), ESTADO.posiciones, cajaAl, null, null, null));
};

describe("el detector muerde", () => {
  it("ve «no se guarda» con otra mayúscula y en plural; no ve «se guarda»", () => {
    for (const t of ["No se guarda nada", "NO SE GUARDA", "no se guardan"]) expect(NO_SE_GUARDA.test(t)).toBe(true);
    expect(NO_SE_GUARDA.test("se guarda con la simulación")).toBe(false);
  });
});

describe("el DUEÑO: nada de lo que ve dice «no se guarda»", () => {
  it("el simulador dice que cada simulación queda guardada con un número, sin prometer una lista", async () => {
    const t = await pintarSimulador(true);
    expect(t).toContain("Cada simulación queda guardada con un número para revisarla después.");
    expect(t).not.toMatch(/veredicto/i);
    expect(t).toContain("se guarda con la simulación");
    expect(t).not.toMatch(NO_SE_GUARDA);
    expect(t).not.toMatch(/mis simulaciones/i);
    expect(prohibidasEn(t)).toEqual([]);
  });

  it("la vista práctica: la línea de la caja dice su fuente, en los tres casos", () => {
    const casos = [
      [{ fuente: "ESCRITA" as const, fechaCorte: null }, CAJAS.ESCRITA],
      [{ fuente: "AV" as const, fechaCorte: dia("2027-03-12") }, CAJAS.AV],
      [{ fuente: "SIN_CERTIFICACION" as const, fechaCorte: null }, CAJAS.SIN],
    ] as const;
    for (const [caja, dice] of casos) {
      const v = aVistaPractica(entradaCompleta({ caja }), true);
      expect(v.datos.linea.endsWith(` · ${dice}`), dice).toBe(true);
      expect(JSON.stringify(v)).not.toMatch(NO_SE_GUARDA);
    }
  });

  it("la vista práctica: el precio de trii Pro escrito no dice «no se guarda»", () => {
    const v = aVistaPractica(entradaCompleta({ precioEscrito: D("4600") }), true);
    expect(v.datos.fuentes.lineas).toContain("Precio de trii Pro escrito por usted a las 17:30");
    expect(JSON.stringify(v)).not.toMatch(NO_SE_GUARDA);
  });

  it("E2' B3: la fuente de la caja del dueño vive solo en su pestaña práctica (arriba); su respuesta ya no la trae ni dice «no se guarda»", () => {
    for (const dice of Object.values(CAJAS)) expect(prohibidasEn(dice)).toEqual([]);
    const op = operacion(A, "VENDER", 100n, "4613.27");
    const sim = simularOperacion(ESTADO, op, CONTEXTO);
    if (!sim.ok) throw new Error("se esperaba ok");
    // La vista real del dueño (aVistaDueno, senales null), no el literal.
    const vista = JSON.stringify(aVistaDueno({ simulacion: sim.simulacion, instrumentoId: idDe(A), precioEscrito: null, verificado: null, decision: aVistaDecision(compra(), null), avisoPunta: undefined, condiciones: "c", senales: null }));
    expect(vista).not.toMatch(/cajaFuente|cajaAntes/);
    expect(vista).not.toMatch(NO_SE_GUARDA);
  });
});

describe("la FAMILIA: sigue con los textos de hoy, porque para ella no se guarda", () => {
  it("el simulador dice «No se guarda nada» (control positivo del candado)", async () => {
    const t = await pintarSimulador(false);
    expect(t).toContain("No se guarda nada ni se envía ninguna orden.");
    expect(t).toMatch(NO_SE_GUARDA);
  });

  it("la vista práctica y la respuesta conservan «(no se guarda)» en la caja escrita y el precio", () => {
    const v = aVistaPractica(entradaCompleta({ caja: { fuente: "ESCRITA", fechaCorte: null }, precioEscrito: D("4600") }));
    expect(v.datos.linea).toMatch(/Caja: su saldo \(no se guarda\)$/);
    expect(v.datos.fuentes.lineas).toContain("Precio de trii Pro escrito por usted a las 17:30 (no se guarda)");
    expect(respuesta("ESCRITA")).toContain("el saldo que usted escribió, no la de Acciones & Valores (no se guarda).");
  });
});
