/**
 * Candado del resto de `src/`: solo `src/x/` habla con la API de X y ningún código nombra un permiso de
 * escritura. Los enlaces a x.com sí valen. Cada regla se prueba con un texto inventado que la viola.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";

const RAIZ = fileURLToPath(new URL("../../..", import.meta.url));

type Fuente = { readonly ruta: string; readonly texto: string };

// Texto plano, comentarios incluidos. La lista de permisos es explícita: un `*.write` genérico vería
// `process.stdout.write`.
const PROHIBIDO: readonly RegExp[] = [
  /api\.(x|twitter)\.com(?![a-z0-9])/i,
  /\b(tweet|tweet\.moderate|follows|mute|like|list|block|bookmark|dm|media)\.write\b/,
];

function prohibidoFueraDeX(fuentes: readonly Fuente[]): string[] {
  return fuentes.flatMap(({ ruta, texto }) =>
    PROHIBIDO.flatMap((regla) => {
      const hallado = regla.exec(texto)?.[0];
      return hallado ? [`${ruta}: ${hallado}`] : [];
    }),
  );
}

function fuentesFueraDeX(): Fuente[] {
  return readdirSync(join(RAIZ, "src"), { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => join(e.parentPath, e.name))
    .map((ruta) => ({ ruta: relative(RAIZ, ruta), texto: readFileSync(ruta, "utf8") }))
    .filter((f) => !f.ruta.startsWith("src/x/"));
}

describe("candado fuera de src/x/", () => {
  test("el resto de src/ cumple", () => {
    const fuentes = fuentesFueraDeX();
    expect(fuentes.map((f) => f.ruta)).toContain("src/registro/log.ts");
    expect(prohibidoFueraDeX(fuentes)).toEqual([]);
  });

  test.each([
    'fetch("https://api.x.com/2/tweets")',
    'const h = "API.X.COM";',
    'const u = "https://api.twitter.com/2/users/me";',
    "// tweet.write",
    'const s = "tweet.moderate.write";',
    'const s = ["follows.write"];',
    'const s = "mute.write";',
    'const s = "like.write";',
    'const s = "list.write";',
    'const s = "block.write";',
    'const s = "bookmark.write";',
    'const s = "dm.write";',
    'const s = "offline.access media.write";',
  ])("ve la violación: %s", (texto) => {
    expect(prohibidoFueraDeX([{ ruta: "src/otro.ts", texto }])).toEqual([expect.stringContaining("src/otro.ts")]);
  });

  test.each([
    'const enlace = "https://x.com/cuenta_ejemplo/status/1";',
    "process.stdout.write(linea);",
    'const s = "tweet.read users.read";',
    'const h = "api.x.company.example";',
  ])("admite: %s", (texto) => {
    expect(prohibidoFueraDeX([{ ruta: "src/otro.ts", texto }])).toEqual([]);
  });
});
