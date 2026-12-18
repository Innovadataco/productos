// E2' · H5 y #12 · UNA SOLA FUENTE de lo que el cliente copia del dominio. Que `vista-senales.ts` no traiga dominio en ejecución y que las hojas no tengan imports ya lo cubre
// `cliente-imports.candado.test.ts` (regla invertida, ronda 6); aquí queda solo lo que ese candado no prueba: los valores que el cliente toma de las hojas son los mismos que usa el dominio. Datos inventados.
// E3b (a) · A5 · el orden de la pantalla es el de la VERSIÓN de la fila (`ordenDeSenales`) y `ORDEN_SENALES` es el vigente (ocho desde B4: la 8, `escenarios`, al final); los mínimos de la 5 (200 en 365 días) salen de la hoja y no se escriben en la vista ni en los textos.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ORDEN_LINEAS } from "@/app/operar/decision/vista-senales";
import { ORDEN_SENALES_DUENO } from "@/operar/guardadas/dto-dueno";
import { ORDEN_SENALES, ORDEN_SENALES_VIGENTE, ordenDeSenales } from "@/operar/senales/orden-senales";
import { MINIMO_CIERRES_ESCENARIOS, MINIMO_CIERRES_HISTORIA, MINIMO_CIERRES_TENDENCIA, VENTANA_DIAS_HISTORIA } from "@/operar/senales/minimo-cierres";
import { MINIMO_CIERRES_HISTORIA as DESDE_HISTORIA, VENTANA_DIAS_HISTORIA as VENTANA_DESDE_HISTORIA } from "@/operar/senales/minimo-cierres";
import { MINIMO_CIERRES_TENDENCIA as DESDE_TENDENCIA } from "@/operar/senales/tendencia";

describe("las hojas del cliente y el dominio comparten una sola fuente", () => {
  it("el 250 de la tendencia y el orden de las ocho señales son los mismos que usa el dominio", () => {
    expect(MINIMO_CIERRES_TENDENCIA).toBe(250);
    expect(DESDE_TENDENCIA).toBe(MINIMO_CIERRES_TENDENCIA);
    expect([...ORDEN_SENALES]).toEqual([...ORDEN_SENALES_DUENO]);
    expect(ORDEN_SENALES).toHaveLength(8);
    expect(ORDEN_SENALES[7]).toBe("escenarios");
    expect(ORDEN_SENALES).toBe(ORDEN_SENALES_VIGENTE);
    expect([...ORDEN_LINEAS]).toEqual([...ORDEN_SENALES_DUENO]);
  });
  it("la pantalla pinta el orden de la versión de la fila: la v3, ocho (la 5 entre la ganancia real y la tendencia y la 8 al final); la v1 y la v2, las seis de siempre", () => {
    expect(ordenDeSenales("senales-v3")).toEqual(["dividendo", "comision", "no-perder", "ganancia-real", "historia", "tendencia", "puntas", "escenarios"]);
    expect(ordenDeSenales("senales-v2")).toEqual(["dividendo", "comision", "no-perder", "ganancia-real", "tendencia", "puntas"]);
    expect(ordenDeSenales("senales-v1")).toEqual(ordenDeSenales("senales-v2"));
    expect(ordenDeSenales("senales-v9")).toBeUndefined();
  });
  it("los mínimos de la 5 salen de la hoja: 200 cierres en 365 días, sin compartir constante con el 250 de la tendencia", () => {
    expect(MINIMO_CIERRES_HISTORIA).toBe(200);
    expect(VENTANA_DIAS_HISTORIA).toBe(365);
    expect(DESDE_HISTORIA).toBe(MINIMO_CIERRES_HISTORIA);
    expect(VENTANA_DESDE_HISTORIA).toBe(VENTANA_DIAS_HISTORIA);
    expect(MINIMO_CIERRES_HISTORIA).not.toBe(MINIMO_CIERRES_TENDENCIA);
  });
  it("la vista toma esos mínimos de la hoja y no escribe «menos de 200/250» ni los 365 días a mano (las medias de 50 y de 200 cierres son otra cosa); los textos reciben las cifras ya escritas", () => {
    const SRC = join(process.cwd(), "src", "app", "operar", "decision");
    const vista = readFileSync(join(SRC, "vista-senales.ts"), "utf8");
    const textos = readFileSync(join(SRC, "textos-senales.ts"), "utf8");
    expect(vista).toMatch(/MINIMO_CIERRES_HISTORIA/);
    expect(vista).toMatch(/VENTANA_DIAS_HISTORIA/);
    expect(vista).toMatch(/MINIMO_CIERRES_TENDENCIA/);
    expect(vista).toMatch(/from "@\/operar\/senales\/minimo-cierres"/);
    for (const [nombre, fuente] of [["vista-senales.ts", vista], ["textos-senales.ts", textos]] as const) {
      const sinComentarios = fuente.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
      expect(sinComentarios, `${nombre} escribe un mínimo de cierres a mano`).not.toMatch(/menos de \d|(?<![\w.$])365(?![\w.])/);
    }
  });
  it("B5 · la 8: la vista toma el mínimo de los 3 meses de la hoja (MINIMO_CIERRES_ESCENARIOS) y no escribe «250» ni «500» a mano; el plazo insuficiente dice lo que trae el valor", () => {
    const SRC = join(process.cwd(), "src", "app", "operar", "decision");
    const vista = readFileSync(join(SRC, "vista-senales.ts"), "utf8");
    const textos = readFileSync(join(SRC, "textos-senales.ts"), "utf8");
    expect(vista).toMatch(/MINIMO_CIERRES_ESCENARIOS/);
    expect(MINIMO_CIERRES_ESCENARIOS[3]).toBe(250);
    for (const [nombre, fuente] of [["vista-senales.ts", vista], ["textos-senales.ts", textos]] as const) {
      const sinComentarios = fuente.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
      // el 250 de la 6 y el 200 de la 5 vienen de sus constantes; 500 (los 12 meses) y 250 tampoco se escriben a mano en la vista ni en los textos de la 8
      expect(sinComentarios, `${nombre} escribe un mínimo de cierres de la 8 a mano`).not.toMatch(/(?<![\w.$])(250|500)(?![\w.])/);
    }
  });
});
