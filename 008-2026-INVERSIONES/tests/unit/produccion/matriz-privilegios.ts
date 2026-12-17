// Apoyo de verificar-privilegios.test.ts: lee la matriz esperada de scripts/verificar-privilegios.sql y la reconstruye desde los GRANT de
// docker/migrador/privilegios.sql y de los que dan crear-roles-prod.sql/.sh al esquema public. No es una prueba (no termina en .test.ts).
// Cada fila es «rol|objeto|columna|PRIVILEGIO». Objetos simbólicos: '*tablas' (toda relación de public menos _prisma_migrations),
// '*secuencias' (toda secuencia de public), '*esquema' (el esquema public mismo) y '*base' (la base actual: su CONNECT).

export const TABLAS = "*tablas";
export const SECUENCIAS = "*secuencias";
export const ESQUEMA = "*esquema";
export const BASE = "*base";

/** Quita los comentarios de línea (`--` de SQL y `#` de shell, solo cuando ocupan la línea entera o la cola de una línea SQL sin comillas). */
export const sinComentarios = (texto: string): string => texto.replace(/^\s*#.*$/gm, "").replace(/--.*$/gm, "");

/** El contenido de `<nombre> text[] := ARRAY[ ... ];` del SQL, sin comentarios. */
export function bloqueDeLista(sql: string, nombre: string): string {
  const m = new RegExp(`\\b${nombre}\\s+text\\[\\]\\s*:=\\s*ARRAY\\[([\\s\\S]*?)\\];`).exec(sinComentarios(sql));
  if (!m) throw new Error(`falta la lista ${nombre} en verificar-privilegios.sql`);
  return m[1]!;
}

/** Elementos de una lista plana de textos: ARRAY['a', 'b']. */
export const listaPlana = (sql: string, nombre: string): string[] => [...bloqueDeLista(sql, nombre).matchAll(/'((?:[^']|'')*)'/g)].map((m) => m[1]!);

/** Las filas de la matriz esperada, tal como están escritas: [rol, objeto, columna, privilegio]. */
export function filasDeLaMatriz(sql: string): string[][] {
  return [...bloqueDeLista(sql, "esperada").matchAll(/\[([^\]]*)\]/g)].map((m) => [...m[1]!.matchAll(/'((?:[^']|'')*)'/g)].map((n) => n[1]!));
}

export const claveDeFila = (fila: readonly string[]): string => fila.join("|");

export interface Grants {
  /** Una fila `rol|objeto|columna|PRIVILEGIO` por cada privilegio y cada columna. */
  readonly filas: string[];
  /** Cada GRANT que la forma no entiende (la prueba lo exige vacío, salvo lo que ella misma declare fuera de alcance). */
  readonly sinInterpretar: string[];
}

const PRIVILEGIOS = "SELECT|INSERT|UPDATE|DELETE|USAGE|CREATE|TRUNCATE|REFERENCES|TRIGGER";
const GRANT = new RegExp(
  `\\bGRANT\\s+((?:${PRIVILEGIOS})(?:\\s*,\\s*(?:${PRIVILEGIOS}))*)\\s*(?:\\(([^)]*)\\))?\\s+ON\\s+(ALL\\s+TABLES\\s+IN\\s+SCHEMA\\s+public|ALL\\s+SEQUENCES\\s+IN\\s+SCHEMA\\s+public|TABLE\\s+public\\.([A-Za-z0-9_]+)|SCHEMA\\s+public)\\s+TO\\s+([A-Za-z0-9_]+)\\s*;`,
  "g",
);

/** `GRANT CONNECT ON DATABASE %I TO rol` dentro de un EXECUTE format(...) de crear-roles-prod.sql/.sh: la base actual (current_database()). */
const GRANT_BASE = /\bGRANT\s+CONNECT\s+ON\s+DATABASE\s+%I\s+TO\s+([A-Za-z0-9_]+)'/g;

/** Los GRANT del texto (sin comentarios), expandidos a filas. `soloEsquema` deja pasar los demás como no interpretados. */
export function grantsDe(texto: string): Grants {
  const limpio = sinComentarios(texto);
  const filas: string[] = [];
  const entendidos = new Set<number>();
  for (const m of limpio.matchAll(GRANT)) {
    entendidos.add(m.index ?? 0);
    const privilegios = m[1]!.split(",").map((p) => p.trim());
    const columnas = m[2] === undefined ? [""] : m[2].split(",").map((c) => c.trim().replace(/^"|"$/g, ""));
    const objeto = /^ALL\s+TABLES/.test(m[3]!) ? TABLAS : /^ALL\s+SEQUENCES/.test(m[3]!) ? SECUENCIAS : /^SCHEMA/.test(m[3]!) ? ESQUEMA : m[4]!;
    for (const p of privilegios) for (const c of columnas) filas.push([m[5]!, objeto, c, p].join("|"));
  }
  for (const m of limpio.matchAll(GRANT_BASE)) {
    entendidos.add(m.index ?? 0);
    filas.push([m[1]!, BASE, "", "CONNECT"].join("|"));
  }
  const sinInterpretar = [...limpio.matchAll(/\bGRANT\b[^;]*;?/g)].filter((m) => !entendidos.has(m.index ?? 0)).map((m) => m[0].replace(/\s+/g, " ").slice(0, 100));
  return { filas, sinInterpretar };
}

/** Diferencias entre dos listas de filas: lo que solo está en `a` y lo que solo está en `b`. */
export function diferencias(a: readonly string[], b: readonly string[]): { soloEnA: string[]; soloEnB: string[] } {
  const enA = new Set(a);
  const enB = new Set(b);
  return { soloEnA: [...enA].filter((f) => !enB.has(f)).sort(), soloEnB: [...enB].filter((f) => !enA.has(f)).sort() };
}
