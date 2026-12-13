// Candado del orden de los archivos de integración. El plan es global y no retrocede: cada archivo que crea versiones
// empieza después de la última y deja sus órdenes, lotes y decretos en fechas que salen de esa cadena. Vitest reordena
// los archivos (primero los que fallaron o tardaron más en la corrida anterior), así que el arranque más viejo de la
// cadena es el que fecha los datos de todos los demás. conciliacion.test.ts («corte sin historia», corte 2022-06-01)
// exige que nadie escriba antes de 2023: aquí se cierra la causa, no el síntoma. Un archivo de integración que arranque
// su fecha base (`base`, `PRIMERA`, `VIGENCIA_MINIMA`) antes de 2023 rompe esa guarda según el orden en que corra.
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const ANIO_MINIMO = 2023;
const raiz = fileURLToPath(new URL("../../integracion/", import.meta.url));

function archivos(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const ruta = path.join(dir, n);
    return statSync(ruta).isDirectory() ? archivos(ruta) : ruta.endsWith(".test.ts") ? [ruta] : [];
  });
}

/** Los arranques de fecha de la cadena del plan: `let base = new Date("2021-…")`, `const PRIMERA = …`, `VIGENCIA_MINIMA = …`. */
function arranquesViejos(texto: string): string[] {
  const usaLaCadena = /planVersion\.findFirst|crearVersionPlan\(/.test(texto);
  if (!usaLaCadena) return [];
  return [...texto.matchAll(/\b(?:let|const)\s+(base|PRIMERA|VIGENCIA_MINIMA)\s*=\s*new Date\("(\d{4})-/g)]
    .filter((m) => Number(m[2]) < ANIO_MINIMO)
    .map((m) => `${m[1]} = ${m[2]}`);
}

describe("archivos de integración que fechan con la cadena del plan", () => {
  it("el detector ve un arranque viejo y deja pasar uno de 2023 en adelante", () => {
    const base = 'await db.planVersion.findFirst({});\n';
    expect(arranquesViejos(`${base}let base = new Date("2021-02-17T00:00:00.000Z");`)).toEqual(["base = 2021"]);
    expect(arranquesViejos(`${base}const VIGENCIA_MINIMA = new Date("2022-02-09T00:00:00.000Z");`)).toEqual(["VIGENCIA_MINIMA = 2022"]);
    expect(arranquesViejos(`${base}let base = new Date("2023-02-17T00:00:00.000Z");`)).toEqual([]);
    expect(arranquesViejos('let base = new Date("2021-02-17T00:00:00.000Z");')).toEqual([]); // no usa la cadena
  });

  it("ninguno arranca antes de 2023 (conciliacion.test.ts exige que nadie escriba antes)", () => {
    const viejos = archivos(raiz).flatMap((f) => arranquesViejos(readFileSync(f, "utf8")).map((a) => `${path.relative(raiz, f)}: ${a}`));
    expect(viejos).toEqual([]);
  });
});
