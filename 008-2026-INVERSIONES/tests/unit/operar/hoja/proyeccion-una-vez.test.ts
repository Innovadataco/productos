// HOJA-SEC ALTO-1 · la proyección se simula UNA sola vez por carga (2.000 trayectorias bloquean el hilo): el renglón de 12 m y el
// plegable «Proyección» salen del MISMO resultado de `escenariosHoja`. El motor (`escenariosEspecie`) se cuenta con un spy que lo
// deja correr de verdad. Datos inventados.
import { afterEach, describe, expect, it, vi } from "vitest";
import * as motor from "@/operar/decision/escenarios-especie";

vi.mock("@/operar/decision/escenarios-especie", async (original) => {
  const real = await original<typeof import("@/operar/decision/escenarios-especie")>();
  return { ...real, escenariosEspecie: vi.fn(real.escenariosEspecie) };
});

import { armarProyeccionHoja } from "@/operar/hoja/proyeccion";
import { armarProyeccionYRenglon, armarRenglonProyeccion } from "@/operar/hoja/renglones";
import type { Seccion } from "@/operar/hoja/tipos";
import { accion, diasHabiles, entradas, serieAleatoria, dia as diaP } from "../../proyecciones/ficticio";
import { D, especieViva } from "./ficticio";

function ok<T>(s: Seccion<T>): T {
  if (s.tipo !== "OK") throw new Error(`se esperaba OK y llegó ${JSON.stringify(s)}`);
  return s.valor;
}

const festivos = ["2026-05-18", "2026-12-08", "2027-01-11", "2027-05-17"].map(diaP);
const cierres = serieAleatoria(diasHabiles("2026-01-05", 380, festivos), 100, 7);
const datos = especieViva({ entradas: entradas([accion("id-fict-a", 60, cierres)], { noHabiles: festivos }) });
const corta = especieViva({ entradas: entradas([accion("id-fict-a", 60, cierres.slice(0, 40))], { noHabiles: festivos }) });
const sinCierres = especieViva({ entradas: entradas([accion("id-fict-a", 60, [])], { noHabiles: festivos }) });
const llamadas = () => vi.mocked(motor.escenariosEspecie).mock.calls.length;

afterEach(() => vi.mocked(motor.escenariosEspecie).mockClear());

describe("el motor corre una sola vez por carga", () => {
  it("el renglón y el plegable juntos: UNA simulación", () => {
    armarProyeccionYRenglon(datos, D(131.5));
    expect(llamadas()).toBe(1);
  });

  it("cada uno por su lado también simula una vez (no se duplica por dentro)", () => {
    armarProyeccionHoja(datos, D(131.5));
    expect(llamadas()).toBe(1);
    armarRenglonProyeccion(datos, D(131.5));
    expect(llamadas()).toBe(2);
  });

  it("historia corta: una sola llamada y las dos secciones dicen lo mismo, sin cifras", () => {
    const r = armarProyeccionYRenglon(corta, D(100));
    expect(llamadas()).toBe(1);
    expect(r).toEqual({ renglon: { tipo: "DATOS_INSUFICIENTES", motivo: "HISTORIA_CORTA" }, proyeccion: { tipo: "DATOS_INSUFICIENTES", motivo: "HISTORIA_CORTA" } });
  });

  it("sin precio actual o con un precio no positivo: ninguna simulación y las dos dicen SIN_CIERRES", () => {
    for (const ref of [null, D(0)]) {
      expect(armarProyeccionYRenglon(datos, ref)).toEqual({ renglon: { tipo: "DATOS_INSUFICIENTES", motivo: "SIN_CIERRES" }, proyeccion: { tipo: "DATOS_INSUFICIENTES", motivo: "SIN_CIERRES" } });
    }
    expect(llamadas()).toBe(0);
  });

  it("sin cierres de Yahoo: a lo más una consulta al motor, y las dos dicen SIN_CIERRES", () => {
    expect(armarProyeccionYRenglon(sinCierres, D(100))).toEqual({ renglon: { tipo: "DATOS_INSUFICIENTES", motivo: "SIN_CIERRES" }, proyeccion: { tipo: "DATOS_INSUFICIENTES", motivo: "SIN_CIERRES" } });
    expect(llamadas()).toBeLessThanOrEqual(1);
  });
});

describe("el renglón de 12 m se deriva del mismo resultado", () => {
  it("es igual al renglón calculado por separado y su mediana y su rango son los del horizonte de 12 m del plegable", () => {
    const juntos = armarProyeccionYRenglon(datos, D(131.5));
    expect(juntos.renglon).toEqual(armarRenglonProyeccion(datos, D(131.5)));
    expect(juntos.proyeccion).toEqual(armarProyeccionHoja(datos, D(131.5)));
    const h12 = ok(juntos.proyeccion).horizontes.find((h) => h.meses === 12)!;
    const renglon = ok(juntos.renglon);
    expect([renglon.meses, renglon.mediana, renglon.rango, renglon.referencia.toString()]).toEqual([12, h12.mediana, { p5: h12.p5, p95: h12.p95 }, "131.5"]);
  });
});
