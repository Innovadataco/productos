// R-S2 · probabilidad de alcanzar el equilibrio S* a 1, 3, 6 y 12 meses y ganancia neta mediana (con su rango), con el motor de
// escenarios de la especie. Puro. Datos inventados (FICTICIA-*), fechas de 2027 en los casos con calendario.
import { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { decisionDesdeEscenarios, gananciaNeta, HORIZONTES_DECISION, probabilidadAlcanzar, type EntradaDecision } from "@/operar/decision/probabilidad";
import { escenariosEspecie, type EntradaEscenariosEspecie } from "@/operar/decision/escenarios-especie";
import { PARAMETROS_ESPECIE, proyectarEspecie } from "@/operar/practico/proyeccion";
import { validarParametros } from "@/proyecciones/parametros";
import type { AccionEntrada, EntradasProyeccion } from "@/proyecciones/tipos";
import { diasHabiles, portafolio, retornosRepetidos, serieDeRetornos } from "../../analisis/fixtures/portafolio.ficticio";

const D = (v: Prisma.Decimal.Value) => new Prisma.Decimal(v);
const ID = "FICTICIA-A";
const largo = diasHabiles("2019-01-02", 300);
const corto = diasHabiles("2019-01-02", 30);

function parametros(semilla = 46133, trayectorias = 400) {
  const v = validarParametros({ ...PARAMETROS_ESPECIE, trayectorias, semilla });
  if (!v.ok) throw new Error("parámetros inválidos");
  return v.valor;
}
function entradas(dias: readonly Date[], extra: Partial<EntradasProyeccion> = {}) {
  const cierres = serieDeRetornos(dias, 1237.4, retornosRepetidos(dias.length - 1));
  const e = portafolio([{ id: ID, cantidad: 37, cierres }], { historia: extra });
  const accion = e.historia.posiciones.find((p): p is AccionEntrada => p.tipo === "ACCION")!;
  return { historia: e.historia, accion };
}
const comision = (valor: Prisma.Decimal) => valor.mul("0.005");
const PRECIOS = [110, 80, 130, 100, 90]; // desordenados a propósito

describe("probabilidadAlcanzar", () => {
  it("con un S* trivial: 0 o negativo da 1; enorme da 0", () => {
    expect(probabilidadAlcanzar(PRECIOS, D(0))).toBe(1);
    expect(probabilidadAlcanzar(PRECIOS, D(-5))).toBe(1);
    expect(probabilidadAlcanzar(PRECIOS, D("1e12"))).toBe(0);
  });
  it("a mano: de 5 precios, 3 llegan a 100 (el igual cuenta) y 1 a 130", () => {
    expect(probabilidadAlcanzar(PRECIOS, D(100))).toBe(0.6);
    expect(probabilidadAlcanzar(PRECIOS, D(130))).toBe(0.2);
    expect(probabilidadAlcanzar(PRECIOS, D("100.0001"))).toBe(0.4);
  });
  it("no ordena ni cambia lo que recibe", () => {
    const copia = [...PRECIOS];
    probabilidadAlcanzar(copia, D(100));
    expect(copia).toEqual(PRECIOS);
  });
  it("sin trayectorias lanza RangeError", () => {
    expect(() => probabilidadAlcanzar([], D(1))).toThrow(RangeError);
  });
});

describe("gananciaNeta", () => {
  const entrada = { cantidad: D(10), costoEntrada: D(1000), comisionVenta: comision };
  it("a mano con 5 trayectorias: mediana −5, p5 −184.1, p95 253.7", () => {
    const g = gananciaNeta(PRECIOS, entrada);
    expect(g.mediana.toString()).toBe("-5");
    expect(g.p5.toString()).toBe("-184.1");
    expect(g.p95.toString()).toBe("253.7");
  });
  it("no ordena ni cambia lo que recibe", () => {
    const copia = [...PRECIOS];
    gananciaNeta(copia, entrada);
    expect(copia).toEqual(PRECIOS);
  });
  it("la comisión entra con el valor de venta de cada trayectoria", () => {
    const vistos: string[] = [];
    gananciaNeta([80, 100], { ...entrada, comisionVenta: (v) => (vistos.push(v.toString()), D(0)) });
    expect(vistos.sort()).toEqual(["1000", "800"]);
  });
  it("sin comisión ni costo, un precio fijo da su valor", () => {
    const g = gananciaNeta([50, 50, 50], { cantidad: D(2), costoEntrada: D(0), comisionVenta: () => D(0) });
    expect([g.mediana, g.p5, g.p95].map(String)).toEqual(["100", "100", "100"]);
  });
  it("sin trayectorias lanza RangeError; cantidad negativa también", () => {
    expect(() => gananciaNeta([], entrada)).toThrow(RangeError);
    expect(() => gananciaNeta(PRECIOS, { ...entrada, cantidad: D(-1) })).toThrow(RangeError);
  });
});

/** B3 · el motor corre UNA vez fuera (`escenariosEspecie`) y la decisión de la compra se arma sobre esos escenarios (`decisionDesdeEscenarios`): la misma cuenta que antes hacía `calcularDecision` de un tirón. */
const calcularDecision = ({ historia, accion, referencia, parametros, ...resto }: EntradaEscenariosEspecie & EntradaDecision) =>
  decisionDesdeEscenarios(escenariosEspecie({ historia, accion, referencia, parametros }), resto);

describe("escenariosEspecie y decisionDesdeEscenarios", () => {
  it("el abanico de 3 y 12 meses es igual al de proyectarEspecie (misma semilla)", () => {
    const { historia, accion } = entradas(largo);
    const referencia = 1300;
    const base = proyectarEspecie({ historia, accion, referencia, parametros: parametros() });
    const r = calcularDecision({ historia, accion, referencia, parametros: parametros(), cantidad: D(37), costoEntrada: D(40000), comisionVenta: comision, sEstrella: D(1300) });
    if (base.estado !== "OK" || r.estado !== "OK") throw new Error("se esperaba OK");
    expect(r.horizontes.map((h) => h.mes)).toEqual([...HORIZONTES_DECISION]);
    for (const p of base.puntos) {
      const h = r.horizontes.find((x) => x.mes === p.mes)!;
      expect(h.abanico).toEqual({ p5: p.p5, p50: p.p50, p95: p.p95 });
    }
  });
  it("probabilidad y ganancia coinciden con las funciones puras sobre los precios del escenario", () => {
    const { historia, accion } = entradas(largo);
    const esc = escenariosEspecie({ historia, accion, referencia: 1300, parametros: parametros() });
    if (esc.estado !== "OK") throw new Error("se esperaba OK");
    const entrada = { cantidad: D(37), costoEntrada: D(40000), comisionVenta: comision };
    const r = calcularDecision({ historia, accion, referencia: 1300, parametros: parametros(), ...entrada, sEstrella: D(1350) });
    if (r.estado !== "OK") throw new Error("se esperaba OK");
    for (const h of r.horizontes) {
      const precios = esc.precios.get(h.mes)!;
      expect(precios).toHaveLength(400);
      expect(h.probabilidad).toBe(probabilidadAlcanzar(precios, D(1350)));
      expect(h.ganancia.mediana.toString()).toBe(gananciaNeta(precios, entrada).mediana.toString());
    }
  });
  it("con S* trivial en el motor: 0 → 1 y enorme → 0 en los cuatro horizontes", () => {
    const { historia, accion } = entradas(largo);
    const base = { historia, accion, referencia: 1300, parametros: parametros(), cantidad: D(37), costoEntrada: D(40000), comisionVenta: comision };
    const arriba = calcularDecision({ ...base, sEstrella: D(0) });
    const abajo = calcularDecision({ ...base, sEstrella: D("1e12") });
    if (arriba.estado !== "OK" || abajo.estado !== "OK") throw new Error("se esperaba OK");
    expect(arriba.horizontes.map((h) => h.probabilidad)).toEqual([1, 1, 1, 1]);
    expect(abajo.horizontes.map((h) => h.probabilidad)).toEqual([0, 0, 0, 0]);
  });
  it("es determinista con la semilla y no cambia sus entradas", () => {
    const { historia, accion } = entradas(largo);
    const e = { historia, accion, referencia: 1300, parametros: parametros(), cantidad: D(37), costoEntrada: D(40000), comisionVenta: comision, sEstrella: D(1300) };
    const a = JSON.stringify(calcularDecision(e));
    expect(JSON.stringify(calcularDecision(e))).toBe(a);
  });
  it("con historia corta o sin cierres da su estado y ninguna cifra", () => {
    const { historia, accion } = entradas(corto);
    const e = { historia, accion, referencia: 1300, parametros: parametros(), cantidad: D(37), costoEntrada: D(40000), comisionVenta: comision, sEstrella: D(1300) };
    const r = calcularDecision(e);
    expect(r.estado).toBe("HISTORIA_CORTA");
    expect(r).not.toHaveProperty("horizontes");
    const sin = calcularDecision({ ...e, accion: { ...accion, cierres: [] } });
    expect(sin.estado).toBe("SIN_CIERRES");
    expect(sin).not.toHaveProperty("horizontes");
  });
  it("rendimiento: 2.000 trayectorias en menos de 5 s", () => {
    const { historia, accion } = entradas(largo);
    const inicio = performance.now();
    const r = calcularDecision({ historia, accion, referencia: 1300, parametros: parametros(2027, 2000), cantidad: D(37), costoEntrada: D(40000), comisionVenta: comision, sEstrella: D(1300) });
    expect(r.estado).toBe("OK");
    expect(performance.now() - inicio).toBeLessThan(5000);
  });
});
