// E2' · ts #4 · cada motivo de «sin dato», por señal, dice SU texto: el de la línea «Sin dato: …» de la vista principal (`principal`, solo nombres) y el del final del detalle (`sinDato`, con el motivo). La línea de la señal en sí no lleva el motivo y aquí no se afirma. Los textos se fijan aquí LITERALES
// (no se leen de textos-senales.ts): intercambiar dos motivos en la vista cae. Datos inventados.
import { describe, expect, it } from "vitest";
import { aVistaSenales } from "@/app/operar/decision/vista-senales";
import { MOTIVOS_SIN_DATO } from "@/operar/senales/tipos";
import { LISTA_COMPRA, senalesDueno, sinDato } from "./apoyo/senales.ficticio";

type Par = readonly [clave: string, nombre: string, motivo: string, frase: string];
const PARES: readonly Par[] = [
  ["dividendo", "dividendo", "SIN_DECRETO", "decretos no cargados"],
  ["dividendo", "dividendo", "PROXIMA_EX_SIN_EFECTIVO", "la próxima fecha ex no trae dividendo en efectivo"],
  ["dividendo", "dividendo", "SIN_UMBRALES", "no hay umbrales configurados"],
  ["comision", "comisión", "TARIFA", "falta la tarifa de Trii"],
  ["comision", "comisión", "SIN_UMBRALES", "no hay umbrales configurados"],
  ["no-perder", "para no perder", "TARIFA", "falta la tarifa de Trii"],
  ["no-perder", "para no perder", "TARIFA_INVIABLE", "la tarifa se come todo el valor de la orden"],
  ["no-perder", "para no perder", "AJUSTE_NO_CIERRA", "no se pudo calcular el precio"],
  ["no-perder", "para no perder", "COSTO", "no hay costo de la posición"],
  ["no-perder", "para no perder", "CANTIDAD_SOBRE_LO_TENIDO", "la orden vende más acciones de las que tiene"],
  ["ganancia-real", "ganancia real", "TARIFA", "falta la tarifa de compra o de venta de Trii"],
  ["ganancia-real", "ganancia real", "COSTO", "no hay costo de la posición"],
  ["ganancia-real", "ganancia real", "CANTIDAD_SOBRE_LO_TENIDO", "la orden vende más acciones de las que tiene"],
  ["tendencia", "tendencia", "HISTORIA_INSUFICIENTE", "historia insuficiente: menos de 250 cierres"],
  ["puntas", "puntas", "PUNTAS_NO_ESCRITAS", "no las escribió"],
  ["puntas", "puntas", "FALTA_UNA", "escribió solo una"],
  ["puntas", "puntas", "NO_VALIDA", "no son válidas, se ignoraron"],
  ["puntas", "puntas", "COMPRA_MAYOR_QUE_VENTA", "la compra es mayor que la venta, se ignoraron"],
  ["puntas", "puntas", "HORA_NO_VALIDA", "la hora no es válida, se ignoraron"],
  ["puntas", "puntas", "SIN_UMBRALES", "no hay umbrales configurados"],
];
const con = (clave: string, motivo: string) => senalesDueno(LISTA_COMPRA.map((l) => (l.clave === clave ? sinDato(clave, motivo) : l)));

describe("el texto de cada motivo de «sin dato», por clave", () => {
  it("la tabla cubre todos los pares clave × motivo de MOTIVOS_SIN_DATO de las seis señales del dueño (más SIN_DECRETO con posición, abajo)", () => {
    const seis = ["dividendo", "comision", "no-perder", "ganancia-real", "tendencia", "puntas"] as const;
    const esperados = seis.flatMap((c) => (MOTIVOS_SIN_DATO[c] as readonly string[]).map((m) => `${c}:${m}`)).sort();
    expect(PARES.map(([c, , m]) => `${c}:${m}`).sort()).toEqual(esperados);
  });
  it.each(PARES)("%s · %s · %s: «Sin dato: <nombre>» a la vista y «<nombre>, <motivo>» al final del detalle", (clave, nombre, motivo, frase) => {
    const v = aVistaSenales(con(clave, motivo))!;
    expect(v.principal).toBe(`Sin dato: ${nombre}`);
    expect(v.sinDato).toBe(`Sin dato: ${nombre}, ${frase}`);
  });
  it("SIN_DECRETO con posición dice «sin decreto registrado» (D2)", () => {
    expect(aVistaSenales(con("dividendo", "SIN_DECRETO"), true)!.sinDato).toBe("Sin dato: dividendo, sin decreto registrado");
  });
  it("un motivo que ninguna lista conoce ya no se lee (E3' · T6, decisión A de Fábrica): las señales se degradan; «sin motivo registrado» queda solo para la señal ausente de la lista (#13)", () => {
    expect(aVistaSenales(con("comision", "NO_EXISTE"))).toBeNull();
    expect(aVistaSenales(senalesDueno(LISTA_COMPRA.filter((l) => l.clave !== "comision")))!.sinDato).toBe("Sin dato: comisión, sin motivo registrado");
  });
});
