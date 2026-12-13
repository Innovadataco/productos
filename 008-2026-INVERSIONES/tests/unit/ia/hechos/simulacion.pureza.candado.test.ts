// Candado de pureza del armador de SIMULACION (frente C, C1; M-1 de security): `src/ia/hechos/simulacion.ts` no lee `lado`,
// `cantidad`, `precioLimite`, la caja ni la comisión (nada de la orden entra a lo que ve la IA), y su entrada es SOLO
// `{cambios, nombres, vigencias, hoy}` (las vigencias son datos del plan, no de la operación). Es una prueba del código fuente, con control positivo.
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const RUTA = path.join(__dirname, "..", "..", "..", "..", "src", "ia", "hechos", "simulacion.ts");
const sinComentarios = (c: string): string => c.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`\w])\/\/.*$/gm, "$1");
const PROHIBIDAS = /\b(lado|cantidad\w*|precioLimite|precio_limite|caja\w*|comision\w*|saldo\w*|tarifa\w*)\b/i;
const hallazgos = (codigo: string): string[] => [...new Set([...sinComentarios(codigo).matchAll(new RegExp(PROHIBIDAS.source, "gi"))].map((m) => m[1]!.toLowerCase()))];

/** Las claves del tipo de la entrada del armador. */
function clavesDeLaEntrada(codigo: string): string[] {
  const m = /export interface EntradaArmadorSimulacion\s*\{([\s\S]*?)\n\}/.exec(sinComentarios(codigo));
  return m === null ? [] : [...m[1]!.matchAll(/readonly\s+(\w+)\s*:/g)].map((x) => x[1]!).sort();
}

describe("pureza del armador de SIMULACION", () => {
  const fuente = readFileSync(RUTA, "utf8");

  it("no nombra lado, cantidad, precio límite, caja, comisión, saldo ni tarifa", () => {
    expect(hallazgos(fuente)).toEqual([]);
  });

  it("la entrada es solo cambios, nombres, vigencias (del plan) y hoy", () => {
    expect(clavesDeLaEntrada(fuente)).toEqual(["cambios", "hoy", "nombres", "vigencias"]);
  });

  it("control positivo: el detector ve cada campo prohibido y una clave de más en la entrada", () => {
    expect(hallazgos("const x = entrada.lado;")).toEqual(["lado"]);
    expect(hallazgos("entrada.cantidad + entrada.precioLimite")).toEqual(["cantidad", "preciolimite"]);
    expect(hallazgos("const c = e.cajaDespues; const k = e.comision;")).toEqual(["cajadespues", "comision"]);
    expect(hallazgos("// el lado no se lee\nconst x = 1;")).toEqual([]);
    expect(clavesDeLaEntrada("export interface EntradaArmadorSimulacion {\n  readonly cambios: X;\n  readonly lado: string;\n}")).toEqual(["cambios", "lado"]);
    expect(clavesDeLaEntrada("nada")).toEqual([]);
  });
});
