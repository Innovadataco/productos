// E2' · centavos de la comisión del dueño: la misma cifra, con un solo formato, en la señal 2, en el desglose y en lo que entra en «Paga» o «Recibe» (Fábrica 11:36, punto 7).
// La orden de la compra ficticia vale $ 48.100; la comisión con centavos es $ 49,95. Datos inventados (FICTICIA-*).
import { describe, expect, it } from "vitest";
import { aVistaDecision } from "@/app/operar/decision/vista";
import { aVistaSenales } from "@/app/operar/decision/vista-senales";
import { aVistaDueno } from "@/app/operar/serializar-dueno";
import { simularOperacion } from "@/operar/simulador/simular";
import { A, CONTEXTO, ESTADO, idDe, operacion } from "../simulador/apoyo/estado.ficticio";
import { compra, venta } from "./apoyo/calculos.ficticio";
import { conSenal, conUmbral, LISTA_COMPRA, LISTA_VENTA, senalesDueno, umbralDe } from "./apoyo/senales.ficticio";
import { ochoConValor, senalesDuenoV3, VALOR_OCHO_VENTA } from "./apoyo/senales-v3.ficticio";

const COMISION = "$ 49,95";
// Cambio por spec (D-039, E3'): la comisión del dueño ya no sale INFORMATIVA; con la fila de umbrales es SIN_AVISO con su umbral. El total y el pct son los mismos de antes: las cifras esperadas no cambian.
const conCentavos = (total: string) => conUmbral("comision", "SIN_AVISO", { total, pct: "0.10384615", cantidadDesde: { tipo: "DESDE", cantidad: "30" } }, umbralDe("1", "%"));
const cifra = (v: ReturnType<typeof aVistaDecision>, clave: string) => v.cifras.find((c) => c.clave === clave)?.texto ?? "";
const lineaSenal2 = (s: ReturnType<typeof senalesDueno>) => aVistaSenales(s)!.lineas.find((l) => l.clave === "comision")!.texto;
const comisionDeLaVista = (s: ReturnType<typeof senalesDueno>): string => {
  const op = operacion(A, "COMPRAR", 3n, "4613.27");
  const sim = simularOperacion(ESTADO, op, CONTEXTO);
  if (!sim.ok) throw new Error("se esperaba ok");
  return aVistaDueno({ simulacion: sim.simulacion, instrumentoId: idDe(A), precioEscrito: null, verificado: null, decision: aVistaDecision(compra(), null), avisoPunta: undefined, condiciones: "c", senales: s }).comision.valor ?? "";
};

describe("la comisión con centavos es la misma cifra en las tres partes de la pantalla del dueño", () => {
  it.each(["49.95", "49.9500", "49.950"])("COMPRA, total %s: señal 2, desglose y «Paga» (48.100 + 49,95) con un solo formato", (total) => {
    const s = senalesDueno(conSenal(LISTA_COMPRA, conCentavos(total)));
    const v = aVistaDecision(compra(), s);
    expect(lineaSenal2(s)).toContain(`Comisión (tarifa de Trii): ${COMISION},`);
    expect(cifra(v, "desglose")).toContain(`comisión ${COMISION} (`);
    expect(cifra(v, "paga")).toBe("Paga $ 48.149,95");
    expect(comisionDeLaVista(s)).toBe(COMISION);
  });
  it.each(["49.95", "49.9500"])("VENTA, total %s: señal 2 y «Recibe» (48.100 − 49,95) con un solo formato", (total) => {
    const s = senalesDueno(conSenal(LISTA_VENTA, conCentavos(total)));
    const v = aVistaDecision(venta(), s);
    expect(lineaSenal2(s)).toContain(`Comisión (tarifa de Trii): ${COMISION},`);
    expect(cifra(v, "recibe")).toBe("Recibe $ 48.050,05");
  });
  it("el medio centavo sube igual en todas partes (49,955 se dice $ 49,96 en las tres)", () => {
    const s = senalesDueno(conSenal(LISTA_COMPRA, conCentavos("49.955")));
    const v = aVistaDecision(compra(), s);
    expect(lineaSenal2(s)).toContain("$ 49,96,");
    expect(cifra(v, "desglose")).toContain("comisión $ 49,96 (");
    expect(cifra(v, "paga")).toBe("Paga $ 48.149,96"); // 48.100 + 49,955 = 48.149,955 → sube al centavo
    expect(comisionDeLaVista(s)).toBe("$ 49,96");
  });
  it("VENTA: el medio centavo (49,955) sube a $ 49,96 UNA vez y «Recibe» usa ese valor: $ 48.100 − 49,96 = $ 48.050,04", () => {
    // B5: la línea del escenario sale de la 8, cuya referencia (lo que recibe hoy) es la MISMA cifra que «Recibe» (la 8 usa la comisión de la señal 2 a centavos)
    const s = senalesDuenoV3([...conSenal(LISTA_VENTA, conCentavos("49.955")), ochoConValor({ ...VALOR_OCHO_VENTA, referencia: "48050.04" })]);
    const v = aVistaDecision(venta(), s);
    expect(lineaSenal2(s)).toContain("$ 49,96,");
    expect(cifra(v, "recibe")).toBe("Recibe $ 48.050,04");
    expect(cifra(v, "escenario")).toContain("$ 48.050,04");
    expect(comisionDeLaVista(s)).toBe("$ 49,96");
  });
  it("COMPRA: «Paga» suma la comisión ya redondeada (48.100 + 49,96), no la de cuatro decimales", () => {
    const s = senalesDueno(conSenal(LISTA_COMPRA, conCentavos("49.9549")));
    expect(cifra(aVistaDecision(compra(), s), "paga")).toBe("Paga $ 48.149,95");
    expect(cifra(aVistaDecision(compra(), senalesDueno(conSenal(LISTA_COMPRA, conCentavos("49.9551")))), "paga")).toBe("Paga $ 48.149,96");
  });
});
