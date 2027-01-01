/** El catálogo cerrado de parámetros: claves, omisiones documentadas y validadores. Valores inventados. */
import { describe, expect, test } from "vitest";
import { CATALOGO, definicionDe } from "@/parametros/catalogo";

const HORAS_POR_DIA = 24;
const MINUTOS_POR_DIA = 60 * HORAS_POR_DIA;
const RETENCION_MAXIMA = 30 * HORAS_POR_DIA;

describe("catálogo de parámetros", () => {
  test("es esta lista, con su omisión y su variable de entorno", () => {
    expect(Object.entries(CATALOGO).map(([clave, p]) => [clave, p.omision, p.variable])).toEqual([
      ["intervalo_lectura_min", 5, "VIGIA_INTERVALO_LECTURA_MIN"],
      ["zona_horaria", "America/Bogota", "VIGIA_ZONA_HORARIA"],
      ["retencion_texto_horas", 72, "VIGIA_RETENCION_TEXTO_HORAS"],
      ["tope_x_ciclo_microusd", 22_000_000, "VIGIA_TOPE_X_CICLO_MICROUSD"],
      ["tope_x_propio_microusd", 12_000_000, "VIGIA_TOPE_X_PROPIO_MICROUSD"],
      ["dudoso_x_dia_microusd", 500_000, "VIGIA_DUDOSO_X_DIA_MICROUSD"],
      ["pausa_x_fallas", 3, "VIGIA_PAUSA_X_FALLAS"],
      ["pausa_x_inicial_min", 30, "VIGIA_PAUSA_X_INICIAL_MIN"],
      ["pausa_x_maxima_min", 360, "VIGIA_PAUSA_X_MAXIMA_MIN"],
      ["ciclo_x_dia", undefined, "VIGIA_CICLO_X_DIA"],
      ["alerta_autores", 10, "VIGIA_ALERTA_AUTORES"],
      ["alerta_ventana_min", 60, "VIGIA_ALERTA_VENTANA_MIN"],
      ["retencion_clasificacion_dias", 90, "VIGIA_RETENCION_CLASIFICACION_DIAS"],
      ["temas", null, "VIGIA_TEMAS"],
      ["aviso_cierre_pico_min", 360, "VIGIA_AVISO_CIERRE_PICO_MIN"],
      ["aviso_calma_min", 60, "VIGIA_AVISO_CALMA_MIN"],
    ]);
  });

  test("cada omisión pasa su propio validador; solo el día del ciclo y los temas no tienen", () => {
    const sinOmision = Object.entries(CATALOGO).filter(([, p]) => p.omision === undefined);
    expect(sinOmision.map(([clave]) => clave)).toEqual(["ciclo_x_dia"]);
    for (const p of Object.values(CATALOGO)) {
      if (p.omision !== undefined && p.omision !== null) expect(p.validar(p.omision)).toBe(p.omision);
    }
  });

  test.each([
    ["intervalo_lectura_min", [1, MINUTOS_POR_DIA]],
    ["retencion_texto_horas", [1, RETENCION_MAXIMA]],
    ["zona_horaria", ["UTC", "Europe/Madrid", "America/Argentina/Buenos_Aires"]],
    ["tope_x_ciclo_microusd", [0, 22_000_000]],
    ["tope_x_propio_microusd", [0, 12_000_000]],
    ["dudoso_x_dia_microusd", [1, 500_000]],
    ["pausa_x_fallas", [1, 3]],
    ["pausa_x_inicial_min", [30, 360]],
    ["pausa_x_maxima_min", [360, 1_440]],
    ["ciclo_x_dia", [1, 31]],
    ["alerta_autores", [2, 1_000]],
    ["alerta_ventana_min", [15, 1_440]],
    ["retencion_clasificacion_dias", [7, 365]],
    ["aviso_cierre_pico_min", [60, 1_440]],
    ["aviso_calma_min", [60, 1_440]],
  ] as const)("%s acepta sus límites", (clave, valores) => {
    for (const valor of valores) expect(definicionDe(clave).validar(valor)).toBe(valor);
  });

  const malosEnteros = [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, "5", null, undefined, [], {}, true];
  test.each([
    ["intervalo_lectura_min", [...malosEnteros, MINUTOS_POR_DIA + 1]],
    ["retencion_texto_horas", [...malosEnteros, RETENCION_MAXIMA + 1]],
    ["zona_horaria", ["", "Marte/Olimpo", "America/Bogota ", "'; DROP TABLE parametro; --", "+05:00", 5, null, undefined]],
    // Los rangos del gasto solo dejan apretar: la web puede escribir parámetros.
    ["tope_x_ciclo_microusd", [-1, 1.5, "0", 22_000_001]],
    ["tope_x_propio_microusd", [-1, 1.5, "0", 12_000_001]],
    ["dudoso_x_dia_microusd", [0, 500_001]],
    ["pausa_x_fallas", [0, 4]],
    ["pausa_x_inicial_min", [29, 361]],
    ["pausa_x_maxima_min", [359, 1_441]],
    ["ciclo_x_dia", [0, 32, 1.5, "5", null, undefined]],
    ["alerta_autores", [...malosEnteros, 1, 1_001]],
    ["alerta_ventana_min", [14, 1_441, 15.5, "60", null]],
    ["retencion_clasificacion_dias", [6, 366, "90", null]],
    ["aviso_cierre_pico_min", [59, 1_441, 90.5, "360", null]],
    ["aviso_calma_min", [59, 1_441, 90.5, "60", null]],
    ["temas", [null, undefined, "el corte de agua", {}, [1], ["x"], ["otro"], ["agua", "Agua"], ["elecciones"], Array(21).fill("agua")]],
  ] as const)("%s rechaza lo que no vale", (clave, valores) => {
    for (const valor of valores) expect(() => definicionDe(clave).validar(valor), String(valor)).toThrow();
  });

  test("temas guarda el arreglo de textos, sin «otro» y sin atar la entrada", () => {
    const entrada = ["el corte de agua", "  la obra  del puente "];
    const valor = definicionDe("temas").validar(entrada);
    expect(valor).toEqual(["el corte de agua", "la obra del puente"]);
    expect(valor).not.toBe(entrada);
    expect(Object.isFrozen(valor)).toBe(true);
    expect(definicionDe("temas").validar([])).toEqual([]);
  });

  test.each(["aviso_cierre_pico_min", "aviso_calma_min"] as const)("%s solo se toma de la variable", (clave) => {
    // La web puede escribir parámetros: con una fila suya podría callar los avisos.
    expect(definicionDe(clave).soloEntorno).toBe(true);
  });

  test("los temas son de cada cliente: una variable de entorno no los fija", () => {
    const temas = definicionDe("temas");
    expect(() => temas.validar(temas.desdeTexto('["agua"]'))).toThrow();
  });

  test("el texto de una variable de entorno se convierte sin adivinar", () => {
    const entero = definicionDe("intervalo_lectura_min");
    expect(entero.validar(entero.desdeTexto("7"))).toBe(7);
    for (const texto of ["7.5", " 7", "7min", "0x7", "-7", "1e1"]) {
      expect(() => entero.validar(entero.desdeTexto(texto)), texto).toThrow();
    }
  });

  test.each(["no_existe", "toString", "__proto__", ""])("la clave «%s» no está en el catálogo", (clave) => {
    expect(() => definicionDe(clave as never)).toThrow(/no está en el catálogo/);
  });
});
