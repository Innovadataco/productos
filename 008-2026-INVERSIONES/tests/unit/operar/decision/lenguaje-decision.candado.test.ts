// D-039 fase 1 (letra F) · candado de lenguaje PROPIO de la zona `[data-decision]` (src/app/operar/decision/**): ni consejo ni juicio (`prohibidasEn`) en lo
// que se pinta (una matriz de casos con los bordes de pérdida, cero y sin dato), en la lista cerrada de textos y en el fuente de la zona (comentarios incluidos),
// SIN excepciones de frase. Solo el legado hasta F8 queda fuera del barrido, listado uno por uno y con su control positivo (si deja de morder, sobra la exclusión).
// Tampoco «va a», «suba», «baje», «peor», «mejor». Con controles positivos. El candado de practico/ no se toca.
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { aVistaDecision } from "@/app/operar/decision/vista";
import { TEXTOS } from "@/app/operar/decision/textos";
import { AVISO_TICK_EN_BORDE } from "@/app/operar/texto-tick";
import { proximos } from "@/datos-oficiales/decretos/proximos";
import { prohibidasEn as prohibidasGlobal } from "../informe/lenguaje";
import { esLegadoDeLaZona, LEGADO_DE_LA_ZONA_HASTA_F8, prohibidasEnZonaDecision as prohibidasEn, prohibidasEnFuenteDecision } from "./apoyo/lenguaje-zona";
import { compra, venta, decreto, reglaFicticia, D, dia, escenariosFicticios, HOY } from "./apoyo/calculos.ficticio";
import { diasHabiles } from "../../analisis/fixtures/portafolio.ficticio";
import { vistaDe } from "./apoyo/senales-del-motor.ficticio";

const ZONA = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..", "src", "app", "operar", "decision");
const JUICIO = /(?<![\p{L}\p{N}])(va a|suba|baje|subir[aá]|bajar[aá]|peor|mejor)(?![\p{L}\p{N}])/iu;

const textosDe = (v: ReturnType<typeof aVistaDecision>): string[] => [
  ...v.cifras.map((c) => c.texto),
  ...(v.punta === undefined ? [] : v.punta.filas.flatMap((f) => (f.rotulo === null ? [f.texto] : [f.rotulo, f.texto]))),
  ...(v.tick === null ? [] : [v.tick.rotulo]),
  ...v.secciones.flatMap((s) => [s.titulo, ...s.filas.flatMap((f) => (f.rotulo === null ? [f.texto] : [f.rotulo, f.texto]))]),
];

/** Los bordes de la venta: ganancia que redondea a cero, pérdida y ganancia de un medio centavo, y la compra y la venta sin cierres. */
function bordes() {
  const base = venta();
  const con = (g: string) => ({ ...base, venta: { ...(base.venta as object), gananciaRealizada: g } }) as typeof base;
  const base0 = escenariosFicticios();
  const sinCierres = { ...base0, accion: { ...base0.accion, cierres: [] } };
  return [con("0"), con("0.004"), con("-0.004"), con("0.005"), con("-0.005"), venta("61250", { escenarios: sinCierres })];
}

function matriz() {
  const sinCierres = { ...escenariosFicticios(), accion: { ...escenariosFicticios().accion, cierres: [] } };
  const corta = escenariosFicticios("FICT-A", diasHabiles("2019-01-02", 30));
  const enDuda = { hoy: dia("2027-06-16"), proximos: proximos([decreto()], new Map(), dia("2027-06-16")) };
  const escision = { proximos: proximos([decreto({ tipo: "FRACCION_ESCISION", valorPorAccion: D(0) })], new Map(), HOY) };
  return [
    compra(), compra({ tarifas: {} }), compra({ proximos: [] }), compra({ escenarios: corta }), compra({ escenarios: sinCierres }), compra(escision),
    compra({}, [reglaFicticia({ nivel: D(987654) })]), compra({}, []), compra({}, [reglaFicticia({ id: "r2", instrumentoId: "FICT-A", condicion: "CIERRE_SOBRE", nivel: D(1500) })]),
    venta(), venta("1000"), venta("90000"), venta("61250", { tarifas: {} }), venta("61250", enDuda), venta("61250", { proximos: [] }),
    venta("61250", { escenarios: corta }), ...bordes(),
  ];
}

describe("lenguaje de la decisión", () => {
  it("la matriz de casos no tiene consejo ni juicio en nada de lo que se pinta (con control positivo)", () => {
    const todo = matriz().flatMap((r) => textosDe(vistaDe(r)));
    expect(todo.length).toBeGreaterThan(150);
    expect(todo.flatMap(prohibidasEn)).toEqual([]);
    expect(todo.filter((t) => JUICIO.test(t))).toEqual([]);
    expect(prohibidasEn("Le conviene vender esta especie")).not.toEqual([]);
    expect(JUICIO.test("el precio va a bajar")).toBe(true);
  });

  it("la matriz pinta las líneas del boceto y los bordes que el candado debe cubrir (si no aparecen, la matriz no prueba nada)", () => {
    const todo = matriz().flatMap((r) => vistaDe(r).cifras.map((c) => c.texto));
    for (const parte of [/^Paga \$/, /^orden \$/, /^Para no perder: vender sobre/, /^Con la historia: /, /^Recibe \$/, /^Ganancia real \$/, /^Pérdida real \$/, /^Sin ganancia ni pérdida frente a su costo/, /^Si espera 3 meses: /,
      /^Paga: sin dato$/, /^Recibe: sin dato$/, /^Ganancia real: sin dato$/, /^Para no perder: sin dato$/, /^Con la historia, a 3 meses: sin dato$/, /^Si espera 3 meses: sin dato$/]) {
      expect(todo.some((t) => parte.test(t)), String(parte)).toBe(true);
    }
  });

  it("la lista cerrada de textos no aconseja", () => {
    const fijos = (Object.values(TEXTOS) as unknown[]).filter((v): v is string => typeof v === "string");
    expect(fijos.length).toBeGreaterThan(15);
    expect(fijos.flatMap(prohibidasEn)).toEqual([]);
    expect(fijos.filter((t) => JUICIO.test(t))).toEqual([]);
  });

  it("las plantillas con cifra (las líneas de la zona) tampoco, llenas con valores de ejemplo", () => {
    const plantillas = [
      TEXTOS.paga("$ 1"), TEXTOS.desglose("$ 1", "$ 2", "0,82 %"), TEXTOS.noPerder("$ 1", "+1,7 %"), TEXTOS.escenarioCompra("52 %", "$ 1"), TEXTOS.recibe("$ 1"),
      TEXTOS.gananciaReal("$ 1"), TEXTOS.perdidaReal("$ 1"), TEXTOS.escenarioVenta("47 %", "$ 1"),
    ];
    expect(plantillas).toHaveLength(8);
    expect(plantillas.flatMap(prohibidasEn)).toEqual([]);
    expect(plantillas.filter((t) => JUICIO.test(t))).toEqual([]);
  });

  it("el aviso del borde y el hueco de la IA no aconsejan", () => {
    const nuevos = [AVISO_TICK_EN_BORDE, TEXTOS.OPINION_IA, TEXTOS.TITULO_CIFRAS];
    expect(nuevos.every((t) => typeof t === "string" && t.length > 0)).toBe(true);
    expect(nuevos.flatMap(prohibidasEn)).toEqual([]);
    expect(nuevos.filter((t) => JUICIO.test(t))).toEqual([]);
  });

  it("todo texto que arma la vista sale de la lista cerrada: sin texto fijo suelto en vista.ts", () => {
    const fuente = readFileSync(join(ZONA, "vista.ts"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
    const importes = fuente.replace(/^import .*$/gm, "");
    // Ninguna cadena de más de 12 letras escrita a mano: los textos viven en textos.ts.
    const literales = importes.match(/"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`/g) ?? [];
    expect(literales.filter((l) => /[A-Za-zÁÉÍÓÚáéíóúñ ]{13,}/.test(l))).toEqual([]);
  });

  it("el fuente de la zona no aconseja, ni en el código ni en los comentarios, SIN excepciones (con control positivo); el legado queda fuera solo por su nombre", () => {
    const todas = readdirSync(ZONA).filter((n) => /\.(ts|tsx)$/.test(n));
    for (const n of ["Decision.tsx", "vista.ts", "textos.ts", "formato.ts", "OpinionIa.tsx", ...Object.keys(LEGADO_DE_LA_ZONA_HASTA_F8)]) expect(todas, n).toContain(n);
    const hallazgos = todas.filter((n) => !esLegadoDeLaZona(n)).flatMap((n) => prohibidasEnFuenteDecision(readFileSync(join(ZONA, n), "utf8")).map((p) => `${n}: ${p}`));
    expect(hallazgos).toEqual([]);
    expect(prohibidasEn("// Hoy le conviene vender")).not.toEqual([]);
  });

  it("la zona ya no tiene excepciones: «no venda antes de» y «Espere a» se marcan, aquí y en el detector global", () => {
    for (const t of ["no venda antes de 9-sep-2027", "Espere a", "Espere hasta", "venda hoy"]) {
      expect(prohibidasEn(t), t).not.toEqual([]);
      expect(prohibidasGlobal(t), t).not.toEqual([]);
    }
    expect(prohibidasEnFuenteDecision("no venda antes de ${fecha}")).toEqual(["venda"]);
  });

  it("el legado hasta F8, uno por uno: cada archivo excluido SÍ tiene lenguaje prohibido (si no, la exclusión sobra) y ningún archivo vivo de la zona lo importa", () => {
    for (const [n, razon] of Object.entries(LEGADO_DE_LA_ZONA_HASTA_F8)) {
      expect(razon.length, n).toBeGreaterThan(10);
      expect(prohibidasEnFuenteDecision(readFileSync(join(ZONA, n), "utf8")).length, n).toBeGreaterThan(0);
    }
    const vivos = readdirSync(ZONA).filter((n) => /\.(ts|tsx)$/.test(n) && !esLegadoDeLaZona(n));
    for (const n of vivos) expect(readFileSync(join(ZONA, n), "utf8"), n).not.toMatch(/from "\.\/motivos"/);
    for (const n of vivos.filter((x) => x !== "motivos.ts")) expect(readFileSync(join(ZONA, n), "utf8"), n).not.toMatch(/from "\.\/textos-veredicto"/);
  });

  it("la zona no pinta veredicto: ni la vista lo trae ni Decision.tsx lo muestra", () => {
    expect(vistaDe(compra())).not.toHaveProperty("veredicto");
    const fuente = readFileSync(join(ZONA, "Decision.tsx"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    for (const no of ["data-veredicto", "op-decision-corto", "data-espera", "Motivo completo"]) expect(fuente, no).not.toContain(no);
  });
});

describe("lenguaje de la decisión · S5a-REV · sin textos ni títulos que no se usan", () => {
  it("la lista cerrada no trae el aviso del borde duplicado (vive en texto-tick.ts), el rótulo del salto de precio que ya no viaja ni el rótulo del lado", () => {
    for (const clave of ["TICK_EN_BORDE", "R_TICK", "lado"]) expect(Object.keys(TEXTOS), clave).not.toContain(clave);
  });
  it("cada texto de la lista cerrada se usa en algún fuente de la zona o de la pantalla (ninguno viaja sin usarse)", () => {
    const fuentes = readdirSync(ZONA).filter((n) => /\.(ts|tsx)$/.test(n) && n !== "textos.ts" && !esLegadoDeLaZona(n)).map((n) => readFileSync(join(ZONA, n), "utf8")).join("\n");
    const sinUso = Object.keys(TEXTOS).filter((k) => !new RegExp(`\\bT\\.${k}\\b|TEXTOS\\.${k}\\b`).test(fuentes));
    expect(sinUso).toEqual([]);
  });
});
