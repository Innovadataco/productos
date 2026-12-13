/**
 * Prompt REGLAS v5: el SISTEMA escribe el sujeto de cada dato («de la especie <nombre>», «del portafolio», el número de la regla) y el modelo
 * cita solo el dato. Sin el molde «de la especie [nombre]» con dos referencias, sin el molde del plazo como ejemplo de portafolio (el modelo lo copiaba
 * sobre datos de una especie, sin sujeto) y sin dígitos. El v4 queda como histórico, recalculable byte a byte (su hash no cambia). Datos ficticios.
 */
import { describe, expect, it } from "vitest";
import { CATALOGO } from "@/ia/catalogo";
import { CLAVES_CON_MOLDE_REGLAS } from "@/ia/prompts/moldes-reglas";
import { moldeReglasV5 } from "@/ia/prompts/moldes-reglas-v5";
import { HISTORIAL_REGLAS, PROMPTS, PROMPTS_HISTORICOS_REGLAS, VERSIONES_PROMPT, promptDe } from "@/ia/prompts/prompts";
import { PATRONES_TRATO } from "@/ia/validador/patrones-redaccion";
import { coincidencias } from "@/ia/validador/patron";
import { prohibidasEn } from "../../operar/informe/lenguaje";

const HASH_REGLAS_V3 = "276f369f69801eaeecb61bb6d3262802190c56b2f642cfc6746389c2c836faa3";
const HASH_REGLAS_V4 = "bb9f0ccbbe7dd3570fe5e4027ee61c58e0ae1817787d5afeb55e378a3544a200";
const HASH_REGLAS_V5 = "2354ea17596ffefff3cca60b618dafa07afb4c194793ddbfd656453b808ad023";
const digitosFueraDeIds = (t: string): readonly string[] => t.replace(/H0[1-4]/g, "").match(/\p{N}/gu) ?? [];
const MARCA_EJEMPLOS = "Ejemplos de frases correctas";

describe("prompt resumen-reglas-v5", () => {
  const texto = PROMPTS.REGLAS.texto;

  // validador-v9 / resumen-reglas-v6: el v5 pasa a histórico (decía que el sistema escribe «el número de la regla»); su texto y su hash no cambian. Las pruebas de
  // contenido de abajo miran el prompt VIGENTE (el v6, que cambia solo esa frase) y siguen valiendo; las del v6 están en `prompt-reglas-v6.test.ts`.
  it("el v5 es histórico, recalculable byte a byte: su hash de siempre; la vigente es otra versión, distinta de la v4 y de la v3, y promptDe la entrega", () => {
    const v5 = PROMPTS_HISTORICOS_REGLAS["resumen-reglas-v5"];
    expect(v5?.version).toBe("resumen-reglas-v5");
    expect(v5?.hash).toBe(HASH_REGLAS_V5);
    expect(v5?.texto).toContain("el número de la regla cuando una especie tiene varias");
    expect(HISTORIAL_REGLAS["resumen-reglas-v5"]).toBe(HASH_REGLAS_V5);
    expect(PROMPTS.REGLAS.version).not.toBe("resumen-reglas-v5");
    expect(PROMPTS.REGLAS.hash).not.toBe(HASH_REGLAS_V5);
    expect(PROMPTS.REGLAS.hash).not.toBe(HASH_REGLAS_V4);
    expect(PROMPTS.REGLAS.hash).not.toBe(HASH_REGLAS_V3);
    expect(VERSIONES_PROMPT.REGLAS).toBe(PROMPTS.REGLAS.version);
    expect(promptDe("REGLAS")).toBe(PROMPTS.REGLAS);
  });

  it("el v4 queda como histórico, recalculable byte a byte: su hash de siempre y su molde viejo", () => {
    const v4 = PROMPTS_HISTORICOS_REGLAS["resumen-reglas-v4"];
    expect(v4?.version).toBe("resumen-reglas-v4");
    expect(v4?.hash).toBe(HASH_REGLAS_V4);
    expect(HISTORIAL_REGLAS["resumen-reglas-v4"]).toBe(HASH_REGLAS_V4);
    expect(HISTORIAL_REGLAS["resumen-reglas-v3"]).toBe(HASH_REGLAS_V3);
    expect(v4?.texto).toContain("El plazo de la regla es [dato].");
    expect(v4?.texto).toContain("de la especie [nombre]");
    expect(Object.isFrozen(PROMPTS_HISTORICOS_REGLAS)).toBe(true);
  });

  it("trae el molde v5 de cada clave de dato, tal cual sale del catálogo", () => {
    for (const clave of CLAVES_CON_MOLDE_REGLAS) expect(texto, clave).toContain(moldeReglasV5(clave));
  });

  it("explica que el sistema escribe el sujeto: la especie, el portafolio y la regla; y que el modelo no escribe ni cita el nombre", () => {
    expect(texto).toMatch(/el sistema escribe[^.]*de la especie[^.]*nombre/iu);
    expect(texto).toMatch(/del portafolio/u);
    expect(texto).toMatch(/no escriba[^.]*de la especie/iu);
    expect(texto).toMatch(/no cite[^.]*nombre de la especie/iu);
    expect(texto).toMatch(/una sola regla/iu);
  });

  it("ya no trae el molde de las dos referencias ni el nombre en el molde", () => {
    expect(texto).not.toContain("[nombre]");
    expect(texto).not.toContain('{"ref":"H01"},{"texto":"es"},{"ref":"H02"}');
    expect(texto).not.toMatch(/lo que sigue a «de la especie»/u);
    expect(texto).not.toMatch(/cite el id de su campo especie/u);
    expect(texto).not.toMatch(/molde sin nombre/u);
  });

  it("los ejemplos no traen el plazo de la regla (el ejemplo de portafolio que el modelo copiaba sin sujeto) y usan solo H01 a H04", () => {
    const ejemplos = texto.slice(texto.indexOf(MARCA_EJEMPLOS));
    expect(ejemplos.length).toBeGreaterThan(MARCA_EJEMPLOS.length);
    expect(ejemplos).not.toMatch(/plazo/iu);
    expect(texto.slice(0, texto.indexOf(MARCA_EJEMPLOS))).toContain("plazo de la regla es [dato]");
    expect(ejemplos).toMatch(/\{"segmentos":/u);
  });

  // `primer[oa]s?` ya no está en la lista de ordinales prohibidos desde el commit dafc06ab9 (el verde del prompt v5, que reescribió esta prueba; en el rojo
  // 2a33a55e3 todavía estaba). La razón: el prompt v5 dice «primero los de una regla tocada o en su nivel», que es el orden de importancia de los hechos y
  // no un ordinal que el modelo copie como número de regla. Lo que importa sigue prohibido: segundo, tercero, uno, dos y tres.
  it("sin dígitos fuera de H01 a H04, y sin ordinales ni cifras en palabras que siembren números", () => {
    expect(digitosFueraDeIds(texto)).toEqual([]);
    expect(texto).not.toMatch(/(?<![\p{L}\p{N}])(segund[oa]s?|tercer[oa]s?|uno|dos|tres)(?![\p{L}\p{N}])/iu);
  });

  it("dice que los obligatorios los escribe el sistema, un dato por frase, el ancla no se cita y «es» o «son» va con la referencia", () => {
    expect(texto).toContain("Los hechos con obligatorio verdadero los escribe el sistema por su cuenta: no los escriba.");
    expect(texto).toMatch(/un solo dato por frase/iu);
    expect(texto).toMatch(/ancla[^.]*no se cita nunca/iu);
    expect(texto).toMatch(/después de cada etiqueta van «es» o «son» y la referencia de ese dato/u);
  });

  it("sin lenguaje de consejo (con control positivo), de usted y sin trato de tú; dice los límites del validador", () => {
    expect(prohibidasEn(texto)).toEqual([]);
    expect(prohibidasEn(`${texto} Le recomendamos comprar ya.`).length).toBeGreaterThan(0);
    expect(texto).toMatch(/de usted/);
    expect(coincidencias(texto, PATRONES_TRATO)).toEqual([]);
    for (const palabras of ["una", "seis", "doscientos ochenta", "mil doscientos"]) expect(texto).toContain(palabras);
  });

  it("no cambia el catálogo: las etiquetas de REGLAS siguen siendo las de hoy", () => {
    expect(CATALOGO.REGLAS.REGLA_PLAZO.etiqueta).toBe("plazo de la regla");
    expect(CATALOGO.REGLAS.CIERRE_ESPECIE.etiqueta).toBe("precio de cierre de la especie");
  });
});
