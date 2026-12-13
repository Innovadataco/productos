// «Mi plan» (R4) · candados de la pantalla, sobre el árbol real de src/app/mi-plan (cada uno con control positivo):
//  1. la página llama `await exigirDueno();` ANTES de leer (la familia recibe 404) y no usa exigirSesion;
//  2. los componentes de cliente solo importan React, tipos y módulos puros (textos, formato, el núcleo puro de src/plan/mi-plan
//     y los de edicion para enviar): nunca la base, el dominio que escribe ni la sesión;
//  3. solo `datos.ts` toca la base (y `page.tsx` se la pasa) y solo lee: ninguna escritura en src/app/mi-plan;
//  4. el cliente envía SOLO desde el manejador de onSubmit (`.enviar(` una vez por formulario, sin fetch propio ni efectos);
//  5. sin Server Actions, HTML crudo ni lecturas del crudo o de secretos.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const RAIZ = new URL("../../../", import.meta.url).pathname;
const CARPETA = join(RAIZ, "src", "app", "mi-plan");
const leer = (r: string) => readFileSync(r, "utf8");
const rel = (r: string) => relative(RAIZ, r);

function archivos(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((n) => {
    const ruta = join(dir, n);
    return statSync(ruta).isDirectory() ? archivos(ruta) : /\.(ts|tsx)$/.test(n) ? [ruta] : [];
  });
}

const sinComentarios = (t: string): string => t.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
const esCliente = (t: string) => /^\s*["']use client["']/m.test(t);
const importacionesDeValor = (t: string): string[] =>
  [
    ...t.matchAll(/^import\s+(?!type\b)[^"';]*?from\s+["']([^"']+)["']/gm),
    ...t.matchAll(/^import\s+["']([^"']+)["']/gm),
    ...t.matchAll(/^export\s+(?!type\b)[^"';]*?from\s+["']([^"']+)["']/gm),
  ].map((m) => m[1]!);

/** Lo único que un archivo con «use client» de «Mi plan» puede importar en valor (los módulos sin la directiva, como formulario.ts, traen lo puro de @/plan/mi-plan: se miran en candados.test.ts). */
const PERMITIDOS_CLIENTE = /^(react|\.\/(?!datos$|page$)[\w-]+|\.\.\/edicion\/(textos|enviar|tipos|campos)|@\/plan\/mi-plan\/(tipos|textos|reglas-de-fila|conflictos)|@\/plan\/validar|@\/plan\/edicion\/formato|@\/app\/edicion\/(textos|enviar|tipos|campos))$/;
export const violacionesDeCliente = (t: string): string[] => (esCliente(t) ? importacionesDeValor(t).filter((m) => !PERMITIDOS_CLIENTE.test(m) && !m.endsWith(".css")) : []);

const violacionesComunes = (t: string): string[] => [
  ...(/["']use server["']/.test(t) ? ["use server"] : []),
  ...(/dangerouslySetInnerHTML/.test(t) ? ["dangerouslySetInnerHTML"] : []),
  ...["crudo", "encargo", "claveHash", "totpSecreto"].filter((c) => new RegExp(`\\b${c}\\s*:`).test(t)),
];

const ESCRITURA = /\.(create|update|upsert|delete|createMany|updateMany|deleteMany)\s*\(|\$executeRaw|\$transaction|guardarMiPlan|crearVersionPlan/;

/** El envío del cliente: una sola llamada `.enviar(`, dentro de la función que es el onSubmit, sin fetch ni efectos que envíen. */
export function violacionesDeEnvio(t: string): string[] {
  const c = sinComentarios(t);
  if (!esCliente(c)) return [];
  const llamadas = [...c.matchAll(/\.enviar(?:<[^>]*>)?\(/g)];
  const manejador = /onSubmit=\{(\w+)\}/.exec(c)?.[1];
  const declaracion = manejador ? new RegExp(`(?:async\\s+function\\s+${manejador}\\b|const\\s+${manejador}\\s*=\\s*(?:async\\s*)?\\()`).exec(c) : null;
  const efectos = [...c.matchAll(/useEffect\(/g)].map((m) => c.slice(m.index!, m.index! + 400));
  return [
    ...(/\bfetch\s*\(/.test(c) ? ["fetch propio"] : []),
    ...(llamadas.length === 0 ? [] : llamadas.length > 1 ? ["más de un envío"] : []),
    ...(llamadas.length === 1 && (!declaracion || llamadas[0]!.index! < declaracion.index!) ? ["el envío no está en el onSubmit"] : []),
    ...(manejador === undefined && llamadas.length > 0 ? ["sin onSubmit"] : []),
    ...(efectos.some((e) => /\.enviar\(|\bfetch\(/.test(e)) ? ["envío dentro de un efecto"] : []),
  ];
}

describe("candados de «Mi plan» · controles positivos", () => {
  it("el de cliente muerde", () => {
    const f = (imports: string) => `"use client";\n${imports}\nexport function F() { return null; }\n`;
    expect(violacionesDeCliente(f('import { db } from "@/lib/db";'))).toEqual(["@/lib/db"]);
    expect(violacionesDeCliente(f('import { guardarMiPlan } from "@/plan/mi-plan/guardar";'))).toEqual(["@/plan/mi-plan/guardar"]);
    expect(violacionesDeCliente(f('import { x } from "./datos";'))).toEqual(["./datos"]);
    expect(violacionesDeCliente(f('import { useState } from "react";\nimport type { X } from "@/plan/versiones";\nimport { T } from "./textos";\nimport { Campo } from "../edicion/campos";'))).toEqual([]);
  });
  it("el de envío muerde: fetch propio, envío fuera del onSubmit, dos envíos y envío en un efecto", () => {
    const base = (cuerpo: string) => `"use client";\nexport function F() {\n${cuerpo}\n  return <form onSubmit={guardar} />;\n}\n`;
    expect(violacionesDeEnvio(base("  async function guardar(e) { e.preventDefault(); await envio.enviar(c, () => true); }"))).toEqual([]);
    expect(violacionesDeEnvio(base("  async function guardar(e) { await fetch('/x'); }"))).toEqual(["fetch propio"]);
    expect(violacionesDeEnvio(base("  useEffect(() => { envio.enviar(c, ok); }, []);\n  async function guardar(e) { }"))).toEqual(["el envío no está en el onSubmit", "envío dentro de un efecto"]);
    expect(violacionesDeEnvio(base("  async function guardar(e) { await envio.enviar(a, ok); await envio.enviar(b, ok); }"))).toEqual(["más de un envío"]);
    expect(violacionesDeEnvio('"use client";\nexport function F() { envio.enviar(c, ok); return null; }')).toEqual(["el envío no está en el onSubmit", "sin onSubmit"]);
  });
  it("el común y la escritura muerden", () => {
    expect(violacionesComunes('"use server";')).toEqual(["use server"]);
    expect(ESCRITURA.test("await db.planVersion.create({})")).toBe(true);
    expect(ESCRITURA.test("db.planVersion.findMany({})")).toBe(false);
  });
});

describe("candados de «Mi plan» · el árbol real", () => {
  const todos = archivos(CARPETA);

  it("existen la página, los datos y los formularios de cliente (con sus campos partidos en componentes)", () => {
    for (const n of ["page.tsx", "datos.ts", "EspecieFormulario.tsx", "GeneralesFormulario.tsx", "textos.ts", "tipos.ts"]) expect(existsSync(join(CARPETA, n)), n).toBe(true);
    expect(todos.filter((r) => esCliente(leer(r))).map((r) => r.split("/").pop()).sort()).toEqual(["BotonGuardar.tsx", "ComprarVender.tsx", "DialogoConfirmar.tsx", "EspecieFormulario.tsx", "Excepciones.tsx", "GeneralesFormulario.tsx", "GuardarTodo.tsx", "HastaCampo.tsx", "PlanEditable.tsx", "ResumenTodo.tsx", "SoloSiCampos.tsx"]);
  });

  it("la página exige al dueño antes de leer nada y no usa exigirSesion", () => {
    const fuente = leer(join(CARPETA, "page.tsx"));
    const guardian = fuente.indexOf("await exigirDueno();");
    expect(guardian).toBeGreaterThanOrEqual(0);
    expect(fuente.slice(0, guardian)).not.toMatch(/\bdatos\w*\(/);
    expect(fuente.slice(guardian)).toMatch(/\bdatosMiPlan\(/);
    expect(fuente).not.toMatch(/exigirSesion\(/);
  });

  it("los clientes solo importan React, tipos y módulos puros", () => {
    for (const r of todos) expect(violacionesDeCliente(leer(r)), rel(r)).toEqual([]);
  });

  it("nada en src/app/mi-plan escribe en la base; solo datos.ts la toca", () => {
    for (const r of todos) {
      const t = sinComentarios(leer(r));
      expect(ESCRITURA.test(t), rel(r)).toBe(false);
      if (!r.endsWith("datos.ts") && !r.endsWith("page.tsx")) expect(importacionesDeValor(t).filter((m) => /^@\/lib\/db$|@prisma\/client$|@\/plan\/(versiones|decisiones|acceso)/.test(m)), rel(r)).toEqual([]);
    }
  });

  it("el cliente envía solo desde el onSubmit", () => {
    for (const r of todos) expect(violacionesDeEnvio(leer(r)), rel(r)).toEqual([]);
    for (const n of ["EspecieFormulario.tsx", "GeneralesFormulario.tsx", "GuardarTodo.tsx"]) expect(leer(join(CARPETA, n)), n).toMatch(/\.enviar</);
  });

  it("«Guardar todo»: el botón que abre la confirmación no es de envío y el único submit está dentro del diálogo", () => {
    const f = sinComentarios(leer(join(CARPETA, "GuardarTodo.tsx")));
    expect(f.match(/type="submit"/g)).toHaveLength(1);
    expect(f.indexOf('type="submit"')).toBeGreaterThan(f.indexOf("<DialogoConfirmar"));
    expect(f).toMatch(/if \(bloqueada \|\| !confirmando\) return;/);
    expect(f).not.toMatch(/window\.confirm|\bconfirm\(/);
  });

  it("sin Server Actions, HTML crudo ni lecturas del crudo o de secretos", () => {
    for (const r of todos) expect(violacionesComunes(leer(r)), rel(r)).toEqual([]);
  });
});
