// El acoplamiento al TEXTO del disparador: `causaDelRechazo` reconoce el tope de 5 valores y el de 2.000 filas por el mensaje exacto del RAISE EXCEPTION de la
// migración de dividendo_yahoo. Si alguien cambia el texto allá (o el literal acá), la clasificación degradaría EN SILENCIO a DATO_RECHAZADO_BASE; esta prueba lee
// la migración y lo hace fallar en voz alta. Los literales vienen IMPORTADOS de `rechazo.ts`: no se repiten aquí.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { MENSAJE_TOPE_FILAS_ESPECIE, MENSAJE_TOPE_VALORES_EVENTO } from "@/dividendos/captura/rechazo";

const MIGRACION = readFileSync(join(process.cwd(), "prisma/migrations/20261128120000_dividendo_yahoo/migration.sql"), "utf8");

// En el SQL el mensaje va tal cual, en UNA línea, entre comillas simples (sin concatenación ni comillas escapadas) y con el ERRCODE de una restricción.
const raiseDe = (mensaje: string) => `RAISE EXCEPTION '${mensaje}' USING ERRCODE = 'check_violation'`;
const apariciones = (texto: string, parte: string) => texto.split(parte).length - 1;

describe("los literales de rechazo.ts coinciden con el disparador de la migración", () => {
  it.each([
    ["tope de valores por evento", MENSAJE_TOPE_VALORES_EVENTO],
    ["tope de filas por especie", MENSAJE_TOPE_FILAS_ESPECIE],
  ])("%s: el RAISE EXCEPTION de la migración lleva exactamente ese texto, una sola vez y con check_violation", (_nombre, literal) => {
    expect(literal.length).toBeGreaterThan(0);
    expect(literal.startsWith("dividendo_yahoo: ")).toBe(true);
    expect(apariciones(MIGRACION, raiseDe(literal))).toBe(1);
  });

  it("los dos literales son distintos (uno no contiene al otro): la clasificación no se confunde", () => {
    expect(MENSAJE_TOPE_VALORES_EVENTO).not.toContain(MENSAJE_TOPE_FILAS_ESPECIE);
    expect(MENSAJE_TOPE_FILAS_ESPECIE).not.toContain(MENSAJE_TOPE_VALORES_EVENTO);
  });
});
