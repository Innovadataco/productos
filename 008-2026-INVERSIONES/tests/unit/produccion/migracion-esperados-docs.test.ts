// INV-SPEC-18 · F3c (ROJO) · la migración 20261222030000_movimientos_esperados documenta, en su propio encabezado, lo que la revisión de base de datos pidió (B-2, B-8):
//   - la REVERSA tras un fallo a medias: `prisma migrate resolve --rolled-back` (la migración queda en P3009 y se marca revertida antes de repetirla);
//   - que `DROP TABLE` PIERDE los esperados vigentes, que se regeneran con el CLI `recalcular-esperados`;
//   - la VENTANA: la migración toma SHARE ROW EXCLUSIVE sobre `instrumento`, `dividendo_decretado` y `usuario` al crear sus llaves: se corre sin cargas en curso;
//   - que `calculadoEn` es la hora de INICIO de la transacción (now()), no la del INSERT: el DEFAULT clock_timestamp() solo sirve a quien no pase por el disparador.
// F3c (ROJO) · lo que pidieron las revisiones del delta e006a27ff:
//   - N-1 (base de datos): la reversa de una migración YA APLICADA incluye `DELETE FROM _prisma_migrations WHERE migration_name='20261222030000_movimientos_esperados'` (sin ella, Prisma la cree aplicada:
//     «Database schema is up to date!» y `migrate resolve --rolled-back` da P3012) y el DROP de la función nueva `inv_esperados_clave_natural` (N1);
//   - N-6 (base de datos): el disparador de la versión la EXIGE, no la «fija» (lo dice la migración, cerca del encabezado, y lo dice docker/migrador/privilegios.sql);
//   - N1 (seguridad): el encabezado nombra la función y el disparador de la clave natural, y cuenta tres funciones y cuatro disparadores de la tabla de esperados.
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
const textoPrivilegios = comentarios(readFileSync(path.join(raiz, "docker/migrador/privilegios.sql"), "utf8"));

const REGLAS: ReadonlyArray<readonly [string, RegExp]> = [
  ["la reversa tras un fallo: migrate resolve --rolled-back", /migrate resolve --rolled-back/],
  ["el DROP TABLE pierde los esperados vigentes", /drop table[^.]{0,200}pierde[^.]{0,120}vigentes|pierde[^.]{0,120}vigentes[^.]{0,200}drop table/],
  ["los vigentes perdidos se regeneran con recalcular-esperados", /recalcular-esperados/],
  ["la ventana: SHARE ROW EXCLUSIVE sobre instrumento, dividendo_decretado y usuario", /share row exclusive[^.]{0,200}instrumento[^.]{0,120}dividendo_decretado[^.]{0,120}usuario/],
  ["la ventana se corre sin cargas", /sin cargas/],
  ["calculadoEn es la hora de inicio de la transacción", /calculadoen[^.]{0,200}hora de inicio de la transacci[oó]n/],
  // N-1: la reversa de una migración ya aplicada borra su fila de _prisma_migrations (con comillas simples, tal cual se escribe en psql).
  ["N-1 · la reversa de una migración YA APLICADA borra su fila de _prisma_migrations", /ya aplicada[\s\S]{0,900}delete from _prisma_migrations where migration_name\s*=\s*'20261222030000_movimientos_esperados'/],
  // N1: la reversa también suelta la función nueva (un DROP TABLE se lleva el disparador, no la función).
  ["N1 · la reversa suelta la función inv_esperados_clave_natural", /ya aplicada[\s\S]{0,900}drop function inv_esperados_clave_natural\(\)/],
  // N-6: el disparador exige la versión; no la fija.
  ["N-6 · la versión de lo que inserta un no dueño la EXIGE la base (inv_esperados_version_secuencia)", /que no sea el due[ñn]o la exige[^.]{0,40}inv_esperados_version_secuencia/],
  ["N1 · el encabezado nombra la función y el disparador de la clave natural", /inv_esperados_clave_natural[\s\S]{0,1500}movimiento_esperado_clave_natural|movimiento_esperado_clave_natural[\s\S]{0,1500}inv_esperados_clave_natural/],
  ["N1 · el encabezado cuenta tres funciones y cuatro disparadores de la tabla de esperados", /tres funciones[^.]{0,40}cuatro disparadores de la tabla de esperados/],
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
      "-- Para deshacerla YA APLICADA, como dueño:",
      "--   DROP TABLE movimiento_esperado;  DROP FUNCTION inv_esperados_clave_natural();  DELETE FROM _prisma_migrations WHERE migration_name='20261222030000_movimientos_esperados'",
      "-- Dos tablas, tres funciones, cuatro disparadores de la tabla de esperados (uno diferido): inv_esperados_clave_natural y su disparador movimiento_esperado_clave_natural.",
      "-- La versión de lo que inserta un rol que NO sea el dueño la exige la base (inv_esperados_version_secuencia: la siguiente a la mayor).",
    ].join("\n"));
    for (const [nombre, patron] of REGLAS) expect(bueno, nombre).toMatch(patron);
    const malo = comentarios("-- Reversa por código: DROP TABLE movimiento_esperado; DROP TABLE parametro_esperados_version.");
    for (const [nombre, patron] of REGLAS) expect(malo, nombre).not.toMatch(patron);
  });
});

describe("N-6 · el disparador de la versión la EXIGE; ya no se dice que «la fija»", () => {
  // Las frases viejas, tal cual estaban: migration.sql línea 12 («la fija la base») y docker/migrador/privilegios.sql línea 200 («la fija el disparador de la secuencia»).
  const VIEJAS: ReadonlyArray<readonly [string, RegExp]> = [["la fija la base", /la fija la base/], ["la fija el disparador", /la fija el disparador/]];
  // Lo que sí dicen: «exige» (la migración) y «la exige el disparador de la secuencia» (privilegios.sql).
  const NUEVAS: ReadonlyArray<readonly [string, string, RegExp]> = [
    ["migration.sql", texto, /inserta un rol que no sea el due[ñn]o la exige la base \(inv_esperados_version_secuencia/],
    ["privilegios.sql", textoPrivilegios, /la versi[oó]n la exige el disparador de la secuencia/],
  ];

  it.each([["migration.sql", texto], ["privilegios.sql", textoPrivilegios]] as const)("%s: no dice «la fija la base» ni «la fija el disparador»", (_archivo, comentario) => {
    for (const [nombre, patron] of VIEJAS) expect(comentario, nombre).not.toMatch(patron);
  });

  it.each(NUEVAS)("%s: dice que la versión la exige", (_archivo, comentario, patron) => {
    expect(comentario).toMatch(patron);
  });

  it("control positivo: el patrón de las frases viejas se reconoce en el texto de antes y no en el de ahora", () => {
    const antes = comentarios("-- versión de lo que inserta un rol que NO sea el dueño la fija la base (inv_esperados_version_secuencia: la siguiente a la mayor)\n-- (la versión la fija el disparador de la secuencia)");
    for (const [nombre, patron] of VIEJAS) expect(antes, nombre).toMatch(patron);
    // «la fija con now()» (calculadoEn) NO es esa frase: sigue en la migración y no debe contar.
    expect(comentarios("-- inv_solo_retiro('calculadoEn') la fija con now() para TODO INSERT")).not.toMatch(/la fija la base|la fija el disparador/);
  });
});
