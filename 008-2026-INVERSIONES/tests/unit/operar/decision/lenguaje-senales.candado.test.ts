// E2' · B4 · el candado de lenguaje sobre el módulo de textos de las señales (D-039 fase 2): 008 no aconseja. Recorre el texto del módulo (comentarios incluidos) y todo lo que la vista
// de las señales escribe con las seis señales, y falla si aparece una expresión de consejo («compre», «venda», «conviene», «vale la pena»). Con control positivo: un «conviene»
// plantado en una copia del módulo TIENE que quedar atrapado. Rojo primero: el módulo no existe (src/app/operar/decision/textos-senales.ts).
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { prohibidasEn } from "../informe/lenguaje";
import { conSenal, dividendoUsd, gananciaVenta, LISTA_COMPRA, LISTA_VENTA, senalesDueno, sinDato } from "./apoyo/senales.ficticio";

const SRC = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..", "src", "app", "operar", "decision");
const MODULOS = ["textos-senales.ts", "vista-senales.ts"] as const;
const leer = (n: string): string => readFileSync(join(SRC, n), "utf8");
/** Las expresiones prohibidas en el texto, más «vale la pena» (que el detector común no trae y la orden del Líder sí prohíbe). */
const hallazgos = (t: string): string[] => [...prohibidasEn(t), ...(/vale\s+la\s+pena/i.test(t) ? ["vale la pena"] : [])];

describe("el detector muerde sobre el módulo de las señales (control positivo)", () => {
  it.each(["conviene", "le conviene", "compre ya", "venda", "vale la pena"])("un «%s» plantado en el módulo se atrapa", (frase) => {
    expect(hallazgos(`${leer("textos-senales.ts")}\n// ${frase}\n`).length).toBeGreaterThan(0);
  });
  it("el «conviene» plantado entre comillas, como un texto de la pantalla, también", () => {
    expect(hallazgos(`${leer("textos-senales.ts")}\nexport const X = "Hoy conviene vender";`)).toContain("conviene");
  });
});

describe("el módulo de textos de las señales no aconseja ni juzga", () => {
  it.each(MODULOS)("%s: ni una expresión prohibida, comentarios incluidos", (nombre) => {
    expect(hallazgos(leer(nombre))).toEqual([]);
  });
  it("todo lo que la vista escribe con las seis señales (compra y venta, en dólares, con SIN_DATO) tampoco", async () => {
    const { aVistaSenales } = await import("@/app/operar/decision/vista-senales");
    const variantes = [
      senalesDueno(LISTA_COMPRA), senalesDueno(LISTA_VENTA), senalesDueno(conSenal(LISTA_VENTA, dividendoUsd())), senalesDueno(conSenal(LISTA_VENTA, gananciaVenta())),
      senalesDueno(conSenal(conSenal(LISTA_COMPRA, sinDato("puntas", "PUNTAS_NO_ESCRITAS")), sinDato("no-perder", "TARIFA"))),
      senalesDueno(conSenal(LISTA_COMPRA, sinDato("puntas", "COMPRA_MAYOR_QUE_VENTA"))),
    ];
    const salida = variantes.flatMap((s) => { const v = aVistaSenales(s)!; return [...v.lineas.flatMap((l) => [l.texto, l.noVerificados ?? ""]), v.sinDato ?? "", v.principal ?? ""]; }).join("\n");
    expect(salida.length).toBeGreaterThan(200); // control: se escribió texto de verdad
    expect(hallazgos(salida)).toEqual([]);
  });
});
