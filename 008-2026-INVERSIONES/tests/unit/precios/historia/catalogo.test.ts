// El catálogo de acciones de la BVC en `instrumento` (E2b-Y, plan §1 y §2b): crea solo los nemotécnicos que no existen
// (los busca por `nemotecnico` o por `simboloTrii`, como la importación de Trii) y NUNCA actualiza. Ensayo por omisión.
// Base falsa propia; especies FICT inventadas.
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { PrismaClient } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";
import { correr, entornoMinimo } from "../../../ayudas/cli";
import { MAX_BYTES_CATALOGO, MAX_NEMOS_CATALOGO, importarCatalogo, leerCatalogo, reporteCatalogo } from "@/precios/historia/catalogo";

const bytes = (t: string) => new TextEncoder().encode(t);

describe("leerCatalogo", () => {
  it("un nemotécnico por línea; las líneas vacías y las de «#» se saltan; tolera CR y la última sin LF", () => {
    expect(leerCatalogo(bytes("# catálogo ficticio\nFICTA\r\n\nFICTB\nFICTC"))).toEqual({ ok: true, nemos: ["FICTA", "FICTB", "FICTC"] });
  });

  it("caben las 118 entradas del índice de la SFC (más que las 40 de una corrida de descarga)", () => {
    const nemos = Array.from({ length: 118 }, (_, i) => `FICT${String(i).padStart(3, "0")}`);
    expect(MAX_NEMOS_CATALOGO).toBeGreaterThanOrEqual(118);
    expect(leerCatalogo(bytes(`${nemos.join("\n")}\n`))).toEqual({ ok: true, nemos });
  });

  it("rechaza con la línea y el código, nunca el nemotécnico: formato, repetido, no ASCII, vacío y demasiados", () => {
    const r = leerCatalogo(bytes("FICTA\nficta\nFICTA\nFICTÑ\n"));
    expect(r).toEqual({
      ok: false, totalErrores: 3,
      errores: [{ linea: 2, codigo: "NEMOTECNICO_FORMATO" }, { linea: 3, codigo: "NEMO_REPETIDO" }, { linea: 4, codigo: "NO_ASCII" }],
    });
    expect(JSON.stringify(r)).not.toContain("FICT");
    expect(leerCatalogo(bytes("# solo comentarios\n"))).toEqual({ ok: false, totalErrores: 1, errores: [{ linea: 1, codigo: "SIN_NEMOS" }] });
    const muchos = Array.from({ length: MAX_NEMOS_CATALOGO + 1 }, (_, i) => `FICT${String(i).padStart(4, "0")}`).join("\n");
    const demasiados = leerCatalogo(bytes(muchos));
    expect(demasiados.ok).toBe(false);
    expect(!demasiados.ok && demasiados.errores[0]?.codigo).toBe("DEMASIADOS_NEMOS");
  });

  it("el tope de bytes existe y es chico (una lista, no un archivo)", () => {
    expect(MAX_BYTES_CATALOGO).toBeLessThanOrEqual(65_536);
  });
});

interface FilaInstrumento { id: string; tipo: string; nemotecnico: string | null; simboloTrii: string | null; nombre: string; activo: boolean }

/** `instrumento` falso: findMany con el OR de nemotecnico/simboloTrii, create y los espías de lo que nunca debe llamarse. */
function baseCatalogo(existentes: readonly Partial<FilaInstrumento>[] = []) {
  const filas: FilaInstrumento[] = existentes.map((e, i) => ({ id: `i${i}`, tipo: "ACCION", nemotecnico: null, simboloTrii: null, nombre: "Ficticia", activo: true, ...e }));
  type Donde = { OR?: { nemotecnico?: { in: string[] }; simboloTrii?: { in: string[] } }[] };
  const instrumento = {
    findMany: vi.fn(async ({ where }: { where: Donde }) => {
      const nemos = new Set((where.OR ?? []).flatMap((c) => c.nemotecnico?.in ?? []));
      const simbolos = new Set((where.OR ?? []).flatMap((c) => c.simboloTrii?.in ?? []));
      return filas.filter((f) => (f.nemotecnico !== null && nemos.has(f.nemotecnico)) || (f.simboloTrii !== null && simbolos.has(f.simboloTrii))).map((f) => ({ id: f.id, nemotecnico: f.nemotecnico, simboloTrii: f.simboloTrii }));
    }),
    create: vi.fn(async ({ data }: { data: Partial<FilaInstrumento> }) => {
      const fila = { id: `n${filas.length}`, tipo: "ACCION", nemotecnico: null, simboloTrii: null, nombre: "", activo: true, ...data } as FilaInstrumento;
      filas.push(fila);
      return fila;
    }),
    update: vi.fn(), updateMany: vi.fn(), upsert: vi.fn(), delete: vi.fn(), deleteMany: vi.fn(),
  };
  const db = { instrumento, $transaction: async (fn: (tx: unknown) => Promise<unknown>) => fn({ instrumento }) } as unknown as PrismaClient;
  const nuncaEscribe = () => [instrumento.update, instrumento.updateMany, instrumento.upsert, instrumento.delete, instrumento.deleteMany].map((e) => e.mock.calls.length);
  return { db, filas, instrumento, nuncaEscribe };
}

describe("importarCatalogo", () => {
  it("con --aplicar crea solo los que no existen: ACCION, nemotécnico y nombre = el nemotécnico; los demás campos por omisión", async () => {
    const b = baseCatalogo([{ nemotecnico: "FICTA", nombre: "Nombre del dueño" }]);
    const r = await importarCatalogo(b.db, ["FICTA", "FICTB", "FICTC"], { aplicar: true });
    expect(r).toEqual({ enLista: 3, existentes: 1, creados: 2, aplicado: true });
    expect(b.instrumento.create.mock.calls.map((c) => (c[0] as { data: unknown }).data)).toEqual([
      { tipo: "ACCION", nemotecnico: "FICTB", nombre: "FICTB" }, { tipo: "ACCION", nemotecnico: "FICTC", nombre: "FICTC" },
    ]);
  });

  it("los busca también por simboloTrii: la especie de Trii con ese símbolo ya existe y no se duplica", async () => {
    const b = baseCatalogo([{ nemotecnico: "FICTX", simboloTrii: "FICTB" }]);
    const r = await importarCatalogo(b.db, ["FICTB", "FICTC"], { aplicar: true });
    expect(r).toMatchObject({ existentes: 1, creados: 1 });
    expect(b.filas.map((f) => f.nemotecnico)).toEqual(["FICTX", "FICTC"]);
  });

  it("nunca actualiza ni borra: el instrumento existente queda como estaba (nombre, estado y símbolo)", async () => {
    const antes = { nemotecnico: "FICTA", nombre: "Nombre del dueño", activo: false, simboloTrii: "FICTA" };
    const b = baseCatalogo([antes]);
    await importarCatalogo(b.db, ["FICTA", "FICTB"], { aplicar: true });
    expect(b.nuncaEscribe()).toEqual([0, 0, 0, 0, 0]);
    expect(b.filas[0]).toMatchObject(antes);
  });

  it("el ensayo (sin --aplicar) cuenta lo que crearía y no escribe nada", async () => {
    const b = baseCatalogo([{ nemotecnico: "FICTA" }]);
    const r = await importarCatalogo(b.db, ["FICTA", "FICTB", "FICTC"], { aplicar: false });
    expect(r).toEqual({ enLista: 3, existentes: 1, creados: 2, aplicado: false });
    expect(b.instrumento.create).not.toHaveBeenCalled();
    expect(b.filas).toHaveLength(1);
  });

  it("idempotente: aplicar y volver a correr (el segundo ensayo) da 0 por crear", async () => {
    const b = baseCatalogo();
    await importarCatalogo(b.db, ["FICTA", "FICTB"], { aplicar: true });
    expect(await importarCatalogo(b.db, ["FICTA", "FICTB"], { aplicar: false })).toEqual({ enLista: 2, existentes: 2, creados: 0, aplicado: false });
    expect(await importarCatalogo(b.db, ["FICTA", "FICTB"], { aplicar: true })).toMatchObject({ creados: 0 });
    expect(b.instrumento.create).toHaveBeenCalledTimes(2);
  });

  it("una lista vacía no escribe ni lee la base", async () => {
    const b = baseCatalogo();
    expect(await importarCatalogo(b.db, [], { aplicar: true })).toEqual({ enLista: 0, existentes: 0, creados: 0, aplicado: true });
    expect(b.instrumento.create).not.toHaveBeenCalled();
  });
});

describe("reporteCatalogo", () => {
  it("solo conteos y el modo; salida 0; ninguna línea con un nemotécnico", () => {
    const ensayo = reporteCatalogo({ enLista: 118, existentes: 10, creados: 108, aplicado: false });
    expect(ensayo.codigoSalida).toBe(0);
    const texto = ensayo.lineas.join("\n");
    expect(texto).toMatch(/ENSAYO/);
    expect(texto).toContain("118");
    expect(texto).toContain("108");
    expect(texto).not.toMatch(/FICT/);
    expect(reporteCatalogo({ enLista: 1, existentes: 0, creados: 1, aplicado: true }).lineas.join("\n")).toMatch(/APLICAR/);
  });

  it("en ensayo con algo por crear, dice el paso siguiente (--aplicar) y después un segundo ensayo", () => {
    expect(reporteCatalogo({ enLista: 2, existentes: 0, creados: 2, aplicado: false }).lineas.join("\n")).toContain("--aplicar");
  });
});

describe("scripts/importar-catalogo.ts como proceso (la lista se valida antes de abrir la base)", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "inv-catalogo-ficticio-"));
  const env = entornoMinimo({ DATABASE_URL: "postgresql://nadie:nadie@127.0.0.1:9/inexistente" });

  it("sin argumentos: 2 y el uso", () => {
    const s = correr("importar-catalogo.ts", [], env);
    expect(s.codigo).toBe(2);
    expect(s.texto).toContain("Uso");
  });

  it("un archivo que no existe: 2", () => {
    const s = correr("importar-catalogo.ts", ["--archivo", path.join(dir, "no-existe.ficticio.txt")], env);
    expect(s.codigo).toBe(2);
    expect(s.texto).not.toMatch(/ECONNREFUSED|Prisma/);
  });

  it("una lista inválida: 1, con la línea y el código, sin repetir el nemotécnico, y sin abrir la base", () => {
    const f = path.join(dir, "mala.ficticio.txt");
    writeFileSync(f, "fict-malo\n", { mode: 0o600 });
    const s = correr("importar-catalogo.ts", ["--archivo", f], env);
    expect(s.codigo).toBe(1);
    expect(s.texto).toContain("CATALOGO_INVALIDO");
    expect(s.texto).toContain("NEMOTECNICO_FORMATO");
    expect(s.texto).not.toMatch(/fict-malo|ECONNREFUSED|Prisma/);
  });
});
