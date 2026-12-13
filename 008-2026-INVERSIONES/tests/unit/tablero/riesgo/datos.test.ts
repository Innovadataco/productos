// Lo que lee el tablero para «Riesgo y puntos para revisar» (BORRADO de /analisis): reutiliza el análisis que ya arma la hoja de
// vida (`leerPortafolioDelTablero`, con el tablero que el tablero ya leyó: no lo lee dos veces) y las reglas del plan vigente; el
// motor (src/analisis/) calcula. No recalcula nada a mano. Sin análisis (error de lectura o de cálculo), devuelve null. Inventado.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CALENDARIO_DE_RESPALDO } from "@/precios/atraso";
import type { Tablero } from "@/tablero/calculo";

const leerPortafolioDelTablero = vi.hoisted(() => vi.fn());
const leerVersiones = vi.hoisted(() => vi.fn());
const leerReglas = vi.hoisted(() => vi.fn());
vi.mock("@/app/operar/hoja/analisis", () => ({ leerPortafolioDelTablero }));
vi.mock("@/plan/lectura", () => ({ leerVersiones, leerReglas }));

import { datosDeRiesgo } from "@/app/tablero/riesgo/datos";
import { analisisConTodo, HOY } from "../../analisis/fixtures/analisis.ficticio";
import { D, dia } from "../../analisis/fixtures/portafolio.ficticio";

const ATRASO = { ahora: new Date("2021-06-14T15:00:00Z"), calendario: CALENDARIO_DE_RESPALDO };
const BASE = { soy: "la base" } as never;
const TABLERO = {
  filas: [{ instrumentoId: "FICTICIA-A", nemotecnico: "FICTA", cierre: null }, { instrumentoId: "FICTICIA-B", nemotecnico: "FICTB", cierre: null }],
  cerradas: [{ instrumentoId: "FICTICIA-C", nemotecnico: "FICTC" }],
} as unknown as Tablero;
const leido = (analisis: unknown, cambios: Record<string, unknown> = {}) => ({ analisis, fondos: [], fondosSinValor: [], nombresFondos: new Map(), ...cambios });
const VERSION = { id: "v3", version: 3, vigenteDesde: dia("2021-06-01"), motivo: "inventada", creadaEn: new Date("2021-05-30T12:00:00Z"), reglas: 2 };

beforeEach(() => {
  const { a } = analisisConTodo();
  leerPortafolioDelTablero.mockResolvedValue({ tipo: "OK", valor: leido(a) });
  leerVersiones.mockResolvedValue([VERSION]);
  leerReglas.mockResolvedValue([]);
});
afterEach(() => {
  leerPortafolioDelTablero.mockReset();
  leerVersiones.mockReset();
  leerReglas.mockReset();
});

describe("datosDeRiesgo", () => {
  it("usa el análisis de la hoja de vida con el tablero ya leído (no lo lee otra vez) y el día de hoy", async () => {
    await datosDeRiesgo(BASE, TABLERO, dia(HOY), ATRASO);
    expect(leerPortafolioDelTablero).toHaveBeenCalledTimes(1);
    // El origen del registro de fallos dice «tablero-riesgo», no el de la hoja de vida.
    expect(leerPortafolioDelTablero).toHaveBeenCalledWith(BASE, dia(HOY), TABLERO, "tablero-riesgo");
  });

  it("lee las reglas de la versión del plan que rige hoy y al motor le pasa solo lo que mide (ni la acción, ni la cantidad, ni el texto libre)", async () => {
    const { reglas } = analisisConTodo();
    leerReglas.mockResolvedValue(reglas.map((r) => ({ ...r, accion: "VENDER", cantidad: 10, detalle: "texto libre", nemotecnico: "FICTA", conLotes: true, decisiones: 0 })));
    const v = await datosDeRiesgo(BASE, TABLERO, dia(HOY), ATRASO);
    expect(leerReglas).toHaveBeenCalledWith(BASE, "v3");
    expect(v).not.toBeNull();
    expect(v!.puntos.some((p) => p.texto.startsWith("La regla de"))).toBe(true);
    expect(JSON.stringify(v)).not.toMatch(/texto libre|VENDER/);
  });

  it("sin una versión del plan vigente hoy no lee reglas (la que empieza después no rige)", async () => {
    leerVersiones.mockResolvedValue([{ ...VERSION, vigenteDesde: dia("2021-07-01") }]);
    const v = await datosDeRiesgo(BASE, TABLERO, dia(HOY), ATRASO);
    expect(leerReglas).not.toHaveBeenCalled();
    expect(v!.puntos.every((p) => !p.texto.startsWith("La regla de"))).toBe(true);
  });

  it("cruza los ids con los nombres del tablero (vivas y cerradas): ningún id opaco sale en pantalla", async () => {
    const v = await datosDeRiesgo(BASE, TABLERO, dia(HOY), ATRASO);
    // Lo que se ve (los ids viajan solo como llaves de las filas de la matriz).
    const visible = JSON.stringify([v!.puntos, v!.avisos, v!.portafolio.concentracion, v!.portafolio.matriz!.nombres]);
    expect(visible).not.toMatch(/FICTICIA-/);
    expect(visible).toContain("FICTA");
  });

  it("si el análisis no se pudo armar (error de lectura), devuelve null y no lee el plan", async () => {
    leerPortafolioDelTablero.mockResolvedValue({ tipo: "ERROR", codigo: "LECTURA_FALLIDA" });
    expect(await datosDeRiesgo(BASE, TABLERO, dia(HOY), ATRASO)).toBeNull();
    expect(leerVersiones).not.toHaveBeenCalled();
  });

  it("un fallo de la base al leer el plan se propaga (la página decide cómo mostrarlo)", async () => {
    leerVersiones.mockRejectedValue(new Error("base caída"));
    await expect(datosDeRiesgo(BASE, TABLERO, dia(HOY), ATRASO)).rejects.toThrow("base caída");
  });

  it("la composición: el fondo con valor trae su procedencia con UNA consulta por fondo (la fuente y cuándo lo trajo 008) y los que no tienen valor se nombran", async () => {
    const { a } = analisisConTodo();
    const fondo = { instrumentoId: "FICTICIA-FIC", valor: D("47911.47"), dia: dia("2021-06-11") };
    const conFondo = { valorTotal: D("52524.74"), pesoAcciones: 0.0878, fondos: [{ instrumentoId: "FICTICIA-FIC", valor: D("47911.47"), dia: "2021-06-11", peso: 0.9122 }] };
    leerPortafolioDelTablero.mockResolvedValue({
      tipo: "OK", valor: leido({ ...a, conFondo }, { fondos: [fondo], fondosSinValor: ["FICTICIA-OTRO"], nombresFondos: new Map([["FICTICIA-FIC", "Fondo ficticio"], ["FICTICIA-OTRO", "Otro ficticio"]]) }),
    });
    const findFirst = vi.fn().mockResolvedValue({ fuente: "sfc:ficticio", traidoEn: new Date("2021-06-13T12:41:00Z") });
    const v = await datosDeRiesgo({ valorUnidadFondo: { findFirst } } as never, TABLERO, dia(HOY), ATRASO);
    expect(findFirst).toHaveBeenCalledTimes(1);
    expect(findFirst.mock.calls[0]![0].where).toEqual({ fondoId: "FICTICIA-FIC", fechaValor: dia("2021-06-11"), reemplazadoEn: null });
    expect(v!.composicion.filas[1]).toMatchObject({ nombre: "Fondo ficticio", procedencia: { dia: "2021-06-11", fuente: "sfc:ficticio", traidoEn: "2021-06-13 07:41" } });
    expect(v!.composicion.sinValor).toContain("Otro ficticio");
  });

  it("sin fondos no hace ninguna consulta nueva a la base", async () => {
    const findFirst = vi.fn();
    await datosDeRiesgo({ valorUnidadFondo: { findFirst } } as never, TABLERO, dia(HOY), ATRASO);
    expect(findFirst).not.toHaveBeenCalled();
  });

  it("M4 · la vista trae con qué cierres se calculó (día, hora, fuente y días hábiles de atraso), del tablero ya leído", async () => {
    const tablero = {
      ...TABLERO,
      filas: [
        { instrumentoId: "FICTICIA-A", nemotecnico: "FICTA", cierre: { fecha: dia("2021-06-11"), traidoEn: new Date("2021-06-11T23:04:00Z"), fuente: "yahoo" } },
        { instrumentoId: "FICTICIA-B", nemotecnico: "FICTB", cierre: null },
      ],
    } as unknown as Tablero;
    const v = await datosDeRiesgo(BASE, tablero, dia(HOY), ATRASO);
    expect(v!.composicion.procedenciaAcciones).toMatchObject({ masVieja: { dia: "2021-06-11", traidoEn: "2021-06-11 18:04", fuente: "yahoo" }, mezcladas: false, fuentes: ["yahoo"] });
  });

  it("M4 · sin ningún cierre en el tablero no hay procedencia que mostrar (null)", async () => {
    const v = await datosDeRiesgo(BASE, { ...TABLERO, filas: [] } as unknown as Tablero, dia(HOY), ATRASO);
    expect(v!.composicion.procedenciaAcciones).toBeNull();
  });
});
