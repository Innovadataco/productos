// Candado estático: todo `docker run` de las pruebas de imagen lleva --name con el prefijo inv-008-prueba-imagen- y un
// sufijo único. Así lo que dejen en docker se reconoce y se borra por nombre exacto, sin filtros amplios.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const PREFIJO = "inv-008-prueba-imagen-";
const ARCHIVOS = ["imagen-precios.test.ts", "imagen-servicio-precios.test.ts"];

/** Textos de los argumentos de cada `"run"` (hasta el corchete que cierra la lista). */
function invocacionesRun(fuente: string): string[] {
  const salida: string[] = [];
  let desde = fuente.indexOf('"run"');
  while (desde !== -1) {
    let prof = 1;
    let i = desde;
    while (i < fuente.length && prof > 0) {
      i += 1;
      if (fuente[i] === "[") prof += 1;
      if (fuente[i] === "]") prof -= 1;
    }
    salida.push(fuente.slice(desde, i));
    desde = fuente.indexOf('"run"', desde + 5);
  }
  return salida;
}

/** Problemas del fuente: un run sin --name, o con un nombre que no sale del prefijo. */
function problemas(fuente: string): string[] {
  const malos: string[] = [];
  const runs = invocacionesRun(fuente);
  if (runs.length === 0) malos.push("no hay ningún docker run");
  for (const run of runs) {
    const m = /"--name",\s*([^,\]]+)/.exec(run);
    if (!m) {
      malos.push(`run sin --name: ${run.slice(0, 40)}`);
      continue;
    }
    const valor = (m[1] ?? "").trim();
    const literal = /^["`]([^"`]*)["`]$/.exec(valor);
    const valido = literal ? (literal[1] ?? "").startsWith(PREFIJO) : valor === "nombreUnico()" || valor === "nombre";
    if (!valido) malos.push(`--name con otro prefijo: ${valor}`);
  }
  const definePrefijo = fuente.includes(`const PREFIJO_NOMBRE = "${PREFIJO}"`);
  const defineNombre = /function nombreUnico\(\)[^{]*\{[^}]*`\$\{PREFIJO_NOMBRE\}[^`]*\$\{process\.pid\}[^`]*\$\{[^}]*\}`/.test(fuente);
  if (!definePrefijo || !defineNombre) malos.push("falta PREFIJO_NOMBRE o nombreUnico() con pid y contador");
  if (/\bnombre\b/.test(fuente) && /"--name",\s*nombre\b/.test(fuente) && !fuente.includes("const nombre = nombreUnico()")) malos.push("nombre no sale de nombreUnico()");
  return malos;
}

describe("candado · contenedores de las pruebas de imagen con nombre propio", () => {
  const BUENO = [
    `const PREFIJO_NOMBRE = "${PREFIJO}";`,
    "function nombreUnico(): string {",
    "  contador += 1;",
    "  return `${PREFIJO_NOMBRE}${process.pid}-${contador}`;",
    "}",
    'docker(["run", "--rm", "--name", nombreUnico(), "--network", "none", IMAGEN]);',
  ].join("\n");

  it("control positivo: un fuente correcto pasa", () => {
    expect(problemas(BUENO)).toEqual([]);
  });

  it("control positivo: un run sin --name es atrapado", () => {
    const sin = BUENO.replace('"--name", nombreUnico(), ', "");
    expect(problemas(sin).join()).toContain("run sin --name");
  });

  it("control positivo: un --name con otro prefijo es atrapado", () => {
    const otro = BUENO.replace("nombreUnico(),", '"inv-008-pruebas-x",');
    expect(problemas(otro).join()).toContain("otro prefijo");
  });

  it("control positivo: un -d sin --name entre varios run es atrapado", () => {
    const dos = `${BUENO}\ndocker(["run", "-d", "--init", IMAGEN]);`;
    expect(problemas(dos).join()).toContain("run sin --name");
  });

  for (const archivo of ARCHIVOS) {
    it(`${archivo}: todo docker run lleva --name con el prefijo y sufijo único`, () => {
      const fuente = readFileSync(join(__dirname, archivo), "utf8");
      expect(problemas(fuente)).toEqual([]);
    });
  }
});
