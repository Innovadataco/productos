// D-039 E2' A4 · candado de los CONSUMIDORES de las señales (NOTAS-E2 p4, p6, p9; plan §5 A4). Cinco reglas, cada una con su control positivo (y los negativos que hagan falta):
//  1. nadie lee `.color` en src/app/operar/** (el color de una señal lo pone la pantalla desde el estado, nunca se lee de la señal);
//  2. cada llamada a las señales con umbral (1, 2 y 7) en ensamblar.ts lleva la fila que leyó `leerUmbralesSenales` (`umbrales`), nunca un literal ni `null` (E3' T3: la fila viene de la tabla);
//  3. no aparece `dividendoYahoo` ni `dividendo_yahoo` en senales ni en senales-servidor (la señal 1 lee solo `dividendo_decretado`);
//  4. `umbralDeFila` y `senalConUmbral` se usan solo dentro de src/operar/senales;
//  5. ensamblar.ts importa «server-only».
// Rojo primero: ensamblar.ts existe como STUB (commit de tipos: solo `import "server-only"` y firmas) y no llama a ninguna señal, así que la regla 2 (en E2' era `umbrales: null`; E3' la invierte) está en rojo; la regla 5 (server-only) queda VERDE con el stub (candado); las reglas 1, 3 y 4 ya se cumplían hoy. Datos FICTICIOS.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const SRC = join(process.cwd(), "src");
const ENSAMBLAR = "operar/senales-servidor/ensamblar.ts";
const SENALES_CON_UMBRAL = ["senalDividendo", "senalComision", "senalPuntas"] as const;

const archivos = (dir: string): ReadonlyArray<readonly [string, string]> => {
  const raiz = join(SRC, dir);
  if (!existsSync(raiz)) return [];
  return (readdirSync(raiz, { recursive: true }) as string[]).filter((f) => /\.tsx?$/.test(f)).map((f): readonly [string, string] => [dir === "" ? f : `${dir}/${f}`, readFileSync(join(raiz, f), "utf8")]);
};

// ---- 1. nadie lee `.color`
const LEE_COLOR = /\.color\b|\[\s*['"`]color['"`]\s*\]|\{[^}]*\bcolor\b[^}]*\}\s*=[^=>]/;
const lectoresDeColor = (fs: ReadonlyArray<readonly [string, string]>): string[] => fs.filter(([, t]) => LEE_COLOR.test(t)).map(([r]) => r);

// ---- 2. la fila leída de la tabla en cada llamada
/** El texto de los argumentos de cada llamada a `nombre(...)` (con paréntesis balanceados); vacío si no se llama. */
function llamadasA(texto: string, nombre: string): string[] {
  const salida: string[] = [];
  const re = new RegExp(`\\b${nombre}\\s*\\(`, "g");
  for (let m = re.exec(texto); m !== null; m = re.exec(texto)) {
    let prof = 1;
    let i = m.index + m[0].length;
    const ini = i;
    for (; i < texto.length && prof > 0; i++) prof += texto[i] === "(" ? 1 : texto[i] === ")" ? -1 : 0;
    salida.push(texto.slice(ini, i - 1));
  }
  return salida;
}
/** La llamada pasa la variable `umbrales` (forma corta o `umbrales: umbrales`), nunca `null`, un literal ni otra expresión. */
const LLEVA_LA_FILA = /[{,]\s*umbrales\s*(?:(?=[,}])|:\s*umbrales\s*(?=[,}]))/;
/** Las llamadas a las tres señales con umbral que NO traen la fila leída, más las señales que no se llaman ninguna vez. */
function llamadasSinFila(texto: string): string[] {
  return SENALES_CON_UMBRAL.flatMap((n) => {
    const llamadas = llamadasA(texto, n);
    return llamadas.length === 0 ? [`${n}: sin llamadas`] : llamadas.filter((a) => !LLEVA_LA_FILA.test(a)).map(() => `${n}: sin la fila leída`);
  });
}
/** La variable `umbrales` de ensamblar.ts sale de `leerUmbralesSenales(tx)`, no de otra parte. */
const LEE_LA_TABLA = /\bconst\s+umbrales\s*=\s*await\s+leerUmbralesSenales\s*\(\s*tx\s*\)/;

// ---- 3. nada de dividendo_yahoo
const DIVIDENDO_YAHOO = /dividendo_?yahoo/i;
const conDividendoYahoo = (fs: ReadonlyArray<readonly [string, string]>): string[] => fs.filter(([, t]) => DIVIDENDO_YAHOO.test(t)).map(([r]) => r);

// ---- 4. umbralDeFila y senalConUmbral solo dentro de senales
const FABRICAS = /\b(?:umbralDeFila|senalConUmbral)\b/;
const fabricasFuera = (fs: ReadonlyArray<readonly [string, string]>): string[] => fs.filter(([r, t]) => !r.startsWith("operar/senales/") && FABRICAS.test(t)).map(([r]) => r);

// ---- 5. server-only
const IMPORTA_SERVER_ONLY = /^\s*import\s+["']server-only["']\s*;?/m;

describe("1 · nadie lee `.color` en src/app/operar", () => {
  it("ningún archivo de la pantalla lee el color de una señal", () => {
    const fs = archivos("app/operar");
    expect(fs.length).toBeGreaterThan(10);
    expect(lectoresDeColor(fs)).toEqual([]);
  });
  it("CONTROL POSITIVO · `.color`, `[\"color\"]` y la desestructuración lo ponen en rojo; un estilo `color:` no", () => {
    for (const t of ["const c = senal.color;", 'const c = s["color"];', "const { color } = senal;", "const { clave, color: c } = senal;"]) expect(lectoresDeColor([["app/operar/X.tsx", t]]), t).toEqual(["app/operar/X.tsx"]);
    for (const t of ['<p style={{ color: "red" }}>x</p>', "const color = 'x';", "const colores = { a: 1 };"]) expect(lectoresDeColor([["app/operar/X.tsx", t]]), t).toEqual([]);
  });
});

describe("2 · cada llamada de ensamblar.ts lleva la fila leída de la tabla", () => {
  it("ensamblar.ts existe, lee la fila con `leerUmbralesSenales(tx)` y llama a las tres señales con umbral pasando `umbrales`", () => {
    expect(existsSync(join(SRC, ENSAMBLAR))).toBe(true);
    const texto = readFileSync(join(SRC, ENSAMBLAR), "utf8");
    expect(LEE_LA_TABLA.test(texto)).toBe(true);
    expect(llamadasSinFila(texto)).toEqual([]);
    // las tres señales sin umbral también se llaman (las 6 se emiten): el stub vacío no pasa por «ninguna llamada mala»
    for (const n of ["senalNoPerder", "senalGananciaReal", "senalTendencia"]) expect(llamadasA(texto, n).length, n).toBeGreaterThanOrEqual(1);
  });
  it("CONTROL POSITIVO · una llamada con `null`, con un literal, con una variable de otro nombre, sin el campo o ausente lo pone en rojo; con la fila y llamadas anidadas pasa", () => {
    const ok = "senalDividendo({ a: f(1), umbrales });\nsenalComision({ lado, umbrales });\nsenalPuntas({ punta: leerPunta(a, b), umbrales: umbrales });";
    expect(llamadasSinFila(ok)).toEqual([]);
    expect(llamadasSinFila(ok.replace("senalComision({ lado, umbrales })", "senalComision({ lado, umbrales: null })"))).toEqual(["senalComision: sin la fila leída"]);
    expect(llamadasSinFila(ok.replace("senalComision({ lado, umbrales })", "senalComision({ lado, umbrales: FILA })"))).toEqual(["senalComision: sin la fila leída"]);
    expect(llamadasSinFila(ok.replace("senalPuntas({ punta: leerPunta(a, b), umbrales: umbrales })", "senalPuntas({ punta, umbrales: { id: 'x' } })"))).toEqual(["senalPuntas: sin la fila leída"]);
    expect(llamadasSinFila(ok.replace("senalDividendo({ a: f(1), umbrales })", "senalDividendo({ a: f(1) })"))).toEqual(["senalDividendo: sin la fila leída"]);
    expect(llamadasSinFila(ok.replace("senalComision({ lado, umbrales });\n", ""))).toEqual(["senalComision: sin llamadas"]);
    expect(llamadasSinFila(`${ok}\nsenalComision({ lado, umbrales: umbralesDe(x) });`)).toEqual(["senalComision: sin la fila leída"]);
    expect(llamadasSinFila(`${ok}\nsenalComision({ lado, otrosUmbrales });`)).toEqual(["senalComision: sin la fila leída"]);
  });
  it("CONTROL POSITIVO · la variable sale de `leerUmbralesSenales(tx)`: otra fuente no pasa", () => {
    expect(LEE_LA_TABLA.test("const umbrales = await leerUmbralesSenales(tx);")).toBe(true);
    expect(LEE_LA_TABLA.test("const umbrales = null;")).toBe(false);
    expect(LEE_LA_TABLA.test("const umbrales = FILA_FICTICIA;")).toBe(false);
    expect(LEE_LA_TABLA.test("const umbrales = { id: 'x' };")).toBe(false);
  });
});

describe("3 · nada de dividendo_yahoo en las señales ni en su servidor", () => {
  it("ni `dividendoYahoo` ni `dividendo_yahoo` en senales ni en senales-servidor", () => {
    const fs = [...archivos("operar/senales"), ...archivos("operar/senales-servidor")];
    expect(fs.length).toBeGreaterThan(8);
    expect(conDividendoYahoo(fs)).toEqual([]);
  });
  it("CONTROL POSITIVO · las dos formas, también en otra capitalización, lo ponen en rojo", () => {
    for (const t of ["tx.dividendoYahoo.findMany()", 'FROM dividendo_yahoo', "const x = DividendoYahoo;", "// dividendo_Yahoo"]) expect(conDividendoYahoo([["operar/senales-servidor/x.ts", t]]), t).toEqual(["operar/senales-servidor/x.ts"]);
    expect(conDividendoYahoo([["operar/senales-servidor/x.ts", "const dividendoDecretado = 1;"]])).toEqual([]);
  });
});

describe("4 · `umbralDeFila` y `senalConUmbral` solo dentro de src/operar/senales", () => {
  it("ningún archivo de src fuera de operar/senales los usa", () => {
    const fs = archivos("");
    expect(fs.map(([r]) => r)).toContain("operar/senales/construir.ts");
    expect(fabricasFuera(fs)).toEqual([]);
  });
  it("CONTROL POSITIVO · un uso en senales-servidor, en guardadas o en la pantalla lo pone en rojo; dentro de senales no", () => {
    for (const r of ["operar/senales-servidor/ensamblar.ts", "operar/guardadas/fila.ts", "app/operar/Decision.tsx"]) {
      expect(fabricasFuera([[r, "import { umbralDeFila } from '@/operar/senales/construir';"]]), r).toEqual([r]);
      expect(fabricasFuera([[r, "const s = senalConUmbral('comision', v, u, m);"]]), r).toEqual([r]);
    }
    expect(fabricasFuera([["operar/senales/comision.ts", "const u = umbralDeFila(fila, 'comision'); senalConUmbral(a, b, c, d);"]])).toEqual([]);
    expect(fabricasFuera([["operar/senales-servidor/x.ts", "const umbralDeFilaX = 1; // otra palabra"]])).toEqual([]);
  });
});

describe("5 · ensamblar.ts importa «server-only»", () => {
  it("ensamblar.ts existe y trae `import \"server-only\"`", () => {
    expect(existsSync(join(SRC, ENSAMBLAR))).toBe(true);
    expect(IMPORTA_SERVER_ONLY.test(readFileSync(join(SRC, ENSAMBLAR), "utf8"))).toBe(true);
  });
  it("CONTROL POSITIVO · la importación en la primera línea pasa; sin ella, o solo mencionada en un comentario, no", () => {
    expect(IMPORTA_SERVER_ONLY.test('import "server-only";\nexport const x = 1;')).toBe(true);
    expect(IMPORTA_SERVER_ONLY.test("import 'server-only'\nexport const x = 1;")).toBe(true);
    expect(IMPORTA_SERVER_ONLY.test("export const x = 1;")).toBe(false);
    expect(IMPORTA_SERVER_ONLY.test('// import "server-only";\nexport const x = 1;')).toBe(false);
    expect(IMPORTA_SERVER_ONLY.test('import { x } from "server-only-otro";')).toBe(false);
  });
});
