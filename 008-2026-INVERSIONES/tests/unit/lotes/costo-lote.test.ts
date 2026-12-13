// El costo de un lote es costoTotal + comision (la comisión de compra va aparte, en su columna): una sola función, `costoDelLote`,
// que todos usan. Datos inventados (.ficticio.), 2027. Incluye el CANDADO que impide volver a leer `costoTotal` como costo.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { costoAbiertoDelLote, costoDelLote, costoSinComisionDelLote } from "@/lotes/costo";
import { asignarFifo } from "@/lotes/fifo";
import { equilibrioDeLotes } from "@/operar/decision/calcular";
import { resultadoDeVenta } from "@/operar/decision/equilibrio";
import { DOS_LADOS } from "../operar/decision/apoyo/calculos.ficticio";

const D = (v: string | number) => new Prisma.Decimal(v);
const dia = (iso: string) => new Date(`${iso}T00:00:00Z`);

describe("costoDelLote", () => {
  it("TRII_ORDEN: el costo es costoTotal (cantidad × costo unitario, sin comisión) MÁS la comisión", () => {
    expect(costoDelLote({ costoTotal: D("1000"), comision: D("7") }).toString()).toBe("1007");
  });
  it("AV_PORTAL (lote de escisión, comisión 0): no suma nada, no se cuenta dos veces", () => {
    expect(costoDelLote({ costoTotal: D("500.5"), comision: D(0) }).toString()).toBe("500.5");
  });
  it("sin comisión no cambia nada y no muta lo que recibe", () => {
    const l = Object.freeze({ costoTotal: D("12.3456"), comision: D("0.0001") });
    expect(costoDelLote(l).toString()).toBe("12.3457");
  });
});

describe("las dos bases del costo de un lote", () => {
  it("sin comisión (tablero y hoja: las comisiones se restan aparte, no se cuentan dos veces) es costoTotal tal cual", () => {
    expect(costoSinComisionDelLote({ costoTotal: D("1000") }).toString()).toBe("1000");
  });
  it("lo que queda de un lote abierto, con comisión: la base que queda más la comisión de las acciones que quedan", () => {
    const l = { cantidad: 100n, costoTotal: D("1000"), comision: D("7") };
    expect(costoAbiertoDelLote(l, 100n, D(0)).toString()).toBe("1007"); // sin vender: costoDelLote
    expect(costoAbiertoDelLote(l, 80n, D("200")).toString()).toBe("805.6"); // vendidas 20 (base 200): 800 + 7 × 80 / 100
    expect(costoAbiertoDelLote({ ...l, comision: D(0) }, 80n, D("200")).toString()).toBe("800"); // AV_PORTAL: comisión 0
  });
});

describe("la venta con el costo del lote CON comisión", () => {
  const lote = { id: "L1", fechaCompra: dia("2027-01-04"), cantidad: 100n };
  const conComision = { ...lote, costo: costoDelLote({ costoTotal: D("100000"), comision: D("700") }) };
  it("FIFO: el costo base de una venta parcial sale del costo con comisión (100.700 × 40 / 100)", () => {
    const r = asignarFifo([conComision], [{ id: "V1", fecha: dia("2027-02-01"), cantidad: 40n }]);
    expect(r.ok && r.asignaciones[0]!.costoBase.toString()).toBe("40280");
  });
  it("la venta del lote entero asigna todo el costo, comisión incluida (100.700)", () => {
    const r = asignarFifo([conComision], [{ id: "V1", fecha: dia("2027-02-01"), cantidad: 100n }]);
    expect(r.ok && r.asignaciones[0]!.costoBase.toString()).toBe("100700");
  });
  it("la ganancia realizada resta la comisión de compra y el equilibrio de venta sube frente al costo sin comisión", () => {
    const sin = resultadoDeVenta({ cantidad: 100n, precioVenta: D("1200"), costoDeLotes: D("100000") }, DOS_LADOS);
    const con = resultadoDeVenta({ cantidad: 100n, precioVenta: D("1200"), costoDeLotes: conComision.costo }, DOS_LADOS);
    expect(sin.estado === "CALCULADO" && con.estado === "CALCULADO").toBe(true);
    if (sin.estado === "CALCULADO" && con.estado === "CALCULADO") expect(sin.gananciaRealizada.sub(con.gananciaRealizada).toString()).toBe("700");
    const eqSin = equilibrioDeLotes(100n, D("100000"), DOS_LADOS, D("1200"));
    const eqCon = equilibrioDeLotes(100n, conComision.costo, DOS_LADOS, D("1200"));
    expect(eqCon!.gt(eqSin!)).toBe(true);
  });
});

// ---- CANDADO: `costoTotal` no se usa como costo de un lote fuera de `costo.ts`.
const RAIZ = join(__dirname, "..", "..", "..", "src");
const archivos = (dir: string): string[] =>
  readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? archivos(p) : /\.(ts|tsx)$/.test(n) ? [p] : [];
  });

/** Los únicos usos permitidos en cualquier archivo: pedir la columna a la base y escribirla al crear un lote. */
const PERMITIDOS: readonly RegExp[] = [
  /costoTotal: true/, // select de la base
  /costoTotal: o\.totalInvertido/, // construir.ts: escribe el lote (comisión aparte)
  /costoTotal: d\.costoUnitario/, // escision.ts: escribe el lote de escisión (comisión 0)
];
const DEFINICION = join(RAIZ, "lotes", "costo.ts");
/** `costoTotal` de la punta de trii (el costo del spread), que no es el de un lote: solo estos patrones, y solo en estos archivos. */
const DE_LA_PUNTA: ReadonlyMap<string, readonly RegExp[]> = new Map([
  [join(RAIZ, "operar", "decision", "punta.ts"), [/readonly costoTotal: Decimal;/, /costoTotal: costoPorAccion/]],
  [join(RAIZ, "app", "operar", "decision", "vista.ts"), [/\bp\.costoTotal\b/]],
]);

/** Las líneas de un archivo que usan `costoTotal` sin estar permitidas (`archivo:línea`). */
function noPermitidas(archivo: string, texto: string): string[] {
  const extra = DE_LA_PUNTA.get(archivo) ?? [];
  return texto.split("\n").flatMap((linea, i) => {
    const t = linea.trim();
    const usa = /\bcostoTotal\b/.test(linea) && !t.startsWith("*") && !t.startsWith("//") && !t.startsWith("/*");
    return usa && ![...PERMITIDOS, ...extra].some((p) => p.test(linea)) ? [`${archivo.slice(RAIZ.length + 1)}:${i + 1}`] : [];
  });
}

describe("CANDADO · el costo de un lote es costoDelLote(lote), nunca costoTotal a secas", () => {
  const todos = archivos(RAIZ).filter((f) => f !== DEFINICION);
  it("fuera de las lecturas y escrituras de la base (y del spread de la punta, por patrón), ninguna línea usa costoTotal", () => {
    expect(todos.flatMap((f) => noPermitidas(f, readFileSync(f, "utf8")))).toEqual([]);
  });
  it("punta.ts y vista.ts ya no se excluyen enteros: un uso nuevo de costoTotal como costo dentro de ellos lo detecta", () => {
    const vista = join(RAIZ, "app", "operar", "decision", "vista.ts");
    const punta = join(RAIZ, "operar", "decision", "punta.ts");
    expect(noPermitidas(vista, "pesos(p.costoTotal)\nconst c = lote.costoTotal;")).toEqual(["app/operar/decision/vista.ts:2"]);
    expect(noPermitidas(punta, "costoTotal: costoPorAccion.mul(x)\nreturn l.costoTotal.add(1);")).toEqual(["operar/decision/punta.ts:2"]);
    expect(noPermitidas(join(RAIZ, "lotes", "fifo.ts"), "pesos(p.costoTotal)")).toEqual(["lotes/fifo.ts:1"]); // el patrón de la punta no vale en otro archivo
  });
  it("control positivo: el candado ve los usos de la base (select y creación de lotes)", () => {
    const vistos = todos.flatMap((f) => readFileSync(f, "utf8").split("\n").filter((l) => /\bcostoTotal\b/.test(l)));
    expect(vistos.length).toBeGreaterThanOrEqual(6);
    expect(PERMITIDOS.some((p) => p.test("select: { costoTotal: true }"))).toBe(true);
    expect(PERMITIDOS.some((p) => p.test("const costo = lote.costoTotal;"))).toBe(false);
  });
  it("la lectura de los lotes abiertos de la venta simulada pide también la comisión (si no, no puede sumarla)", () => {
    const fuente = readFileSync(join(RAIZ, "operar", "pantalla", "lotes-abiertos.ts"), "utf8");
    expect(fuente).toMatch(/costoTotal: true, comision: true/);
    expect(fuente).toMatch(/costoAbiertoDelLote\(/);
  });
});

// ---- CANDADO DEL SIMULADOR (frente simulador-costo): los lectores del simulador toman el costo CON comisión de compra.
// Los lectores son los que alimentan el «Costo promedio» y la «ganancia o pérdida sin vender» (%) de la historia («Fuentes»), el «frente a su
// costo promedio» del límite y la proyección: `leer.ts` (la posición de cada especie para /operar) y `analisis.ts` (los datos de la especie).
// Si uno lee el costo del tablero (`costoVivo` de la fila, SIN comisión), falla.
const LECTORES_DEL_SIMULADOR = [join(RAIZ, "operar", "pantalla", "leer.ts"), join(RAIZ, "operar", "pantalla", "analisis.ts")];

/** El texto sin comentarios (de bloque y de línea), conservando los saltos de línea para que los números de línea no se muevan. */
function sinComentarios(texto: string): string {
  return texto.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " ")).replace(/\/\/.*$/gm, "");
}

/**
 * Las líneas de código (sin comentarios) que leen `costoVivo`, la base SIN comisión: cualquier `.costoVivo` (de la fila, de una variable, de un índice) o una
 * desestructuración `{ costoVivo }` / `{ costoVivo: c }`. `costoVivoConComision` y `costoVivo:` como clave de un literal no cuentan.
 */
function leenCostoSinComision(texto: string): string[] {
  const lineas = texto.split("\n");
  return sinComentarios(texto).split("\n").flatMap((linea, i) => {
    if (linea.trim().startsWith("*")) return []; // la continuación de un bloque de comentario sin su apertura a la vista
    const lectura = /\.costoVivo\b/.test(linea) || /\{[^{}]*\bcostoVivo\b[^{}]*\}\s*=[^=>]/.test(linea);
    return lectura ? [`${i + 1}: ${lineas[i]!.trim()}`] : [];
  });
}

/** Si el código (sin comentarios) lee `.costoConComision` de la fila del tablero. */
function leeCostoConComision(texto: string): boolean {
  return /\.costoConComision\b/.test(sinComentarios(texto));
}

describe("CANDADO · los lectores del simulador (historia/«Fuentes», límite y proyección) usan el costo CON comisión", () => {
  it("ni leer.ts ni analisis.ts leen `costoVivo` (sin comisión) de la fila del tablero", () => {
    const malos = LECTORES_DEL_SIMULADOR.flatMap((f) => leenCostoSinComision(readFileSync(f, "utf8")).map((l) => `${f.slice(RAIZ.length + 1)}:${l}`));
    expect(malos).toEqual([]);
  });
  it("los dos leen `costoConComision` de la fila y piden el tablero CON la comisión (sin pedirla, la fila no la trae y el costo saldría en cero)", () => {
    for (const f of LECTORES_DEL_SIMULADOR) {
      expect(leeCostoConComision(readFileSync(f, "utf8")), f).toBe(true);
      expect(readFileSync(f, "utf8"), f).toMatch(/obtenerResumen\(db, \{ conComision: true \}\)/);
    }
  });
  it("control positivo: el detector ve las lecturas sin comisión (y no un comentario ni el costo con comisión)", () => {
    expect(leenCostoSinComision("costoVivo: f.costoVivo,")).toHaveLength(1);
    expect(leenCostoSinComision("costoVivo: fila?.costoVivo ?? new Decimal(0), cantidad: 1n")).toHaveLength(1);
    expect(leenCostoSinComision("// el costo es f.costoVivo\n * fila.costoVivo")).toEqual([]);
    expect(leenCostoSinComision("costoVivo: f.costoConComision ?? CERO,")).toEqual([]);
  });
  it("control positivo (M1): ve también la lectura con otra variable, la desestructuración y el `.costoVivo` suelto; no ve `costoVivoConComision` ni comentarios", () => {
    expect(leenCostoSinComision("const c = x.costoVivo;")).toHaveLength(1);
    expect(leenCostoSinComision("const { costoVivo } = f;")).toHaveLength(1);
    expect(leenCostoSinComision("const { cantidad, costoVivo: c } = fila;")).toHaveLength(1);
    expect(leenCostoSinComision("return tablero.filas[0]!.costoVivo;")).toHaveLength(1);
    expect(leenCostoSinComision("costoVivoConComision: f.costoConComision ?? CERO,")).toEqual([]);
    expect(leenCostoSinComision("const { costoVivoConComision } = f; // no es costoVivo")).toEqual([]);
    expect(leenCostoSinComision("// x.costoVivo y { costoVivo }\n/* const { costoVivo } = f; */")).toEqual([]);
  });
  it("control positivo (M1): un `.costoConComision` dejado en un comentario no cuenta como lectura", () => {
    expect(leeCostoConComision("// f.costoConComision\n/**\n * fila.costoConComision\n */")).toBe(false);
    expect(leeCostoConComision("costoVivoConComision: f.costoConComision ?? CERO,")).toBe(true);
    expect(leeCostoConComision("const x = 1; // f.costoConComision")).toBe(false);
  });
  it("la hoja no rellena el costo con comisión con el de sin comisión (B1): `costoVivoConComision` llega tal cual, nulo si falta", () => {
    expect(sinComentarios(readFileSync(join(RAIZ, "operar", "hoja", "leer.ts"), "utf8"))).not.toMatch(/costoVivoConComision\s*\?\?\s*posicion\.costoVivo/);
  });
  it("la hoja y el tablero siguen leyendo el costo SIN comisión de su posición (src/lotes/posiciones-calculo.ts los arma con `costoSinComisionDelLote`)", () => {
    expect(readFileSync(join(RAIZ, "lotes", "posiciones.ts"), "utf8")).toMatch(/costoSinComisionDelLote\(l\)/);
    expect(readFileSync(join(RAIZ, "operar", "hoja", "leer.ts"), "utf8")).toMatch(/costoSinComisionDelLote\(l\)/);
  });
});

