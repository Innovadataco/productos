/** Precedencia (ADR_004): base > variable de entorno > omisión documentada. Sin base real: valores inventados. */
import { describe, expect, test, vi } from "vitest";
import { leerParametro, resolverParametro } from "@/parametros/leer";

const EN_BASE = { valor: 11, version: 3 };
const EN_ENTORNO = { VIGIA_INTERVALO_LECTURA_MIN: "7" };

describe("precedencia", () => {
  test("la base manda sobre el entorno y la omisión", () => {
    expect(resolverParametro("intervalo_lectura_min", EN_BASE, EN_ENTORNO)).toEqual({ valor: 11, origen: "base", version: 3 });
  });

  test("sin fila en la base manda el entorno", () => {
    expect(resolverParametro("intervalo_lectura_min", null, EN_ENTORNO)).toEqual({ valor: 7, origen: "entorno", version: null });
  });

  test.each([{}, { VIGIA_INTERVALO_LECTURA_MIN: "" }, { VIGIA_INTERVALO_LECTURA_MIN: undefined }])(
    "sin fila y sin variable (%o) queda la omisión documentada",
    (entorno) => {
      expect(resolverParametro("intervalo_lectura_min", null, entorno)).toEqual({ valor: 5, origen: "omision", version: null });
    },
  );

  test("una variable inválida no se usa si la base ya tiene el valor", () => {
    expect(resolverParametro("intervalo_lectura_min", EN_BASE, { VIGIA_INTERVALO_LECTURA_MIN: "x" }).valor).toBe(11);
  });
});

describe("un valor inválido no cae al siguiente en silencio", () => {
  test.each([0, "11", null, { valor: 11 }])("de la base (%o): error con la clave y la versión", (valor) => {
    expect(() => resolverParametro("intervalo_lectura_min", { valor, version: 4 }, EN_ENTORNO)).toThrow(
      /intervalo_lectura_min.*base.*versión 4/,
    );
  });

  test("del entorno: error con el nombre de la variable y sin repetir su valor", () => {
    let mensaje = "";
    try {
      resolverParametro("zona_horaria", null, { VIGIA_ZONA_HORARIA: "Marte/Olimpo" });
    } catch (error) {
      mensaje = (error as Error).message;
    }
    expect(mensaje).toMatch(/VIGIA_ZONA_HORARIA/);
    expect(mensaje).not.toMatch(/Marte/);
  });
});

describe("un parámetro sin omisión", () => {
  test("sin fila ni variable no tiene valor", () => {
    expect(resolverParametro("ciclo_x_dia", null, {})).toEqual({ valor: undefined, origen: "omision", version: null });
  });

  test("el día de cobro no se toma de la base, ni se consulta", async () => {
    const vigente = resolverParametro("ciclo_x_dia", { valor: 9, version: 2 }, {});
    expect(vigente).toEqual({ valor: undefined, origen: "omision", version: null });
    const findFirst = vi.fn(async () => ({ valor: 9, version: 2 }));
    const tx = { parametro: { findFirst } } as never;
    expect((await leerParametro(tx, "ciclo_x_dia", { VIGIA_CICLO_X_DIA: "3" })).valor).toBe(3);
    expect(findFirst).not.toHaveBeenCalled();
  });

  test("con variable se valida como los demás", () => {
    expect(resolverParametro("ciclo_x_dia", null, { VIGIA_CICLO_X_DIA: "31" }).valor).toBe(31);
    expect(() => resolverParametro("ciclo_x_dia", null, { VIGIA_CICLO_X_DIA: "32" })).toThrow(/VIGIA_CICLO_X_DIA/);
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
