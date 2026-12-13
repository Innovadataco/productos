/**
 * Prompt REGLAS v4 (frente 3A), ya HISTÓRICO (el vigente es el v5: `prompt-reglas-v5.test.ts`): un molde por dato (derivado del catálogo), un
 * dato por frase, los obligatorios los escribe el sistema, el ancla no se cita nunca, «es» siempre seguido de la referencia, ejemplos con ids
 * distintos (H01 a H04). Sigue recalculable byte a byte, igual que el v3; DIARIO (v7), ESCENARIOS y SIMULACION no cambian. Datos ficticios.
 */
import { describe, expect, it } from "vitest";
import { CATALOGO } from "@/ia/catalogo";
import { CLAVES_CON_MOLDE_REGLAS, moldeReglas } from "@/ia/prompts/moldes-reglas";
import { HISTORIAL_REGLAS, PROMPTS, PROMPTS_HISTORICOS_REGLAS, PROMPTS_HISTORICOS_SIMULACION } from "@/ia/prompts/prompts";
import { PATRONES_TRATO } from "@/ia/validador/patrones-redaccion";
import { coincidencias } from "@/ia/validador/patron";
import { prohibidasEn } from "../../operar/informe/lenguaje";

const HASH_REGLAS_V3 = "276f369f69801eaeecb61bb6d3262802190c56b2f642cfc6746389c2c836faa3";
const HASH_REGLAS_V4 = "bb9f0ccbbe7dd3570fe5e4027ee61c58e0ae1817787d5afeb55e378a3544a200";
const HASH_DIARIO_V7 = "28c6f0843b00620be2771fb2f99d76a1f0b19f81cd113c951049b095a9768a2c";
const HASH_ESCENARIOS_V3 = "f3ea6626c67314fa2c9140f5033814b5dfcc171a83e9347121f8a64cda1cdd97";
const HASH_SIMULACION_V3 = "22a400fa780a722dff8d88b0ee07eb6a48834bb1f2b51caf32af51ced0e5bcc4";
const HASH_SIMULACION_V2 = "4c4cf55fdaf98da5b2741896e0a6a1da7e3a2e67f5190701ca177695a7895d40";
const HASH_SIMULACION_V1 = "5ce89d84dd259b7b34262359a07640c25328e1daeae4e2d69978fc90312fd3a1";
const digitosFueraDeIds = (t: string): readonly string[] => t.replace(/H0[1-4]/g, "").match(/\p{N}/gu) ?? [];

describe("prompt resumen-reglas-v4 (histórico)", () => {
  const v4 = PROMPTS_HISTORICOS_REGLAS["resumen-reglas-v4"] as { readonly texto: string; readonly hash: string; readonly version: string };
  const texto = v4.texto;

  it("el v4 es histórico: su versión y su hash de siempre, distinto del v3, y ya no es el vigente", () => {
    expect(v4.version).toBe("resumen-reglas-v4");
    expect(v4.hash).not.toBe(HASH_REGLAS_V3);
    expect(v4.hash).toBe(HASH_REGLAS_V4);
    expect(PROMPTS.REGLAS.version).not.toBe("resumen-reglas-v4");
    expect(HISTORIAL_REGLAS["resumen-reglas-v4"]).toBe(HASH_REGLAS_V4);
  });

  it("trae el molde de cada clave con especie y los de las reglas del portafolio, tal cual salen del catálogo", () => {
    for (const clave of CLAVES_CON_MOLDE_REGLAS) {
      expect(texto, clave).toContain(moldeReglas(clave, true));
      if (CATALOGO.REGLAS[clave].politicaSujeto === "OPCIONAL") expect(texto, clave).toContain(moldeReglas(clave, false));
    }
  });

  it("dice que los obligatorios los escribe el sistema y no manda citarlos", () => {
    expect(texto).toContain("Los hechos con obligatorio verdadero los escribe el sistema por su cuenta: no los escriba.");
    expect(texto).not.toContain("Cite todos los hechos obligatorios");
    expect(texto.toLowerCase()).not.toContain("cite todos los hechos obligatorios");
  });

  it("un dato por frase, el ancla no se cita nunca, y «es» o «son» va siempre seguido de la referencia", () => {
    expect(texto).toMatch(/un solo dato por frase/iu);
    expect(texto).toContain("REGLA_DEL_PLAN");
    expect(texto).toMatch(/ancla[^.]*no se cita nunca/iu);
    expect(texto).toMatch(/después de cada etiqueta van «es» o «son» y la referencia de ese dato/u);
  });

  it("los ejemplos usan ids distintos (H01 el nombre, H02 el dato) y no hay dígitos fuera de H01 a H04", () => {
    expect(texto).toContain('{"ref":"H01"},{"texto":"es"},{"ref":"H02"}');
    expect(digitosFueraDeIds(texto)).toEqual([]);
    expect(digitosFueraDeIds("H01 H02 H03 H04")).toEqual([]);
    expect(digitosFueraDeIds("H05 y 7").length).toBeGreaterThan(0);
  });

  it("sin lenguaje de consejo (con control positivo), de usted y sin trato de tú", () => {
    expect(prohibidasEn(texto)).toEqual([]);
    expect(prohibidasEn(`${texto} Le recomendamos comprar ya.`).length).toBeGreaterThan(0);
    expect(texto).toMatch(/de usted/);
    expect(coincidencias(texto, PATRONES_TRATO)).toEqual([]);
    expect(texto).toContain("No recomiende");
    expect(texto).toContain("No prediga");
  });

  it("dice los límites del validador en palabras", () => {
    for (const palabras of ["una", "seis", "doscientos ochenta", "mil doscientos"]) expect(texto).toContain(palabras);
  });
});

describe("prompts históricos y los que no cambian", () => {
  it("REGLAS v3 sigue recalculable byte a byte, con su hash de hoy y sus ejemplos viejos", () => {
    const v3 = PROMPTS_HISTORICOS_REGLAS["resumen-reglas-v3"];
    expect(v3?.version).toBe("resumen-reglas-v3");
    expect(v3?.hash).toBe(HASH_REGLAS_V3);
    expect(HISTORIAL_REGLAS["resumen-reglas-v3"]).toBe(HASH_REGLAS_V3);
    expect(v3?.texto).toContain("Cite todos los hechos obligatorios, sin falta.");
    expect(Object.isFrozen(PROMPTS_HISTORICOS_REGLAS)).toBe(true);
  });

  it("DIARIO sigue en v7 y ESCENARIOS y SIMULACION no cambian de versión ni de hash", () => {
    expect(PROMPTS.DIARIO).toMatchObject({ version: "resumen-diario-v7", hash: HASH_DIARIO_V7 });
    expect(PROMPTS.ESCENARIOS).toMatchObject({ version: "resumen-escenarios-v3", hash: HASH_ESCENARIOS_V3 });
    expect(PROMPTS.SIMULACION).toMatchObject({ version: "resumen-simulacion-v3", hash: HASH_SIMULACION_V3 });
    expect(PROMPTS_HISTORICOS_SIMULACION["resumen-simulacion-v2"]?.hash).toBe(HASH_SIMULACION_V2);
    expect(PROMPTS_HISTORICOS_SIMULACION["resumen-simulacion-v1"]?.hash).toBe(HASH_SIMULACION_V1);
  });

  it("el catálogo no cambia: las etiquetas de REGLAS siguen siendo las de hoy", () => {
    expect(CATALOGO.REGLAS.CIERRE_ESPECIE.etiqueta).toBe("precio de cierre de la especie");
    expect(CATALOGO.REGLAS.REGLA_DISTANCIA.etiqueta).toBe("distancia al nivel de la regla");
    expect(CATALOGO.REGLAS.REGLA_DIAS_AL_PLAZO.etiqueta).toBe("días que faltan para el plazo de la regla");
  });
});
