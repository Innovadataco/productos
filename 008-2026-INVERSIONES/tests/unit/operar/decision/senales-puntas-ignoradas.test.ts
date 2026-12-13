// E2' · la señal 7 y el aviso de «punta ignorada» (Fábrica 12:07): el aviso NO se suprime nunca; la señal 7 sigue SIN_DATO con su motivo, en el detalle. Datos inventados (FICTICIA-*).
import { describe, expect, it } from "vitest";
import { aVistaSenales } from "@/app/operar/decision/vista-senales";
import * as moduloVistaSenales from "@/app/operar/decision/vista-senales";
import { LISTA_COMPRA, senalesDueno, sinDato } from "./apoyo/senales.ficticio";

const conMotivo = (motivo: string) => senalesDueno(LISTA_COMPRA.map((l) => (l.clave === "puntas" ? sinDato("puntas", motivo) : l)));
const MOTIVOS = ["NO_VALIDA", "COMPRA_MAYOR_QUE_VENTA", "HORA_NO_VALIDA", "FALTA_UNA", "PUNTAS_NO_ESCRITAS"];

describe("la señal 7 con la punta ignorada", () => {
  it.each(MOTIVOS)("%s: la línea de la señal 7 es SIN_DATO y su motivo se dice en el detalle", (motivo) => {
    const v = aVistaSenales(conMotivo(motivo))!;
    expect(v.lineas.find((l) => l.clave === "puntas")!.estado).toBe("SIN_DATO");
    expect(v.sinDato).toMatch(/puntas, /);
    expect(v.principal).toContain("puntas");
  });
  it("la vista de las señales no decide nada sobre el aviso de punta: no exporta una regla de supresión", () => {
    expect(Object.keys(moduloVistaSenales).filter((k) => /Ignorad/i.test(k))).toEqual([]);
  });
});
