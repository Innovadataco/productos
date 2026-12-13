// Candado: la lógica del panel de dividendos es PURA. Los módulos de src/dividendos/ (menos `leer.ts`, que habla con la base, y `captura/`, que habla
// con Yahoo) no usan el reloj, el azar, la red, el proceso, la consola, el idioma de la máquina ni la base, y solo importan lo que está en la lista
// cerrada de abajo (módulos puros de src y @prisma/client para `Decimal`). Con control positivo: lo plantado se detecta.
import { readdirSync, readFileSync } from "node:fs";
import { join, posix } from "node:path";
import { describe, expect, it } from "vitest";
import { SRC, hallarImpurezas } from "../analisis/candados";

const ZONA = join(SRC, "dividendos");
/** Los que hablan con el mundo: no son parte de la zona pura. */
const NO_PUROS: ReadonlySet<string> = new Set(["leer.ts"]);
/** Lo que un módulo puro de la zona puede importar como valor, además de sus hermanos (relativo a src). */
const PERMITIDOS_FUERA: ReadonlySet<string> = new Set(["@prisma/client", "plan/tenencia", "analisis/dias"]);

const puros = (): ReadonlyMap<string, string> =>
  new Map(readdirSync(ZONA, { withFileTypes: true }).filter((e) => e.isFile() && e.name.endsWith(".ts") && !NO_PUROS.has(e.name)).map((e) => [e.name, readFileSync(join(ZONA, e.name), "utf8")]));

/** Los módulos que un texto importa como valor (los `import type` se borran al compilar). */
function importsDeValor(texto: string): string[] {
  return [...texto.matchAll(/^\s*(?:import|export)\s+(type\s+)?[^;]*?\sfrom\s+["']([^"']+)["']/gm)].filter((m) => !m[1]).map((m) => m[2]!);
}

/** Lo que se sale de la lista cerrada: «archivo → import». */
function importsFueraDeLista(archivos: ReadonlyMap<string, string>): string[] {
  const hermanos = new Set([...archivos.keys()].map((n) => n.replace(/\.ts$/, "")));
  return [...archivos].flatMap(([nombre, texto]) =>
    importsDeValor(texto).flatMap((imp) => {
      if (imp === "@prisma/client") return [];
      const relativo = imp.startsWith(".") ? posix.normalize(posix.join("dividendos", imp)) : imp;
      const esHermano = imp.startsWith("./") && hermanos.has(imp.slice(2));
      return esHermano || PERMITIDOS_FUERA.has(relativo) ? [] : [`${nombre} → ${imp}`];
    }),
  );
}

describe("candado de pureza · control positivo", () => {
  it.each([
    ["Date.now", "const t = Date.now();"],
    ["new Date() sin argumentos", "const hoy = new Date();"],
    ["Math.random", "const x = Math.random();"],
    ["fetch", "await fetch(url);"],
    ["consola", "console.log(x);"],
    ["PrismaClient", 'import type { PrismaClient } from "@prisma/client";'],
    ["SQL crudo", "await db.$queryRaw`SELECT 1`;"],
    ["process", "const u = process.env.DATABASE_URL;"],
    ["Intl o toLocale", "const t = x.toLocaleString();"],
    ["server-only", 'import "server-only";'],
  ])("%s plantado se detecta", (nombre, codigo) => {
    expect(hallarImpurezas(codigo)).toContain(nombre);
  });

  it("un import fuera de la lista cerrada se detecta; los hermanos, @prisma/client y los módulos puros permitidos no", () => {
    const zona = new Map([["a.ts", 'import { b } from "./b";\nimport { Prisma } from "@prisma/client";\nimport { tenenciaEn } from "../plan/tenencia";\nimport { restarMeses } from "../analisis/dias";\nimport type { X } from "../plan/lectura";\n'], ["b.ts", "export const b = 1;\n"]]);
    expect(importsFueraDeLista(zona)).toEqual([]);
    const sucia = new Map([...zona, ["c.ts", 'import { leer } from "./leer";\nimport { guardar } from "../precios/guardar";\nimport { z } from "zod";\nimport { obtener } from "./captura/ciclo";\n']]);
    expect(importsFueraDeLista(sucia)).toEqual(["c.ts → ./leer", "c.ts → ../precios/guardar", "c.ts → zod", "c.ts → ./captura/ciclo"]);
  });
});

describe("candado de pureza · la zona", () => {
  it("la zona existe y trae los módulos puros del panel (no un directorio vacío)", () => {
    expect([...puros().keys()].sort()).toEqual(
      expect.arrayContaining(["acciones-a-fecha.ts", "barras.ts", "controles.ts", "dial.ts", "fechas.ts", "pagado.ts", "proyeccion.ts", "rentabilidad.ts", "tipos.ts"]),
    );
  });

  it("ningún módulo puro usa reloj, azar, red, proceso, consola, idioma de la máquina ni base", () => {
    const impuros = [...puros()].flatMap(([ruta, texto]) => hallarImpurezas(texto).map((n) => `${ruta}: ${n}`));
    expect(impuros).toEqual([]);
  });

  it("solo importan lo que está en la lista cerrada (nada de leer.ts, de la captura ni de otros lectores)", () => {
    expect(importsFueraDeLista(puros())).toEqual([]);
  });

  it("leer.ts y captura/ quedan fuera de la zona a propósito (existen y son los únicos que tocan la base o Yahoo)", () => {
    const entradas = readdirSync(ZONA, { withFileTypes: true }).map((e) => e.name);
    expect(entradas).toContain("captura");
    expect([...NO_PUROS].every((n) => !puros().has(n))).toBe(true);
  });
});
