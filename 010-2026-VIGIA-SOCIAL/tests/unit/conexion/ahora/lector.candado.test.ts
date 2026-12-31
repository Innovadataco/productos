/** Las rutas de «Ahora» toman sus datos de `src/ahora/` y de ningún otro lado: ni de ejemplo ni escritos aquí. */
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";

const sinComentarios = (codigo: string) => codigo.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

test("el lector solo reexporta los de `src/ahora/`", () => {
  const lineas = sinComentarios(readFileSync("src/conexion/ahora/lector.ts", "utf8"))
    .split("\n")
    .map((linea) => linea.trim())
    .filter(Boolean);

  expect(lineas).toEqual([
    'import "server-only";',
    'export { leerAhora } from "@/ahora/leer-ahora";',
    'export { responderSugerida } from "@/ahora/responder";',
  ]);
});
