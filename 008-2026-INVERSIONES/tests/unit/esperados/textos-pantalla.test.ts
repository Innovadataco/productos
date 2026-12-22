// INV-SPEC-18 · F4 (ROJO) · los textos de los movimientos esperados que se PINTAN en /dividendos y en la hoja de /operar. Los de la F2 ya los fija textos.test.ts; aquí
// van los nuevos y lo que vale para todos: informan (sin consejo), no prometen frescura diaria («cada día», «diario», «se actualiza solo», «en tiempo real»), no nombran
// comandos ni procesos («recalcular-esperados», «CLI», «launchd», «cargar»), no llaman «neto» a lo que no tiene retención y escriben las fechas en el formato de pantalla
// (15-mar-2028), no en ISO. Los textos NUEVOS se leen por nombre: afinar una frase no rompe nada mientras siga cumpliendo esto.
//
// Para la fase VERDE: tests/unit/esperados/textos.test.ts («la etiqueta provisional lleva la fecha de la TRM») ya acepta las dos formas (`2028-03-15|15-mar-2028`) y NO hay
// que editarlo; lo que cambia es esta prueba, que exige la del formato de pantalla. Cualquier otra prueba que fije la forma ISO de «provisional: TRM del …» habrá que
// ajustarla en el verde (hoy solo textos.test.ts la menciona con la fecha; usd-trm.test.ts dice «15 mar» en un título, sin comparar el texto).
import { describe, expect, it } from "vitest";
import { NOTA_USD_SIN_CONVERTIR } from "@/datos-oficiales/decretos/moneda";
import * as T from "@/esperados/textos";
import { fecha } from "@/app/tablero/formato";
import { diaIso } from "@/esperados/trm";
import { hallarProhibidas } from "../analisis/candados";
import { dia } from "./apoyo";
import { funcionNueva, FUNCIONES_NUEVAS, textoNuevo, TEXTOS_NUEVOS } from "../dividendos/apoyo/esperados.ficticio";

const FECHA = dia("2028-03-15");
const EN_PANTALLA = fecha(diaIso(FECHA));
const ISO = /\d{4}-\d{2}-\d{2}/;

const columnas = (): readonly string[] => {
  const c = (T as unknown as Record<string, unknown>)["ESPERADOS_COLUMNAS"];
  if (!Array.isArray(c)) throw new Error("F4 rojo: «ESPERADOS_COLUMNAS» aún no existe en src/esperados/textos.ts");
  return c as readonly string[];
};

/** Todos los textos de pantalla de los esperados, los de la F2 y los nuevos. Lanza si falta alguno de los nuevos. */
function todos(): string[] {
  return [
    T.TITULO_SECCION, T.RETENCION_POR_CONFIRMAR, T.RETENCION_ESTIMADA_NOTA, T.PROVISIONAL_SIN_TRM, T.etiquetaProvisional(FECHA), NOTA_USD_SIN_CONVERTIR,
    ...TEXTOS_NUEVOS.map(textoNuevo),
    ...columnas(),
    funcionNueva<[number]>("avisoDescartados")(1), funcionNueva<[number]>("avisoDescartados")(3), funcionNueva<[number]>("avisoDescartados")(12),
    funcionNueva<[number]>("avisoPorRevisar")(1), funcionNueva<[number]>("avisoPorRevisar")(3), funcionNueva<[number]>("avisoPorRevisar")(12),
    funcionNueva<[Date]>("etiquetaConvertido")(FECHA), funcionNueva<[Date]>("etiquetaCalculado")(FECHA),
  ];
}

describe("controles positivos (los textos de la F2 y los detectores)", () => {
  it("el detector de frescura y de comandos muerde lo que debe y deja pasar lo neutro", () => {
    for (const malo of ["se actualiza cada día", "reporte diario", "Se actualiza solo", "datos en tiempo real", "corra recalcular-esperados", "use el CLI", "lo corre launchd", "debe cargar el archivo"]) {
      expect(malo).toMatch(/cada d[ií]a|diari[oa]|se actualiza solo|en tiempo real|recalcular-esperados|\bCLI\b|launchd|cargar/i);
    }
    for (const bueno of [T.TITULO_SECCION, T.RETENCION_POR_CONFIRMAR, T.RETENCION_ESTIMADA_NOTA, T.PROVISIONAL_SIN_TRM]) {
      expect(bueno).not.toMatch(/cada d[ií]a|diari[oa]|se actualiza solo|en tiempo real|recalcular-esperados|\bCLI\b|launchd|cargar/i);
    }
  });

  it("los textos de la F2 no dan consejo y no llaman «neto» a la retención por confirmar", () => {
    for (const t of [T.TITULO_SECCION, T.RETENCION_POR_CONFIRMAR, T.PROVISIONAL_SIN_TRM, T.etiquetaProvisional(FECHA)]) expect(hallarProhibidas(t), t).toEqual([]);
    expect(T.RETENCION_POR_CONFIRMAR).not.toMatch(/neto/i);
  });

  it("el formato de pantalla es «15-mar-2028» y el detector de ISO lo distingue de «2028-03-15»", () => {
    expect(EN_PANTALLA).toBe("15-mar-2028");
    expect(ISO.test(EN_PANTALLA)).toBe(false);
    expect(ISO.test("2028-03-15")).toBe(true);
  });
});

describe("los textos nuevos existen", () => {
  it.each(TEXTOS_NUEVOS)("%s es un texto con contenido", (nombre) => {
    expect(textoNuevo(nombre).trim().length).toBeGreaterThan(3);
  });

  it.each(FUNCIONES_NUEVAS)("%s es una función que da un texto con contenido", (nombre) => {
    const f = funcionNueva<[never]>(nombre);
    const arg = nombre.startsWith("aviso") ? 3 : FECHA;
    expect((f as (a: unknown) => string)(arg).trim().length).toBeGreaterThan(3);
  });

  it("ESPERADOS_COLUMNAS: cinco columnas, en este orden a partir de 481 px: Especie, Fecha de pago, Valor esperado, Acciones, Cómo se calculó; ninguna se llama neto", () => {
    const c = columnas();
    expect(c).toHaveLength(5);
    expect(c.indexOf("Valor esperado")).toBe(2);
    expect(c.indexOf("Acciones")).toBe(3);
    for (const x of c) expect(x, x).not.toMatch(/neto/i);
  });
});

describe("lo que dicen los textos", () => {
  it("la nota «no es caja»: dice «No es caja» y manda mirar la fecha de cada fila", () => {
    const n = textoNuevo("NOTA_NO_ES_CAJA");
    expect(n).toContain("No es caja");
    expect(n).toContain("mire la fecha de cada fila");
  });

  it("las dos aclaratorias de «dos cifras» (panel y hoja) dicen que las dos cifras pueden diferir y que el esperado usa la tenencia a la fecha ex (la hoja: «Estimado» y «Esperado»)", () => {
    expect(textoNuevo("NOTA_DOS_CIFRAS")).toMatch(/pueden diferir/);
    expect(textoNuevo("NOTA_DOS_CIFRAS")).toMatch(/fecha ex/);
    const hoja = textoNuevo("NOTA_HOJA_DOS_CIFRAS");
    expect(hoja).toContain("Estimado");
    expect(hoja).toContain("Esperado");
    expect(hoja).toMatch(/fecha ex/);
  });

  it("«Esperado», a secas, es la etiqueta de la hoja (no «Esperado (neto)»)", () => {
    const e = textoNuevo("ETIQUETA_ESPERADO_HOJA");
    expect(e).toMatch(/^Esperado$/);
    expect(e).not.toMatch(/neto/i);
  });

  it("lo vencido dice «vencido» y «sin confirmar»", () => {
    const v = textoNuevo("ETIQUETA_VENCIDO");
    expect(v).toMatch(/vencido/);
    expect(v).toMatch(/sin confirmar/);
  });

  it("los avisos de descartes y de lo por revisar llevan el número y ningún código", () => {
    for (const nombre of ["avisoDescartados", "avisoPorRevisar"] as const) {
      const f = funcionNueva<[number]>(nombre);
      expect(f(3), nombre).toContain("3");
      expect(f(12), nombre).toContain("12");
      expect(f(3), nombre).not.toMatch(/[A-Z]{3,}_[A-Z_]{3,}/);
    }
  });

  it("«provisional: TRM del <fecha>» escribe la fecha en el formato de pantalla y NO en ISO (hoy sale en ISO: es lo que cambia la fase verde)", () => {
    const t = T.etiquetaProvisional(FECHA);
    expect(t).toBe(`provisional: TRM del ${EN_PANTALLA}`);
    expect(t).not.toMatch(ISO);
  });

  it("las etiquetas de fecha («provisional», «convertido», «calculado el») usan el formato de pantalla y nunca el ISO", () => {
    for (const t of [T.etiquetaProvisional(FECHA), funcionNueva<[Date]>("etiquetaConvertido")(FECHA), funcionNueva<[Date]>("etiquetaCalculado")(FECHA)]) {
      expect(t, t).toContain(EN_PANTALLA);
      expect(t, t).not.toMatch(ISO);
    }
    expect(funcionNueva<[Date]>("etiquetaCalculado")(FECHA)).toMatch(/^calculado el /);
    expect(T.etiquetaProvisional(FECHA)).toMatch(/^provisional: TRM del /);
  });

  it("las etiquetas de fecha cambian con la fecha (no son un texto fijo)", () => {
    for (const nombre of ["etiquetaConvertido", "etiquetaCalculado"] as const) {
      const f = funcionNueva<[Date]>(nombre);
      expect(f(dia("2028-03-15")), nombre).not.toBe(f(dia("2028-04-02")));
    }
    expect(T.etiquetaProvisional(dia("2028-03-15"))).not.toBe(T.etiquetaProvisional(dia("2028-04-02")));
  });
});

describe("ningún texto de pantalla de los esperados…", () => {
  it("…promete frescura diaria: «cada día», «diario», «se actualiza solo», «en tiempo real»", () => {
    for (const t of todos()) expect(t, t).not.toMatch(/cada d[ií]a|diari[oa]|se actualiza solo|en tiempo real/i);
  });

  it("…nombra comandos o procesos: «recalcular-esperados», «CLI», «launchd» ni «cargar»", () => {
    for (const t of todos()) expect(t, t).not.toMatch(/recalcular-esperados|\bCLI\b|launchd|cargar/i);
  });

  it("…da consejo, acciones ni juicios", () => {
    for (const t of todos()) expect(hallarProhibidas(t), t).toEqual([]);
  });

  it("…dice «es un neto» ni «neto estimado» (con la retención sin dato el esperado NO es un neto)", () => {
    for (const t of todos()) expect(t, t).not.toMatch(/es un neto|neto estimado/i);
  });

  it("…llama «legal» a la retención", () => {
    for (const t of todos()) expect(t, t).not.toMatch(/legal/i);
  });

  it("…usa la fecha ISO", () => {
    for (const t of todos()) expect(t, t).not.toMatch(ISO);
  });

  it("…es un texto vacío o de relleno", () => {
    for (const t of todos()) expect(t.trim().length, `«${t}»`).toBeGreaterThan(3);
  });
});

describe("la retención por confirmar nunca se llama «neto»", () => {
  it("«retención por confirmar» no usa «neto»; la nota de la retención estimada lo nombra solo como «bruto − neto del último pago»", () => {
    expect(T.RETENCION_POR_CONFIRMAR).not.toMatch(/neto/i);
    expect(T.RETENCION_ESTIMADA_NOTA).toMatch(/neto del último pago/);
  });
});
