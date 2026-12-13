// El precio vigente de una barra (el de su última corrección registrada, o el suyo): el SQL vive en un solo sitio, `vigente.ts`, y lo usan
// los lectores de la app (`leer.ts`), el motor de alertas (`leer-entrada.ts`) y la lectura del pedido final. Sin base: consultas simuladas.
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { Prisma } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";
import { consultaBarras, leerEntrada, type LectorAlertas } from "@/alertas/leer-entrada";
import { consultaSuperadas } from "@/app/alertas/datos";
import { preciosDelDia, ultimoPrecioIntradia } from "@/precios/intradia/leer";
import { PRECIO_VIGENTE, UNION_VIGENTE, leerBarraYahoo, leerVigentesDelDia } from "@/precios/intradia/vigente";

const SRC = path.join(__dirname, "..", "..", "..", "src");
const texto = (s: { strings: readonly string[] }): string => s.strings.join("?");
function archivos(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = path.join(dir, n);
    return statSync(p).isDirectory() ? archivos(p) : /\.(ts|tsx)$/.test(n) ? [p] : [];
  });
}
const sinComentarios = (t: string): string => t.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

describe("el fragmento del precio vigente", () => {
  it("es una unión LATERAL con la última corrección por secuencia descendente, y el precio sale de ella o de la barra", () => {
    const t = texto(UNION_VIGENTE);
    expect(t).toMatch(/LEFT JOIN LATERAL/);
    expect(t).toMatch(/FROM "correccion_precio_intradia" c WHERE c\."precioIntradiaId" = p\."id" ORDER BY c\."secuencia" DESC LIMIT 1/);
    expect(texto(PRECIO_VIGENTE)).toMatch(/COALESCE\(v\."precio", p\."precio"\)/);
  });

  it("vive en un solo sitio: ningún otro módulo de src lee la tabla de correcciones con SQL", () => {
    const lectores = archivos(SRC).filter((a) => /\b(FROM|JOIN)\s+"?correccion_precio_intradia\b/i.test(sinComentarios(readFileSync(a, "utf8"))));
    expect(lectores.map((a) => path.relative(SRC, a))).toEqual([path.join("precios", "intradia", "vigente.ts")]);
  });

  it("leer.ts y el motor de alertas importan ese fragmento (no lo repiten)", () => {
    for (const f of [path.join("precios", "intradia", "leer.ts"), path.join("alertas", "leer-entrada.ts")]) {
      const codigo = readFileSync(path.join(SRC, f), "utf8");
      expect(codigo, f).toMatch(/from "(\.\.\/precios\/intradia\/|\.\/)vigente"/);
      expect(codigo, f).toMatch(/UNION_VIGENTE/);
    }
  });
});

describe("leerVigentesDelDia", () => {
  it("pide las barras de Yahoo de la especie en el día de Colombia, de la más vieja a la más nueva, y devuelve la secuencia como número", async () => {
    const llamadas: Array<{ strings: readonly string[]; values: unknown[] }> = [];
    const db = { $queryRaw: vi.fn(async (c: { strings: readonly string[]; values: unknown[] }) => (llamadas.push(c), [{ id: "b-1", instante: new Date("2027-02-09T16:00:00Z"), precio: new Prisma.Decimal("990"), secuencia: 2n }])) };
    const r = await leerVigentesDelDia(db as never, "id-ficticio-1", new Date("2027-02-09T00:00:00Z"));
    expect(r).toEqual([{ id: "b-1", instante: new Date("2027-02-09T16:00:00Z"), precio: new Prisma.Decimal("990"), secuencia: 2 }]);
    const t = llamadas[0]!.strings.join("?");
    expect(t).toMatch(/LEFT JOIN LATERAL/);
    expect(t).toMatch(/p\."fuente" = 'yahoo'/);
    expect(t).toMatch(/ORDER BY p\."instante"/);
    expect(llamadas[0]!.values).toContain("id-ficticio-1");
    expect(llamadas[0]!.values).toContainEqual(new Date("2027-02-09T05:00:00Z"));
    expect(llamadas[0]!.values).toContainEqual(new Date("2027-02-10T05:00:00Z"));
  });
});

describe("leerBarraYahoo", () => {
  type Llamada = { strings: readonly string[]; values: unknown[] };
  const base = (filas: unknown[][]) => {
    const llamadas: Llamada[] = [];
    const db = { $queryRaw: vi.fn(async (c: Llamada) => (llamadas.push(c), filas.shift() ?? [])) };
    return { db: db as never, llamadas };
  };
  const MIN = new Date("2027-02-09T16:00:00.000Z");

  it("busca la barra por su llave única (especie, instante, yahoo) con la unión de correcciones", async () => {
    const { db, llamadas } = base([[{ precioVigente: new Prisma.Decimal("990"), precioOriginal: new Prisma.Decimal("1000"), instante: MIN, traidoEn: new Date("2027-02-09T16:20:00Z"), conRetraso: true, secuencia: 1n }]]);
    const r = await leerBarraYahoo(db, "id-ficticio-1", MIN);
    expect(r).toMatchObject({ origenYahoo: "BARRA", secuencia: 1, conRetraso: true });
    expect(llamadas).toHaveLength(1);
    const t = llamadas[0]!.strings.join("?");
    expect(t).toMatch(/FROM "precio_intradia" p/);
    expect(t).toMatch(/LEFT JOIN LATERAL/);
    expect(t).toMatch(/p\."fuente" = \?/);
    expect(t).toMatch(/p\."instante" = \?/);
    expect(llamadas[0]!.values).toEqual(["id-ficticio-1", "yahoo", MIN]);
  });

  it("sin barra busca el negocio en su minuto (fuente yahoo:negocio) y lo devuelve con secuencia 0", async () => {
    const { db, llamadas } = base([[], [{ precio: new Prisma.Decimal("77.5"), instante: new Date("2027-02-09T16:00:42Z"), traidoEn: new Date("2027-02-09T16:21:00Z") }]]);
    const r = await leerBarraYahoo(db, "id-ficticio-1", MIN);
    expect(r).toMatchObject({ origenYahoo: "NEGOCIO", secuencia: 0, conRetraso: true });
    expect(llamadas).toHaveLength(2);
    const t = llamadas[1]!.strings.join("?");
    expect(t).toMatch(/FROM "precio_negocio"/);
    expect(llamadas[1]!.values).toEqual(["id-ficticio-1", "yahoo:negocio", MIN, new Date("2027-02-09T16:01:00.000Z")]);
  });

  it("sin ninguna devuelve null, y un instante inválido o que no es de un minuto exacto no toca la base", async () => {
    const { db } = base([[], []]);
    expect(await leerBarraYahoo(db, "id-ficticio-1", MIN)).toBeNull();
    const sin = base([]);
    expect(await leerBarraYahoo(sin.db, "x", new Date(Number.NaN))).toBeNull();
    expect(await leerBarraYahoo(sin.db, "x", new Date("2027-02-09T16:00:30.000Z"))).toBeNull();
    expect(sin.llamadas).toHaveLength(0);
  });
});

describe("lectores de la app con el precio vigente", () => {
  const fila = { instante: new Date("2027-02-09T16:10:00.000Z"), precio: new Prisma.Decimal("990"), fuente: "yahoo", conRetraso: false };

  it("ultimoPrecioIntradia y preciosDelDia leen con la unión del precio vigente y mantienen la regla del retraso", async () => {
    const llamadas: string[] = [];
    const db = { $queryRaw: vi.fn(async (c: { strings: readonly string[] }) => (llamadas.push(c.strings.join("?")), [fila])) };
    expect(String((await ultimoPrecioIntradia(db as never, "FICTICIA-1"))?.precio)).toBe("990");
    expect((await ultimoPrecioIntradia(db as never, "FICTICIA-1"))?.conRetraso).toBe(true);
    expect((await preciosDelDia(db as never, "FICTICIA-1", "2027-02-09")).map((p) => String(p.precio))).toEqual(["990"]);
    for (const t of llamadas) expect(t).toMatch(/LEFT JOIN LATERAL/);
    const vacio = { $queryRaw: vi.fn(async () => []) };
    expect(await ultimoPrecioIntradia(vacio as never, "FICTICIA-1")).toBeNull();
  });
});

describe("leerEntrada (alertas) con el precio vigente", () => {
  it("la consulta de la barra lleva la unión del vigente; la del negocio, no", async () => {
    const consultas: string[] = [];
    const crudo = vi.fn(async (c: { strings: readonly string[] }) => {
      const t = c.strings.join("?");
      consultas.push(t);
      return t.includes("UNION ALL") ? [] : [];
    });
    const db = {
      $queryRaw: crudo,
      umbralVersion: { findFirst: vi.fn(async () => null) },
      calendarioBvc: { findMany: vi.fn(async () => []) },
      planVersion: { findFirst: vi.fn(async () => ({ id: "p-1" })) },
      reglaPlan: { findMany: vi.fn(async () => [{ id: "r-1", instrumentoId: "e-1", condicion: "CIERRE_BAJO", nivel: new Prisma.Decimal("1000") }]) },
      instrumento: { findMany: vi.fn(async () => [{ id: "e-1", nemotecnico: "FICTICIA-A" }]) },
      dividendoDecretado: { findMany: vi.fn(async () => []) },
      precioCierre: { findMany: vi.fn(async () => []) },
    } as unknown as LectorAlertas;
    await leerEntrada(db, new Date("2027-02-09T22:10:00.000Z"), true);
    const barras = consultas.filter((t) => t.includes('FROM "precio_intradia"'));
    expect(barras).toHaveLength(1);
    expect(barras[0]).toMatch(/LEFT JOIN LATERAL/);
    expect(barras[0]).toMatch(/DISTINCT ON \(p\."instrumentoId"\)/);
    const negocios = consultas.filter((t) => t.includes('FROM "precio_negocio"'));
    expect(negocios).toHaveLength(1);
    expect(negocios[0]).not.toMatch(/correccion_precio_intradia/);
  });
});

describe("las consultas exportadas", () => {
  const hoy = new Date("2027-02-09T00:00:00Z");

  it("consultaBarras es la de leerEntrada: elige la última barra de cada especie y solo a esa le une su última corrección", () => {
    const c = consultaBarras(["e-1", "e-2"], new Date("2027-02-09T05:00:00Z"), new Date("2027-02-09T22:20:00Z"));
    const t = c.strings.join("?");
    expect(t).toMatch(/FROM \(\s*SELECT DISTINCT ON \(p\."instrumentoId"\)[\s\S]*FROM "precio_intradia" p[\s\S]*\) p\s+LEFT JOIN LATERAL/);
    expect(c.values).toContainEqual(["e-1", "e-2"]);
  });

  it("la consulta de superada (f) no cuenta las correcciones: solo lee barras y negocios", () => {
    const t = consultaSuperadas(new Date("2027-02-03T00:00:00Z"), hoy).strings.join("?");
    expect(t).not.toMatch(/correccion_precio_intradia/);
    expect(t).toMatch(/"precio_intradia"/);
  });
});
