// E2' · MEDIO 1 de la revisión delta de React, con la condición de Fábrica (13:04) · el cliente no confía en el tipo: si CUALQUIER señal INFORMATIVA no cumple su forma (`valorCumpleForma`, la misma tabla
// de la fila), la pantalla muestra la línea de señales degradadas («Sin dato: las señales», la de `senales` null, D9). Nunca lanza y nunca sale un render a medias: o las seis líneas bien, o la línea degradada.
// Datos inventados (FICTICIA-*).
import { describe, expect, it } from "vitest";
import { aVistaDecision } from "@/app/operar/decision/vista";
import { aVistaSenales } from "@/app/operar/decision/vista-senales";
import { compra } from "./apoyo/calculos.ficticio";
import { comision, conSenal, LISTA_COMPRA, senalesDueno } from "./apoyo/senales.ficticio";

const CLAVES = ["dividendo", "comision", "no-perder", "ganancia-real", "tendencia", "puntas"] as const;
const roto = (clave: string, valor: unknown) => ({ clave, estado: "INFORMATIVA", valor, umbral: null, motivoSinDato: null });
const ver = (s: unknown) => aVistaSenales(s as never);

describe("una INFORMATIVA con un valor que no cumple su forma degrada TODAS las señales", () => {
  it.each(CLAVES)("%s con valor null: no lanza y la vista de las señales es la degradada (null, como `senales` null)", (clave) => {
    expect(ver(senalesDueno(conSenal(LISTA_COMPRA, roto(clave, null))))).toBeNull();
  });
  it.each(CLAVES)("%s con una clave de más: también la degradada", (clave) => {
    const buena = LISTA_COMPRA.find((l) => l.clave === clave) as { valor: Record<string, unknown> };
    expect(ver(senalesDueno(conSenal(LISTA_COMPRA, roto(clave, { ...buena.valor, extra: "x" }))))).toBeNull();
  });
  it("las cifras de la zona degradan igual: «Paga: sin dato», sin desglose, aunque la comisión esté bien formada y lo roto sea otra señal", () => {
    const d = aVistaDecision(compra(), senalesDueno(conSenal(LISTA_COMPRA, roto("tendencia", null))));
    expect(d.cifras.find((c) => c.clave === "paga")!.texto).toBe("Paga: sin dato");
    expect(d.cifras.some((c) => c.clave === "desglose")).toBe(false);
    expect(d.cifras).toEqual(aVistaDecision(compra(), null).cifras);
  });
  it("control: las seis bien formadas salen completas, sin degradar", () => {
    const v = ver(senalesDueno(LISTA_COMPRA))!;
    expect(v.lineas).toHaveLength(6);
    expect(v.lineas.every((l) => l.estado === "INFORMATIVA")).toBe(true);
    expect(aVistaDecision(compra(), senalesDueno(conSenal(LISTA_COMPRA, comision()))).cifras.find((c) => c.clave === "paga")!.texto).toBe("Paga $ 48.250");
  });
  it("un SIN_DATO de verdad (no es INFORMATIVA) no degrada: la línea sale «Sin dato» y las otras cinco siguen", () => {
    const v = ver(senalesDueno(conSenal(LISTA_COMPRA, { clave: "puntas", estado: "SIN_DATO", valor: null, umbral: null, motivoSinDato: "PUNTAS_NO_ESCRITAS" })))!;
    expect(v.lineas.filter((l) => l.estado === "INFORMATIVA")).toHaveLength(5);
  });
});

// Ronda 6 · MEDIO de React: la regla completa es «cada línea es SIN_DATO, o es INFORMATIVA con forma válida»; cualquier otro estado, una lista que no es arreglo o una historia mal formada degradan.
describe("ronda 6 · estado desconocido, sin lista o historia mal formada: degradan igual que `senales` null", () => {
  it.each(CLAVES)("%s con un estado que no es de la lista (\"OTRO\") y valor null: no lanza y degrada", (clave) => {
    const rota = { clave, estado: "OTRO", valor: null, umbral: null, motivoSinDato: null };
    expect(() => ver(senalesDueno(conSenal(LISTA_COMPRA, rota)))).not.toThrow();
    expect(ver(senalesDueno(conSenal(LISTA_COMPRA, rota)))).toBeNull();
  });
  it("señales sin `lista` (o con una lista que no es un arreglo): no lanza y degrada", () => {
    for (const lista of [undefined, null, "x", { length: 6 }]) {
      const s = { ...senalesDueno(LISTA_COMPRA), lista } as never;
      expect(() => ver(s), String(lista)).not.toThrow();
      expect(ver(s), String(lista)).toBeNull();
    }
  });
  it.each([
    ["sin historia", undefined],
    ["historia null", null],
    ["usados negativo", { usados: -1, noVerificados: 0 }],
    ["usados fraccionario", { usados: 1.5, noVerificados: 0 }],
    ["noVerificados de texto", { usados: 3, noVerificados: "2" }],
    ["noVerificados NaN", { usados: 3, noVerificados: Number.NaN }],
    ["noVerificados Infinity", { usados: 3, noVerificados: Number.POSITIVE_INFINITY }],
    ["noVerificados fuera de lo seguro", { usados: 3, noVerificados: Number.MAX_SAFE_INTEGER + 1 }],
    ["falta `usados`", { noVerificados: 0 }],
    ["falta `noVerificados`", { usados: 3 }],
  ])("historia mal formada (%s): degrada", (_n, historia) => {
    const s = { ...senalesDueno(LISTA_COMPRA), historia } as never;
    expect(() => ver(s)).not.toThrow();
    expect(ver(s)).toBeNull();
  });
  it("las cifras de la zona degradan igual con una línea de estado desconocido", () => {
    const rota = { clave: "tendencia", estado: "OTRO", valor: null, umbral: null, motivoSinDato: null };
    const d = aVistaDecision(compra(), senalesDueno(conSenal(LISTA_COMPRA, rota)));
    expect(d.cifras).toEqual(aVistaDecision(compra(), null).cifras);
  });
  it("control: una historia con ceros (usados 0, noVerificados 0) y las seis bien formadas NO degrada", () => {
    expect(ver({ ...senalesDueno(LISTA_COMPRA), historia: { usados: 0, noVerificados: 0 } } as never)).not.toBeNull();
  });
});
