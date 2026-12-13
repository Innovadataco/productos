// Candado: ni el código, ni los comentarios, ni los textos del panel de dividendos dan acciones ni juicios («compre», «venda», «comprar», «vender»,
// «recomiende», «conviene», «debería», «oportunidad», «va a» y parecidas). Informa; no aconseja. Con control positivo: un texto o un archivo plantado
// con una de esas palabras lo pone en rojo. Reutiliza el detector del candado de lenguaje del motor de análisis.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { SRC, hallarProhibidas, leerZona, prohibidasEnZona } from "../analisis/candados";

/** «va a» (futuro perifrástico: «va a subir», «va a pagar»): una predicción dicha como hecho. */
const VA_A = /(?<![a-záéíóúñ])va a(?![a-záéíóúñ])/i;
const ZONAS = ["dividendos", join("app", "dividendos")];

const zona = (): ReadonlyMap<string, string> =>
  new Map(ZONAS.filter((z) => existsSync(join(SRC, z))).flatMap((z) => [...leerZona(join(SRC, z))].map(([ruta, texto]) => [join(z, ruta), texto] as const)));

const PLANTADAS = ["compre", "venda", "Compre ya", "comprar", "vender", "mantenga", "recomendamos", "recomienda", "conviene", "debería", "oportunidad", "buen momento", "aconsejamos", "sugerimos", "es hora de", "invierta", "acumule", "ｃｏｍｐｒｅ", "con​viene"];
const NEUTRAS = ["la ventana de 12 meses", "decretado", "supuesto, no decretado", "no es una predicción ni una promesa de pago", "por verificar", "fecha del evento", "el neto acumulado"];

describe("candado de lenguaje · control positivo", () => {
  it.each(PLANTADAS)("«%s» plantada se detecta", (palabra) => {
    expect(hallarProhibidas(`// texto plantado: ${palabra}.`).length).toBeGreaterThan(0);
  });

  it.each(["va a subir", "Va a pagar", "el dividendo va a crecer"])("«%s» (un «va a» de predicción) se detecta", (frase) => {
    expect(VA_A.test(frase)).toBe(true);
  });

  it("los textos neutros no se detectan, tampoco palabras que solo se parecen («cava a», «vaya», «ventana»)", () => {
    expect(NEUTRAS.flatMap((t) => hallarProhibidas(t))).toEqual([]);
    for (const neutra of ["cava a mano", "que vaya bien", "la ventana", "va al día"]) expect(VA_A.test(neutra), neutra).toBe(false);
  });

  it("un archivo plantado en una copia de la zona la pone en rojo, con su ruta y su línea", () => {
    const copia = new Map([["limpio.ts", "export const A = 1;\n"], ["plantado.ts", "export const NOTA = 1;\n// le conviene revisar\n"]]);
    expect(prohibidasEnZona(copia)).toEqual(["plantado.ts:2: conviene"]);
  });
});

describe("candado de lenguaje · la zona", () => {
  it("recorre la lógica del panel (no un directorio vacío)", () => {
    expect([...zona().keys()]).toEqual(expect.arrayContaining([join("dividendos", "proyeccion.ts"), join("dividendos", "controles.ts"), join("dividendos", "captura", "yahoo-div.ts")]));
  });

  it("ningún archivo, comentario, texto ni etiqueta da acciones o juicios", () => {
    expect(prohibidasEnZona(zona())).toEqual([]);
  });

  it("ninguno dice «va a» (una predicción dicha como hecho)", () => {
    const con = [...zona()].flatMap(([ruta, texto]) => texto.split("\n").flatMap((linea, i) => (VA_A.test(linea) ? [`${ruta}:${i + 1}`] : [])));
    expect(con).toEqual([]);
  });
});
