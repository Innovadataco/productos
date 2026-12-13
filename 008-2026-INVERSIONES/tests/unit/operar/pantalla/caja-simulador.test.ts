// @vitest-environment jsdom
// La caja del simulador «¿Y si…?» es el saldo que el dueño escribe (el de Trii), no la certificada por Acciones & Valores,
// que puede ser otra cosa (y salir negativa). El formulario lo dice, y la respuesta dice de dónde sale la caja y, si es la
// de A&V y es negativa, lo avisa. Datos inventados (FICTICIA-*, 2027).
import { createElement } from "react";
import { describe, expect, it } from "vitest";
import { aRespuestaSimulacion, AVISO_CAJA_AV_NEGATIVA, CAJA_ESCRITA, CAJA_SIN_CERTIFICACION, textoCajaCertificada } from "@/app/operar/serializar-simulacion";
import { Simulador } from "@/app/operar/Simulador";
import { TEXTOS_SIMULADOR as T } from "@/app/operar/textos-simulador";
import { simularOperacion } from "@/operar/simulador/simular";
import type { EstadoSimulado } from "@/operar/simulador/tipos";
import { prohibidasEn } from "../informe/lenguaje";
import { montar } from "../../graficas/dom";
import { A, B, CONTEXTO, D, ESTADO, idDe, operacion } from "../simulador/apoyo/estado.ficticio";

describe("D-039 · el formulario ya no pide el saldo: la caja es siempre la certificada por A&V", () => {
  it("no hay campo, rótulo ni ayuda del saldo, ni los textos lo ofrecen", async () => {
    expect(Object.keys(T)).not.toContain("SALDO");
    expect(Object.keys(T)).not.toContain("AYUDA_SALDO");
    expect(Object.keys(T)).not.toContain("AYUDA_SALDO_CORTA");
    const m = montar();
    try {
      await m.pintar(createElement(Simulador, { especies: [{ id: "id-ficticia-a", nemotecnico: "FICTICIA-A", cantidad: "1.237" }] }));
      expect(m.contenedor.querySelector("#sim-saldo")).toBeNull();
      expect(m.contenedor.querySelector("label[for=sim-saldo]")).toBeNull();
      expect(m.contenedor.querySelector("#sim-ayuda-saldo")).toBeNull();
      expect(m.contenedor.querySelector("#sim-mas-saldo")).toBeNull();
    } finally {
      m.desmontar();
    }
  });
});

describe("la respuesta dice de dónde sale la caja", () => {
  it("escrita: «el saldo que usted escribió, no la de Acciones & Valores»", () => {
    expect(CAJA_ESCRITA).toBe("Caja de la simulación: el saldo que usted escribió, no la de Acciones & Valores (no se guarda).");
  });

  it("de Acciones & Valores: dice que no es su saldo en Trii; sin certificación, que la caja es 0; ninguno manda a un campo que ya no existe", () => {
    expect(textoCajaCertificada("2027-03-12")).toBe("Caja certificada por Acciones & Valores al 12-mar-2027; no es su saldo en Trii.");
    expect(CAJA_SIN_CERTIFICACION).toBe("Sin certificación de Acciones & Valores: la caja de antes es 0.");
    for (const t of [textoCajaCertificada("2027-03-12"), CAJA_SIN_CERTIFICACION, AVISO_CAJA_AV_NEGATIVA]) expect(t).not.toMatch(/Su saldo disponible|Escríbalo|Escriba su saldo/);
  });

  it("si la caja de A&V es negativa, lo avisa; con el saldo escrito no avisa (aunque sea 0)", () => {
    const negativa: EstadoSimulado = { ...ESTADO, caja: D("-6202.92") };
    const op = operacion(A, "COMPRAR", 3n, "4613.27");
    const deAV = aRespuestaSimulacion(simularOperacion(negativa, op, CONTEXTO), idDe(A), negativa.posiciones, new Date(Date.UTC(2027, 2, 12)));
    expect(deAV.ok && deAV.vista.avisos).toContain(AVISO_CAJA_AV_NEGATIVA);
    expect(AVISO_CAJA_AV_NEGATIVA).toBe("La caja certificada por Acciones & Valores es negativa y no es su saldo en Trii.");
    const escrita = aRespuestaSimulacion(simularOperacion({ ...ESTADO, caja: D("0") }, op, CONTEXTO), idDe(A), ESTADO.posiciones, "ESCRITA");
    expect(escrita.ok && escrita.vista.avisos).not.toContain(AVISO_CAJA_AV_NEGATIVA);
    const positiva = aRespuestaSimulacion(simularOperacion(ESTADO, operacion(B, "VENDER", 1n, "11.71"), CONTEXTO), idDe(B), ESTADO.posiciones, new Date(Date.UTC(2027, 2, 12)));
    expect(positiva.ok && positiva.vista.avisos).not.toContain(AVISO_CAJA_AV_NEGATIVA);
  });

  it("ningún texto nuevo aconseja (candado de lenguaje con control positivo)", () => {
    expect(prohibidasEn("Le conviene su saldo.")).not.toEqual([]);
    for (const t of [CAJA_ESCRITA, CAJA_SIN_CERTIFICACION, AVISO_CAJA_AV_NEGATIVA, textoCajaCertificada("2027-03-12")]) expect(prohibidasEn(t)).toEqual([]);
  });
});

