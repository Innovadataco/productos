/**
 * Candado: «Ahora» y el aviso cuentan lo mismo porque cada tabla con plazo se lee en un solo sitio, donde se filtra lo
 * vencido. La política de la web filtra sola; la del agente no, y otra lectura directa contaría de más sin que se vea.
 */
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";

const CARPETA = new URL("../../../src/ahora/", import.meta.url);
const codigo = readdirSync(CARPETA)
  .filter((nombre) => nombre.endsWith(".ts"))
  .map((nombre) => readFileSync(new URL(nombre, CARPETA), "utf8"))
  .join("\n");
const lecturasDe = (tabla: string, en: string): number =>
  en.match(new RegExp(`\\b(?:FROM|JOIN)\\s+(?:public\\.)?"?${tabla}\\b`, "gi"))?.length ?? 0;

describe("una sola lectura directa de cada tabla", () => {
  test.each(["publicacion", "analisis_mencion"])("«%s»", (tabla) => {
    expect(lecturasDe(tabla, codigo)).toBe(1);
  });

  test("el patrón reconoce las formas de leerla, y no las de otra tabla", () => {
    const inventado = "SELECT 1 FROM publicacion p left join\n public.publicacion q ON true FROM publicacion_cifras";
    expect(lecturasDe("publicacion", inventado)).toBe(2);
  });
});
