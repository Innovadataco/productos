// D-038 R5b (D6) · en la vista del DUEÑO el rótulo del precio sigue la fuente VERIFICADA (PrecioUsado de R4), en las dos pestañas:
//   YAHOO: «Yahoo» con la hora de la BARRA (y la fecha si es de otro día), sin ningún rótulo «escrito»;
//   ESCRITO_TRII, ULTIMO_CIERRE y SIN_CIERRE: como hasta hoy. La FAMILIA queda igual, byte por byte (D1), aunque se le pasara una fuente.
// Datos inventados.
import { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { aVistaDueno } from "@/app/operar/serializar-dueno";
import { aVistaDecision } from "@/app/operar/decision/vista";
import { compra } from "../decision/apoyo/calculos.ficticio";
import { aRespuestaSimulacion, type PrecioVerificado } from "@/app/operar/serializar-simulacion";
import { aVistaPractica } from "@/app/operar/practico/vista";
import { simularOperacion } from "@/operar/simulador/simular";
import type { PrecioUsado } from "@/operar/guardadas/tipos";
import { A, CONTEXTO, ESTADO, idDe, operacion } from "../simulador/apoyo/estado.ficticio";
import { AHORA, entradaCompleta } from "../practico/apoyo/entrada-vista";

const D = (v: string) => new Prisma.Decimal(v);
const FECHA_CIERRE = new Date("2027-03-12T00:00:00.000Z");
const BARRA_HOY = "2027-03-26T20:26:00.000Z"; // 15:26 en Colombia, el mismo día que AHORA (17:30)
const BARRA_AYER = "2027-03-25T19:00:00.000Z"; // 14:00 del día anterior

const SIN = { instanteBarra: null, fechaCierre: null, traidoEn: null, origenYahoo: null, avisoYahoo: null } as const;
const FUENTES: Readonly<Record<string, PrecioUsado>> = {
  YAHOO: { ...SIN, fuente: "YAHOO", precio: "4600", instanteBarra: BARRA_HOY, origenYahoo: "BARRA" },
  YAHOO_OTRO_DIA: { ...SIN, fuente: "YAHOO", precio: "4600", instanteBarra: BARRA_AYER, origenYahoo: "BARRA" },
  ESCRITO_TRII: { ...SIN, fuente: "ESCRITO_TRII", precio: "4600" },
  ULTIMO_CIERRE: { ...SIN, fuente: "ULTIMO_CIERRE", precio: "4560.5", fechaCierre: "2027-03-12" },
  SIN_CIERRE: { ...SIN, fuente: "SIN_CIERRE", precio: null },
};
const verificado = (clave: keyof typeof FUENTES): PrecioVerificado => ({ precioUsado: FUENTES[clave]!, ahora: AHORA });

/** Las notas de la pestaña técnica, con el precio de la especie operada escrito en el pedido (o sin él). */
function notasDe(clave: keyof typeof FUENTES | null, dueno: boolean): readonly string[] {
  const op = operacion(A, "VENDER", 100n, "4613.27");
  const simulacion = simularOperacion(ESTADO, op, CONTEXTO);
  const precioEscrito = clave === null || clave === "ULTIMO_CIERRE" || clave === "SIN_CIERRE" ? null : { precio: D("4600"), cierreFecha: FECHA_CIERRE };
  if (dueno) {
    // E2' B3: las notas del dueño salen de `aVistaDueno` (la respuesta de la familia ya no tiene rama del dueño).
    if (!simulacion.ok) throw new Error("se esperaba una simulación válida");
    return aVistaDueno({ simulacion: simulacion.simulacion, instrumentoId: idDe(A), precioEscrito, verificado: clave === null ? null : verificado(clave), decision: aVistaDecision(compra(), null), avisoPunta: undefined, condiciones: "c", senales: null }).notas;
  }
  const r = aRespuestaSimulacion(simulacion, idDe(A), ESTADO.posiciones, "ESCRITA", null, precioEscrito, null);
  if (!r.ok) throw new Error("se esperaba una simulación válida");
  return r.vista.notas;
}
const fuentesDe = (clave: keyof typeof FUENTES, dueno: boolean) => {
  const f = FUENTES[clave]!;
  const yahoo = f.fuente === "YAHOO" ? { instante: new Date(f.instanteBarra!) } : null;
  // El cierre con otra fuente («bvc»): «Fuente yahoo» del cierre no es el rótulo del precio y no debe confundir la búsqueda de «yahoo».
  const cierre = { precio: D("4560.5"), fecha: new Date("2027-03-25T00:00:00.000Z"), fuente: "bvc", traidoEn: new Date("2027-03-25T22:05:00.000Z") };
  return aVistaPractica(entradaCompleta({ cierre, precioEscrito: f.fuente === "YAHOO" || f.fuente === "ESCRITO_TRII" ? D("4600") : null, ...(yahoo === null ? {} : { yahoo }) }), dueno);
};

describe("pestaña técnica · las notas del precio", () => {
  it("YAHOO: «Yahoo» con la hora de la barra, y las notas dicen «el precio de Yahoo», nunca «escrito»", () => {
    const n = notasDe("YAHOO", true);
    expect(n[0]).toBe("Valorado con el precio de Yahoo de las 15:26: $ 4.600, no con el cierre del 12-mar-2027.");
    expect(n).toContain("Los escenarios a 12 meses parten de la historia de cierres; el precio de Yahoo solo cuenta en el valor de partida si la especie no tiene historia de cierres.");
    expect(n.join("\n")).not.toMatch(/escrit|trii Pro/i);
  });

  it("YAHOO de otro día: dice la fecha y la hora de la barra, en el formato de las condiciones", () => {
    expect(notasDe("YAHOO_OTRO_DIA", true)[0]).toBe("Valorado con el precio de Yahoo del 25-mar-2027 14:00 COT: $ 4.600, no con el cierre del 12-mar-2027.");
  });

  it("ESCRITO_TRII: como hoy", () => {
    const n = notasDe("ESCRITO_TRII", true);
    expect(n[0]).toBe("Valorado con el precio escrito: $ 4.600 (trii Pro), no con el cierre del 12-mar-2027.");
    expect(n).toContain("Los escenarios a 12 meses parten de la historia de cierres; el precio escrito solo cuenta en el valor de partida si la especie no tiene historia de cierres.");
    expect(n.join("\n")).not.toMatch(/yahoo/i);
  });

  it("ULTIMO_CIERRE y SIN_CIERRE: como hoy (la nota de siempre, sin Yahoo ni «escrito»)", () => {
    const sin = notasDe(null, true);
    for (const f of ["ULTIMO_CIERRE", "SIN_CIERRE"] as const) {
      expect(notasDe(f, true)).toEqual(sin);
      expect(notasDe(f, true).join("\n")).not.toMatch(/yahoo|escrit/i);
    }
  });

  it("la FAMILIA no cambia ni un byte: con o sin fuente verificada, igual que hoy", () => {
    for (const f of ["YAHOO", "YAHOO_OTRO_DIA", "ESCRITO_TRII"] as const) {
      const hoy = JSON.stringify(notasDe(f === "ESCRITO_TRII" ? "ESCRITO_TRII" : f, false));
      expect(hoy).toContain("Valorado con el precio escrito: $ 4.600 (trii Pro)");
      expect(hoy).not.toMatch(/yahoo/i);
    }
  });
});

describe("pestaña práctica · los rótulos del precio", () => {
  it("YAHOO: «Precio de Yahoo de las 15:26», y en toda la pestaña no queda «escrito» ni «trii Pro»", () => {
    const v = fuentesDe("YAHOO", true);
    expect(v.datos.fuentes.lineas).toContain("Precio de Yahoo de las 15:26");
    expect(v.datos.fuentes.lineasAccion).toContain("Precio de Yahoo de las 15:26");
    expect(v.limite.lineas).toContain("+0,29 % frente al precio de Yahoo ($ 4.600)");
    expect(JSON.stringify(v)).not.toMatch(/escrit|trii Pro|escribió/i);
  });

  it("YAHOO de otro día: «Precio de Yahoo del 25-mar-2027 14:00 COT»", () => {
    expect(fuentesDe("YAHOO_OTRO_DIA", true).datos.fuentes.lineas).toContain("Precio de Yahoo del 25-mar-2027 14:00 COT");
  });

  it("ESCRITO_TRII: como hoy, con la hora de la simulación", () => {
    const v = fuentesDe("ESCRITO_TRII", true);
    expect(v.datos.fuentes.lineas).toContain("Precio de trii Pro escrito por usted a las 17:30");
    expect(JSON.stringify(v)).not.toMatch(/yahoo/i);
  });

  it("ULTIMO_CIERRE y SIN_CIERRE: sin rótulo de precio escrito ni de Yahoo", () => {
    for (const f of ["ULTIMO_CIERRE", "SIN_CIERRE"] as const) expect(JSON.stringify(fuentesDe(f, true))).not.toMatch(/yahoo|escrit|escribió/i);
  });

  it("la FAMILIA no cambia ni un byte aunque la entrada traiga la fuente de Yahoo", () => {
    const con = entradaCompleta({ precioEscrito: D("4600"), yahoo: { instante: new Date(BARRA_HOY) } });
    const sin = entradaCompleta({ precioEscrito: D("4600") });
    expect(JSON.stringify(aVistaPractica(con, false))).toBe(JSON.stringify(aVistaPractica(sin, false)));
    expect(JSON.stringify(aVistaPractica(sin, false))).toContain("Precio de trii Pro escrito por usted a las 17:30 (no se guarda)");
  });
});
