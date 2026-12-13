// S-PUNTA · la vista de la decisión con la punta: un bloque APARTE (`punta`), con el spread rotulado «punta escrita por usted en trii,
// <hora si la da>» y el costo del spread como medio spread por lado, aparte de la comisión. Sin punta, la vista es la de siempre (sin la clave).
import { describe, expect, it } from "vitest";
import { TEXTOS } from "@/app/operar/decision/textos";
import type { Punta } from "@/operar/decision/punta";
import { compra, D, venta } from "./apoyo/calculos.ficticio";
import { vistaDe } from "./apoyo/senales-del-motor.ficticio";

const PUNTA: Punta = { compra: D("1295"), venta: D("1305"), hora: "10:35" };

describe("aVistaDecision con punta (D5: el bloque propio S-PUNTA ya no sale; la punta la dice la señal 7)", () => {
  it("con punta o sin ella, la vista no trae la clave `punta` y las secciones son las mismas", () => {
    for (const r of [compra({ punta: PUNTA }), compra({ punta: { ...PUNTA, hora: null } }), venta("61250", { punta: PUNTA }), compra({ tarifas: {}, punta: PUNTA })]) {
      const v = vistaDe(r);
      expect("punta" in v).toBe(false);
      expect(v.secciones.map((s) => s.clave)).toEqual(["probabilidad"]);
    }
  });
  it("con punta, la vista no dice el spread ni «Costo del spread» ni «punta escrita por usted»", () => {
    const t = JSON.stringify(vistaDe(compra({ punta: PUNTA })));
    expect(t).not.toMatch(/Costo del spread|punta escrita por usted|medio spread|Spread/);
  });
  it("control: las claves del bloque S-PUNTA ya no existen en TEXTOS (el diff e1538348d..21b4683ed las quitó); si una vuelve, cae", () => {
    const RETIRADAS = ["PUNTA", "R_PUNTA", "R_SPREAD", "R_COSTO_SPREAD", "punta", "spread", "rotuloPunta", "costoSpread"];
    for (const k of RETIRADAS) expect(Object.keys(TEXTOS), k).not.toContain(k);
    expect(Object.keys(TEXTOS)).toContain("DIVIDENDO"); // el control de que la lista de claves se lee bien: las que sí quedan están
  });
});

describe("lenguaje de la punta", () => {
  it("los textos nuevos del formulario tampoco", async () => {
    const { prohibidasEn } = await import("../informe/lenguaje");
    const { TEXTOS_SIMULADOR, PUNTA_IGNORADA } = await import("@/app/operar/textos-simulador");
    const nuevos = [TEXTOS_SIMULADOR.MAS_DATOS, TEXTOS_SIMULADOR.PUNTA_COMPRA, TEXTOS_SIMULADOR.PUNTA_VENTA, TEXTOS_SIMULADOR.PUNTA_HORA, TEXTOS_SIMULADOR.AYUDA_PUNTA, ...Object.values(PUNTA_IGNORADA)];
    expect(nuevos.flatMap(prohibidasEn)).toEqual([]);
  });
});
