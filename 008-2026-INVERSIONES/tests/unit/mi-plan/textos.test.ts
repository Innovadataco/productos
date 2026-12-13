// «Mi plan» · los textos: la condicional habla del PRECIO DE LA ORDEN (nunca «cierra»), «la mitad» es una nota, ningún texto
// recomienda comprar ni vender y la fila se lee con palabras del dueño. Puro.
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { aFormulario, resumenDeFila } from "@/app/mi-plan/formulario";
import { TEXTOS_MI_PLAN } from "@/app/mi-plan/textos";
import { rotuloCondicional } from "@/plan/mi-plan/textos";
import { FILA_LIBRE } from "@/app/mi-plan/formulario";

const IMPERATIVOS = /\b(compre|venda|compra ya|vende ya|recomend\w*|debería|le conviene|le sugerimos)\b/i;
const llamar = (f: (...a: never[]) => string): string[] => [[3, "1-ago-2027"], ["algo", 3]].flatMap((a) => { try { return [f(...(a as never[]))]; } catch { return []; } });
const todos = (v: unknown): string[] => (typeof v === "string" ? [v] : typeof v === "function" ? llamar(v as (...a: never[]) => string) : Array.isArray(v) ? v.flatMap(todos) : typeof v === "object" && v !== null ? Object.values(v).flatMap(todos) : []);

describe("textos de «Mi plan»", () => {
  it("la condicional incluye el nivel (el motor la cumple también EN el nivel): «menor/mayor o igual que $ X»", () => {
    expect(rotuloCondicional("BAJO", "1250")).toBe("si el precio de su orden es menor o igual que $ 1.250");
    expect(rotuloCondicional("SOBRE", "1250")).toBe("si el precio de su orden es mayor o igual que $ 1.250");
  });
  it("los matices siguen el sentido: «o por debajo» en BAJO, «o por encima» en SOBRE; ninguno dice «cierra»", () => {
    expect(TEXTOS_MI_PLAN.MATICES.BAJO).toEqual([
      "Se cumple si el precio de su orden queda en $ X o por debajo.",
      "Con este nivel, una compra a $ X o menos también sale NO.",
      "No vender hasta el día elegido, ese día incluido.",
    ]);
    expect(TEXTOS_MI_PLAN.MATICES.SOBRE).toEqual([
      "Se cumple si el precio de su orden queda en $ X o por encima.",
      "No vender hasta el día elegido, ese día incluido.",
    ]);
  });
  it("ningún texto dice «cierra» o «cierre», ni en la pantalla ni en las reglas que escribe", () => {
    const fuentes = ["src/app/mi-plan", "src/plan/mi-plan"].flatMap((d) => readdirSync(join(__dirname, "../../..", d)).filter((n) => /\.tsx?$/.test(n)).map((n) => readFileSync(join(__dirname, "../../..", d, n), "utf8")));
    for (const t of todos(TEXTOS_MI_PLAN)) expect(t.toLowerCase(), t).not.toMatch(/\bcierr[ae]\b/);
    for (const f of fuentes) expect(f.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "")).not.toMatch(/["'`][^"'`\n]*\bcierr[ae]\b[^"'`\n]*["'`]/i);
  });
  it("«la mitad» queda como nota: la cantidad ofrece solo «todas» o «un número»", () => {
    expect(TEXTOS_MI_PLAN.LA_MITAD).toContain("escríbalo en la nota");
  });
  it("ningún texto recomienda comprar ni vender", () => {
    for (const t of todos(TEXTOS_MI_PLAN)) expect(t.replace(/no recomienda comprar ni vender/gi, ""), t).not.toMatch(IMPERATIVOS);
  });
  it("la fila se resume con palabras del dueño, sin enums", () => {
    expect(resumenDeFila(FILA_LIBRE)).toBe("Comprar: Sí · Vender: Sí");
    expect(resumenDeFila({ ...FILA_LIBRE, comprar: "NO", vender: "NO", hasta: "2027-08-01" })).toBe("Comprar: No · Vender: No · hasta el 1-ago-2027");
    expect(resumenDeFila({ ...FILA_LIBRE, comprar: null, vender: "NO", hastaPorDefinir: true })).toBe("Comprar: por definir · Vender: No · hasta: por definir");
    expect(resumenDeFila({ ...FILA_LIBRE, vender: "SOLO_SI", cuando: "TEXTO", texto: "lo decide el comité" })).toBe("Comprar: Sí · Vender: solo si lo decide el comité (sin efecto: el sistema no lo evalúa)");
    expect(resumenDeFila({ ...FILA_LIBRE, vender: "SOLO_SI", sentido: "SOBRE", nivel: "900" })).toBe("Comprar: Sí · Vender: solo si el precio de su orden es mayor o igual que $ 900 (todas)");
  });
  it("aFormulario pasa el nivel y la cantidad a es-CO y recuerda la forma del «solo si»", () => {
    const f = aFormulario({ especieId: "e", comprar: "NO", vender: "SOLO_SI", soloSi: { tipo: "PRECIO", sentido: "SOBRE", nivel: "1250.5", cantidad: "4613" }, hasta: "2027-09-30", hastaPorDefinir: false, nota: "n" });
    expect(f).toMatchObject({ comprar: "NO", vender: "SOLO_SI", cuando: "PRECIO", sentido: "SOBRE", nivel: "1.250,5", cantidadModo: "NUMERO", cantidad: "4.613", hasta: "2027-09-30", nota: "n" });
    expect(aFormulario({ especieId: "e", comprar: "SI", vender: "SOLO_SI", soloSi: { tipo: "TEXTO", texto: "x" }, hasta: null, hastaPorDefinir: false, nota: "" })).toMatchObject({ cuando: "TEXTO", texto: "x", hasta: "" });
  });
});
