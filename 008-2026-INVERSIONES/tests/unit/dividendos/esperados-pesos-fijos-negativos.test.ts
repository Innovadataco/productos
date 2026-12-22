// INV-SPEC-18 · F4 (MINI-ROJO) · NEGATIVOS CON SIGNO en `pesosFijos`: pintar un negativo sin signo es mentir (orden del Líder / Fábrica Inv).
// CONTRATO (el mismo del simulador, `textoPesos` de src/operar/simulador/textos.ts): el signo es el MENOS MATEMÁTICO U+2212 «−», va ANTES del «$» y sin espacio: «−$ 1,50».
// -1.5 → «−$ 1,50» · -1234.5 → «−$ 1.234,50» · -123456789.55 → «−$ 123.456.789,55» · -0.005 → «−$ 0,01» (HALF_UP, lejos de cero) ·
// -0.004 → «$ 0,00» (redondea a cero: SIN signo) · -0 y -0.00 → «$ 0,00» · los positivos no cambian. El barrido de regex acepta el signo opcional: ^−?\$ \d{1,3}(\.\d{3})*,\d{2}$.
// NO se fija aquí nada que el contrato no diga (otros negativos, paréntesis, la forma del código). Complementa esperados-pesos-fijos.test.ts (que no se toca). Solo datos ficticios.
// Hoy ROJO: `pesosFijos` usa `.abs()` y pinta el negativo sin signo. Los controles verdes llevan «CONTROL» en el nombre.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { Prisma } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SIN_CIFRA } from "@/esperados/textos";
import { textoPesos } from "@/operar/simulador/textos";
import type { EsperadoVista } from "@/app/dividendos/serializar-esperados";
import { D, FICT_A } from "../esperados/apoyo";
import { aprendidaEnPesos, porDefectoEnPesos, resultado, textosDe, unido, usdProvisional, type ResultadoUnionF4, type UnidoF4 } from "./apoyo/esperados.ficticio";

// ───────────── El módulo real ─────────────

interface ModuloSerializar {
  pesosFijos?: (valor: Prisma.Decimal) => string;
  aFila(u: UnidoF4, nemotecnicos: ReadonlyMap<string, string>): EsperadoVista;
  aVistaEsperados(r: ResultadoUnionF4, nemotecnicos: ReadonlyMap<string, string>, hoy: Date): { tipo: string; filas: readonly EsperadoVista[] };
}
const RUTA_REAL = resolve(dirname(fileURLToPath(import.meta.url)), "../../../src/app/dividendos/serializar-esperados.ts");
const NEMOS = new Map([[FICT_A, "FICT-A"]]);
const HOY = new Date("2028-03-16T12:00:00Z");
/** El menos matemático U+2212, escrito por su código para que nadie lo cambie por un guion sin que la prueba lo note. */
const MENOS = "\u2212";
/** El importe en pesos con signo opcional: la regla de forma del contrato. */
const FORMA = /^\u2212?\$ \d{1,3}(\.\d{3})*,\d{2}$/;

const real = async (): Promise<ModuloSerializar> => (await import("@/app/dividendos/serializar-esperados")) as unknown as ModuloSerializar;
async function pesosFijosReal(): Promise<(v: Prisma.Decimal) => string> {
  const f = (await real()).pesosFijos;
  if (typeof f !== "function") throw new Error("serializar-esperados.ts no exporta `pesosFijos`.");
  return f;
}
const filaDe = async (u: UnidoF4): Promise<EsperadoVista> => (await real()).aFila(u, NEMOS);
const campos = (f: EsperadoVista) => ({ bruto: f.bruto, retencion: f.retencion, neto: f.neto });

// ───────────── La tabla del contrato ─────────────

/** [valor como texto decimal, lo que debe pintarse]. ROJOS hoy: el signo se pierde. */
const NEGATIVOS_CON_SIGNO: readonly (readonly [string, string])[] = [
  ["-1.5", `${MENOS}$ 1,50`],
  ["-1234.5", `${MENOS}$ 1.234,50`],
  ["-0.005", `${MENOS}$ 0,01`],
  ["-123456789.55", `${MENOS}$ 123.456.789,55`],
];
/** VERDES hoy y deben seguir: lo que redondea a cero no lleva signo, el cero con signo tampoco, y los positivos no cambian. */
const CONTROLES: readonly (readonly [string, string])[] = [
  ["-0.004", "$ 0,00"],
  ["-0", "$ 0,00"],
  ["-0.00", "$ 0,00"],
  ["1.5", "$ 1,50"],
  ["1234.5", "$ 1.234,50"],
  ["0.005", "$ 0,01"],
  ["123456789.55", "$ 123.456.789,55"],
];
/** La batería entera: la que debe matar a cada mutante. */
const BATERIA: readonly (readonly [string, string])[] = [...NEGATIVOS_CON_SIGNO, ...CONTROLES];

describe("pesosFijos · negativos con signo (ROJO hoy: pinta el negativo sin signo)", () => {
  it.each(NEGATIVOS_CON_SIGNO)("%s → %s", async (entrada, esperado) => {
    expect((await pesosFijosReal())(D(entrada))).toBe(esperado);
  });

  it("el signo es el menos matemático U+2212 (no el guion «-») y va pegado delante del «$»", async () => {
    const t = (await pesosFijosReal())(D("-1.5"));
    expect(t.codePointAt(0)).toBe(0x2212);
    expect(t.startsWith(`${MENOS}$ `)).toBe(true);
    expect(t).not.toContain("-");
  });

  it("CONTROL (verde hoy y debe seguir): pasa el barrido de regex con signo opcional, toda la tabla, también los negativos", async () => {
    const f = await pesosFijosReal();
    for (const [entrada] of BATERIA) expect(f(D(entrada)), entrada).toMatch(FORMA);
  });

  it("es pura: no cambia el Decimal negativo que recibe y da lo mismo cada vez", async () => {
    const f = await pesosFijosReal();
    const v = D("-1.5");
    expect(f(v)).toBe(`${MENOS}$ 1,50`);
    expect(v.toString()).toBe("-1.5");
    expect(f(v)).toBe(f(v));
  });
});

describe("CONTROLES verdes hoy · lo que el signo NO debe tocar", () => {
  it.each(CONTROLES)("CONTROL %s → %s", async (entrada, esperado) => {
    expect((await pesosFijosReal())(D(entrada))).toBe(esperado);
  });

  it("CONTROL: el signo del contrato es el mismo carácter que pinta el simulador (`textoPesos`), que no se toca", () => {
    expect(textoPesos(D("-1.5")).charAt(0)).toBe(MENOS);
    expect(textoPesos(D("-0.004"))).toBe("$ 0");
  });

  it("CONTROL: ningún cero (con signo o sin él, redondeado o exacto) lleva signo", async () => {
    const f = await pesosFijosReal();
    for (const e of ["0", "-0", "0.00", "-0.00", "-0.004", "0.004"]) expect(f(D(e)), e).toBe("$ 0,00");
  });
});

// ───────────── Las filas: el neto y la retención negativos ─────────────

describe("aFila · un esperado de neto negativo (la retención es mayor que el bruto) pinta «−$ …»", () => {
  it("COP con retención mayor que el bruto: bruto y retención positivos, neto con signo", async () => {
    const f = await filaDe(unido(aprendidaEnPesos({ brutoCop: D("100.00"), retencionCop: D("150.50"), netoCop: D("-50.50") })));
    expect(campos(f)).toEqual({ bruto: "$ 100,00", retencion: "$ 150,50", neto: `${MENOS}$ 50,50` });
  });

  it("COP con retención por defecto y neto negativo con miles: «−$ 1.234,50»", async () => {
    const f = await filaDe(unido(porDefectoEnPesos({ brutoCop: D("500.00"), retencionCop: D("1734.50"), netoCop: D("-1234.50") })));
    expect(campos(f)).toEqual({ bruto: "$ 500,00", retencion: "$ 1.734,50", neto: `${MENOS}$ 1.234,50` });
  });

  it("USD con TRM y neto negativo en pesos: el neto lleva signo y nunca el US$", async () => {
    const f = await filaDe(unido(usdProvisional({ retencionOrigen: "APRENDIDA", retencionTasa: D("0.08"), retencionCop: D("100500.00"), netoCop: D("-487.50") })));
    expect(campos(f)).toEqual({ bruto: "$ 100.012,50", retencion: "$ 100.500,00", neto: `${MENOS}$ 487,50` });
    expect(f.neto).not.toContain("US$");
  });

  it("una retención negativa (devolución) también lleva su signo: «−$ 20,25»; el neto, positivo", async () => {
    const f = await filaDe(unido(aprendidaEnPesos({ brutoCop: D("100.00"), retencionCop: D("-20.25"), netoCop: D("120.25") })));
    expect(campos(f)).toEqual({ bruto: "$ 100,00", retencion: `${MENOS}$ 20,25`, neto: "$ 120,25" });
  });

  it("CONTROL (verde hoy y debe seguir): un neto que redondea a cero («-0.004») sale «$ 0,00», sin signo", async () => {
    const f = await filaDe(unido(aprendidaEnPesos({ brutoCop: D("100.00"), retencionCop: D("100.004"), netoCop: D("-0.004") })));
    expect(f.neto).toBe("$ 0,00");
  });

  it("CONTROL (verde hoy y debe seguir): un neto positivo y un esperado sin retención no cambian", async () => {
    const f = await filaDe(unido(aprendidaEnPesos({ brutoCop: D("1000.00"), retencionCop: D("80.00"), netoCop: D("920.00") })));
    expect(campos(f)).toEqual({ bruto: "$ 1.000,00", retencion: "$ 80,00", neto: "$ 920,00" });
    const g = await filaDe(unido({ brutoCop: D("450.50"), netoCop: D("450.50") }));
    expect(campos(g)).toEqual({ bruto: "$ 450,50", retencion: null, neto: "$ 450,50" });
  });
});

describe("aVistaEsperados · barrido de regex con signo opcional sobre bruto, retención y neto", () => {
  const unidos = [
    unido({ cuota: 1, ...aprendidaEnPesos({ brutoCop: D("100.00"), retencionCop: D("150.50"), netoCop: D("-50.50") }) }),
    unido({ cuota: 2, ...porDefectoEnPesos({ brutoCop: D("500.00"), retencionCop: D("1734.50"), netoCop: D("-1234.50") }) }),
    unido({ cuota: 3, ...aprendidaEnPesos({ brutoCop: D("100.00"), retencionCop: D("-20.25"), netoCop: D("120.25") }) }),
    unido({ cuota: 4, ...aprendidaEnPesos({ brutoCop: D("1000.00"), retencionCop: D("80.00"), netoCop: D("920.00") }) }),
  ];

  it("cada importe de cada fila cumple la regla de forma con signo opcional (y solo el «−» U+2212, nunca «-»)", async () => {
    const s = (await real()).aVistaEsperados(resultado(unidos), NEMOS, HOY);
    expect(s.tipo).toBe("OK");
    const importes = s.filas.flatMap((f) => [f.bruto, f.retencion, f.neto]).filter((t): t is string => t !== null && t !== SIN_CIFRA);
    expect(importes.length).toBe(12);
    for (const t of importes) {
      expect(t, t).toMatch(FORMA);
      expect(t, t).not.toContain("-");
    }
  });

  it("los negativos de la sección salen con signo, en su fila y en su columna (ROJO hoy: sin signo)", async () => {
    const s = (await real()).aVistaEsperados(resultado(unidos), NEMOS, HOY);
    expect(s.filas.map(campos)).toEqual([
      { bruto: "$ 100,00", retencion: "$ 150,50", neto: `${MENOS}$ 50,50` },
      { bruto: "$ 500,00", retencion: "$ 1.734,50", neto: `${MENOS}$ 1.234,50` },
      { bruto: "$ 100,00", retencion: `${MENOS}$ 20,25`, neto: "$ 120,25" },
      { bruto: "$ 1.000,00", retencion: "$ 80,00", neto: "$ 920,00" },
    ]);
  });

  it("CONTROL (verde hoy y debe seguir): las etiquetas, las acciones y lo calculado no llevan importes en pesos con ni sin signo", async () => {
    const s = (await real()).aVistaEsperados(resultado(unidos), NEMOS, HOY);
    for (const f of s.filas) for (const t of textosDe([f.etiquetas, f.acciones, f.calculado, f.fechaEx, f.fechaPago])) expect(t, t).not.toMatch(/(?<!US)\$ \d/);
  });

  it("CONTROL (verde hoy y debe seguir): la sección y aFila dan la misma cadena para el mismo esperado, también con negativos", async () => {
    const m = await real();
    const s = m.aVistaEsperados(resultado(unidos), NEMOS, HOY);
    expect(s.filas.map(campos)).toEqual(unidos.map((u) => campos(m.aFila(u, NEMOS))));
  });
});

// ───────────── Mutantes: la batería debe matar cada variante del signo ─────────────

type Modulo = { pesosFijos?: (valor: Prisma.Decimal) => string };
function fallas(m: Modulo): string[] {
  return BATERIA.filter(([entrada, esperado]) => {
    try {
      return m.pesosFijos?.(D(entrada)) !== esperado;
    } catch {
      return true;
    }
  }).map(([entrada]) => entrada);
}

const CARPETA = join(dirname(fileURLToPath(import.meta.url)), `mutados-pesos-fijos-neg-tmp-${process.pid}`);
let contador = 0;
async function cargarCopia(texto: string): Promise<Modulo> {
  contador += 1;
  const ruta = join(CARPETA, `pesos-neg-mutada-${contador}.ts`);
  writeFileSync(ruta, texto, "utf8");
  return (await import(/* @vite-ignore */ ruta)) as Modulo;
}
const cambiar = (texto: string, desde: string, hacia: string): string => {
  const partes = texto.split(desde);
  if (partes.length !== 2) throw new Error(`mutación inválida: «${desde}» aparece ${partes.length - 1} veces (debe ser una)`);
  return partes.join(hacia);
};
beforeAll(() => {
  mkdirSync(CARPETA, { recursive: true });
});
afterAll(() => {
  rmSync(CARPETA, { recursive: true, force: true });
  if (existsSync(CARPETA)) throw new Error("la carpeta temporal de los mutantes no se pudo borrar");
});

// ── A) Sobre un MODELO con signo (la referencia): validan que la batería muerde. Verdes hoy. ──
const SIGNO_CORRECTO = '  const signo = redondeado.isNeg() && !redondeado.isZero() ? MENOS : "";';
const RETORNO = '  return signo + "$ " + entero!.replace(MILES, ".") + "," + fraccion;';
const REFERENCIA = [
  'import type { EsperadoLeido } from "@/esperados/unidos";',
  'type Decimal = NonNullable<EsperadoLeido["brutoCop"]>;',
  "const MILES = /\\B(?=(\\d{3})+(?!\\d))/g;",
  "const ESCALA = 2;",
  "const REDONDEO = 4;",
  'const MENOS = "\\u2212";',
  "export function pesosFijos(valor: Decimal): string {",
  "  const redondeado = valor.toDecimalPlaces(ESCALA, REDONDEO);",
  SIGNO_CORRECTO,
  '  const [entero, fraccion] = redondeado.abs().toFixed(ESCALA).split(".");',
  RETORNO,
  "}",
  "",
].join("\n");

interface MutanteModelo {
  readonly nombre: string;
  readonly cambios: readonly (readonly [desde: string, hacia: string])[];
}
const MUTANTES_MODELO: readonly MutanteModelo[] = [
  { nombre: "quita el signo (el `.abs()` de hoy sin reponerlo)", cambios: [[SIGNO_CORRECTO, '  const signo = "";']] },
  { nombre: "signo ASCII «-» en vez del menos U+2212", cambios: [['const MENOS = "\\u2212";', 'const MENOS = "-";']] },
  { nombre: "signo después del «$» («$ −1,50»)", cambios: [[RETORNO, '  return "$ " + signo + entero!.replace(MILES, ".") + "," + fraccion;']] },
  { nombre: "signo en el cero redondeado (mide el valor sin redondear: «−$ 0,00»)", cambios: [[SIGNO_CORRECTO, '  const signo = valor.isNeg() ? MENOS : "";']] },
  { nombre: "signo solo si el valor redondeado ≤ -1 (falla en -0.005)", cambios: [[SIGNO_CORRECTO, '  const signo = redondeado.lte(-1) ? MENOS : "";']] },
  { nombre: "espacio entre el signo y el «$»", cambios: [[RETORNO, '  return (signo === "" ? "" : signo + " ") + "$ " + entero!.replace(MILES, ".") + "," + fraccion;']] },
  { nombre: "signo también en los positivos", cambios: [[SIGNO_CORRECTO, "  const signo = MENOS;"]] },
  { nombre: "redondeo hacia cero en el negativo (ROUND_DOWN: -0.005 → cero)", cambios: [["const REDONDEO = 4;", "const REDONDEO = 1;"]] },
  { nombre: "redondeo hacia +∞ (CEIL: -0.005 → cero)", cambios: [["const REDONDEO = 4;", "const REDONDEO = 2;"]] },
  { nombre: "redondeo HALF_EVEN (-0.005 → cero)", cambios: [["const REDONDEO = 4;", "const REDONDEO = 6;"]] },
  { nombre: "signo por comparar con cero del valor sin redondear (-0.004 → «−$ 0,00»)", cambios: [[SIGNO_CORRECTO, '  const signo = valor.lt(0) ? MENOS : "";']] },
];

describe("mutantes sobre el MODELO con signo: la batería mata cada variante (verdes hoy)", () => {
  it("la referencia sin mutar cumple toda la batería: cero fallas", async () => {
    expect(fallas(await cargarCopia(REFERENCIA))).toEqual([]);
  });

  it("hay mutantes con nombres distintos", () => {
    expect(MUTANTES_MODELO.length).toBeGreaterThanOrEqual(10);
    expect(new Set(MUTANTES_MODELO.map((m) => m.nombre)).size).toBe(MUTANTES_MODELO.length);
  });

  it.each(MUTANTES_MODELO.map((m) => [m.nombre, m] as const))("muere: %s", async (_nombre, mutante) => {
    const mutado = mutante.cambios.reduce((t, [desde, hacia]) => cambiar(t, desde, hacia), REFERENCIA);
    expect(mutado, "la mutación debe cambiar el código").not.toBe(REFERENCIA);
    expect(fallas(await cargarCopia(mutado)).length, "el mutante sobrevivió: ninguna fila de la batería lo detecta").toBeGreaterThan(0);
  });
});

// ── B) Sobre el TEXTO REAL de serializar-esperados.ts: la copia sin mutar pasa la batería (ROJO hoy: el real usa `.abs()` y no repone el signo),
//      y cada mutante reemplaza `pesosFijos` por una variante del signo. Los mutantes mueren hoy (son independientes del cuerpo real) y siguen muriendo con el verde. ──
const ANCLA = "export function pesosFijos(";
const textoReal = (): string => readFileSync(RUTA_REAL, "utf8");
const copiaDelReal = (texto: string): string => texto.replaceAll('from "../', 'from "@/app/').replaceAll('from "./', 'from "@/app/dividendos/');

type ModoSigno = "ninguno" | "correcto" | "ascii" | "tras-dolar" | "cero-redondeado" | "solo-menor-igual-uno" | "espacio" | "siempre";
/** `__formato(v, modo)`: el formato de dos decimales con el signo según el modo. «correcto» es el CONTRATO (control del arnés); los demás son mutantes. */
const COLA = (modo: ModoSigno): string => `
const __formato = (v: any, modo: string): string => {
  const r = v.toDecimalPlaces(2, 4);
  const [entero, fraccion] = r.abs().toFixed(2).split(".");
  const cuerpo = entero.replace(/\\B(?=(\\d{3})+(?!\\d))/g, ".") + "," + fraccion;
  const menos = modo === "ascii" ? "-" : "\\u2212";
  const hayCero = r.isNeg() && !r.isZero();
  switch (modo) {
    case "ninguno": return "$ " + cuerpo;
    case "tras-dolar": return "$ " + (hayCero ? menos : "") + cuerpo;
    case "cero-redondeado": return (v.isNeg() ? menos : "") + "$ " + cuerpo;
    case "solo-menor-igual-uno": return (r.lte(-1) ? menos : "") + "$ " + cuerpo;
    case "espacio": return (hayCero ? menos + " " : "") + "$ " + cuerpo;
    case "siempre": return menos + "$ " + cuerpo;
    default: return (hayCero ? menos : "") + "$ " + cuerpo;
  }
};
export const pesosFijos = (v: any): string => __formato(v, ${JSON.stringify(modo)});
`;

const MUTANTES_REAL: readonly { readonly nombre: string; readonly modo: ModoSigno }[] = [
  { nombre: "quita el signo (el `.abs()` de hoy sin reponerlo)", modo: "ninguno" },
  { nombre: "signo ASCII «-» en vez del menos U+2212", modo: "ascii" },
  { nombre: "signo después del «$» («$ −1,50»)", modo: "tras-dolar" },
  { nombre: "signo en el cero redondeado («−$ 0,00»)", modo: "cero-redondeado" },
  { nombre: "signo solo si el valor ≤ -1 (falla en -0.005)", modo: "solo-menor-igual-uno" },
  { nombre: "espacio entre el signo y el «$»", modo: "espacio" },
  { nombre: "signo también en los positivos", modo: "siempre" },
];
const conCola = (modo: ModoSigno): string => {
  const original = textoReal();
  return copiaDelReal(cambiar(original, ANCLA, "function __pesosFijosOriginal(") + COLA(modo));
};

describe("mutantes sobre el TEXTO REAL de serializar-esperados.ts", () => {
  it("el texto real exporta `pesosFijos` una sola vez (se puede mutar sin conocer su cuerpo)", () => {
    expect(textoReal().split(ANCLA).length - 1).toBe(1);
  });

  it("la copia del texto real sin mutar cumple toda la batería: cero fallas (ROJO hoy: pierde el signo de los negativos)", async () => {
    expect(fallas(await cargarCopia(copiaDelReal(textoReal())))).toEqual([]);
  });

  it("CONTROL del arnés (verde hoy): el modo «correcto» del contrato, montado con la misma cola, cumple toda la batería", async () => {
    expect(fallas(await cargarCopia(conCola("correcto")))).toEqual([]);
  });

  it.each(MUTANTES_REAL.map((m) => [m.nombre, m] as const))("el texto real mutado muere: %s", async (_nombre, mutante) => {
    const mutado = conCola(mutante.modo);
    expect(mutado).not.toBe(copiaDelReal(textoReal()));
    expect(fallas(await cargarCopia(mutado)).length, "el mutante sobrevivió: ninguna fila de la batería lo detecta").toBeGreaterThan(0);
  });
});
