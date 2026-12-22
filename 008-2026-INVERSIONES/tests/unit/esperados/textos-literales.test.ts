// INV-SPEC-18 · F4 · las frases de los movimientos esperados, FIJADAS LITERALES (escritas aquí, no importadas por nombre): son las del boceto aprobado por el Líder
// (informes-revision/boceto-spec18-f4-esperados-2026-12-22.html) y las que Fábrica Inv aceptó como nuevas. Si alguien afina una frase en src/esperados/textos.ts, esta prueba
// lo ve: las demás pruebas de textos leen por nombre y no detectarían el cambio. Incluye los dos literales sueltos de PlegablesHoja.tsx (leídos del archivo, no editados).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import * as T from "@/esperados/textos";
import { SRC } from "./apoyo-imports";
import { dia } from "./apoyo";

const FECHA = dia("2028-03-15");

describe("las notas y títulos de la sección y de la hoja", () => {
  it("TITULO_SECCION", () => {
    expect(T.TITULO_SECCION).toBe("Esperado · estimado · no es caja");
  });

  it("NOTA_NO_ES_CAJA", () => {
    expect(T.NOTA_NO_ES_CAJA).toBe(
      "Estimado desde el decreto vigente y las acciones al cierre del día anterior a la fecha ex. No es caja: no entra a lo cobrado, a la proyección ni a ningún total. Se calcula cuando se guarda un decreto o cuando se recalcula a mano; mire la fecha de cada fila.",
    );
  });

  it("NOTA_DOS_CIFRAS", () => {
    expect(T.NOTA_DOS_CIFRAS).toBe(
      "La proyección de pagos es bruta y usa la tenencia de hoy; el esperado descuenta la retención estimada (o indica que falta) y usa la tenencia a la fecha ex. Para un mismo pago las dos cifras pueden diferir.",
    );
  });

  it("NOTA_HOJA_DOS_CIFRAS (con comillas tipográficas)", () => {
    expect(T.NOTA_HOJA_DOS_CIFRAS).toBe("\u201CEstimado\u201D es bruto con las acciones de hoy; \u201CEsperado\u201D descuenta la retención estimada (o indica que falta) y usa las acciones a la fecha ex.");
  });

  it("VER_DETALLE_ESPERADOS", () => {
    expect(T.VER_DETALLE_ESPERADOS).toBe("Ver el detalle de lo esperado");
  });

  it("ETIQUETA_ESPERADO_HOJA", () => {
    expect(T.ETIQUETA_ESPERADO_HOJA).toBe("Esperado");
  });

  it("ESPERADOS_COLUMNAS", () => {
    expect([...T.ESPERADOS_COLUMNAS]).toEqual(["Especie", "Fecha de pago", "Valor esperado", "Acciones", "Cómo se calculó"]);
  });

  it("ESPERADOS_VACIO y ESPERADOS_ERROR", () => {
    expect(T.ESPERADOS_VACIO).toBe("No hay movimientos esperados para mostrar.");
    expect(T.ESPERADOS_ERROR).toBe("No se pudieron leer los movimientos esperados.");
  });
});

describe("los avisos, con su singular y su plural", () => {
  it.each([
    [1, "1 esperado no coincide con su decreto vigente y no se muestra."],
    [2, "2 esperados no coinciden con su decreto vigente y no se muestran."],
    [5, "5 esperados no coinciden con su decreto vigente y no se muestran."],
  ])("avisoDescartados(%i)", (n, texto) => {
    expect(T.avisoDescartados(n)).toBe(texto);
  });

  it.each([
    [1, "1 esperado por revisar (tenencia negativa o decreto repetido)."],
    [2, "2 esperados por revisar (tenencia negativa o decreto repetido)."],
    [5, "5 esperados por revisar (tenencia negativa o decreto repetido)."],
  ])("avisoPorRevisar(%i)", (n, texto) => {
    expect(T.avisoPorRevisar(n)).toBe(texto);
  });
});

describe("las etiquetas de cada fila", () => {
  it("etiquetaCalculado, etiquetaConvertido y etiquetaProvisional llevan la fecha en formato de pantalla", () => {
    expect(T.etiquetaCalculado(FECHA)).toBe("calculado el 15-mar-2028");
    expect(T.etiquetaConvertido(FECHA)).toBe("convertido con la TRM del 15-mar-2028");
    expect(T.etiquetaProvisional(FECHA)).toBe("provisional: TRM del 15-mar-2028");
  });

  it("las etiquetas de la retención", () => {
    expect(T.RETENCION_POR_CONFIRMAR).toBe("sin retención: por confirmar");
    expect(T.RETENCION_POR_DEFECTO_NOTA).toBe("retención por defecto (sin pago anterior de la especie)");
    expect(T.RETENCION_ESTIMADA_NOTA).toBe("retención estimada (bruto \u2212 neto del último pago)");
  });

  it("las demás: provisional sin TRM, acciones, vencido, especie sin nombre y sin cifra", () => {
    expect(T.PROVISIONAL_SIN_TRM).toBe("provisional: sin TRM oficial");
    expect(T.ACCIONES_PUEDEN_CAMBIAR).toBe("puede cambiar hasta la fecha ex");
    expect(T.ETIQUETA_VENCIDO).toBe("vencido: sin confirmar");
    expect(T.ESPECIE_SIN_NOMBRE).toBe("especie sin nombre");
    expect(T.SIN_CIFRA).toBe("\u2014");
  });
});

describe("los dos literales sueltos de PlegablesHoja.tsx (se leen del archivo; aquí no se editan)", () => {
  const fuente = (): string => readFileSync(join(SRC, "app", "operar", "hoja", "PlegablesHoja.tsx"), "utf8");

  it("«neto de retención» aparece tal cual como la etiqueta de la retención ya conocida", () => {
    expect(fuente()).toContain('const NETO_DE_RETENCION = "neto de retención";');
  });

  it("el prefijo «provisional» aparece tal cual y es el de las dos etiquetas provisionales de los textos", () => {
    expect(fuente()).toContain('t.startsWith("provisional")');
    expect(T.PROVISIONAL_SIN_TRM.startsWith("provisional")).toBe(true);
    expect(T.etiquetaProvisional(FECHA).startsWith("provisional")).toBe(true);
  });
});
