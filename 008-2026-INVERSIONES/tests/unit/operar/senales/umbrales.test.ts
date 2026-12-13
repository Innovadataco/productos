// El lector de los umbrales de las señales (D-039 F1): la versión MAYOR, o null sin filas. Sin valores por omisión en el código.
import { Prisma } from "@prisma/client";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { leerUmbralesSenales, RANGOS_UMBRALES_SENALES, validarUmbralesSenales, type LectorUmbralesSenales } from "@/operar/senales/umbrales";

interface FilaFicticia {
  id: string; version: number; dividendoDiasAviso: number; comisionPctAviso: Prisma.Decimal; historiaDistanciaPctAviso: Prisma.Decimal; puntasDiferenciaPctAviso: Prisma.Decimal; puntasBandaPct: Prisma.Decimal; puntasBandaToleranciaPct: Prisma.Decimal;
}
const fila = (version: number, d: Partial<FilaFicticia> = {}): FilaFicticia => ({
  id: `u${version}`, version, dividendoDiasAviso: 15, comisionPctAviso: new Prisma.Decimal("1.00"), historiaDistanciaPctAviso: new Prisma.Decimal("10.00"), puntasDiferenciaPctAviso: new Prisma.Decimal("2.00"), puntasBandaPct: new Prisma.Decimal("10.00"), puntasBandaToleranciaPct: new Prisma.Decimal("0.50"), ...d,
});
/** Un lector que respeta orderBy version desc, como la base. */
function lector(filas: FilaFicticia[]): { db: LectorUmbralesSenales; findFirst: ReturnType<typeof vi.fn> } {
  const findFirst = vi.fn(async (args: { orderBy: { version: "desc" } }) => {
    expect(args.orderBy).toEqual({ version: "desc" });
    return [...filas].sort((a, b) => b.version - a.version)[0] ?? null;
  });
  return { db: { umbralSenalVersion: { findFirst } } as unknown as LectorUmbralesSenales, findFirst };
}

describe("leerUmbralesSenales", () => {
  it("sin ninguna fila devuelve null (no inventa un valor)", async () => {
    expect(await leerUmbralesSenales(lector([]).db)).toBeNull();
  });

  it("devuelve la versión MAYOR, con los números ya convertidos", async () => {
    const { db } = lector([fila(1), fila(3, { dividendoDiasAviso: 30, comisionPctAviso: new Prisma.Decimal("2.50") }), fila(2)]);
    expect(await leerUmbralesSenales(db)).toEqual({ id: "u3", version: 3, dividendoDiasAviso: 30, comisionPctAviso: 2.5, historiaDistanciaPctAviso: 10, puntasDiferenciaPctAviso: 2, puntasBandaPct: 10, puntasBandaToleranciaPct: 0.5 });
  });

  it("pide solo la mayor, sin motivo ni autor", async () => {
    const { db, findFirst } = lector([fila(1)]);
    await leerUmbralesSenales(db);
    expect(findFirst).toHaveBeenCalledTimes(1);
    const select = (findFirst.mock.calls[0]![0] as { select: Record<string, boolean> }).select;
    expect(Object.keys(select).sort()).toEqual(["comisionPctAviso", "dividendoDiasAviso", "historiaDistanciaPctAviso", "id", "puntasBandaPct", "puntasBandaToleranciaPct", "puntasDiferenciaPctAviso", "version"]);
  });

  it("deja subir el error de la base (no lo traga ni lo vuelve null)", async () => {
    const db = { umbralSenalVersion: { findFirst: async () => { throw new Error("base caída"); } } } as unknown as LectorUmbralesSenales;
    await expect(leerUmbralesSenales(db)).rejects.toThrow("base caída");
  });
});

describe("RANGOS_UMBRALES_SENALES y validarUmbralesSenales", () => {
  it("los bordes entran", () => {
    expect(validarUmbralesSenales({ dividendoDiasAviso: 1, comisionPctAviso: 0.1, historiaDistanciaPctAviso: 1, puntasDiferenciaPctAviso: 0.1, puntasBandaPct: 1, puntasBandaToleranciaPct: 0.5 })).toEqual({ ok: true, umbrales: { dividendoDiasAviso: 1, comisionPctAviso: 0.1, historiaDistanciaPctAviso: 1, puntasDiferenciaPctAviso: 0.1, puntasBandaPct: 1, puntasBandaToleranciaPct: 0.5 } });
    expect(validarUmbralesSenales({ dividendoDiasAviso: 60, comisionPctAviso: 5, historiaDistanciaPctAviso: 50, puntasDiferenciaPctAviso: 20, puntasBandaPct: 50, puntasBandaToleranciaPct: 0.5 }).ok).toBe(true);
  });

  it.each([
    ["días en 0", { dividendoDiasAviso: 0 }], ["días en 61", { dividendoDiasAviso: 61 }], ["días con decimales", { dividendoDiasAviso: 1.5 }],
    ["comisión bajo 0,10", { comisionPctAviso: 0.09 }], ["comisión sobre 5", { comisionPctAviso: 5.01 }],
    ["historia bajo 1", { historiaDistanciaPctAviso: 0.99 }], ["historia sobre 50", { historiaDistanciaPctAviso: 50.01 }],
    ["puntas bajo 0,10", { puntasDiferenciaPctAviso: 0.09 }], ["puntas sobre 20", { puntasDiferenciaPctAviso: 20.01 }],
    ["banda bajo 1", { puntasBandaPct: 0.99 }], ["banda sobre 50", { puntasBandaPct: 50.01 }], ["banda NaN", { puntasBandaPct: Number.NaN }],
    ["un texto", { comisionPctAviso: "1" }], ["NaN", { comisionPctAviso: Number.NaN }], ["Infinity", { puntasDiferenciaPctAviso: Number.POSITIVE_INFINITY }],
  ])("rechaza %s", (_n, cambio) => {
    const base = { dividendoDiasAviso: 15, comisionPctAviso: 1, historiaDistanciaPctAviso: 10, puntasDiferenciaPctAviso: 2, puntasBandaPct: 10, puntasBandaToleranciaPct: 0.5 };
    expect(validarUmbralesSenales({ ...base, ...cambio }).ok).toBe(false);
  });

  it("exige los cinco campos y rechaza los desconocidos y lo que no es un objeto: no hay omisiones", () => {
    expect(validarUmbralesSenales({ dividendoDiasAviso: 15 }).ok).toBe(false);
    expect(validarUmbralesSenales(null).ok).toBe(false);
    expect(validarUmbralesSenales(undefined).ok).toBe(false);
    expect(validarUmbralesSenales([]).ok).toBe(false);
    expect(validarUmbralesSenales({ dividendoDiasAviso: 15, comisionPctAviso: 1, historiaDistanciaPctAviso: 10, puntasDiferenciaPctAviso: 2, puntasBandaPct: 10, puntasBandaToleranciaPct: 0.5, otro: 1 }).ok).toBe(false);
  });

  it("rechaza más de 2 decimales (la columna es DECIMAL(5,2) y la base redondearía en silencio) y acepta hasta 2", () => {
    const base = { dividendoDiasAviso: 15, comisionPctAviso: 1, historiaDistanciaPctAviso: 10, puntasDiferenciaPctAviso: 2, puntasBandaPct: 10, puntasBandaToleranciaPct: 0.5 };
    for (const [campo, valor] of [["comisionPctAviso", 1.005], ["comisionPctAviso", 0.104], ["historiaDistanciaPctAviso", 10.001], ["puntasDiferenciaPctAviso", 2.555], ["puntasBandaPct", 12.345]] as const) {
      expect(validarUmbralesSenales({ ...base, [campo]: valor }), `${campo}=${valor}`).toEqual({ ok: false, errores: [`${campo}: máximo 2 decimales`] });
    }
    for (const valor of [1.01, 1.1, 2.25, 4.99, 0.1, 0.29, 1.15]) expect(validarUmbralesSenales({ ...base, comisionPctAviso: valor }).ok, String(valor)).toBe(true);
    expect(validarUmbralesSenales({ ...base, puntasBandaPct: 33.33 }).ok).toBe(true);
  });

  it("el mensaje de una clave desconocida NO repite la clave (ni su contenido ni su largo)", () => {
    const base = { dividendoDiasAviso: 15, comisionPctAviso: 1, historiaDistanciaPctAviso: 10, puntasDiferenciaPctAviso: 2, puntasBandaPct: 10, puntasBandaToleranciaPct: 0.5 };
    const r = validarUmbralesSenales({ ...base, "<script>alert(1)</script>": 1, ["x".repeat(5000)]: 2 });
    expect(r.ok).toBe(false);
    const texto = JSON.stringify(r);
    expect(texto).not.toContain("script");
    expect(texto).not.toContain("xxxxx");
    expect(texto.length).toBeLessThan(200);
    if (!r.ok) expect(r.errores).toEqual(["hay umbrales desconocidos"]);
  });

  it("la banda de las puntas es obligatoria, entre 1 y 50, y no es entera", () => {
    const sinBanda = { dividendoDiasAviso: 15, comisionPctAviso: 1, historiaDistanciaPctAviso: 10, puntasDiferenciaPctAviso: 2, puntasBandaToleranciaPct: 0.5 };
    expect(validarUmbralesSenales(sinBanda)).toEqual({ ok: false, errores: ["puntasBandaPct: falta"] });
    expect(validarUmbralesSenales({ ...sinBanda, puntasBandaPct: 12.5 }).ok).toBe(true);
    expect(RANGOS_UMBRALES_SENALES.puntasBandaPct).toEqual({ min: 1, max: 50, entero: false });
  });

  // D-039 E3' T1 · la tolerancia de «coinciden» entre las puntas y los límites de la banda (GATE 1 #4, PROVISIONAL): editable, de 0 a 1, nunca una constante.
  describe("la tolerancia de la banda (puntasBandaToleranciaPct)", () => {
    const base = { dividendoDiasAviso: 15, comisionPctAviso: 1, historiaDistanciaPctAviso: 10, puntasDiferenciaPctAviso: 2, puntasBandaPct: 10 };
    it("el rango es de 0 a 1 y no es entero", () => {
      expect(RANGOS_UMBRALES_SENALES.puntasBandaToleranciaPct).toEqual({ min: 0, max: 1, entero: false });
    });
    it.each([0, 0.5, 1])("%s entra", (v) => {
      expect(validarUmbralesSenales({ ...base, puntasBandaToleranciaPct: v }).ok).toBe(true);
    });
    it.each([[-0.01, "debe estar entre 0 y 1"], [1.01, "debe estar entre 0 y 1"], [Number.NaN, "debe ser un número"], [0.505, "máximo 2 decimales"]])("%s no entra", (v, mensaje) => {
      expect(validarUmbralesSenales({ ...base, puntasBandaToleranciaPct: v })).toEqual({ ok: false, errores: [`puntasBandaToleranciaPct: ${mensaje}`] });
    });
    it("sin la tolerancia: falta (el 0 no cuenta como ausente y no hay valor por omisión)", () => {
      expect(validarUmbralesSenales(base)).toEqual({ ok: false, errores: ["puntasBandaToleranciaPct: falta"] });
      expect(validarUmbralesSenales({ ...base, puntasBandaToleranciaPct: 0 }).ok).toBe(true);
    });
    it("el lector la devuelve tal como está en la fila (no la fija en el código)", async () => {
      const { db } = lector([fila(2, { puntasBandaToleranciaPct: new Prisma.Decimal("0.75") })]);
      expect((await leerUmbralesSenales(db))?.puntasBandaToleranciaPct).toBe(0.75);
      const { db: db0 } = lector([fila(3, { puntasBandaToleranciaPct: new Prisma.Decimal("0.00") })]);
      expect((await leerUmbralesSenales(db0))?.puntasBandaToleranciaPct).toBe(0);
    });
  });

  it("los rangos están congelados", () => {
    expect(Object.isFrozen(RANGOS_UMBRALES_SENALES)).toBe(true);
  });
});

describe("aUmbrales: el contrato del valor numérico", () => {
  const fuente = readFileSync(path.resolve(__dirname, "../../../../src/operar/senales/umbrales.ts"), "utf8");
  it("documenta que se compara con Decimal (new Decimal(String(umbral))) y no en float", () => {
    const jsdoc = /\/\*\*((?:(?!\*\/)[\s\S])*)\*\/\s*const aUmbrales\b/.exec(fuente)?.[1] ?? "";
    expect(jsdoc).toMatch(/Decimal/);
    expect(jsdoc).toMatch(/float/i);
    expect(jsdoc).toMatch(/new Decimal\(String\(/);
  });
});

describe("candado: el código no trae valores por omisión", () => {
  const codigo = readFileSync(path.resolve(__dirname, "../../../../src/operar/senales/umbrales.ts"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
  it("sin UMBRALES_OMISION ni los valores 15, 1, 10, 2 y 10 de la siembra como constantes", () => {
    expect(codigo).not.toMatch(/OMISION|DEFAULT|[Pp]orDefecto|[Pp]orOmision|\bomision\b/);
    expect(codigo).not.toMatch(/(dividendoDiasAviso|comisionPctAviso|historiaDistanciaPctAviso|puntasDiferenciaPctAviso|puntasBandaPct|puntasBandaToleranciaPct)\s*[:=]\s*\d/);
  });
});
