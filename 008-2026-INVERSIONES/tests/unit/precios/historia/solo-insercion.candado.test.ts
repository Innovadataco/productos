// Candado de E2b-Y: la historia SOLO inserta. Nada de lo que escribe la carga de la historia retira, actualiza ni borra un
// cierre: ni `guardarHistoria` (la sección «historia» al final de src/precios/guardar.ts), ni lo que hay en
// src/precios/historia/, ni los scripts de la historia. Un retiro o una revisión pasaría por encima de un cierre que otra
// fuente ya dejó (D7: DIFIERE nunca pisa). Complementa a camino-unico.test.ts (que sigue valiendo sin cambios).
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const RAIZ = path.join(__dirname, "..", "..", "..", "..");
const leer = (...partes: string[]) => readFileSync(path.join(RAIZ, ...partes), "utf8");
const MARCA = "// ===== historia: solo inserción";

/** El código sin comentarios de línea ni de bloque (un comentario puede nombrar lo que prohíbe). */
const sinComentarios = (t: string) => t.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");

const NO_ES_INSERCION = /\bprecioCierre\s*\.\s*(update|updateMany|upsert|delete|deleteMany)\b|\b(UPDATE|DELETE\s+FROM)\s+"?precio_cierre\b|\bretirarVigentes\b|\breverificarCierres\b|\bdepurar\w*\b|\breemplazadoEn\s*:\s*new\b/i;

function seccionHistoria(): string {
  const t = leer("src", "precios", "guardar.ts");
  const i = t.indexOf(MARCA);
  return i === -1 ? "" : t.slice(i);
}

function archivosHistoria(): string[] {
  const dir = path.join(RAIZ, "src", "precios", "historia");
  const modulos = existsSync(dir) ? readdirSync(dir).filter((n) => n.endsWith(".ts")).map((n) => path.join("src", "precios", "historia", n)) : [];
  const scripts = ["exportar-historia.ts", "importar-historia.ts", "importar-catalogo.ts"].map((n) => path.join("scripts", n));
  return [...modulos, ...scripts];
}

describe("la historia solo inserta", () => {
  it("guardar.ts tiene su sección «historia» marcada, con guardarHistoria, la única inserción (create) y motivoOmision", () => {
    const s = sinComentarios(seccionHistoria());
    expect(s).toContain("export async function guardarHistoria");
    expect(s).toMatch(/\bprecioCierre\s*\.\s*create\b/);
    expect(s).toContain("motivoOmision");
    expect(s).toContain("findMany");
  });

  it("la sección «historia» no retira, no actualiza, no borra y no re-verifica", () => {
    const s = sinComentarios(seccionHistoria());
    expect(s.length).toBeGreaterThan(0);
    expect(s).not.toMatch(NO_ES_INSERCION);
    expect(s).not.toMatch(/\bretiraElVigente\b/);
  });

  it("los 5 módulos de src/precios/historia/ y los 3 scripts existen y no escriben en precio_cierre (ni siquiera insertan: eso es de guardarHistoria)", () => {
    const archivos = archivosHistoria();
    expect(archivos).toHaveLength(5 + 3);
    for (const a of archivos) {
      const t = sinComentarios(leer(a));
      expect(t, a).not.toMatch(NO_ES_INSERCION);
      expect(t, a).not.toMatch(/\bprecioCierre\s*\.\s*create\b/);
    }
  });

  it("importar-historia.ts entrega las barras a guardarHistoria y no a guardarCierresDeEspecies (que sí revisa y retira)", () => {
    const t = sinComentarios(leer("src", "precios", "historia", "importar-historia.ts"));
    expect(t).toMatch(/\bguardarHistoria\s*\(/);
    expect(t).not.toMatch(/\bguardarCierresDeEspecies\b|\bimportarPrecios\b/);
  });

  it("el catálogo solo crea: ni update, ni updateMany, ni upsert, ni delete sobre instrumento", () => {
    const t = sinComentarios(leer("src", "precios", "historia", "catalogo.ts"));
    expect(t).toMatch(/\binstrumento\s*\.\s*create\b/);
    expect(t).not.toMatch(/\binstrumento\s*\.\s*(update|updateMany|upsert|delete|deleteMany)\b/);
  });

  it("los scripts de importación no llaman a Yahoo ni a fetch, y el de exportación nunca abre la base", () => {
    expect(sinComentarios(leer("scripts", "exportar-historia.ts"))).not.toMatch(/PrismaClient/);
    for (const n of ["importar-historia.ts", "importar-catalogo.ts"]) {
      expect(sinComentarios(leer("scripts", n)), n).not.toMatch(/\bfetch\b|yahoo/i);
    }
  });
});
