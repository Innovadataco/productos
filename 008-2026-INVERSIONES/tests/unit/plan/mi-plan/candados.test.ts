// «Mi plan» · candados de «nada se guarda sin el clic del dueño». Textuales, sobre el árbol real, cada uno con su control
// positivo (fuentes inventadas). El conteo de plan_version en la base lo hacen la integración (tests/integracion/mi-plan.test.ts
// y mi-plan-pantalla.test.ts) y el e2e (tests/e2e/zz-mi-plan.spec.ts).
//  1. El núcleo y la propuesta son puros: sin base, Prisma en valor, sesión, red, reloj ni entorno; no importan `guardar` ni `versiones`.
//  2. Un solo escritor: solo la ruta POST /api/plan/mi-plan importa `guardarMiPlan`; ninguna página ni lectura.
//  3. Ninguna migración inserta en plan_version ni en regla_plan (el plan real no se siembra por SQL).
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const RAIZ = new URL("../../../../", import.meta.url).pathname;
const SRC = join(RAIZ, "src");
const leer = (r: string) => readFileSync(r, "utf8");
const rel = (r: string) => relative(RAIZ, r);

function archivos(dir: string, filtro: (n: string) => boolean = (n) => /\.(ts|tsx)$/.test(n)): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((n) => {
    const ruta = join(dir, n);
    return statSync(ruta).isDirectory() ? archivos(ruta, filtro) : filtro(n) ? [ruta] : [];
  });
}

const sinComentarios = (t: string): string => t.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
const importaciones = (t: string): string[] => [...sinComentarios(t).matchAll(/^\s*(?:import|export)\s+(?!type\b)[^"';]*?from\s+["']([^"']+)["']|^\s*import\s+["']([^"']+)["']/gm)].map((m) => m[1] ?? m[2]!);

/** Lo que un módulo puro no puede traer. */
export function violacionesDePureza(t: string): string[] {
  const c = sinComentarios(t);
  return [
    ...importaciones(t).filter((m) => /^@\/(lib|auth)|^@prisma\/client$|server-only|next\/|\/versiones$|\/guardar$|\/acceso$|\/bloqueos$|\/lectura$/.test(m) || /^\.\.\/(versiones|acceso|bloqueos|lectura)$/.test(m) || /(^|\/)guardar$/.test(m)),
    ...(/\bfetch\s*\(|process\.env|Date\.now\s*\(|new Date\(\s*\)|Math\.random|\bcrypto\./.test(c) ? ["red, entorno, reloj o azar"] : []),
    ...(/\.(create|update|upsert|delete|createMany|updateMany|deleteMany)\s*\(|\$executeRaw|\$transaction|INSERT\s+INTO/i.test(c) ? ["escritura"] : []),
  ];
}

const PUROS = ["tipos.ts", "textos.ts", "reglas-de-fila.ts", "fila-de-reglas.ts", "generales.ts", "propuesta.ts", "leer-pedido.ts", "conflictos.ts", "se-quita.ts", "empieza-a-frenar.ts"];

describe("candados de «Mi plan» · controles positivos", () => {
  it("la pureza muerde: base, Prisma en valor, versiones, red, reloj y escritura", () => {
    expect(violacionesDePureza('import { db } from "@/lib/db";')).toEqual(["@/lib/db"]);
    expect(violacionesDePureza('import { PrismaClient } from "@prisma/client";')).toEqual(["@prisma/client"]);
    expect(violacionesDePureza('import { crearVersionPlan } from "../versiones";')).toEqual(["../versiones"]);
    expect(violacionesDePureza('import { guardarMiPlan } from "./guardar";')).toEqual(["./guardar"]);
    expect(violacionesDePureza("const ahora = Date.now();")).toEqual(["red, entorno, reloj o azar"]);
    expect(violacionesDePureza('await fetch("/x");')).toEqual(["red, entorno, reloj o azar"]);
    expect(violacionesDePureza("await db.planVersion.create({});")).toEqual(["escritura"]);
    expect(violacionesDePureza('import type { Prisma } from "@prisma/client";\nimport { x } from "../validar";\n// db.planVersion.create(')).toEqual([]);
  });
});

describe("candados de «Mi plan» · el árbol real", () => {
  it("el núcleo y la propuesta son puros", () => {
    for (const n of PUROS) {
      const ruta = join(SRC, "plan", "mi-plan", n);
      expect(existsSync(ruta), n).toBe(true);
      expect(violacionesDePureza(leer(ruta)), n).toEqual([]);
    }
  });

  it("todo lo de src/plan/mi-plan es puro salvo leer-reglas.ts (solo lee) y guardar.ts (el único que escribe, por crearVersionPlan)", () => {
    const todos = archivos(join(SRC, "plan", "mi-plan")).map((r) => r.split("/").pop()!);
    expect(todos.filter((n) => !PUROS.includes(n)).sort()).toEqual(["guardar.ts", "leer-reglas.ts"]);
    expect(violacionesDePureza(leer(join(SRC, "plan", "mi-plan", "leer-reglas.ts")))).toEqual(["server-only"]);
    expect(/\.(create|update|upsert|delete)\w*\s*\(|\$executeRaw|\$transaction/.test(sinComentarios(leer(join(SRC, "plan", "mi-plan", "leer-reglas.ts"))))).toBe(false);
  });

  it("solo la ruta POST /api/plan/mi-plan importa guardarMiPlan", () => {
    const quienes = archivos(SRC).filter((r) => /\bguardarMiPlan\b/.test(sinComentarios(leer(r)))).map(rel);
    expect(quienes.sort()).toEqual(["src/app/api/plan/mi-plan/route.ts", "src/plan/mi-plan/guardar.ts"]);
  });

  it("ninguna migración inserta en plan_version ni en regla_plan", () => {
    const sql = archivos(join(RAIZ, "prisma", "migrations"), (n) => n.endsWith(".sql"));
    expect(sql.length).toBeGreaterThan(0);
    const insertan = sql.filter((r) => /INSERT\s+INTO\s+"?(plan_version|regla_plan)"?/i.test(leer(r))).map(rel);
    expect(insertan).toEqual([]);
    expect(/INSERT\s+INTO\s+"?(plan_version|regla_plan)"?/i.test('INSERT INTO "plan_version" (x) VALUES (1);')).toBe(true);
  });
});
