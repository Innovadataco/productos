// INV-SPEC-18 · F4 (ROJO) · DOS DECIMALES FIJOS en todo importe en pesos de los esperados (corrección pedida por el Líder: «$ 450,5» con un decimal y «$ 123.456.789,55» con dos).
// REGLA, UNA para todos: «$ 500,00», «$ 450,50», «$ 0,10», «$ 1.000,00», «$ 123.456.789,55», «$ 1.234.567,00», «$ 0,00». Miles con «.», decimales con «,». NO cambian: «—» y el US$ de los dólares.
// CONTRATO: (1) `pesosFijos(valor: Decimal): string` exportada de src/app/dividendos/serializar-esperados.ts, pura, con Decimal (nunca Number) y redondeo HALF_UP a centavos; (2) `aFila` y
// `aVistaEsperados` pintan con ella bruto, retención y neto (el valor esperado) en COP sin retención, con la aprendida y por defecto, y en USD con TRM; el USD sin TRM sigue en dólares;
// (3) el formateador COMPARTIDO `textoPesos` del simulador NO se toca (control con nombre); la «Proyección de pagos» y los diales de /dividendos tampoco (otra regla: control con nombre);
// (4) mutantes: la batería de abajo debe MATAR cada variante del formateo. Los mutantes del TEXTO REAL se arman renombrando `export function pesosFijos(` (debe existir una vez) y añadiendo
// al final una `pesosFijos` mutante; los mutantes de texto sobre un MODELO (la referencia de abajo) validan que la batería muerde. Negativos: no se esperan (un esperado no es negativo) y NO se
// fijan aquí; el verde puede decidirlo (la regla del simulador es «−$ 1,50»). Solo datos ficticios.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Prisma } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { dolares, NOTA_USD_SIN_CONVERTIR } from "@/datos-oficiales/decretos/moneda";
import { SIN_CIFRA } from "@/esperados/textos";
import { textoPesos } from "@/operar/simulador/textos";
import type { EsperadoVista } from "@/app/dividendos/serializar-esperados";
import { aVistaDividendos } from "@/app/dividendos/serializar";
import { D, FICT_A } from "../esperados/apoyo";
import { resultadosFicticios } from "./apoyo/panel.ficticio";
import { aprendidaEnPesos, porDefectoEnPesos, resultado, textosDe, unido, usdProvisional, usdSinTrm, type ResultadoUnionF4, type UnidoF4 } from "./apoyo/esperados.ficticio";

// ───────────── El módulo real (el verde exporta `pesosFijos`) ─────────────

interface ModuloSerializar {
  pesosFijos?: (valor: Prisma.Decimal) => string;
  aFila(u: UnidoF4, nemotecnicos: ReadonlyMap<string, string>): EsperadoVista;
  aVistaEsperados(r: ResultadoUnionF4, nemotecnicos: ReadonlyMap<string, string>, hoy: Date): { tipo: string; filas: readonly EsperadoVista[] };
}
const RUTA_REAL = resolve(dirname(fileURLToPath(import.meta.url)), "../../../src/app/dividendos/serializar-esperados.ts");
const NEMOS = new Map([[FICT_A, "FICT-A"]]);
const HOY = new Date("2028-03-16T12:00:00Z");

const real = async (): Promise<ModuloSerializar> => (await import("@/app/dividendos/serializar-esperados")) as unknown as ModuloSerializar;
async function pesosFijosReal(): Promise<(v: Prisma.Decimal) => string> {
  const f = (await real()).pesosFijos;
  if (typeof f !== "function") throw new Error("F4 rojo: serializar-esperados.ts aún no exporta `pesosFijos` (lo crea la fase verde).");
  return f;
}
const filaDe = async (u: UnidoF4): Promise<EsperadoVista> => (await real()).aFila(u, NEMOS);
const campos = (f: EsperadoVista) => ({ bruto: f.bruto, retencion: f.retencion, neto: f.neto });

// ───────────── La tabla (la regla) ─────────────

/** [valor como texto decimal, lo que debe pintarse]. HALF_UP exacto a centavos. */
const TABLA: readonly (readonly [string, string])[] = [
  ["500", "$ 500,00"],
  ["450.5", "$ 450,50"],
  ["0.1", "$ 0,10"],
  ["1000", "$ 1.000,00"],
  ["123456789.55", "$ 123.456.789,55"],
  ["1234567", "$ 1.234.567,00"],
  ["0", "$ 0,00"],
  ["0.00", "$ 0,00"],
  ["100", "$ 100,00"],
  ["12.3456", "$ 12,35"],
  ["999999.999", "$ 1.000.000,00"],
  // Redondeo HALF_UP a centavos, exacto: lo que Number.toFixed deja caer (1.005 y 1.255 son 1.00499… y 1.25499… en punto flotante).
  ["0.005", "$ 0,01"],
  ["0.004", "$ 0,00"],
  ["1.005", "$ 1,01"],
  ["1.255", "$ 1,26"],
  ["999.995", "$ 1.000,00"],
  // Más allá de la precisión de Number (2^53 ≈ 9,007e15): sin pasar por Number.
  ["123456789012345.67", "$ 123.456.789.012.345,67"],
  ["12345678901234567.89", "$ 12.345.678.901.234.567,89"],
];

describe("pesosFijos · la tabla: dos decimales fijos, miles con «.» y decimales con «,»", () => {
  it.each(TABLA)("%s → %s", async (entrada, esperado) => {
    expect((await pesosFijosReal())(D(entrada))).toBe(esperado);
  });

  it("es pura: no cambia el Decimal que recibe y da lo mismo cada vez", async () => {
    const f = await pesosFijosReal();
    const v = D("450.5");
    expect(f(v)).toBe("$ 450,50");
    expect(v.toString()).toBe("450.5");
    expect(f(v)).toBe(f(v));
  });

  it("siempre dos decimales: ningún resultado tiene 0, 1, 3 o más cifras tras la coma", async () => {
    const f = await pesosFijosReal();
    for (const [entrada] of TABLA) expect(f(D(entrada)), entrada).toMatch(/^\$ \d{1,3}(\.\d{3})*,\d{2}$/);
  });
});

// ───────────── Las filas: COP sin retención, con la aprendida, por defecto, USD con TRM y sin TRM ─────────────

describe("aFila · todo importe en pesos con dos decimales fijos", () => {
  it("COP sin retención (por confirmar): bruto y neto «$ 450,50»; sin retención", async () => {
    const f = await filaDe(unido({ brutoCop: D("450.50"), netoCop: D("450.50") }));
    expect(campos(f)).toEqual({ bruto: "$ 450,50", retencion: null, neto: "$ 450,50" });
  });

  it("COP con retención aprendida: bruto, retención y neto, cada uno con sus dos decimales", async () => {
    const f = await filaDe(unido(aprendidaEnPesos({ brutoCop: D("1000.00"), retencionCop: D("80.00"), netoCop: D("920.00") })));
    expect(campos(f)).toEqual({ bruto: "$ 1.000,00", retencion: "$ 80,00", neto: "$ 920,00" });
  });

  it("CONTROL (verde hoy y debe seguir): COP con retención aprendida y cifras grandes que ya traen centavos: «$ 123.456.789,55» sigue con sus dos decimales", async () => {
    const f = await filaDe(unido(aprendidaEnPesos({ brutoCop: D("123456789.55"), retencionCop: D("9876543.17"), netoCop: D("113580246.38") })));
    expect(campos(f)).toEqual({ bruto: "$ 123.456.789,55", retencion: "$ 9.876.543,17", neto: "$ 113.580.246,38" });
  });

  it("COP con retención por defecto: enteros con «,00»", async () => {
    const f = await filaDe(unido(porDefectoEnPesos({ brutoCop: D("500.00"), retencionCop: D("35.00"), netoCop: D("465.00") })));
    expect(campos(f)).toEqual({ bruto: "$ 500,00", retencion: "$ 35,00", neto: "$ 465,00" });
  });

  it("una retención de cero (no nula) es «$ 0,00»; un bruto de diez centavos es «$ 0,10»", async () => {
    const f = await filaDe(unido(aprendidaEnPesos({ brutoCop: D("0.10"), retencionCop: D("0.00"), netoCop: D("0.10") })));
    expect(campos(f)).toEqual({ bruto: "$ 0,10", retencion: "$ 0,00", neto: "$ 0,10" });
  });

  it("un valor de siete cifras: «$ 1.234.567,00»", async () => {
    const f = await filaDe(unido({ brutoCop: D("1234567"), netoCop: D("1234567") }));
    expect(campos(f)).toEqual({ bruto: "$ 1.234.567,00", retencion: null, neto: "$ 1.234.567,00" });
  });

  it("USD con TRM (en pesos, provisional): bruto y neto en pesos con dos decimales y nunca el US$ del bruto", async () => {
    const f = await filaDe(unido(usdProvisional()));
    expect(campos(f)).toEqual({ bruto: "$ 100.012,50", retencion: null, neto: "$ 100.012,50" });
    expect(f.bruto).not.toContain("US$");
  });

  it("USD con TRM y un valor redondo en pesos: «$ 100.000,00»", async () => {
    const f = await filaDe(unido(usdProvisional({ brutoCop: D("100000.00"), netoCop: D("100000.00") })));
    expect(campos(f)).toEqual({ bruto: "$ 100.000,00", retencion: null, neto: "$ 100.000,00" });
  });

  it("USD con TRM y retención en pesos: la retención y el neto también llevan dos decimales", async () => {
    const f = await filaDe(unido(usdProvisional({ retencionOrigen: "APRENDIDA", retencionTasa: D("0.08"), retencionCop: D("8001.00"), netoCop: D("92011.50") })));
    expect(campos(f)).toEqual({ bruto: "$ 100.012,50", retencion: "$ 8.001,00", neto: "$ 92.011,50" });
  });
});

describe("aVistaEsperados · la sección entera con la misma regla, y ningún importe en pesos sin sus dos decimales", () => {
  const unidos = [
    unido({ cuota: 1, brutoCop: D("450.50"), netoCop: D("450.50") }),
    unido({ cuota: 2, ...aprendidaEnPesos({ brutoCop: D("123456789.55"), retencionCop: D("9876543.17"), netoCop: D("113580246.38") }) }),
    unido({ cuota: 3, ...usdProvisional() }),
    unido({ cuota: 4, ...porDefectoEnPesos({ brutoCop: D("500.00"), retencionCop: D("35.00"), netoCop: D("465.00") }) }),
    unido({ cuota: 5, ...usdSinTrm() }),
  ];

  it("cada fila de la sección trae los importes con dos decimales, en su orden", async () => {
    const s = (await real()).aVistaEsperados(resultado(unidos), NEMOS, HOY);
    expect(s.tipo).toBe("OK");
    expect(s.filas.map(campos)).toEqual([
      { bruto: "$ 450,50", retencion: null, neto: "$ 450,50" },
      { bruto: "$ 123.456.789,55", retencion: "$ 9.876.543,17", neto: "$ 113.580.246,38" },
      { bruto: "$ 100.012,50", retencion: null, neto: "$ 100.012,50" },
      { bruto: "$ 500,00", retencion: "$ 35,00", neto: "$ 465,00" },
      { bruto: dolares("25"), retencion: null, neto: SIN_CIFRA },
    ]);
  });

  it("CONTROL (verde hoy y debe seguir): la sección y aFila dan la misma cadena para el mismo esperado (una sola regla)", async () => {
    const m = await real();
    const s = m.aVistaEsperados(resultado(unidos), NEMOS, HOY);
    expect(s.filas.map(campos)).toEqual(unidos.map((u) => campos(m.aFila(u, NEMOS))));
  });

  it("BARRIDO: todo texto con «$ » de la fila (salvo US$) es «$ » + miles + «,» + dos cifras; y las etiquetas, las acciones y lo calculado no llevan importes en pesos", async () => {
    const s = (await real()).aVistaEsperados(resultado(unidos), NEMOS, HOY);
    const importes = s.filas.flatMap((f) => [f.bruto, f.retencion, f.neto]).filter((t): t is string => t !== null && /(?<!US)\$ /.test(t));
    expect(importes.length).toBeGreaterThanOrEqual(10);
    for (const t of importes) expect(t, t).toMatch(/^\$ \d{1,3}(\.\d{3})*,\d{2}$/);
    for (const f of s.filas) for (const t of textosDe([f.etiquetas, f.acciones, f.calculado, f.fechaEx, f.fechaPago])) expect(t, t).not.toMatch(/(?<!US)\$ \d/);
  });
});

// ───────────── Controles verdes con nombre (lo que NO debe cambiar) ─────────────

describe("controles verdes · el US$ y el «—» no cambian", () => {
  it("USD sin TRM: el bruto sale en dólares con sus dos decimales («US$ 25,00»), el neto es «—» y no hay retención", async () => {
    const f = await filaDe(unido(usdSinTrm()));
    expect(campos(f)).toEqual({ bruto: "US$ 25,00", retencion: null, neto: "—" });
    expect(f.bruto).toBe(dolares("25"));
    expect(f.etiquetas).toContain(NOTA_USD_SIN_CONVERTIR);
  });

  it("USD sin TRM con otro valor en dólares: «US$ 15,00»; nunca «$ 0,00» ni «$ 0»", async () => {
    const f = await filaDe(unido(usdSinTrm({ bruto: D("15") })));
    expect(f.bruto).toBe("US$ 15,00");
    expect(f.neto).toBe("—");
    expect(textosDe(f).join("|")).not.toMatch(/(?<!US)\$ 0(?![\d.,])/);
  });

  it("el «—» es el de siempre (raya larga) y la fila de USD sin TRM no pinta ningún importe en pesos", async () => {
    expect(SIN_CIFRA).toBe("\u2014");
    const f = await filaDe(unido(usdSinTrm()));
    expect([f.bruto, f.retencion, f.neto].filter((t) => t !== null && /(?<!US)\$ /.test(t))).toEqual([]);
  });
});

describe("controles verdes · el formateador COMPARTIDO del simulador (`textoPesos`) NO se toca: el verde no lo cambia", () => {
  it.each([
    ["500", "$ 500"],
    ["450.5", "$ 450,5"],
    ["0.1", "$ 0,1"],
    ["1000", "$ 1.000"],
    ["123456789.55", "$ 123.456.789,55"],
    ["1234567", "$ 1.234.567"],
    ["0", "$ 0"],
    ["0.005", "$ 0,01"],
    ["0.004", "$ 0"],
    ["4600.13", "$ 4.600,13"],
  ])("textoPesos(%s) sigue dando %s (decimales variables, hasta dos)", (entrada, esperado) => {
    expect(textoPesos(D(entrada))).toBe(esperado);
  });

  it("negativos del simulador: «−$ 1,5» con el menos matemático; lo que redondea a cero no lleva signo", () => {
    expect(textoPesos(D("-1.5"))).toBe("\u2212$ 1,5");
    expect(textoPesos(D("-0.004"))).toBe("$ 0");
  });
});

describe("controles verdes · /dividendos: la «Proyección de pagos», el total y los diales NO cambian de formato (otra regla)", () => {
  const v = aVistaDividendos(resultadosFicticios("1a"));

  it("el «Total proyectado», el decretado y el supuesto salen sin decimales: «$ 51.800», «$ 34.200», «$ 17.600»", () => {
    expect([v.proyeccion.total, v.proyeccion.decretadoTexto, v.proyeccion.supuestoTexto]).toEqual(["$ 51.800", "$ 34.200", "$ 17.600"]);
  });

  it("las filas del detalle de la proyección y sus barras: «$ 15.000», «$ 19.200», «$ 17.600», sin «,00»", () => {
    expect(v.proyeccion.filas.map((f) => f.bruto)).toEqual(["$ 15.000", "$ 19.200", "$ 17.600"]);
    expect(v.proyeccion.barras.map((b) => b.totalTexto)).toEqual(["$ 15.000", "$ 19.200", "$ 17.600"]);
    expect(v.proyeccion.aria).toBe("Proyección a 1 año, total $ 51.800: decretado $ 34.200 y supuesto $ 17.600; jul-2027 $ 15.000 decretado; dic-2027 $ 19.200 decretado; mar-2028 $ 17.600 supuesto");
  });

  it("la tarjeta de «$ 500» de la proyección sigue como «$ 500» (no «$ 500,00») y un total con centavos se redondea a pesos enteros («$ 451»)", () => {
    const base = resultadosFicticios("6m");
    const con = (total: string) => aVistaDividendos({ ...base, proyeccion: { ...base.proyeccion, total: D(total), totalDecretado: D(total), totalSupuesto: D("0") } }).proyeccion;
    expect([con("500").total, con("500").decretadoTexto, con("500").supuestoTexto]).toEqual(["$ 500", "$ 500", "$ 0"]);
    expect(con("450.5").total).toBe("$ 451");
  });

  it("el neto acumulado y la rentabilidad (diales y tarjetas) siguen en pesos enteros: «$ 71.181», «$ 16.100.000»", () => {
    expect(v.netoAcumulado.valor).toBe("$ 71.181");
    expect(v.rentabilidad.nota).toBe("$ 71.181 ÷ $ 16.100.000 de costo.");
  });
});

// ───────────── Mutantes: la batería debe matar cada variante del formateo ─────────────

type Modulo = { pesosFijos?: (valor: Prisma.Decimal) => string };
const BATERIA: readonly (readonly [string, string])[] = TABLA;
function fallas(m: Modulo): string[] {
  return BATERIA.filter(([entrada, esperado]) => {
    try {
      return m.pesosFijos?.(D(entrada)) !== esperado;
    } catch {
      return true;
    }
  }).map(([entrada]) => entrada);
}

const CARPETA = join(dirname(fileURLToPath(import.meta.url)), `mutados-pesos-fijos-tmp-${process.pid}`);
let contador = 0;
async function cargarCopia(texto: string): Promise<Modulo> {
  contador += 1;
  const ruta = join(CARPETA, `pesos-mutada-${contador}.ts`);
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

// ── A) Sobre un MODELO (la referencia): validan que la batería muerde. Pasarán a texto real si el verde adopta esta referencia tal cual. ──
const REFERENCIA = [
  'import type { EsperadoLeido } from "@/esperados/unidos";',
  "type Decimal = NonNullable<EsperadoLeido[\"brutoCop\"]>;",
  "const MILES = /\\B(?=(\\d{3})+(?!\\d))/g;",
  "const ESCALA = 2;",
  "/** ROUND_HALF_UP de Decimal.js, como número: este módulo no importa @prisma/client (lo exige esperados-vista.test.ts). */",
  "const REDONDEO = 4;",
  "export function pesosFijos(valor: Decimal): string {",
  "  const redondeado = valor.toDecimalPlaces(ESCALA, REDONDEO);",
  '  const [entero, fraccion] = redondeado.abs().toFixed(ESCALA).split(".");',
  '  return "$ " + entero!.replace(MILES, ".") + "," + fraccion;',
  "}",
  "",
].join("\n");

interface MutanteModelo {
  readonly nombre: string;
  readonly cambios: readonly (readonly [desde: string, hacia: string])[];
}
const MUTANTES_MODELO: readonly MutanteModelo[] = [
  { nombre: "escala 1 (un decimal)", cambios: [["const ESCALA = 2;", "const ESCALA = 1;"]] },
  { nombre: "escala 3 (tres decimales)", cambios: [["const ESCALA = 2;", "const ESCALA = 3;"]] },
  { nombre: "escala 0 (sin decimales)", cambios: [["const ESCALA = 2;", "const ESCALA = 0;"]] },
  { nombre: "redondeo hacia abajo (ROUND_DOWN) en vez de HALF_UP", cambios: [["const REDONDEO = 4;", "const REDONDEO = 1;"]] },
  { nombre: "redondeo hacia arriba (CEIL) en vez de HALF_UP", cambios: [["const REDONDEO = 4;", "const REDONDEO = 2;"]] },
  { nombre: "redondeo HALF_EVEN en vez de HALF_UP", cambios: [["const REDONDEO = 4;", "const REDONDEO = 6;"]] },
  { nombre: "redondea con Number (toFixed del número)", cambios: [["const redondeado = valor.toDecimalPlaces(ESCALA, REDONDEO);", "const redondeado = new (valor.constructor as new (v: string) => Decimal)(Number(valor.toString()).toFixed(ESCALA));"]] },
  { nombre: "formatea con Number (toFixed tras el redondeo exacto)", cambios: [['redondeado.abs().toFixed(ESCALA).split(".")', 'Number(redondeado.abs().toString()).toFixed(ESCALA).split(".")']] },
  { nombre: "sin ceros de relleno (toString en vez de toFixed)", cambios: [['redondeado.abs().toFixed(ESCALA).split(".")', 'redondeado.abs().toString().split(".")']] },
  { nombre: "sin separador de miles", cambios: [['entero!.replace(MILES, ".")', "entero!"]] },
  { nombre: "miles con coma", cambios: [['entero!.replace(MILES, ".")', 'entero!.replace(MILES, ",")']] },
  { nombre: "decimales con punto", cambios: [['"," + fraccion', '"." + fraccion']] },
  { nombre: "vuelve a `textoPesos` (decimales variables)", cambios: [['import type { EsperadoLeido } from "@/esperados/unidos";', 'import type { EsperadoLeido } from "@/esperados/unidos";\nimport { textoPesos } from "@/operar/simulador/textos";'], ['  return "$ " + entero!.replace(MILES, ".") + "," + fraccion;', "  return textoPesos(valor);"]] },
];

describe("mutantes sobre el MODELO (referencia): la batería mata cada variante", () => {
  it("la referencia sin mutar cumple toda la batería: cero fallas", async () => {
    expect(fallas(await cargarCopia(REFERENCIA))).toEqual([]);
  });

  it("hay mutantes con nombres distintos", () => {
    expect(MUTANTES_MODELO.length).toBeGreaterThanOrEqual(12);
    expect(new Set(MUTANTES_MODELO.map((m) => m.nombre)).size).toBe(MUTANTES_MODELO.length);
  });

  it.each(MUTANTES_MODELO.map((m) => [m.nombre, m] as const))("muere: %s", async (_nombre, mutante) => {
    const mutado = mutante.cambios.reduce((t, [desde, hacia]) => cambiar(t, desde, hacia), REFERENCIA);
    expect(mutado, "la mutación debe cambiar el código").not.toBe(REFERENCIA);
    expect(fallas(await cargarCopia(mutado)).length, "el mutante sobrevivió: ninguna fila de la batería lo detecta").toBeGreaterThan(0);
  });
});

// ── B) Sobre el TEXTO REAL de serializar-esperados.ts: la copia sin mutar pasa la batería (rojo hoy: no hay `pesosFijos`), y cada mutante reemplaza `pesosFijos` por una variante. ──
const ANCLA = "export function pesosFijos(";
const textoReal = (): string => readFileSync(RUTA_REAL, "utf8");
/** Una copia del texto real que carga desde la carpeta temporal (sus relativas pasan a alias). */
const copiaDelReal = (texto: string): string => texto.replaceAll('from "../', 'from "@/app/').replaceAll('from "./', 'from "@/app/dividendos/');

/** La `pesosFijos` mutante, que usa `__formato(v, escala, redondeo, conNumber, miles, decimal)`. Los alias `__` no chocan con nada de la fuente. */
const MUTANTES_REAL: readonly { readonly nombre: string; readonly cuerpo: string }[] = [
  { nombre: "vuelve a `textoPesos` (quita el decimal fijo)", cuerpo: "(v: any): string => __textoPesos(v)" },
  { nombre: "escala 1", cuerpo: "(v: any): string => __formato(v, 1, 4, false, '.', ',')" },
  { nombre: "escala 3", cuerpo: "(v: any): string => __formato(v, 3, 4, false, '.', ',')" },
  { nombre: "redondeo hacia abajo", cuerpo: "(v: any): string => __formato(v, 2, 1, false, '.', ',')" },
  { nombre: "redondeo HALF_EVEN", cuerpo: "(v: any): string => __formato(v, 2, 6, false, '.', ',')" },
  { nombre: "redondea con Number", cuerpo: "(v: any): string => __formato(v, 2, 4, true, '.', ',')" },
  { nombre: "sin separador de miles", cuerpo: "(v: any): string => __formato(v, 2, 4, false, '', ',')" },
  { nombre: "decimales con punto y miles con coma", cuerpo: "(v: any): string => __formato(v, 2, 4, false, ',', '.')" },
];
const COLA = (cuerpo: string): string => `
import { Prisma as __Prisma } from "@prisma/client";
import { textoPesos as __textoPesos } from "@/operar/simulador/textos";
const __formato = (v: any, escala: number, redondeo: number, conNumber: boolean, miles: string, decimal: string): string => {
  const r = conNumber ? new __Prisma.Decimal(Number(v.toString()).toFixed(escala)) : v.toDecimalPlaces(escala, redondeo);
  const [entero, fraccion] = r.abs().toFixed(escala).split(".");
  return "$ " + entero.replace(/\\B(?=(\\d{3})+(?!\\d))/g, miles) + decimal + (fraccion ?? "");
};
export const pesosFijos = ${cuerpo};
`;

describe("mutantes sobre el TEXTO REAL de serializar-esperados.ts", () => {
  it("el texto real exporta `pesosFijos` una sola vez (se puede mutar sin conocer su cuerpo)", () => {
    expect(textoReal().split(ANCLA).length - 1, "falta `export function pesosFijos(` (lo crea la fase verde)").toBe(1);
  });

  it("la copia del texto real sin mutar cumple toda la batería: cero fallas", async () => {
    expect(fallas(await cargarCopia(copiaDelReal(textoReal())))).toEqual([]);
  });

  it.each(MUTANTES_REAL.map((m) => [m.nombre, m] as const))("el texto real mutado muere: %s", async (_nombre, mutante) => {
    const original = textoReal();
    const mutado = cambiar(original, ANCLA, "function __pesosFijosOriginal(") + COLA(mutante.cuerpo);
    expect(mutado).not.toBe(original);
    expect(fallas(await cargarCopia(copiaDelReal(mutado))).length, "el mutante sobrevivió: ninguna fila de la batería lo detecta").toBeGreaterThan(0);
  });
});
