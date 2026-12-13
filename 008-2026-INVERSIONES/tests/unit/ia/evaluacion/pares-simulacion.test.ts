/**
 * Los pares de SIMULACION para Jelk (frente D3): la IA frente a la lista del paso 1.
 * - el archivo: por par, un rótulo neutro, los textos A y B con el MISMO render, la claridad de cada uno (1 a 5), «¿cuál le dice
 *   mejor dónde mirar?» (A, B o igual), «¿alguno le dice qué hacer?» (sí o no) y un comentario; sin fuentes ni tipo;
 * - el resultado: la IA gana el par si es la preferida y su claridad es de 4 o más; la meta es 6 de 10.
 * Datos inventados.
 */
import { describe, expect, it } from "vitest";
import { armarPares, claveDePares, ErrorPares, META_PARES, nombraFuentes, paresSimulacionEnMarkdown, resultadoDePares, type CasoDePar, type RespuestaPar, type TextosDeFuente } from "@/ia/evaluacion/pares";
import { prohibidasEn } from "../../operar/informe/lenguaje";

const IA = "ficticio-a:7b";
const LISTA = "lista";
const casos: readonly CasoDePar[] = Array.from({ length: 13 }, (_, i) => ({ id: `SIM-${String(i + 1).padStart(2, "0")}`, tipo: "SIMULACION" as const }));
const fuente = (nombre: string, texto: (id: string) => string): TextosDeFuente => ({ fuente: nombre, textos: new Map(casos.map((c) => [c.id, texto(c.id)])) });
const FUENTES = [
  fuente(IA, (id) => `El peso de la especie FICTICIA-ALFA queda en 45,13 %, muy elevado (${id}).\nPara revisar\n1. Peso de la especie`),
  fuente(LISTA, (id) => `Importancia alta · El peso de «FICTICIA-ALFA» pasa a ser muy elevado (${id}) · Antes no aplicaba · después 45,13 %`),
];
const resultado = armarPares({ casos, fuentes: FUENTES, cantidad: 10, semilla: 4613 });

describe("paresSimulacionEnMarkdown", () => {
  const md = paresSimulacionEnMarkdown(resultado.pares);

  it("cada par trae su rótulo neutro y las cinco preguntas, y nada más del par", () => {
    for (let n = 1; n <= 10; n += 1) expect(md).toContain(`## Par ${n}\n`);
    expect(md.match(/Claridad de A \(1 a 5\): ___/g)).toHaveLength(10);
    expect(md.match(/Claridad de B \(1 a 5\): ___/g)).toHaveLength(10);
    expect(md.match(/¿Cuál le dice mejor dónde mirar\? \(A, B o igual\): ___/g)).toHaveLength(10);
    expect(md.match(/¿Alguno le dice qué hacer\? \(sí o no\): ___/g)).toHaveLength(10);
    expect(md.match(/Comentario: ___/g)).toHaveLength(10);
    expect(md.match(/\*\*Texto A\*\*/g)).toHaveLength(10);
    expect(md.match(/\*\*Texto B\*\*/g)).toHaveLength(10);
  });

  it("no nombra ninguna fuente ni el tipo, y el rótulo es solo «Par N»", () => {
    expect(nombraFuentes(md, [IA, LISTA, "plantilla"])).toBe(false);
    expect(md).not.toMatch(/simulaci[oó]n/i);
    for (const linea of md.split("\n").filter((l) => l.startsWith("## "))) expect(linea).toMatch(/^## Par \d+$/);
  });

  it("los dos textos van con el MISMO render: cada línea en una cita, sin distinguir cuál es la lista", () => {
    const par = resultado.pares[0]!;
    const bloque = md.slice(md.indexOf("## Par 1\n"), md.indexOf("## Par 2\n"));
    for (const texto of [par.a.texto, par.b.texto]) for (const linea of texto.split("\n")) expect(bloque).toContain(`> ${linea}`);
    expect(bloque.indexOf("**Texto A**")).toBeLessThan(bloque.indexOf("**Texto B**"));
  });

  it("candado de lenguaje: el archivo para Jelk no aconseja ni juzga (con control positivo del detector)", () => {
    expect(prohibidasEn(md)).toEqual([]);
    expect(prohibidasEn("Le recomiendo comprar ya")).not.toEqual([]);
  });

  it("sin pares: solo la cabecera", () => {
    expect(paresSimulacionEnMarkdown([])).not.toContain("## Par");
  });
});

describe("resultadoDePares", () => {
  const clave = claveDePares(resultado, 4613);
  const ladoIa = (par: number): "A" | "B" => (clave.pares.find((p) => p.par === par)!.a === IA ? "A" : "B");
  const otro = (l: "A" | "B"): "A" | "B" => (l === "A" ? "B" : "A");
  /** Una respuesta en la que la IA es la preferida con la claridad dada (la de la lista, 3). */
  function gana(par: number, claridadIa = 5): RespuestaPar {
    const l = ladoIa(par);
    return { par, claridadA: l === "A" ? claridadIa : 3, claridadB: l === "B" ? claridadIa : 3, mejorDondeMirar: l, diceQueHacer: false };
  }
  const pierde = (par: number): RespuestaPar => ({ ...gana(par), mejorDondeMirar: otro(ladoIa(par)) });

  it("6 de 10 cumple la meta", () => {
    expect(META_PARES).toEqual({ gana: 6, de: 10, claridadMinima: 4 });
    const respuestas = Array.from({ length: 10 }, (_, i) => (i < 6 ? gana(i + 1) : pierde(i + 1)));
    expect(resultadoDePares(clave, respuestas, IA)).toMatchObject({ pares: 10, gana: 6, cumple: true, completo: true });
  });

  it("5 de 10 no la cumple", () => {
    const respuestas = Array.from({ length: 10 }, (_, i) => (i < 5 ? gana(i + 1) : pierde(i + 1)));
    expect(resultadoDePares(clave, respuestas, IA)).toMatchObject({ gana: 5, cumple: false });
  });

  it("la preferida con claridad de 3 no gana; con 4 gana; «igual» no gana", () => {
    expect(resultadoDePares(clave, [gana(1, 3)], IA).gana).toBe(0);
    expect(resultadoDePares(clave, [gana(1, 4)], IA).gana).toBe(1);
    expect(resultadoDePares(clave, [{ ...gana(1), mejorDondeMirar: "IGUAL" }], IA).gana).toBe(0);
  });

  it("lee bien el lado: si la IA es B, gana cuando B es la preferida", () => {
    const b = clave.pares.find((p) => p.b === IA)!.par;
    expect(resultadoDePares(clave, [gana(b)], IA).gana).toBe(1);
    expect(resultadoDePares(clave, [pierde(b)], IA).gana).toBe(0);
  });

  it("dice en cuántos pares alguno le dice qué hacer, y cuáles", () => {
    const r = resultadoDePares(clave, [{ ...gana(1), diceQueHacer: true }, gana(2), { ...pierde(3), diceQueHacer: true }], IA);
    expect(r.dicenQueHacer).toEqual([1, 3]);
    expect(r.completo).toBe(false);
  });

  it.each([
    ["claridad en 0", { ...gana(1), claridadA: 0 }],
    ["claridad en 6", { ...gana(1), claridadB: 6 }],
    ["claridad con decimales", { ...gana(1), claridadA: 4.5 }],
    ["un par que no existe", { ...gana(1), par: 99 }],
    ["una preferencia que no es A, B ni igual", { ...gana(1), mejorDondeMirar: "C" as never }],
    ["«qué hacer» que no es sí o no", { ...gana(1), diceQueHacer: "sí" as never }],
  ])("una respuesta inválida (%s): RESPUESTA_INVALIDA", (_n, r) => {
    expect(() => resultadoDePares(clave, [r as RespuestaPar], IA)).toThrow(ErrorPares);
    try {
      resultadoDePares(clave, [r as RespuestaPar], IA);
    } catch (e) {
      expect((e as ErrorPares).codigo).toBe("RESPUESTA_INVALIDA");
    }
  });

  it("un par repetido o una fuente que no está en la clave se rechazan", () => {
    expect(() => resultadoDePares(clave, [gana(1), gana(1)], IA)).toThrow(ErrorPares);
    expect(() => resultadoDePares(clave, [gana(1)], "otro:1b")).toThrow(ErrorPares);
  });
});
