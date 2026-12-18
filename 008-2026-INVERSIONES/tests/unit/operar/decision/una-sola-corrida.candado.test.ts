// E3b (b) · B3 · U2 y U3 · UN SOLO MOTOR por simulación: la decisión (`calcularTodo`) y la señal 8 salen de la MISMA corrida de `escenariosEspecie`.
// U2 (candado): `calcularTodo` recibe los escenarios YA calculados y no vuelve a llamar al motor (espía sobre `simularTrayectorias`), en compra y en venta; y, por texto, ni `calcular.ts` ni `probabilidad.ts` importan
// `escenariosEspecie`, `simular-servidor.ts` no importa `leerEntradas` ni `conTurno` y `calcularDecisionEnServidor` ya no existe (D-B3-2: con una sola corrida no puede quedar un segundo camino).
// U3 (misma fuente): la probabilidad de cada plazo de `decision.horizontes` es, a 2 decimales, la `probabilidadPct` de la señal 8, en compra y en venta.
// Rojo primero: `calcularTodo` volvía a correr el motor con la entrada de la historia. Datos FICTICIOS.
import { readFileSync } from "node:fs";
import { Prisma } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";

const motor = vi.hoisted(() => ({ llamadas: 0 }));
vi.mock("@/proyecciones/simulacion", async (importar) => {
  const real = await importar<typeof import("@/proyecciones/simulacion")>();
  return { ...real, simularTrayectorias: (...a: Parameters<typeof real.simularTrayectorias>) => { motor.llamadas += 1; return real.simularTrayectorias(...a); } };
});

import { calcularTodo } from "@/operar/decision/calcular";
import { escenariosEspecie } from "@/operar/decision/escenarios-especie";
import { senalEscenarios } from "@/operar/senales/escenarios";
import { senalNoPerder } from "@/operar/senales/no-perder";
import { DOS_LADOS, entradaCalcular, escenariosFicticios } from "./apoyo/calculos.ficticio";

const leer = (ruta: string): string => readFileSync(new URL(`../../../../${ruta}`, import.meta.url), "utf8");
const D = (v: string | number) => new Prisma.Decimal(v);
/** Con 600 cierres hábiles los 4 plazos de la señal 8 traen dato (12 meses pide 500): así se compara cada plazo de la decisión. */
const CIERRES_CON_12_MESES = 600;

describe("U2 · `calcularTodo` NO corre el motor: usa los escenarios ya calculados", () => {
  it.each([["COMPRAR", {}], ["VENDER", { costoDeLotes: D("61250") }]] as const)("%s: una corrida fuera y cero dentro de `calcularTodo`", (lado, extra) => {
    const e = escenariosFicticios();
    motor.llamadas = 0;
    const calculados = escenariosEspecie(e);
    expect(motor.llamadas, "la corrida única, hecha aquí por quien llama").toBe(1);
    if (calculados.estado !== "OK") throw new Error("se esperaba OK");
    const r = calcularTodo(entradaCalcular({ ...extra, escenarios: calculados as never }, { lado }, []));
    expect(motor.llamadas, "`calcularTodo` no vuelve a sortear").toBe(1);
    const d = r.decision as unknown as { estado: string; horizontes: { mes: number }[] };
    expect(d.estado).toBe("OK");
    expect(d.horizontes.map((h) => h.mes)).toEqual([1, 3, 6, 12]);
  });
});

describe("U2 · candado estático: no queda un segundo camino al motor", () => {
  const sinComentarios = (t: string): string => t.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  it("ni `decision/calcular.ts` ni `decision/probabilidad.ts` importan `escenariosEspecie` (solo tipos y `HORIZONTES_DECISION`)", () => {
    for (const ruta of ["src/operar/decision/calcular.ts", "src/operar/decision/probabilidad.ts"]) {
      const codigo = sinComentarios(leer(ruta));
      expect(codigo, ruta).not.toMatch(/import\s*\{[^}]*\bescenariosEspecie\b[^}]*\}/);
      expect(codigo, ruta).not.toMatch(/\bescenariosEspecie\(/);
    }
  });
  it("`pantalla/simular-servidor.ts` no importa `leerEntradas` ni `conTurno`, y `calcularDecisionEnServidor` ya no existe", () => {
    const codigo = sinComentarios(leer("src/operar/pantalla/simular-servidor.ts"));
    expect(codigo).not.toMatch(/\bleerEntradas\b/);
    expect(codigo).not.toMatch(/\bconTurno\b/);
    expect(codigo).not.toMatch(/calcularDecisionEnServidor/);
    expect(codigo).not.toMatch(/\bescenariosEspecie\b/);
  });
  it("`calcularDecisionEnServidor` no se nombra en ningún archivo de `src`", () => {
    const hallados = ["src/operar/pantalla/simular-servidor.ts", "src/operar/guardadas/simular-y-guardar.ts", "src/app/api/operar/simular/route.ts"].filter((r) => /calcularDecisionEnServidor/.test(sinComentarios(leer(r))));
    expect(hallados).toEqual([]);
  });
  it("el único lugar de `src/operar` que corre `escenariosEspecie` en el camino del dueño es `corrida-escenarios.ts` (la hoja corre el suyo, fuera de alcance)", () => {
    const delDueno = ["src/operar/pantalla/simular-servidor.ts", "src/operar/guardadas/simular-y-guardar.ts", "src/operar/senales-servidor/ensamblar.ts", "src/operar/decision/calcular.ts", "src/operar/decision/probabilidad.ts"];
    expect(delDueno.filter((r) => /\bescenariosEspecie\(/.test(sinComentarios(leer(r))))).toEqual([]);
    expect(sinComentarios(leer("src/operar/senales-servidor/corrida-escenarios.ts"))).toMatch(/\bescenariosEspecie\(/);
  });
});

describe("U3 · la misma fuente: la probabilidad de la decisión es la `probabilidadPct` de la señal 8 (a 2 decimales)", () => {
  const pct = (probabilidad: number): string => new Prisma.Decimal(probabilidad).mul(100).toFixed(2);
  const horizontesDe = (r: ReturnType<typeof calcularTodo>) => (r.decision as unknown as { horizontes: { mes: number; probabilidad: number }[] }).horizontes;
  /** La decisión y la señal 8 de la MISMA orden; `escenarios8` es la corrida que ve la señal (por omisión, la misma de la decisión). */
  function ambas(lado: "COMPRA" | "VENTA", precio: number, semilla8 = 0) {
    const base = escenariosFicticios();
    const calculados = escenariosEspecie(base);
    const de8 = semilla8 === 0 ? calculados : escenariosEspecie({ ...base, parametros: { ...base.parametros, semilla: base.parametros.semilla + semilla8 } });
    if (calculados.estado !== "OK" || de8.estado !== "OK") throw new Error("se esperaba OK");
    const orden = { cantidad: 37n, precio: D(precio), tarifas: DOS_LADOS } as const;
    const r = lado === "COMPRA"
      ? calcularTodo(entradaCalcular({ escenarios: calculados }, { precioLimite: D(precio) }, []))
      : calcularTodo(entradaCalcular({ escenarios: calculados, costoDeLotes: D("61250") }, { lado: "VENDER", precioLimite: D(precio) }, []));
    const ordenOcho = lado === "COMPRA" ? ({ lado, ...orden, noPerder: senalNoPerder({ lado, ...orden }) } as const) : ({ lado, ...orden } as const);
    const s = senalEscenarios({ corrida: { estado: "CORRIDA", escenarios: de8, cierres: CIERRES_CON_12_MESES }, orden: ordenOcho });
    if (s.estado !== "INFORMATIVA") throw new Error(`se esperaba INFORMATIVA y llegó ${s.estado}`);
    return { decision: horizontesDe(r), ocho: s.valor.plazos };
  }
  const coinciden = (c: ReturnType<typeof ambas>): boolean => c.decision.every((h) => { const p = c.ocho.find((x) => x.meses === h.mes)!; return p.estado === "OK" && p.probabilidadPct === pct(h.probabilidad); });
  const CASOS = [["COMPRA", 1350], ["COMPRA", 1600], ["VENTA", 1400], ["VENTA", 1800]] as const;

  it.each(CASOS)("%s a %i: los 4 plazos de la decisión coinciden con la señal 8 (misma corrida)", (lado, precio) => {
    const c = ambas(lado, precio);
    expect(c.ocho.map((p) => p.estado)).toEqual(["OK", "OK", "OK", "OK"]);
    expect(c.decision.map((h) => h.mes)).toEqual([1, 3, 6, 12]);
    expect(coinciden(c)).toBe(true);
  });
  it("CONTROL · las cifras no son triviales: entre los casos hay probabilidades que no son 0 ni 1 (la igualdad no es un 100 % contra 100 %)", () => {
    const todas = CASOS.flatMap(([lado, precio]) => ambas(lado, precio).decision.map((h) => h.probabilidad));
    expect(todas.some((p) => p > 0 && p < 1)).toBe(true);
    expect(new Set(todas).size).toBeGreaterThan(2);
  });
  it("CONTROL · con otra semilla en la señal 8 (otra corrida) las probabilidades NO coinciden: la igualdad distingue una fuente de otra", () => {
    expect(coinciden(ambas("COMPRA", 1350, 1))).toBe(false);
  });
});
