/**
 * Precedencia (ADR_004): base > variable de entorno > omisión documentada, y qué rige cuando lo guardado no vale. Sin
 * base real: valores inventados.
 */
import { describe, expect, test, vi } from "vitest";
import { ErrorMostrable } from "@/errores";
import { CATALOGO, definicionDe, type ClaveParametro } from "@/parametros/catalogo";
import { leerParametro, resolverParametro, VERSIONES_MAXIMAS } from "@/parametros/leer";

const EN_BASE = { valor: 11, version: 3 };
const EN_ENTORNO = { VIGIA_INTERVALO_LECTURA_MIN: "7" };

describe("precedencia", () => {
  test("la base manda sobre el entorno y la omisión", () => {
    expect(resolverParametro("intervalo_lectura_min", [EN_BASE], EN_ENTORNO)).toEqual({ valor: 11, origen: "base", version: 3 });
  });

  test("sin fila en la base manda el entorno", () => {
    expect(resolverParametro("intervalo_lectura_min", [], EN_ENTORNO)).toEqual({ valor: 7, origen: "entorno", version: null });
  });

  test.each([{}, { VIGIA_INTERVALO_LECTURA_MIN: "" }, { VIGIA_INTERVALO_LECTURA_MIN: undefined }])(
    "sin fila y sin variable (%o) queda la omisión documentada",
    (entorno) => {
      expect(resolverParametro("intervalo_lectura_min", [], entorno)).toEqual({ valor: 5, origen: "omision", version: null });
    },
  );

  test("una variable inválida no se usa si la base ya tiene el valor", () => {
    expect(resolverParametro("intervalo_lectura_min", [EN_BASE], { VIGIA_INTERVALO_LECTURA_MIN: "x" }).valor).toBe(11);
  });

  test("una variable inválida que manda es un error con su nombre y sin repetir su valor", () => {
    let mensaje = "";
    try {
      resolverParametro("zona_horaria", [], { VIGIA_ZONA_HORARIA: "Marte/Olimpo" });
    } catch (error) {
      expect(error).toBeInstanceOf(ErrorMostrable);
      mensaje = (error as Error).message;
    }
    expect(mensaje).toMatch(/zona_horaria.*VIGIA_ZONA_HORARIA/);
    expect(mensaje).not.toMatch(/Marte/);
  });
});

const danada = (version: number, valor: unknown = "texto-danado") => ({ valor, version });
const SIN_VARIABLES = {};

describe("la última versión está dañada", () => {
  test.each([0, "11", null, { valor: 11 }])("(%o) rige la última que sí vale, y queda dicho cuál no vale", (valor) => {
    expect(resolverParametro("intervalo_lectura_min", [danada(4, valor), EN_BASE], EN_ENTORNO)).toEqual({
      valor: 11, origen: "base", version: 3, danado: { version: 4 },
    });
  });

  test("sin ninguna que valga rige la variable o, sin ella, la omisión", () => {
    expect(resolverParametro("intervalo_lectura_min", [danada(2), danada(1)], EN_ENTORNO)).toEqual({
      valor: 7, origen: "entorno", version: null, danado: { version: 2 },
    });
    expect(resolverParametro("alerta_autores", [danada(1)], SIN_VARIABLES)).toEqual({
      valor: 10, origen: "omision", version: null, danado: { version: 1 },
    });
  });

  test("los temas no tienen omisión: quedan sin temas", () => {
    expect(resolverParametro("temas", [danada(1)], SIN_VARIABLES)).toEqual({
      valor: null, origen: "omision", version: null, danado: { version: 1 },
    });
  });

  const TOPES = [
    ["tope_x_ciclo_microusd", "VIGIA_TOPE_X_CICLO_MICROUSD", 22_000_000],
    ["tope_x_propio_microusd", "VIGIA_TOPE_X_PROPIO_MICROUSD", 12_000_000],
    ["dudoso_x_dia_microusd", "VIGIA_DUDOSO_X_DIA_MICROUSD", 500_000],
  ] as const;

  test.each(TOPES)("%s: con versión anterior rige el menor entre ella y la variable", (clave, variable) => {
    const filas = [danada(3), { valor: 200, version: 2 }];
    expect(resolverParametro(clave, filas, { [variable]: "100" }).valor).toBe(100);
    expect(resolverParametro(clave, filas, { [variable]: "300" })).toEqual({
      valor: 200, origen: "base", version: 2, danado: { version: 3 },
    });
  });

  test.each(TOPES)("%s: sin versión anterior rige el menor entre la omisión y la variable", (clave, variable, omision) => {
    expect(resolverParametro(clave, [danada(1)], { [variable]: "100" }).valor).toBe(100);
    expect(resolverParametro(clave, [danada(1)], SIN_VARIABLES).valor).toBe(omision);
  });

  test("retención del texto: rige el menor entre la versión anterior y la variable u omisión", () => {
    const clave = "retencion_texto_horas";
    const filas = (anterior: number) => [danada(3), { valor: anterior, version: 2 }];
    expect(resolverParametro(clave, filas(10), SIN_VARIABLES).valor).toBe(10);
    expect(resolverParametro(clave, filas(500), SIN_VARIABLES).valor).toBe(72);
    expect(resolverParametro(clave, filas(500), { VIGIA_RETENCION_TEXTO_HORAS: "600" }).valor).toBe(500);
    expect(resolverParametro(clave, filas(500), { VIGIA_RETENCION_TEXTO_HORAS: "24" }).valor).toBe(24);
    expect(resolverParametro(clave, [danada(1)], SIN_VARIABLES).valor).toBe(72);
  });

  test("retención de la clasificación: el máximo del catálogo, haya o no versión anterior", () => {
    const clave = "retencion_clasificacion_dias";
    const maximo = definicionDe(clave).rango!.maximo;
    const esperado = { valor: maximo, origen: "maximo", version: null, danado: { version: 2 } };
    expect(resolverParametro(clave, [danada(2), { valor: 30, version: 1 }], SIN_VARIABLES)).toEqual(esperado);
    expect(resolverParametro(clave, [danada(2)], { VIGIA_RETENCION_CLASIFICACION_DIAS: "30" })).toEqual(esperado);
  });

  test("retención de la clasificación: también si lo que no vale es su variable", () => {
    const entorno = { VIGIA_RETENCION_CLASIFICACION_DIAS: "muchos" };
    expect(resolverParametro("retencion_clasificacion_dias", [], entorno)).toEqual({
      valor: 365, origen: "maximo", version: null, danado: { version: null },
    });
  });
});

describe("cada clave declara su conducta", () => {
  test("ante un valor dañado", () => {
    const especiales = Object.fromEntries(
      Object.entries(CATALOGO).filter(([, p]) => p.anteUnDanado !== "ultima_valida").map(([c, p]) => [c, p.anteUnDanado]),
    );
    expect(especiales).toEqual({ retencion_texto_horas: "menor", retencion_clasificacion_dias: "maximo" });
  });

  test.each(Object.keys(CATALOGO) as ClaveParametro[])("el motivo de «%s» no repite el valor", (clave) => {
    // Ninguno vale en ninguna clave: con signo, no es tema ni zona; el número pasa de todos los rangos.
    const marca = "valor-reconocible!8675309";
    for (const valor of [marca, 867_530_999, [marca], { [marca]: marca }]) {
      let mensaje = "";
      try {
        definicionDe(clave).validar(valor);
      } catch (error) {
        expect(error).toBeInstanceOf(ErrorMostrable);
        mensaje = (error as Error).message;
      }
      expect(mensaje).not.toBe("");
      expect(mensaje).not.toMatch(/8675309|reconocible/);
    }
  });
});

describe("un parámetro sin omisión", () => {
  test("sin fila ni variable no tiene valor", () => {
    expect(resolverParametro("ciclo_x_dia", [], {})).toEqual({ valor: undefined, origen: "omision", version: null });
  });

  test("el día de cobro no se toma de la base, ni se consulta", async () => {
    const vigente = resolverParametro("ciclo_x_dia", [{ valor: 9, version: 2 }], {});
    expect(vigente).toEqual({ valor: undefined, origen: "omision", version: null });
    const findFirst = vi.fn(async () => ({ valor: 9, version: 2 }));
    const tx = { parametro: { findFirst } } as never;
    expect((await leerParametro(tx, "ciclo_x_dia", { VIGIA_CICLO_X_DIA: "3" })).valor).toBe(3);
    expect(findFirst).not.toHaveBeenCalled();
  });

  test("con variable se valida como los demás", () => {
    expect(resolverParametro("ciclo_x_dia", [], { VIGIA_CICLO_X_DIA: "31" }).valor).toBe(31);
    expect(() => resolverParametro("ciclo_x_dia", [], { VIGIA_CICLO_X_DIA: "32" })).toThrow(/VIGIA_CICLO_X_DIA/);
  });
});

describe("leerParametro", () => {
  function transaccionFalsa(fila: unknown) {
    const findFirst = vi.fn(async (_consulta: unknown) => fila);
    return { findFirst, tx: { parametro: { findFirst } } as never };
  }

  test("pide la versión mayor de la clave y la resuelve", async () => {
    const { findFirst, tx } = transaccionFalsa({ valor: "UTC", version: 2 });
    expect(await leerParametro(tx, "zona_horaria", {})).toEqual({ valor: "UTC", origen: "base", version: 2 });
    expect(findFirst).toHaveBeenCalledWith({
      where: { clave: "zona_horaria" },
      orderBy: { version: "desc" },
      select: { valor: true, version: true },
    });
  });

  test("sin entorno explícito usa el del proceso", async () => {
    vi.stubEnv("VIGIA_RETENCION_TEXTO_HORAS", "48");
    try {
      const { tx } = transaccionFalsa(null);
      expect((await leerParametro(tx, "retencion_texto_horas")).valor).toBe(48);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  test("con una clave fuera del catálogo no consulta la base", async () => {
    const { findFirst, tx } = transaccionFalsa(null);
    await expect(leerParametro(tx, "no_existe" as never, {})).rejects.toThrow(/catálogo/);
    expect(findFirst).not.toHaveBeenCalled();
  });
});

describe("buscar hacia atrás", () => {
  /** Las versiones 1..n, de la más nueva a la más vieja; vale solo la que se diga. */
  function transaccionCon(total: number, buena: number) {
    const filas = Array.from({ length: total }, (_, i) => total - i).map((version) => ({
      version, valor: version === buena ? 9 : "texto-danado",
    }));
    const findFirst = vi.fn(async () => filas[0] ?? null);
    const findMany = vi.fn(async ({ where, take }: { where: { version: { lt: number } }; take: number }) =>
      filas.filter((f) => f.version < where.version.lt).slice(0, take));
    return { findFirst, findMany, tx: { parametro: { findFirst, findMany } } as never };
  }

  test("si la última vale, basta una consulta", async () => {
    const { findMany, tx } = transaccionCon(3, 3);
    expect((await leerParametro(tx, "intervalo_lectura_min", {})).valor).toBe(9);
    expect(findMany).not.toHaveBeenCalled();
  });

  test("con más dañadas seguidas que una tanda, encuentra la válida", async () => {
    const { findMany, tx } = transaccionCon(260, 2);
    expect(await leerParametro(tx, "intervalo_lectura_min", {})).toEqual({
      valor: 9, origen: "base", version: 2, danado: { version: 260 },
    });
    expect(findMany.mock.calls.length).toBeGreaterThan(1);
  });

  test("la última que se mira es la del máximo; pasado él, cuenta como que ninguna vale", async () => {
    const total = VERSIONES_MAXIMAS + 10;
    const dentro = transaccionCon(total, total - VERSIONES_MAXIMAS + 1);
    expect((await leerParametro(dentro.tx, "intervalo_lectura_min", {})).origen).toBe("base");
    const fuera = transaccionCon(total, total - VERSIONES_MAXIMAS);
    expect((await leerParametro(fuera.tx, "intervalo_lectura_min", {})).origen).toBe("omision");
    const miradas = fuera.findMany.mock.calls.reduce((n, [consulta]) => n + consulta.take, 1);
    expect(miradas).toBe(VERSIONES_MAXIMAS);
  });

  test("la retención de la clasificación no busca: no usa versiones anteriores", async () => {
    const { findMany, tx } = transaccionCon(5, 1);
    expect((await leerParametro(tx, "retencion_clasificacion_dias", {})).origen).toBe("maximo");
    expect(findMany).not.toHaveBeenCalled();
  });

  test("una falla de la base no es un valor dañado: sigue siendo error", async () => {
    const tx = { parametro: { findFirst: async () => Promise.reject(new Error("sin base")) } } as never;
    await expect(leerParametro(tx, "retencion_clasificacion_dias", {})).rejects.toThrow("sin base");
  });
});
