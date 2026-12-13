import { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { prohibidasEn } from "../operar/informe/lenguaje";
import { claveDeAlerta, type Alerta, type BasePrecio, type Sentido, type TipoAlerta } from "@/alertas/tipos";
import { textoDeAlerta } from "@/alertas/texto";

// Candado: 008 informa; nunca recomienda comprar ni vender. Se corre el detector del informe sobre cada combinación.
const D = (v: string) => new Prisma.Decimal(v);
const TIPOS: readonly TipoAlerta[] = ["NIVEL_CRUZADO", "NIVEL_CERCA", "MOVIMIENTO_DIA", "CAIDA_PORTAFOLIO", "DATO_VIEJO", "FECHA_EX"];
const SENTIDOS: ReadonlyArray<Sentido | null> = ["BAJO", "SOBRE", null];
const BASES: ReadonlyArray<BasePrecio | null> = ["INTRADIA", "CIERRE", null];

function combinaciones(): Array<[string, Alerta]> {
  const salida: Array<[string, Alerta]> = [];
  for (const tipo of TIPOS) for (const sentido of SENTIDOS) for (const base of BASES) {
    for (const extra of [true, false]) {
      const datos = {
        nivel: D("100"), precio: D("95"), variacionPct: D(sentido === "SOBRE" ? "4" : "-4"), distanciaPct: extra ? D("1.5") : undefined,
        instante: extra ? new Date("2027-03-01T15:35:00Z") : undefined, conRetraso: extra, esFechaEx: extra,
        fechaEx: new Date("2027-03-03T00:00:00Z"), fechaPago: new Date("2027-04-15T00:00:00Z"), minutosDeEdad: 61, umbralMin: 50,
      };
      salida.push([`${tipo}/${sentido}/${base}/${extra}`, { clave: claveDeAlerta("2027-03-01", tipo, "FICTICIA-A", null, sentido), dia: "2027-03-01", tipo, instrumentoId: "FICTICIA-A", reglaId: null, sentido, base, datos }]);
    }
  }
  return salida;
}

describe("lenguaje de las alertas", () => {
  const todas = combinaciones();
  it("cubre tipo × sentido × base", () => {
    expect(todas).toHaveLength(TIPOS.length * SENTIDOS.length * BASES.length * 2);
  });
  it.each(todas)("%s no usa lenguaje de consejo ni dice «ahora»", (_n, a) => {
    const texto = textoDeAlerta(a, "FICTICIA-A");
    expect(texto.length).toBeGreaterThan(10);
    expect(prohibidasEn(texto)).toEqual([]);
    expect(texto).not.toMatch(/\bahora\b/i);
    expect(texto).not.toMatch(/\b(comprar|vender|mantener)\b/i);
  });
  // La etiqueta es de terceros: va entre « », y el texto FIJO de la alerta (todo lo demás) no puede recomendar.
  const HOSTILES = ["Acme Compre ya", "Oportunidad <img src=x onerror=alert(1)>", "Es buen momento: venda\nmantenga", "X» Compre ya «"];
  it.each(todas.flatMap(([n, a]) => HOSTILES.map((h) => [`${n} · ${h}`, a, h] as const)))("%s: el texto fijo no recomienda aunque la etiqueta sí", (_n, a, hostil) => {
    const texto = textoDeAlerta(a, hostil);
    expect(texto).not.toMatch(/[<>]/);
    const fijo = texto.replace(/«[^»]*»/g, "");
    expect(prohibidasEn(fijo)).toEqual([]);
    expect(fijo).not.toMatch(/\b(comprar|vender|mantener)\b/i);
  });
  // Las filas guardadas por el motor v1 (con o sin hora de dato) y por el v2 se leen con el mismo texto: ninguna dice «ahora»,
  // ninguna aconseja y ninguna habla de «20 minutos».
  const FILAS_DATO_VIEJO: ReadonlyArray<[string, Alerta["datos"]]> = [
    ["v1 sin hora de dato", { minutosDeEdad: 100, umbralMin: 50 }],
    ["v1 con hora de dato", { instante: new Date("2027-03-01T15:35:00Z"), minutosDeEdad: 61, umbralMin: 50 }],
    ["v2 con hora de dato", { instante: new Date("2027-03-01T15:35:00Z"), minutosDeEdad: 63, umbralMin: 62 }],
  ];
  it.each(FILAS_DATO_VIEJO)("dato viejo, fila %s: sin «ahora», sin consejo y sin «20 minutos»", (_n, datos) => {
    const texto = textoDeAlerta({ clave: claveDeAlerta("2027-03-01", "DATO_VIEJO", "FICTICIA-A", null, "RUEDA"), dia: "2027-03-01", tipo: "DATO_VIEJO", instrumentoId: "FICTICIA-A", reglaId: null, sentido: "RUEDA", base: "INTRADIA", datos }, "FICTICIA-A");
    expect(texto).toContain("margen por el atraso de Yahoo");
    expect(texto).not.toMatch(/\bahora\b/i);
    expect(texto).not.toMatch(/20 minutos/);
    expect(prohibidasEn(texto)).toEqual([]);
  });
  it("control positivo: los patrones muerden un texto con «ahora» y con «20 minutos»", () => {
    expect("lleva 20 minutos y ahora sigue") .toMatch(/\bahora\b/i);
    expect("retraso de unos 20 minutos").toMatch(/20 minutos/);
  });
  it("control positivo: el detector muerde un texto de consejo", () => {
    expect(prohibidasEn("Es buen momento: compre ya, es una oportunidad.")).toEqual(expect.arrayContaining(["buen momento", "compre", "oportunidad"]));
  });
});
