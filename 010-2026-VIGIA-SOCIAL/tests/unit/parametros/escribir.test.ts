/** Escritura de parámetros con una transacción falsa. Contra la base real: tests/integracion/parametros.test.ts. */
import { describe, expect, test, vi } from "vitest";
import { escribirParametro, MOTIVO_MAXIMO, type Cambio } from "@/parametros/escribir";

const uuidDe = (digito: string): string => [8, 4, 4, 4, 12].map((largo) => digito.repeat(largo)).join("-");

const CAMBIO: Cambio = {
  clienteId: uuidDe("c"),
  clave: "intervalo_lectura_min",
  valor: 9,
  autorId: uuidDe("f"),
  motivo: "ajuste inventado",
};

function transaccionFalsa(anterior: { version: number } | null) {
  const findFirst = vi.fn(async (_consulta: unknown) => anterior);
  const create = vi.fn(async (_alta: unknown) => ({}));
  const $executeRaw = vi.fn(async (_partes: TemplateStringsArray, ..._valores: unknown[]) => 1);
  return { findFirst, create, $executeRaw, tx: { $executeRaw, parametro: { findFirst, create } } as never };
}

describe("escribirParametro", () => {
  test.each([
    [null, 1],
    [{ version: 4 }, 5],
  ])("con la anterior %o inserta la versión %i, con autor y motivo", async (anterior, version) => {
    const { create, tx } = transaccionFalsa(anterior);
    expect(await escribirParametro(tx, { ...CAMBIO, motivo: "  ajuste inventado  " })).toEqual({ version });
    expect(create).toHaveBeenCalledWith({ data: { ...CAMBIO, version } });
  });

  test("fija el usuario activo solo para la transacción y antes de insertar", async () => {
    const { create, $executeRaw, tx } = transaccionFalsa(null);
    await escribirParametro(tx, CAMBIO);
    const [partes, ...valores] = $executeRaw.mock.calls[0]!;
    expect(partes.join("?")).toMatch(/set_config\('app\.usuario_id',.*true\)/s);
    expect(valores).toEqual([CAMBIO.autorId]);
    expect($executeRaw.mock.invocationCallOrder[0]).toBeLessThan(create.mock.invocationCallOrder[0]!);
  });

  test.each([
    ["clave fuera del catálogo", { clave: "no_existe" as never }, /catálogo/],
    ["valor inválido", { valor: 0 }, /intervalo_lectura_min/],
    ["motivo vacío", { motivo: "   " }, /motivo/],
    ["motivo demasiado largo", { motivo: "x".repeat(MOTIVO_MAXIMO + 1) }, /motivo/],
    ["autor que no es uuid", { autorId: "nadie" }, /uuid/],
    ["cliente que no es uuid", { clienteId: "" }, /uuid/],
  ])("con %s no toca la base", async (_caso, cambio, motivo) => {
    const { findFirst, create, tx } = transaccionFalsa(null);
    await expect(escribirParametro(tx, { ...CAMBIO, ...cambio })).rejects.toThrow(motivo);
    expect(findFirst).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
  });
});
