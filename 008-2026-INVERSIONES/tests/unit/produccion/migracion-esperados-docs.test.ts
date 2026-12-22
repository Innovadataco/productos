// INV-SPEC-18 · F3c (ROJO) · la migración 20261222030000_movimientos_esperados documenta, en su propio encabezado, lo que la revisión de base de datos pidió (B-2, B-8):
//   - la REVERSA tras un fallo a medias: `prisma migrate resolve --rolled-back` (la migración queda en P3009 y se marca revertida antes de repetirla);
//   - que `DROP TABLE` PIERDE los esperados vigentes, que se regeneran con el CLI `recalcular-esperados`;
//   - la VENTANA: la migración toma SHARE ROW EXCLUSIVE sobre `instrumento`, `dividendo_decretado` y `usuario` al crear sus llaves: se corre sin cargas en curso;
//   - que `calculadoEn` es la hora de INICIO de la transacción (now()), no la del INSERT: el DEFAULT clock_timestamp() solo sirve a quien no pase por el disparador.
// Es una prueba de texto sobre los comentarios (a propósito: lo único que esa documentación tiene es su texto); lee la migración sin sus sentencias SQL. Con control positivo.
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const raiz = path.join(__dirname, "..", "..", "..");
const RUTA = "prisma/migrations/20261222030000_movimientos_esperados/migration.sql";

/** Solo los comentarios (`-- …`), en una línea, sin tildes de más ni mayúsculas: el reflujo de un párrafo no esconde la frase. */
const comentarios = (sql: string): string =>
  sql.split("\n").filter((l) => /^\s*--/.test(l)).map((l) => l.replace(/^\s*--+\s?/, "")).join(" ").replace(/\s+/g, " ").toLowerCase();

const texto = comentarios(readFileSync(path.join(raiz, RUTA), "utf8"));

const REGLAS: ReadonlyArray<readonly [string, RegExp]> = [
  ["la reversa tras un fallo: migrate resolve --rolled-back", /migrate resolve --rolled-back/],
  ["el DROP TABLE pierde los esperados vigentes", /drop table[^.]{0,200}pierde[^.]{0,120}vigentes|pierde[^.]{0,120}vigentes[^.]{0,200}drop table/],
  ["los vigentes perdidos se regeneran con recalcular-esperados", /recalcular-esperados/],
  ["la ventana: SHARE ROW EXCLUSIVE sobre instrumento, dividendo_decretado y usuario", /share row exclusive[^.]{0,200}instrumento[^.]{0,120}dividendo_decretado[^.]{0,120}usuario/],
  ["la ventana se corre sin cargas", /sin cargas/],
  ["calculadoEn es la hora de inicio de la transacción", /calculadoen[^.]{0,200}hora de inicio de la transacci[oó]n/],
];

describe("la migración de los esperados documenta su reversa, su ventana y calculadoEn", () => {
  it.each(REGLAS)("%s", (_nombre, patron) => {
    expect(texto).toMatch(patron);
  });

  it("control positivo: las frases se reconocen en un texto que las dice, y no en uno que no", () => {
    const bueno = comentarios([
      "-- Reversa: tras un P3009 se corre prisma migrate resolve --rolled-back y se repite. DROP TABLE movimiento_esperado pierde los esperados vigentes; se regeneran con recalcular-esperados.",
      "-- Ventana: SHARE ROW EXCLUSIVE sobre instrumento, dividendo_decretado y usuario; correr sin cargas.",
      "-- calculadoEn es la hora de inicio de la transacción (now()).",
    ].join("\n"));
    for (const [nombre, patron] of REGLAS) expect(bueno, nombre).toMatch(patron);
    const malo = comentarios("-- Reversa por código: DROP TABLE movimiento_esperado; DROP TABLE parametro_esperados_version.");
    for (const [nombre, patron] of REGLAS) expect(malo, nombre).not.toMatch(patron);
  });
});
