// Los textos de /edicion/senales: cada ayuda dice el rango de la fuente única (RANGOS_UMBRALES_SENALES), cada campo tiene su
// rótulo con su unidad, cada código del servidor tiene su mensaje y ningún texto recomienda comprar ni vender. Datos inventados.
import { describe, expect, it } from "vitest";
import { RANGOS_UMBRALES_SENALES } from "@/operar/senales/umbrales";
import { AYUDAS_SENALES, CAMPOS_SENALES, ETIQUETAS_SENALES, TEXTOS_SENALES, etiquetaDeCampo, mensajeSenales } from "@/app/edicion/senales/textos-senales";
import { ETIQUETAS_CAMPO, MENSAJES, TEXTOS_CONFIGURACION } from "@/app/edicion/textos";
import { prohibidasEn } from "../../operar/informe/lenguaje";

const es = (n: number): string => String(n).replace(".", ",");

describe("textos de /edicion/senales", () => {
  it("los campos del formulario son exactamente los seis umbrales del lector, en su orden", () => {
    expect([...CAMPOS_SENALES].sort()).toEqual(Object.keys(RANGOS_UMBRALES_SENALES).sort());
  });

  it.each(Object.entries(RANGOS_UMBRALES_SENALES))("la ayuda de %s dice su mínimo y su máximo y si es entero", (campo, { min, max, entero }) => {
    const ayuda = AYUDAS_SENALES[campo as keyof typeof AYUDAS_SENALES];
    expect(ayuda).toContain(`De ${es(min)} a ${es(max)}`);
    if (entero) expect(ayuda).toMatch(/entero/i);
    else expect(ayuda).toContain("Hasta 2 decimales");
  });

  it.each(Object.entries(RANGOS_UMBRALES_SENALES))("el rótulo de %s dice su unidad (días o %)", (campo, { entero }) => {
    expect(ETIQUETAS_SENALES[campo as keyof typeof ETIQUETAS_SENALES]).toContain(entero ? "(días)" : "(%)");
  });

  it("cada campo y los comunes (motivo, versión de partida, cuerpo, umbrales) tienen su etiqueta; uno desconocido cae a «Formulario»", () => {
    for (const campo of [...CAMPOS_SENALES, "motivo", "versionBase", "cuerpo", "umbrales"]) expect(ETIQUETAS_SENALES, campo).toHaveProperty(campo);
    expect(etiquetaDeCampo("dividendoDiasAviso")).toBe(ETIQUETAS_SENALES.dividendoDiasAviso);
    expect(etiquetaDeCampo("no-existe")).toBe(ETIQUETAS_SENALES.cuerpo);
  });

  it("cada código que da el servidor tiene mensaje propio; uno desconocido cae al genérico", () => {
    const codigos = ["FORMATO_INVALIDO", "FALTA", "VACIO", "DEMASIADO_LARGO", "FUERA_DE_RANGO", "DEBE_SER_ENTERO", "DECIMALES_DE_MAS", "UMBRAL_CAMBIO", "AUTOR_INEXISTENTE"];
    for (const c of codigos) expect(mensajeSenales(c), c).not.toBe(mensajeSenales("NO_EXISTE"));
    expect(mensajeSenales("NO_EXISTE")).toBe("No se pudo guardar. Intente de nuevo.");
    expect(new Set(codigos.map(mensajeSenales)).size).toBe(codigos.length);
  });

  it("el conflicto de versión dice que se guardó otra mientras editaba y manda a recargar", () => {
    expect(mensajeSenales("UMBRAL_CAMBIO")).toMatch(/otra versión/);
    expect(mensajeSenales("UMBRAL_CAMBIO")).toMatch(/cargar la página/);
  });

  it("el resumen común del área dice lo mismo: etiquetas de campo y mensajes de cada código", () => {
    for (const campo of CAMPOS_SENALES) expect(ETIQUETAS_CAMPO[campo], campo).toBe(ETIQUETAS_SENALES[campo]);
    for (const c of ["FUERA_DE_RANGO", "DEBE_SER_ENTERO", "DECIMALES_DE_MAS", "UMBRAL_CAMBIO", "AUTOR_INEXISTENTE", "VACIO", "DEMASIADO_LARGO"]) expect(MENSAJES[c], c).toBe(mensajeSenales(c));
  });

  it("el índice de configuración enlaza /edicion/senales con su línea de para qué sirve", () => {
    const entrada = TEXTOS_CONFIGURACION.ENTRADAS.find((e) => e.href === "/edicion/senales");
    expect(entrada?.clave).toBe("senales");
    expect(entrada?.para).toMatch(/\S.{20,}/);
  });

  it("ningún texto recomienda comprar ni vender (con control positivo)", () => {
    const todos = [...Object.values(TEXTOS_SENALES), ...Object.values(ETIQUETAS_SENALES), ...Object.values(AYUDAS_SENALES)].join(" · ");
    expect(prohibidasEn(todos)).toEqual([]);
    expect(prohibidasEn("Le conviene comprar hoy")).not.toEqual([]);
    expect(TEXTOS_SENALES.INTRO).toMatch(/no recomiendan comprar ni vender/);
  });
});
