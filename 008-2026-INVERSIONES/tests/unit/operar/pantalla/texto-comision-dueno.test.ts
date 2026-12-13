// D-039 fase 2 · E1 · el texto de la comisión del DUEÑO no lleva el conteo de órdenes de su historia (decisión de Fábrica, 17:50): con estado ESTIMADA dice «estimada con su
// historia; la tarifa real puede ser distinta · con sus órdenes de compra» (o «de venta»), sin número; con TARIFA y SIN_HISTORIA es el mismo de la familia (no llevan conteo).
// La familia sigue con `textoComision`. Prueba de AUSENCIA: dos comisiones que solo difieren en `ordenesBase` dan el mismo texto. Datos inventados.
import { describe, expect, it } from "vitest";
import { aVistaDueno } from "@/app/operar/serializar-dueno";
import { simularOperacion } from "@/operar/simulador/simular";
import { textoComision, textoComisionDueno } from "@/operar/simulador/textos";
import type { ComisionEstimada, Simulacion } from "@/operar/simulador/tipos";
import { A, CONTEXTO, ESTADO, SIN_HISTORIA, D, exito, operacion } from "../simulador/apoyo/estado.ficticio";
import { tarifa } from "../tarifa/apoyo/tarifa.ficticio";
import { aVistaDecision } from "@/app/operar/decision/vista";
import { compra } from "../decision/apoyo/calculos.ficticio";
import { conSenal, conUmbral, LISTA_COMPRA, senalesDueno, sinDato, umbralDe } from "../decision/apoyo/senales.ficticio";
import type { SenalesDueno } from "@/operar/guardadas/dto-dueno";

const PROHIBIDAS = [/\bcompre\b/i, /\bvenda\b/i, /\bconviene\b/i, /vale la pena/i];
const estimada = (lado: "COMPRA" | "VENTA", ordenesBase: number): ComisionEstimada => ({ estado: "ESTIMADA", lado, valor: D("49.95"), ordenesBase });
const base = (): Simulacion => exito(simularOperacion(ESTADO, operacion(A, "COMPRAR", 3n, "4613.27"), CONTEXTO));
const vistaDe = (comision: ComisionEstimada, senales: SenalesDueno | null = null) => aVistaDueno({ simulacion: { ...base(), comision }, instrumentoId: operacion(A, "COMPRAR", 3n, "1").instrumentoId, precioEscrito: null, verificado: null, decision: aVistaDecision(compra(), null), avisoPunta: undefined, condiciones: "c", senales });
// Cambio por spec (D-039, E3'): la señal 2 con tarifa es SIN_AVISO con su umbral (antes INFORMATIVA); el total y el pct son los mismos de antes.
const COMISION_V2 = conUmbral("comision", "SIN_AVISO", { total: "150.0000", pct: "0.31185031", cantidadDesde: { tipo: "DESDE", cantidad: "30" } }, umbralDe("1", "%"));
const CON_TARIFA = senalesDueno(conSenal(LISTA_COMPRA, COMISION_V2)) as unknown as SenalesDueno;
const SIN_TARIFA = senalesDueno(LISTA_COMPRA.map((l) => (l.clave === "comision" ? sinDato("comision", "TARIFA") : l))) as unknown as SenalesDueno;
/** D7 (E2'): el texto de la comisión de la VISTA del dueño sale de la señal 2, no del conteo de órdenes del simulador. */
const textoDueno = (c: ComisionEstimada): string => vistaDe(c, CON_TARIFA).comision.texto;
const directo = (c: ComisionEstimada): string => textoComisionDueno(c);

describe("el texto de la comisión del dueño · ausencia del conteo", () => {
  it("D7: dos ESTIMADA que solo difieren en `ordenesBase` dan el mismo texto en la vista, en compra y en venta, y ninguno lleva dígitos", () => {
    for (const lado of ["COMPRA", "VENTA"] as const) {
      const textos = [1, 2, 3, 47, 1000].map((n) => textoDueno(estimada(lado, n)));
      expect(new Set(textos).size, lado).toBe(1);
      expect(textos[0]).not.toMatch(/\d/);
    }
  });
  it("D7: la vista dice «calculada con su tarifa de Trii» con la señal 2 y «sin dato» sin ella, sea cual sea la estimación del simulador", () => {
    for (const c of [estimada("COMPRA", 3), estimada("VENTA", 1), { estado: "SIN_HISTORIA" } as ComisionEstimada]) {
      expect(vistaDe(c, CON_TARIFA).comision).toEqual({ fuente: "TARIFA", valor: expect.stringMatching(/^\$ /), texto: "calculada con su tarifa de Trii" });
      expect(vistaDe(c, SIN_TARIFA).comision).toEqual({ fuente: "SIN_TARIFA", valor: null, texto: "sin dato" });
      expect(vistaDe(c, null).comision.texto).toBe("sin dato");
    }
  });
  it("la función `textoComisionDueno` sigue con la frase decidida (con «de compra» o «de venta», sin dígitos)", () => {
    expect(directo(estimada("COMPRA", 3))).toBe("estimada con su historia; la tarifa real puede ser distinta · con sus órdenes de compra");
    expect(directo(estimada("VENTA", 1))).toBe("estimada con su historia; la tarifa real puede ser distinta · con sus órdenes de venta");
    expect(directo(estimada("COMPRA", 12))).not.toMatch(/\d/);
  });
  it("la familia sigue con el conteo (`textoComision` no cambia)", () => {
    expect(textoComision(estimada("COMPRA", 3))).toBe("estimada con su historia; la tarifa real puede ser distinta · con 3 órdenes de compra");
    expect(textoComision(estimada("VENTA", 1))).toBe("estimada con su historia; la tarifa real puede ser distinta · con 1 orden de venta");
  });
  it("TARIFA y SIN_HISTORIA: la función del dueño dice lo mismo que la familia", () => {
    const conTarifa: ComisionEstimada = { estado: "TARIFA", lado: "COMPRA", valor: D("49.95"), tarifa: tarifa() as never };
    const sin: ComisionEstimada = { estado: "SIN_HISTORIA" };
    expect(directo(conTarifa)).toBe(textoComision(conTarifa));
    expect(directo(sin)).toBe(textoComision(sin));
  });
  it("barrido de palabras prohibidas sobre el texto del dueño", () => {
    for (const c of [estimada("COMPRA", 5), estimada("VENTA", 2), { estado: "SIN_HISTORIA" } as ComisionEstimada]) for (const p of PROHIBIDAS) expect(textoDueno(c), String(p)).not.toMatch(p);
  });
});
void SIN_HISTORIA;
