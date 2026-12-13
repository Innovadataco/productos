import { describe, expect, it } from "vitest";
import { inicioDeLaHistoria } from "@/proyecciones/metodo";
import { recortarHistoria } from "@/operar/hoja/recorte";
import { accion, entradas, dia, fondo } from "../../proyecciones/ficticio";

const HOY = dia("2027-06-15");
const DESDE = dia("2017-06-15");
const cierre = (iso: string, precio = 10) => ({ dia: dia(iso), precio });

describe("inicioDeLaHistoria · el primer día que lee leerEntradas", () => {
  it("es el mismo día de hoy, ANIOS_HISTORIA_MAX (10) años antes", () => {
    expect(inicioDeLaHistoria(HOY)).toEqual(DESDE);
  });
});

describe("recortarHistoria · lo que leerEntradas dejaría fuera", () => {
  const acc = accion("id-a", 5, [cierre("2017-06-14"), cierre("2017-06-15"), cierre("2020-01-02")], {
    dividendos: [{ fechaPago: dia("2017-06-14"), montoNeto: 1, decretadoId: null }, { fechaPago: dia("2017-06-15"), montoNeto: 2, decretadoId: null }],
    decretos: [
      { id: "viejo", fechaEx: dia("2017-05-01"), fechaPago: dia("2017-06-04"), valorPorAccion: 1, recibido: true },
      { id: "justo", fechaEx: dia("2017-05-01"), fechaPago: dia("2017-06-05"), valorPorAccion: 1, recibido: true },
    ],
    movimientos: [{ fecha: dia("2016-01-04"), cantidad: 5n }],
  });
  const e = entradas([acc, fondo("f", 3, [{ dia: dia("2017-06-14"), valorUnidad: 1 }, { dia: dia("2017-06-15"), valorUnidad: 2 }])], {
    hoy: HOY, cierresDestino: { "id-b": [cierre("2017-06-14"), cierre("2017-06-16")] },
  });
  const r = recortarHistoria(e);
  const a = r.posiciones[0]!;

  it("los cierres: desde el borde inclusive, el día anterior no", () => {
    expect(a.tipo === "ACCION" && a.cierres.map((c) => c.dia.toISOString().slice(0, 10))).toEqual(["2017-06-15", "2020-01-02"]);
  });

  it("los dividendos por fecha de pago, igual", () => {
    expect(a.tipo === "ACCION" && a.dividendos.map((d) => d.montoNeto)).toEqual([2]);
  });

  it("los decretos desde la ventana de pago (diez días antes del borde): el mismo rango que `rangoDeDecretos`", () => {
    expect(a.tipo === "ACCION" && a.decretos.map((d) => d.id)).toEqual(["justo"]);
  });

  it("los movimientos de la tenencia NO se recortan: sin ellos la cantidad no cuadra", () => {
    expect(a.tipo === "ACCION" && a.movimientos).toEqual(acc.movimientos);
  });

  it("los cierres de los destinos de escisión y los valores de un fondo, también", () => {
    expect(r.cierresDestino["id-b"]!.map((c) => c.dia.toISOString().slice(0, 10))).toEqual(["2017-06-16"]);
    const f = r.posiciones[1]!;
    expect(f.tipo === "FONDO" && f.valores.map((v) => v.valorUnidad)).toEqual([2]);
  });

  it("no cambia lo recibido y lo que no entra en la ventana queda tal cual", () => {
    expect(e.posiciones[0]).toBe(acc);
    expect(acc.cierres).toHaveLength(3);
    expect(r.hoy).toBe(e.hoy);
    expect(r.noHabiles).toBe(e.noHabiles);
  });

  it("si nada cae fuera, devuelve lo mismo (misma referencia)", () => {
    const dentro = entradas([accion("id-a", 5, [cierre("2020-01-02")])], { hoy: HOY });
    expect(recortarHistoria(dentro)).toEqual(dentro);
  });
});
