/** La línea de «Ahora» sobre un ajuste que no se puede leer: cuál de las dos sale, si sale alguna. */
import { afterEach, describe, expect, test, vi } from "vitest";
import { ajusteIlegible } from "@/ahora/ajuste";
import * as carga from "@/ahora/cargar";
import { leerAhora } from "@/ahora/leer-ahora";
import { responderSugerida } from "@/ahora/responder";
import { PREGUNTA_PENDIENTES } from "@/ahora/preguntas";
import type { Ilegible } from "@/parametros/revisar";
import { alDia, hora, resumen } from "./apoyo";

const ilegible = (clave: Ilegible["clave"]): Ilegible => ({ clave, version: 1, rige: "omision" });

describe("qué línea sale", () => {
  test("sin nada dañado, ninguna", () => {
    expect(ajusteIlegible([], true)).toBeUndefined();
    expect(ajusteIlegible([], false)).toBeUndefined();
  });

  test("con algo dañado y el análisis en marcha, la del valor habitual", () => {
    expect(ajusteIlegible([ilegible("zona_horaria")], true)).toBe("con_valor_habitual");
    expect(ajusteIlegible([ilegible("temas")], true)).toBe("con_valor_habitual");
  });

  test("sin analizar, la otra, haya o no temas entre lo dañado: nunca las dos", () => {
    expect(ajusteIlegible([ilegible("temas")], false)).toBe("sin_analisis");
    expect(ajusteIlegible([ilegible("temas"), ilegible("zona_horaria")], false)).toBe("sin_analisis");
    expect(ajusteIlegible([ilegible("zona_horaria")], false)).toBe("sin_analisis");
  });

  test("si lo único dañado es la retención de la clasificación, ninguna", () => {
    expect(ajusteIlegible([ilegible("retencion_clasificacion_dias")], true)).toBeUndefined();
    expect(ajusteIlegible([ilegible("retencion_clasificacion_dias")], false)).toBeUndefined();
    expect(ajusteIlegible([ilegible("retencion_clasificacion_dias"), ilegible("zona_horaria")], true)).toBe("con_valor_habitual");
  });
});

describe("viaja con lo que muestra «Ahora»", () => {
  afterEach(() => vi.restoreAllMocks());

  const conDanado = {
    $queryRaw: async () => [{ clave: "zona_horaria", valor: 7, version: 1 }],
    parametro: { findFirst: async () => ({ valor: 7, version: 1 }), findMany: async () => [] },
  } as never;
  const cargado = (haLeido: boolean) =>
    vi.spyOn(carga, "cargar").mockResolvedValue({
      resumen: resumen(),
      regla: { umbral: 10, lectura: alDia() },
      lectura: alDia(),
      pendientes: { sinAnalizar: null, porRevisar: 0, vencidas: 0 },
      haLeido,
    });
  const OPCIONES = { ahora: hora("15:21"), entorno: {} };

  test("también cuando aún no hay lecturas", async () => {
    cargado(false);
    expect(await leerAhora(conDanado, OPCIONES)).toMatchObject({ tipo: "sin_datos", ajuste: "con_valor_habitual" });
  });

  test("con datos, y también al contestar una pregunta", async () => {
    cargado(true);
    expect(await leerAhora(conDanado, OPCIONES)).toMatchObject({ datos: { ajuste: "con_valor_habitual" } });
    const sugerida = await responderSugerida(conDanado, { ...OPCIONES, opcionId: PREGUNTA_PENDIENTES.id });
    expect(sugerida).toMatchObject({ carga: { datos: { ajuste: "con_valor_habitual" } } });
  });
});
