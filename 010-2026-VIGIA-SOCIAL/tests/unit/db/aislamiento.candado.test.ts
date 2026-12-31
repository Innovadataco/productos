/**
 * Candado del acceso a la base: solo src/db/ habla con Prisma, nadie fija el cliente para toda la sesión y la
 * envoltura no hace llamadas de red. Cada regla se prueba también con un archivo inventado que la viola.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { ESLint } from "eslint";
import { describe, expect, test } from "vitest";

const RAIZ = fileURLToPath(new URL("../../..", import.meta.url));
const ENVOLTURA = "src/db/con-cliente.ts";

type Fuente = { ruta: string; texto: string };

const IMPORTA_PRISMA = /(?:from\s*|import\s*\(?\s*|require\s*\(\s*)["'](?:@prisma\/client|\.prisma\/client)[^"']*["']/;
const IMPORTA_CLIENTE_GLOBAL = /(?:from\s*|import\s*\(?\s*|require\s*\(\s*)["'][^"']*db\/prisma(?:\.[cm]?[jt]sx?)?["']/;
const SET_CONFIG_DE_SESION = /set_config\s*\([^;`]*\bfalse\b/i;
const SET_APP = /\bSET\s+(?:SESSION\s+|LOCAL\s+)?app\./i;
const RED = /\bfetch\s*\(|["'](?:node:)?https?["']/;

function problemas(fuentes: Fuente[]): string[] {
  return fuentes.flatMap(({ ruta, texto }) => {
    const fuera = !ruta.startsWith("src/db/");
    return [
      ...(fuera && IMPORTA_PRISMA.test(texto) ? [`${ruta}: importa Prisma fuera de src/db`] : []),
      ...(fuera && IMPORTA_CLIENTE_GLOBAL.test(texto) ? [`${ruta}: importa el cliente global de Prisma`] : []),
      ...(SET_CONFIG_DE_SESION.test(texto) ? [`${ruta}: set_config con is_local=false`] : []),
      ...(SET_APP.test(texto) ? [`${ruta}: SET app. fija la variable fuera de la envoltura`] : []),
      ...(ruta === ENVOLTURA && RED.test(texto) ? [`${ruta}: llamada de red dentro de la envoltura`] : []),
    ];
  });
}

function fuentesDeSrc(): Fuente[] {
  return readdirSync(join(RAIZ, "src"), { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile() && /\.(?:ts|tsx|js|mjs)$/.test(e.name))
    .map((e) => join(e.parentPath, e.name))
    .map((ruta) => ({ ruta: relative(RAIZ, ruta), texto: readFileSync(ruta, "utf8") }));
}

describe("candado de acceso a la base", () => {
  test("src/ cumple, y la envoltura existe y fija el cliente solo para su transacción", () => {
    const fuentes = fuentesDeSrc();
    expect(problemas(fuentes)).toEqual([]);
    const envoltura = fuentes.find((f) => f.ruta === ENVOLTURA);
    expect(envoltura?.texto).toMatch(/set_config\('app\.cliente_id', \$\{clienteId\}::text, true\)/);
  });

  test.each([
    ["src/agente/x.ts", 'import { PrismaClient } from "@prisma/client";', /importa Prisma/],
    ["src/app/x.ts", 'const p = await import("@prisma/client");', /importa Prisma/],
    ["src/app/x.ts", 'import { baseDe } from "@/db/prisma";', /cliente global/],
    ["src/app/x.ts", 'import { baseDe } from "@/db/prisma.js";', /cliente global/],
    ["src/app/x.ts", 'const m = await import("../db/prisma.ts");', /cliente global/],
    ["src/agente/x.ts", "await tx.$queryRaw`SELECT set_config('app.cliente_id', ${id}, false)`;", /is_local=false/],
    ["src/db/x.ts", 'await db.$executeRawUnsafe("SET app.cliente_id = \'\'");', /SET app\./],
    ["src/db/x.ts", 'await db.$executeRawUnsafe("set session app.usuario_id = \'\'");', /SET app\./],
    [ENVOLTURA, 'await fetch("https://ejemplo.example");', /llamada de red/],
    [ENVOLTURA, 'import { request } from "node:https";', /llamada de red/],
  ])("ve la violación en %s: %s", (ruta, texto, motivo) => {
    expect(problemas([{ ruta, texto }])).toEqual([expect.stringMatching(motivo)]);
  });
});

describe("regla de ESLint para Prisma", () => {
  async function restringidos(ruta: string, codigo: string): Promise<number> {
    const eslint = new ESLint({ cwd: RAIZ });
    const [resultado] = await eslint.lintText(codigo, { filePath: join(RAIZ, ruta) });
    return resultado!.messages.filter((m) => m.ruleId === "no-restricted-imports").length;
  }

  test.each([
    'import { PrismaClient } from "@prisma/client";',
    'import type { Prisma } from "@prisma/client";',
    'import { baseDe } from "@/db/prisma";',
    'import { baseDe } from "../db/prisma";',
    'import { baseDe } from "@/db/prisma.js";',
    'import { baseDe } from "../db/prisma.ts";',
  ])("fuera de src/db rechaza: %s", async (codigo) => {
    expect(await restringidos("src/agente/inventado.ts", codigo)).toBe(1);
  });

  test("dentro de src/db la admite, y fuera admite la envoltura", async () => {
    expect(await restringidos("src/db/inventado.ts", 'import { PrismaClient } from "@prisma/client";')).toBe(0);
    expect(await restringidos("src/agente/inventado.ts", 'import { conCliente } from "@/db/con-cliente";')).toBe(0);
  });
});
