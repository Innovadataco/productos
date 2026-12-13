// R2 · los datos de la especie en su historia: variaciones tomadas del análisis (no recalculadas), rango de 12 meses,
// volatilidad, costo promedio exacto y los casos sin historia suficiente o con un evento. Datos inventados (FICTICIA-*).
import { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { analizar } from "@/analisis/analizar";
import { costoPromedio, datosEspecie, type EntradaDatosEspecie } from "@/operar/practico/especie";
import { diasHabiles, portafolio, retornosRepetidos, serieDePrecios, serieDeRetornos } from "../../analisis/fixtures/portafolio.ficticio";

const D = (v: Prisma.Decimal.Value) => new Prisma.Decimal(v);
const ID = "FICTICIA-A";
const largo = diasHabiles("2019-01-02", 300);
const cortos = diasHabiles("2019-01-02", 100);

function entrada(dias: readonly Date[], precios: readonly number[] | null, opciones: { escision?: boolean } = {}): EntradaDatosEspecie {
  const cierres = precios === null ? serieDeRetornos(dias, 1237.4, retornosRepetidos(dias.length - 1)) : serieDePrecios(dias, precios);
  const e = portafolio([{ id: ID, cantidad: 37, cierres }], {
    historia: opciones.escision ? { escisiones: [{ origenId: ID, destinoId: "FICTICIA-Z", fecha: cierres[cierres.length - 20]!.dia, razon: 1 }] } : {},
  });
  const analisis = analizar(e);
  return {
    analisis: analisis.especies.find((x) => x.instrumentoId === ID),
    cierres: e.historia.posiciones.flatMap((p) => (p.tipo === "ACCION" && p.instrumentoId === ID ? [...p.cierres] : [])),
    avisos: analisis.avisos,
    escisiones: e.historia.escisiones,
    instrumentoId: ID,
    limite: D("1300"),
    precioReferencia: D("1300"),
    costoConComision: D("46000"),
    cantidad: 37n,
  };
}

describe("costoPromedio", () => {
  it("es el costo vivo entre las acciones, exacto (sin punto flotante)", () => {
    expect(costoPromedio(D("46000"), 37n)!.toFixed(8)).toBe("1243.24324324");
    expect(costoPromedio(D("1"), 3n)!.toFixed(10)).toBe("0.3333333333");
  });
  it("sin acciones o sin costo, null", () => {
    expect(costoPromedio(D("46000"), 0n)).toBeNull();
    expect(costoPromedio(D("0"), 5n)).toBeNull();
  });
});

describe("datosEspecie", () => {
  it("con historia: variaciones de 1, 3 y 12 meses con su «desde», rango, volatilidad, costo promedio y ganancia sin vender", () => {
    const e = entrada(largo, null);
    const d = datosEspecie(e);
    if (d.estado !== "OK") throw new Error(`se esperaba OK y llegó ${d.estado}`);
    const ventanas = e.analisis!.historia.estado === "CON_HISTORIA" ? e.analisis!.historia.ventanas : [];
    expect(d.hasta).toBe(largo.at(-1)!.toISOString().slice(0, 10));
    expect(d.ventanas.map((v) => v.meses)).toEqual([1, 3, 12]);
    for (const v of d.ventanas) {
      const origen = ventanas.find((x) => x.meses === v.meses)!;
      if (origen.estado === "CALCULADA") {
        expect(v.variacion).toBe(origen.precio);
        expect(v.desde).toBe(origen.desde);
      } else expect(v.variacion).toBeNull();
    }
    expect(d.rango!.minimo.precio).toBeLessThanOrEqual(d.rango!.maximo.precio);
    expect(d.volatilidadAnual).toBeGreaterThan(0);
    expect(d.costoPromedio!.toFixed(4)).toBe("1243.2432");
    expect(d.sinVenderPct!.toFixed(4)).toBe(D("1300").sub(D("46000").div(37)).div(D("46000").div(37)).mul(100).toFixed(4));
  });

  it("con menos de 250 días de cierres: HISTORIA_CORTA, sin rango ni variaciones", () => {
    const d = datosEspecie(entrada(cortos, null));
    expect(d.estado).toBe("HISTORIA_CORTA");
    expect(JSON.stringify(d)).not.toMatch(/rango|ventanas/);
  });

  it("sin cierres: SIN_CIERRES", () => {
    const e = entrada(largo, null);
    expect(datosEspecie({ ...e, analisis: undefined, cierres: [] }).estado).toBe("SIN_CIERRES");
  });

  it("con una escisión dentro de los 12 meses: CON_EVENTO y sin el rango crudo", () => {
    const d = datosEspecie(entrada(largo, null, { escision: true }));
    expect(d.estado).toBe("CON_EVENTO");
    if (d.estado === "CON_EVENTO") {
      expect(d.rango).toBeNull();
      expect(d.ventanas.length).toBe(3);
    }
  });

  it("con un salto sin evento registrado en los cierres: CON_EVENTO", () => {
    const base = serieDeRetornos(largo, 1237.4, retornosRepetidos(largo.length - 1)).map((c) => c.precio);
    const conSalto = base.map((p, i) => (i >= 250 ? p * 6 : p));
    expect(datosEspecie(entrada(largo, conSalto)).estado).toBe("CON_EVENTO");
  });

  it("sin costo (la especie no tiene acciones vivas) no inventa costo ni ganancia", () => {
    const d = datosEspecie({ ...entrada(largo, null), costoConComision: D(0), cantidad: 0n });
    if (d.estado !== "OK") throw new Error("se esperaba OK");
    expect(d.costoPromedio).toBeNull();
    expect(d.sinVenderPct).toBeNull();
  });

  it("sin precio de referencia no hay ganancia o pérdida sin vender (no se inventa con otro precio)", () => {
    const d = datosEspecie({ ...entrada(largo, null), precioReferencia: null });
    if (d.estado !== "OK") throw new Error("se esperaba OK");
    expect(d.costoPromedio).not.toBeNull();
    expect(d.sinVenderPct).toBeNull();
  });

  it("avisa el hueco de más de 10 días dentro de la ventana de 12 meses", () => {
    const dias = [...largo.slice(0, 200), ...largo.slice(220)];
    const e = entrada(dias, null);
    const d = datosEspecie(e);
    if (d.estado === "SIN_CIERRES" || d.estado === "HISTORIA_CORTA") throw new Error("se esperaba historia");
    expect(d.hueco).not.toBeNull();
    expect(d.hueco!.dias).toBeGreaterThan(10);
  });
});
