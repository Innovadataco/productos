// crearVersionUmbralSenal con la base simulada: cómo traduce cada error de la base (P2002 y el disparador de la versión → UMBRAL_CAMBIO; P2003 y el disparador del autor
// → AUTOR_INEXISTENTE; lo demás sube tal cual), que mande `autorId` y los valores como Decimal de 2 decimales, y que NUNCA nombre "creadaEn". Datos inventados.
import { Prisma } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";
import { crearVersionUmbralSenal } from "@/app/edicion/senales/crear";
import { ErrorUmbralSenal } from "@/app/edicion/senales/errores";

const ENTRADA = { umbrales: { dividendoDiasAviso: 20, comisionPctAviso: 1.1, historiaDistanciaPctAviso: 12.25, puntasDiferenciaPctAviso: 2, puntasBandaPct: 11, puntasBandaToleranciaPct: 0 }, motivo: "Motivo ficticio" };
const OPCIONES = { autorId: "u-dueno-4613", ultimaEsperada: 3 };
const conocido = (code: string) => new Prisma.PrismaClientKnownRequestError("detalle con 4613", { code, clientVersion: "5.22.0" });

function baseFalsa(create: ReturnType<typeof vi.fn>, ultima: number | null = 3) {
  const findFirst = vi.fn().mockResolvedValue(ultima === null ? null : { version: ultima });
  return { findFirst, create, db: { umbralSenalVersion: { findFirst, create } } as unknown as Parameters<typeof crearVersionUmbralSenal>[0] };
}

describe("crearVersionUmbralSenal (base simulada)", () => {
  it("crea la versión siguiente: autor de la opción, Decimal de 2 decimales, sin id ni creadaEn (los pone la base)", async () => {
    const { db, create } = baseFalsa(vi.fn().mockResolvedValue({ version: 4 }));
    const r = await crearVersionUmbralSenal(db, ENTRADA, OPCIONES);
    expect(r).toEqual({ version: 4 });
    const { data } = create.mock.calls[0]![0] as { data: Record<string, unknown> };
    expect(data).toMatchObject({ version: 4, dividendoDiasAviso: 20, motivo: "Motivo ficticio", autorId: "u-dueno-4613" });
    for (const campo of ["comisionPctAviso", "historiaDistanciaPctAviso", "puntasDiferenciaPctAviso", "puntasBandaPct", "puntasBandaToleranciaPct"]) expect(data[campo], campo).toBeInstanceOf(Prisma.Decimal);
    expect(String(data["comisionPctAviso"])).toBe("1.1");
    expect(String(data["puntasBandaToleranciaPct"])).toBe("0");
    expect(Object.keys(data).sort()).toEqual(["autorId", "comisionPctAviso", "dividendoDiasAviso", "historiaDistanciaPctAviso", "motivo", "puntasBandaPct", "puntasBandaToleranciaPct", "puntasDiferenciaPctAviso", "version"]);
    expect(Object.keys(data)).not.toContain("creadaEn");
    expect(Object.keys(data)).not.toContain("id");
  });

  it("una partida distinta de la última da UMBRAL_CAMBIO sin llamar a create", async () => {
    const { db, create } = baseFalsa(vi.fn(), 5);
    await expect(crearVersionUmbralSenal(db, ENTRADA, OPCIONES)).rejects.toMatchObject({ name: "ErrorUmbralSenal", codigo: "UMBRAL_CAMBIO" });
    expect(create).not.toHaveBeenCalled();
  });

  it("sin ninguna versión en la base, la última es 0 y una partida de 3 da UMBRAL_CAMBIO", async () => {
    const { db, create } = baseFalsa(vi.fn(), null);
    await expect(crearVersionUmbralSenal(db, ENTRADA, OPCIONES)).rejects.toMatchObject({ codigo: "UMBRAL_CAMBIO" });
    expect(create).not.toHaveBeenCalled();
  });

  it.each([
    ["P2002 (la versión única)", conocido("P2002"), "UMBRAL_CAMBIO"],
    ["P2003 (el autor no existe)", conocido("P2003"), "AUTOR_INEXISTENTE"],
    ["el disparador de la versión", new Error("la versión debe ser la siguiente a la mayor"), "UMBRAL_CAMBIO"],
    ["el disparador del autor", new Error("solo el dueño firma una versión de umbrales de las señales"), "AUTOR_INEXISTENTE"],
  ])("%s → %s", async (_nombre, error, codigo) => {
    const { db } = baseFalsa(vi.fn().mockRejectedValue(error));
    const r = await crearVersionUmbralSenal(db, ENTRADA, OPCIONES).then(
      () => null,
      (e: unknown) => e,
    );
    expect(r).toBeInstanceOf(ErrorUmbralSenal);
    expect((r as ErrorUmbralSenal).codigo).toBe(codigo);
    expect((r as ErrorUmbralSenal).message).toBe(codigo);
  });

  it("lo demás sube tal cual: otro código de Prisma, una CHECK (23514) y un valor que no es Error", async () => {
    for (const error of [conocido("P2025"), new Error("violates check constraint umbral_senal_version_banda_chk (23514)"), "texto suelto"]) {
      const { db } = baseFalsa(vi.fn().mockRejectedValue(error));
      await expect(crearVersionUmbralSenal(db, ENTRADA, OPCIONES)).rejects.toBe(error);
    }
  });

  it("devuelve un resultado congelado", async () => {
    const { db } = baseFalsa(vi.fn().mockResolvedValue({ version: 4 }));
    expect(Object.isFrozen(await crearVersionUmbralSenal(db, ENTRADA, OPCIONES))).toBe(true);
  });
});
