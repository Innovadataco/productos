// H10 · candado: la proyección de la hoja SIMULA 2.000 trayectorias en el hilo del proceso (bloquea). Todo archivo de src que la llame
// (`escenariosHoja(`, `armarProyeccionHoja(`, `armarProyeccionYRenglon(`, `armarRenglonProyeccion(`) lo hace DENTRO de `conTurno(` y con la clave
// propia `${usuarioId}:hoja` (H10-REV B3: cada llamada dentro de los argumentos de un `conTurno(` que lleva la clave como primer argumento, y el identificador
// nunca se nombra sin llamarlo), para no pisar el turno del simulador de proyecciones ni el de la decisión. Los módulos que las DEFINEN
// (src/operar/hoja/proyeccion.ts y renglones.ts) y se llaman entre sí no cuentan. Con control positivo y negativo y el árbol real.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const SRC = join(process.cwd(), "src");
const DEFINEN = new Set(["operar/hoja/proyeccion.ts", "operar/hoja/renglones.ts"]);
const IDENTIFICADOR = /\b(?:escenariosHoja|armarProyeccionHoja|armarProyeccionYRenglon|armarRenglonProyeccion)\b/g;
const sinComentarios = (t: string): string => t.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
/** Sin las sentencias `import … from "…"`: nombrar la función para importarla no es usarla. */
const sinImports = (t: string): string => t.replace(/\bimport\s+(?:type\s+)?[^;]*?\bfrom\s*["'][^"']+["'];?/g, "");

/** Dónde cierra el paréntesis que abre en `abre`: cuenta paréntesis y se salta cadenas ('…', "…") y plantillas (`…${…}…`). -1 si no cierra. */
function cierreDelParentesis(t: string, abre: number): number {
  let nivel = 0;
  for (let i = abre; i < t.length; i += 1) {
    const c = t[i]!;
    if (c === "'" || c === '"') {
      for (i += 1; i < t.length && t[i] !== c; i += t[i] === "\\" ? 2 : 1);
    } else if (c === "`") {
      for (i += 1; i < t.length && t[i] !== "`"; i += t[i] === "\\" ? 2 : 1) {
        if (t[i] === "$" && t[i + 1] === "{") {
          let llaves = 0;
          for (i += 1; i < t.length; i += 1) {
            if (t[i] === "{") llaves += 1;
            if (t[i] === "}" && (llaves -= 1) === 0) break;
          }
        }
      }
    } else if (c === "(") nivel += 1;
    else if (c === ")" && (nivel -= 1) === 0) return i;
  }
  return -1;
}

/** Los argumentos de cada `conTurno(`: desde su paréntesis hasta el que lo cierra. */
const turnosDe = (t: string): { readonly abre: number; readonly cierra: number }[] =>
  [...t.matchAll(/\bconTurno\s*\(/g)].map((m) => ({ abre: m.index! + m[0].length - 1, cierra: cierreDelParentesis(t, m.index! + m[0].length - 1) }));

/** La clave propia, `${usuarioId}:hoja`, como PRIMER argumento del turno. */
const conClavePropia = (t: string, abre: number): boolean => /^\(\s*`\$\{[^}]+\}:hoja`\s*,/.test(t.slice(abre));

export function violacionesDeTurno(fuente: string): string[] {
  const t = sinImports(sinComentarios(fuente));
  const turnos = turnosDe(t);
  const salida = new Set<string>();
  for (const m of t.matchAll(IDENTIFICADOR)) {
    const despues = t.slice(m.index! + m[0].length).trimStart()[0];
    if (despues !== "(") {
      salida.add("nombra la proyección sin llamarla");
      continue;
    }
    const dentro = turnos.filter((u) => u.abre < m.index! && m.index! < u.cierra);
    if (dentro.length === 0) {
      salida.add(turnos.length === 0 ? "calcula la proyección sin conTurno" : m.index! < turnos[0]!.abre ? "calcula la proyección ANTES de tomar el turno" : "llama a la proyección FUERA del argumento de conTurno");
    } else if (!dentro.some((u) => conClavePropia(t, u.abre))) salida.add("el turno no usa la clave propia `${usuarioId}:hoja`");
  }
  return [...salida];
}

function archivos(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((n) => {
    const ruta = join(dir, n);
    return statSync(ruta).isDirectory() ? archivos(ruta) : /\.(ts|tsx)$/.test(n) ? [ruta] : [];
  });
}

describe("controles positivos y negativos", () => {
  it("calcular sin turno se detecta", () => {
    expect(violacionesDeTurno("const r = armarProyeccionYRenglon(d, ref);")).toContain("calcula la proyección sin conTurno");
  });
  it("calcular antes de tomar el turno se detecta", () => {
    expect(violacionesDeTurno("const r = escenariosHoja(d, ref); await conTurno(`${u}:hoja`, 1, async () => r);")).toContain("calcula la proyección ANTES de tomar el turno");
  });
  it("un turno con otra clave (la de proyecciones o la de la decisión) se detecta", () => {
    expect(violacionesDeTurno("await conTurno(usuarioId, 1, async () => armarProyeccionHoja(d, ref));")).toContain("el turno no usa la clave propia `${usuarioId}:hoja`");
    expect(violacionesDeTurno("await conTurno(`${u}:decision`, 1, async () => armarProyeccionHoja(d, ref));")).toContain("el turno no usa la clave propia `${usuarioId}:hoja`");
  });
  it("un comentario que nombra conTurno no cuenta", () => {
    expect(violacionesDeTurno("// conTurno(`${u}:hoja`)\nconst r = armarRenglonProyeccion(d, ref);")).not.toEqual([]);
  });
  it("dentro de conTurno y con la clave propia pasa; un archivo que no calcula, también", () => {
    expect(violacionesDeTurno("await conTurno(`${usuarioId}:hoja`, ahora, async () => armarProyeccionYRenglon(d, ref));")).toEqual([]);
    expect(violacionesDeTurno("export const x = 1;")).toEqual([]);
  });
});

// H10-REV (seguridad B3) · el candado exige que CADA llamada esté DENTRO de los argumentos de `conTurno(` (con la clave propia en SU primer argumento), no solo que haya un
// `conTurno(` antes en el archivo; y prohíbe nombrar el identificador sin llamarlo (`const f = escenariosHoja`, `.map(armarProyeccionHoja)`, un re-export), que evadiría la búsqueda de llamadas.
describe("H10-REV B3 · la llamada va dentro del argumento de conTurno y el identificador no se nombra sin llamarlo", () => {
  const CLAVE = "`${usuarioId}:hoja`";
  it("una llamada DESPUÉS de cerrar conTurno (fuera de su argumento) se detecta, aunque haya un turno antes en el archivo", () => {
    const v = violacionesDeTurno(`await conTurno(${CLAVE}, 1, async () => 0);\nconst r = escenariosHoja(d, ref);`);
    expect(v).toContain("llama a la proyección FUERA del argumento de conTurno");
  });
  it("una llamada en otra función del archivo, con un conTurno aparte que no la contiene, se detecta", () => {
    const v = violacionesDeTurno(`async function a() { return conTurno(${CLAVE}, 1, async () => 1); }\nfunction b() { return armarProyeccionHoja(d, ref); }`);
    expect(v).toContain("llama a la proyección FUERA del argumento de conTurno");
  });
  it("la llamada dentro de un conTurno con OTRA clave se detecta aunque otro conTurno del archivo use la propia", () => {
    const v = violacionesDeTurno(`await conTurno(${CLAVE}, 1, async () => 0);\nawait conTurno(usuarioId, 2, async () => armarProyeccionHoja(d, ref));`);
    expect(v).toContain("el turno no usa la clave propia `${usuarioId}:hoja`");
  });
  it("nombrar el identificador sin llamarlo se detecta: asignarlo, pasarlo como callback o reexportarlo", () => {
    for (const fuente of [
      "const f = escenariosHoja; f(d, ref);",
      `await conTurno(${CLAVE}, 1, async () => run(armarProyeccionHoja));`,
      "const r = filas.map(armarRenglonProyeccion);",
      'export { armarProyeccionYRenglon };',
      "const { armarProyeccionHoja: g } = modulo;",
    ]) expect(violacionesDeTurno(fuente), fuente).toContain("nombra la proyección sin llamarla");
  });
  it("con paréntesis dentro de cadenas y de paréntesis anidados, el argumento del turno se mide bien", () => {
    const fuente = `await conTurno(${CLAVE}, ahora.getTime(), async () => { const x = f("a)b"); const y = '(('; return armarProyeccionYRenglon(d, (ref), y + x); });`;
    expect(violacionesDeTurno(fuente)).toEqual([]);
    expect(violacionesDeTurno(`${fuente}\nconst otra = armarProyeccionYRenglon(d, ref);`)).toContain("llama a la proyección FUERA del argumento de conTurno");
  });
  it("dentro de conTurno con la clave propia pasa (una o varias llamadas) y los imports no cuentan como nombrarla", () => {
    expect(violacionesDeTurno(`import { armarProyeccionYRenglon } from "@/operar/hoja/renglones";\nawait conTurno(${CLAVE}, 1, async () => armarProyeccionYRenglon(d, ref));`)).toEqual([]);
    expect(violacionesDeTurno(`await conTurno(${CLAVE}, 1, async () => { const a = escenariosHoja(d, ref); return armarProyeccionHoja(d, ref, a); });`)).toEqual([]);
  });
  it("un comentario que nombra la función sin llamarla no cuenta", () => {
    expect(violacionesDeTurno("// armarProyeccionHoja se llama dentro del turno\nexport const x = 1;")).toEqual([]);
  });
});

describe("el árbol real de src", () => {
  const llaman = archivos(SRC).filter((f) => !DEFINEN.has(relative(SRC, f)) && new RegExp(IDENTIFICADOR.source).test(sinImports(sinComentarios(readFileSync(f, "utf8")))));
  it("la pantalla calcula la proyección en un solo lugar (cargar.ts) y ese lugar cumple", () => {
    expect(llaman.map((f) => relative(SRC, f))).toEqual([join("app", "operar", "hoja", "cargar.ts")]);
    expect(llaman.flatMap((f) => violacionesDeTurno(readFileSync(f, "utf8")).map((v) => `${relative(SRC, f)}: ${v}`))).toEqual([]);
  });
});
