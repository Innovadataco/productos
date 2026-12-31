/** El build normal no puede traer el servidor de mentira: se reconoce por una marca que solo está en él. */
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, test } from "vitest";
import { conServidorDeMentira, MARCA_DEL_DOBLE } from "../../../scripts/comprobar-vitrina.mjs";

const RAIZ = fileURLToPath(new URL("../../..", import.meta.url));
let carpeta = "";

afterEach(() => carpeta && rmSync(carpeta, { recursive: true, force: true }));

describe("la marca del servidor de mentira", () => {
  test("está en servicio.ficticio.ts y en ningún otro archivo de src/", () => {
    const conMarca = readdirSync(join(RAIZ, "src"), { recursive: true, withFileTypes: true })
      .filter((e) => e.isFile())
      .map((e) => join(e.parentPath, e.name))
      .filter((ruta) => readFileSync(ruta, "utf8").includes(MARCA_DEL_DOBLE))
      .map((ruta) => relative(RAIZ, ruta));

    expect(conMarca).toEqual(["src/app/vitrina/entrada/servicio.ficticio.ts"]);
  });

  test("se encuentra en lo compilado, a cualquier profundidad", () => {
    carpeta = mkdtempSync(join(tmpdir(), "vigia-build-"));
    const hondo = join(carpeta, "server", "chunks");
    mkdirSync(hondo, { recursive: true });
    mkdirSync(join(carpeta, "static"));
    writeFileSync(join(carpeta, "static", "limpio.js"), "const a = 1;");
    writeFileSync(join(hondo, "sucio.js"), `x("${MARCA_DEL_DOBLE}")`);

    const revisadas = [join(carpeta, "static"), join(carpeta, "server"), join(carpeta, "no-existe")];

    expect(conServidorDeMentira(revisadas)).toEqual([join(hondo, "sucio.js")]);
  });
});
