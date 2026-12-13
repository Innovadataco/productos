// D-038 R5 · candado del CAMINO ÚNICO de la simulación guardada. Tres cosas, con control positivo cada una:
//  1. Solo `src/operar/guardadas/guardar.ts` escribe la tabla `simulacion_guardada` (el delegado `simulacionGuardada` o su nombre en SQL).
//  2. Solo la ruta de simular alcanza `guardar.ts` y `transaccion.ts` (por simular-y-guardar.ts): «Explicar con IA» y todas las demás
//     entradas no; y nadie más importa esos tres módulos (ni desde src ni desde scripts).
//  3. El módulo que escribe (y todo lo que importa) no toca datos privados: no importa `@/cifrado/*` ni selecciona crudo, encargo,
//     totpSecreto ni nombreArchivo.
// Todo se clasifica SIN comentarios (un comentario no cuenta como importación ni como escritura).
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { alcanzables, aristas, esEntradaDeNext, sinComentarios, type Arbol } from "../../../ayudas/superficie-escritura";

const RAIZ = fileURLToPath(new URL("../../../../", import.meta.url));
const SRC = join(RAIZ, "src");
const leer = (ruta: string): string => readFileSync(ruta, "utf8");
const rel = (ruta: string): string => relative(RAIZ, ruta);
const ARBOL: Arbol = { src: SRC, existe: existsSync, leer };

const GUARDAR = join(SRC, "operar", "guardadas", "guardar.ts");
const TRANSACCION = join(SRC, "operar", "guardadas", "transaccion.ts");
const ORQUESTADOR = join(SRC, "operar", "guardadas", "simular-y-guardar.ts");
const RUTA_SIMULAR = join(SRC, "app", "api", "operar", "simular", "route.ts");
const CARPETA_GUARDADAS = join(SRC, "operar", "guardadas");

function archivos(carpeta: string, filtro: (ruta: string) => boolean): string[] {
  if (!existsSync(carpeta)) return [];
  return readdirSync(carpeta).flatMap((nombre) => {
    const ruta = join(carpeta, nombre);
    return statSync(ruta).isDirectory() ? archivos(ruta, filtro) : filtro(ruta) ? [ruta] : [];
  });
}

const FUENTES = archivos(SRC, (r) => /\.tsx?$/.test(r));
const FUENTES_SCRIPTS = archivos(join(RAIZ, "scripts"), (r) => /\.[cm]?[jt]sx?$/.test(r));

// ---- los clasificadores (puros; los controles positivos los usan con fuentes inventadas) ----
const ACCIONES = "(?:create|createMany|createManyAndReturn|update|updateMany|updateManyAndReturn|upsert|delete|deleteMany)";
/** Escribe ESTA tabla: su delegado de Prisma (directo, por corchetes, desestructurado o con alias) o su nombre en SQL. (El detector general del candado de escrituras marca cualquier SQL crudo; aquí importa solo esta tabla.) */
const escribeTabla = (fuente: string): boolean => {
  const limpia = sinComentarios(fuente);
  const directo = new RegExp(`\\.\\s*simulacionGuardada\\s*\\.\\s*${ACCIONES}\\s*\\(|\\[\\s*["'\`]simulacionGuardada["'\`]\\s*\\]\\s*\\.\\s*${ACCIONES}\\s*\\(`);
  const indirecto = /\{[^}]*\bsimulacionGuardada\b[^}]*\}\s*=\s*(?:db|tx|base|bd|prisma|cliente)\s*;|=\s*(?:db|tx|base|bd|prisma|cliente)\s*\.\s*simulacionGuardada\s*;/;
  return directo.test(limpia) || indirecto.test(limpia) || /\bsimulacion_guardada\b/.test(limpia);
};
/** Cualquier mención de la tabla (delegado o SQL), no solo una escritura: leerla desde otro lado también rompería el camino único. */
const mencionaTabla = (fuente: string): boolean => /\bsimulacionGuardada\b|\bsimulacion_guardada\b/.test(sinComentarios(fuente));
/** Los módulos de `destinos` que `fuente` importa (con o sin tipos solo: un `import type` tampoco abre un camino). */
const importaAlguno = (arbol: Arbol, ruta: string, destinos: readonly string[]): string[] => aristas(arbol, ruta).map((a) => a.destino).filter((d) => destinos.includes(d));
const importaCifrado = (fuente: string): boolean => /from\s+["']@\/cifrado\//.test(sinComentarios(fuente)) || /\bimport\s*\(\s*["']@\/cifrado\//.test(sinComentarios(fuente));
const seleccionaPrivado = (fuente: string): string[] =>
  [...sinComentarios(fuente).matchAll(/\b(crudo|encargo|totpSecreto|nombreArchivo)\s*:\s*true\b/g)].map((m) => m[1] ?? "");

describe("camino único · el árbol real", () => {
  it("el recorrido lee los módulos del camino (control positivo del recorrido)", () => {
    for (const m of [GUARDAR, TRANSACCION, ORQUESTADOR, RUTA_SIMULAR]) expect(existsSync(m), rel(m)).toBe(true);
    expect(FUENTES.length).toBeGreaterThan(300);
    expect(FUENTES_SCRIPTS.length).toBeGreaterThan(5);
  });

  it("solo guardar.ts menciona la tabla; y es quien la escribe", () => {
    const quienes = FUENTES.filter((r) => mencionaTabla(leer(r))).map(rel);
    expect(quienes).toEqual([rel(GUARDAR)]);
    expect(escribeTabla(leer(GUARDAR))).toBe(true);
    expect(FUENTES_SCRIPTS.filter((r) => mencionaTabla(leer(r))).map(rel)).toEqual([]);
  });

  it("guardar.ts es el único escritor: ningún otro archivo de src escribe la tabla", () => {
    expect(FUENTES.filter((r) => escribeTabla(leer(r))).map(rel)).toEqual([rel(GUARDAR)]);
  });

  it("solo simular-y-guardar.ts importa guardar.ts y transaccion.ts; solo la ruta de simular importa simular-y-guardar.ts", () => {
    const todas = [...FUENTES, ...FUENTES_SCRIPTS];
    const importadoresDe = (destino: string, desde: readonly string[] = todas): string[] => desde.filter((r) => importaAlguno(ARBOL, r, [destino]).length > 0).map(rel);
    expect(importadoresDe(GUARDAR)).toEqual([rel(ORQUESTADOR)]);
    expect(importadoresDe(TRANSACCION)).toEqual([rel(ORQUESTADOR)]);
    expect(importadoresDe(ORQUESTADOR)).toEqual([rel(RUTA_SIMULAR)]);
  });

  it("desde las entradas de Next, guardar.ts y transaccion.ts solo se alcanzan por la ruta de simular; «Explicar con IA» no", () => {
    const entradas = archivos(join(SRC, "app"), esEntradaDeNext);
    expect(entradas.length).toBeGreaterThan(20);
    const explicar = join(SRC, "app", "api", "operar", "explicar", "route.ts");
    expect(existsSync(explicar)).toBe(true);
    for (const entrada of entradas) {
      const alcanza = alcanzables(ARBOL, entrada);
      const alcanzaEscritor = alcanza.has(GUARDAR) || alcanza.has(TRANSACCION) || alcanza.has(ORQUESTADOR);
      expect(alcanzaEscritor, rel(entrada)).toBe(entrada === RUTA_SIMULAR);
    }
    // El código compartido con «Explicar con IA» (simularEnServidor) tampoco puede alcanzarlos.
    expect(alcanzables(ARBOL, join(SRC, "operar", "pantalla", "simular-servidor.ts")).has(GUARDAR)).toBe(false);
    expect(alcanzables(ARBOL, join(SRC, "operar", "pantalla", "simular-servidor.ts")).has(TRANSACCION)).toBe(false);
  });

  it("el módulo que escribe no importa @/cifrado/* ni selecciona crudo, encargo, totpSecreto ni nombreArchivo (tampoco nada de su carpeta ni de lo que importa)", () => {
    const delCamino = new Set([...archivos(CARPETA_GUARDADAS, (r) => /\.tsx?$/.test(r)), ...alcanzables(ARBOL, GUARDAR)].filter((r) => r.startsWith(SRC) && existsSync(r)));
    expect(delCamino.has(GUARDAR)).toBe(true);
    for (const m of delCamino) {
      expect(importaCifrado(leer(m)), `${rel(m)} importa @/cifrado`).toBe(false);
      expect(seleccionaPrivado(leer(m)), `${rel(m)} selecciona un campo privado`).toEqual([]);
    }
    for (const m of alcanzables(ARBOL, GUARDAR)) expect(m.startsWith(join(SRC, "cifrado")), `${rel(m)} es del cifrado`).toBe(false);
  });
});

describe("camino único · controles positivos (fuentes inventadas)", () => {
  it("detecta la escritura de la tabla por el delegado, por corchetes, desestructurado, con alias y por SQL; y su mención en lectura", () => {
    expect(escribeTabla("await tx.simulacionGuardada.create({ data })")).toBe(true);
    expect(escribeTabla('await tx["simulacionGuardada"].createMany({ data })')).toBe(true);
    expect(escribeTabla("const { simulacionGuardada } = tx;\nawait simulacionGuardada.create({});")).toBe(true);
    expect(escribeTabla("const t = tx.simulacionGuardada;\nawait t.update({});")).toBe(true);
    expect(escribeTabla("await tx.$executeRaw`INSERT INTO simulacion_guardada (id) VALUES ('x')`")).toBe(true);
    expect(escribeTabla("// await tx.simulacionGuardada.create({ data })")).toBe(false);
    expect(escribeTabla("await tx.$executeRaw`UPDATE usuario SET activo = false`")).toBe(false);
    expect(escribeTabla("await tx.usuario.update({ where, data })")).toBe(false);
    expect(escribeTabla("await db.simulacionGuardada.findMany({})")).toBe(false);
    expect(mencionaTabla("await db.simulacionGuardada.findMany({})")).toBe(true);
    expect(mencionaTabla("await db.$queryRaw`SELECT * FROM simulacion_guardada`")).toBe(true);
    expect(mencionaTabla("// simulacionGuardada: solo en un comentario\nexport type SimulacionGuardadaInfo = {};")).toBe(false);
  });

  it("detecta quién importa un módulo (con tipos, relativo o por alias) y el recorrido llega transitivamente", () => {
    const virtuales: Record<string, string> = {
      "/v/src/app/api/x/route.ts": 'import { simularYGuardar } from "@/operar/guardadas/simular-y-guardar";\n',
      "/v/src/app/api/otra/route.ts": 'import { util } from "@/util";\n',
      "/v/src/util.ts": 'import { insertarSimulacion } from "./operar/guardadas/guardar";\n',
      "/v/src/operar/guardadas/simular-y-guardar.ts": 'import { insertarSimulacion } from "./guardar";\n',
      "/v/src/operar/guardadas/guardar.ts": "export const insertarSimulacion = 1;\n",
      "/v/src/app/api/tipos/route.ts": 'import type { X } from "@/operar/guardadas/guardar";\n',
    };
    const arbol: Arbol = { src: "/v/src", existe: (r) => r in virtuales, leer: (r) => virtuales[r] ?? "" };
    const guardar = "/v/src/operar/guardadas/guardar.ts";
    expect(importaAlguno(arbol, "/v/src/operar/guardadas/simular-y-guardar.ts", [guardar])).toEqual([guardar]);
    expect(importaAlguno(arbol, "/v/src/util.ts", [guardar])).toEqual([guardar]);
    expect(importaAlguno(arbol, "/v/src/app/api/tipos/route.ts", [guardar])).toEqual([guardar]);
    expect(importaAlguno(arbol, "/v/src/app/api/otra/route.ts", [guardar])).toEqual([]);
    expect(alcanzables(arbol, "/v/src/app/api/x/route.ts").has(guardar)).toBe(true);
    expect(alcanzables(arbol, "/v/src/app/api/otra/route.ts").has(guardar)).toBe(true); // por util: una entrada ajena que lo alcanza da rojo en el árbol real
    expect(alcanzables(arbol, "/v/src/app/api/tipos/route.ts").has(guardar)).toBe(false); // un import solo de tipos no abre el camino
  });

  it("detecta @/cifrado y la selección de campos privados (y no se deja engañar por un comentario ni por un nombre parecido)", () => {
    expect(importaCifrado('import { abrirSobre } from "@/cifrado/sobre";')).toBe(true);
    expect(importaCifrado('const m = await import("@/cifrado/sobre");')).toBe(true);
    expect(importaCifrado('// import { x } from "@/cifrado/sobre";')).toBe(false);
    expect(importaCifrado('import { x } from "@/ia/cifradoNo";')).toBe(false);
    expect(seleccionaPrivado("select: { id: true, crudo: true }")).toEqual(["crudo"]);
    expect(seleccionaPrivado("select: { encargo: true, totpSecreto: true, nombreArchivo: true }")).toEqual(["encargo", "totpSecreto", "nombreArchivo"]);
    expect(seleccionaPrivado("const crudo: Readonly<Record<string, string>> = pedido.crudo; // crudo: true")).toEqual([]);
  });
});
