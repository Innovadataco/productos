// E3' T3fix · D7: la comisión del dueño sale SOLO de la señal 2 y por LISTA BLANCA: TARIFA únicamente si la señal está en AVISO o SIN_AVISO y trae su valor.
// Todo lo demás (no está, SIN_DATO con cualquier motivo, señales null, INFORMATIVA, un estado inesperado, un valor sin total) da SIN_TARIFA «sin dato». Falla cerrado. Datos inventados.
import { describe, expect, it } from "vitest";
import { aVistaDueno } from "@/app/operar/serializar-dueno";
import { simularOperacion } from "@/operar/simulador/simular";
import type { SenalesDueno } from "@/operar/guardadas/dto-dueno";
import { aVistaDecision } from "@/app/operar/decision/vista";
import { compra } from "../decision/apoyo/calculos.ficticio";
import { A, CONTEXTO, ESTADO, exito, operacion } from "../simulador/apoyo/estado.ficticio";
import { LISTA_COMPRA, LISTA_CON_TABLA, comisionAviso, comisionSinAviso, conSenal, senalesDueno, sinDato } from "../decision/apoyo/senales.ficticio";

const simulacion = exito(simularOperacion(ESTADO, operacion(A, "COMPRAR", 3n, "4613.27"), CONTEXTO));
const comisionDe = (senales: SenalesDueno | null) =>
  aVistaDueno({ simulacion, instrumentoId: operacion(A, "COMPRAR", 3n, "1").instrumentoId, precioEscrito: null, verificado: null, decision: aVistaDecision(compra(), null), avisoPunta: undefined, condiciones: "c", senales }).comision;
const SIN_TARIFA = { fuente: "SIN_TARIFA", valor: null, texto: "sin dato" };
/** Señales armadas a mano (sin pasar por la copia del DTO) para los estados que la copia no deja pasar. */
const aMano = (comision: unknown): SenalesDueno => ({ version: "senales-v2", lista: LISTA_CON_TABLA.map((l) => (l.clave === "comision" ? comision : l)), historia: { usados: 1, noVerificados: 0 } }) as unknown as SenalesDueno;

describe("D7 · la comisión del dueño por lista blanca", () => {
  it("AVISO con su valor: TARIFA con los centavos exactos", () => {
    expect(comisionDe(senalesDueno(conSenal(LISTA_CON_TABLA, comisionAviso())))).toEqual({ fuente: "TARIFA", valor: "$ 800", texto: "calculada con su tarifa de Trii" });
  });
  it("SIN_AVISO con su valor: TARIFA", () => {
    expect(comisionDe(senalesDueno(LISTA_CON_TABLA))).toMatchObject({ fuente: "TARIFA", valor: "$ 164" });
  });
  it("SIN_DATO con el motivo TARIFA (hay fila, falta la tarifa): SIN_TARIFA", () => {
    expect(comisionDe(senalesDueno(conSenal(LISTA_CON_TABLA, { ...sinDato("comision", "TARIFA"), umbral: { valor: "1", unidad: "%" } })))).toEqual(SIN_TARIFA);
  });
  it("SIN_DATO con el motivo SIN_UMBRALES (sin fila): SIN_TARIFA", () => {
    expect(comisionDe(senalesDueno(conSenal(LISTA_CON_TABLA, sinDato("comision", "SIN_UMBRALES"))))).toEqual(SIN_TARIFA);
  });
  it("INFORMATIVA (la forma vieja, ya no se produce): SIN_TARIFA, no TARIFA", () => {
    expect(comisionDe(senalesDueno(LISTA_COMPRA))).toEqual(SIN_TARIFA);
  });
  it("señales null: SIN_TARIFA", () => {
    expect(comisionDe(null)).toEqual(SIN_TARIFA);
  });
  it("la lista sin la señal de la comisión: SIN_TARIFA", () => {
    const sin = { version: "senales-v2", lista: LISTA_CON_TABLA.filter((l) => l.clave !== "comision"), historia: { usados: 1, noVerificados: 0 } } as unknown as SenalesDueno;
    expect(comisionDe(sin)).toEqual(SIN_TARIFA);
  });
  it("un estado inesperado, aunque traiga valor: SIN_TARIFA", () => {
    for (const estado of ["RARO", "", "aviso", "SIN_AVISO ", null, undefined, 7]) {
      expect(comisionDe(aMano({ ...comisionSinAviso(), estado })), String(estado)).toEqual(SIN_TARIFA);
    }
  });
  it("AVISO o SIN_AVISO sin valor, o con un valor sin total de texto: SIN_TARIFA, sin lanzar", () => {
    for (const estado of ["AVISO", "SIN_AVISO"]) {
      for (const valor of [null, undefined, {}, { total: null }, { total: 164 }]) {
        expect(comisionDe(aMano({ ...comisionSinAviso(), estado, valor })), `${estado} ${JSON.stringify(valor)}`).toEqual(SIN_TARIFA);
      }
    }
  });
});
