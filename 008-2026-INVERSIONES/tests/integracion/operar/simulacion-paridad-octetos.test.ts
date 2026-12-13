// D-038 R8d · paridad de `octetosJsonb` (el guardián de la app) con Postgres (`octet_length(jsonb::text)`, el CHECK de la tabla) contra la base de PRUEBAS real.
//  1) Batería de SOLO LECTURA (sin INSERT): para cada valor se compara lo que cuenta la app con lo que mide Postgres sobre el JSON.stringify del valor (lo que manda Prisma).
//  2) Borde (armarFila, verificarTopes, enFotoYGuardar e insertarSimulacion en una transacción real): un resultado con «ñ» que mide exactamente 65536 en Postgres ENTRA y la base mide 65536; con 65537 lo rechaza
//     el guardián de la app (TOPE_RESULTADO), nunca un 23514 de la base. Con 1e-7 dentro NO se inserta: solo el guardián (verificarTopes) y la medida de Postgres (lectura).
// Hallazgo: armarFila (jsonCanonico) solo admite enteros seguros en el resultado, así que un 1e-7 no llega por ese camino: el defecto de paridad vive en el guardián (verificarTopes/octetosJsonb), no en una ruta alcanzable hoy.
// Datos inventados. La tabla es de solo inserción: la prueba del borde deja UNA fila (la del entero seguro, que pasa por armarFila, la clase de la fila y el escritor), con su usuario `dueno-pb-…`.
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { armarFila, ErrorFilaSimulacion, octetosJsonb, textoJsonb, TOPES_JSONB, verificarTopes } from "@/operar/guardadas/fila";
import { insertarSimulacion } from "@/operar/guardadas/guardar";
import { enFotoYGuardar } from "@/operar/guardadas/transaccion";
import type { JsonObjeto, JsonValor } from "@/operar/guardadas/tipos";
import { partesFicticias } from "../../unit/operar/guardadas/apoyo/fila.ficticio";

const db = new PrismaClient();
const corrida = Date.now().toString(36).toUpperCase().slice(-5);
let duenoId = "";

/** El texto que escribe Postgres sobre el JSON.stringify del valor (lo que manda Prisma). */
async function textoPostgres(valor: unknown): Promise<string> {
  const filas = await db.$queryRaw<{ t: string }[]>`SELECT ((${JSON.stringify(valor)}::jsonb)::text) AS t`;
  return filas[0]!.t;
}

/** jsonb guarda las claves de un objeto ordenadas por largo (en octetos) y luego por bytes; el ORDEN no cambia ningún tamaño, pero sí el texto: se compara con las claves ya en ese orden. */
function enOrdenJsonb(v: JsonValor): JsonValor {
  if (Array.isArray(v)) return v.map(enOrdenJsonb);
  if (v === null || typeof v !== "object") return v;
  const claves = Object.keys(v).sort((a, b) => Buffer.byteLength(a) - Buffer.byteLength(b) || Buffer.compare(Buffer.from(a), Buffer.from(b)));
  return Object.fromEntries(claves.map((k) => [k, enOrdenJsonb((v as { [k: string]: JsonValor })[k]!)]));
}

/** Lo que mide Postgres sobre el texto JSON (como lo manda Prisma) una vez guardado como jsonb. */
async function medidaPostgres(valor: unknown): Promise<number> {
  const filas = await db.$queryRaw<{ n: number }[]>`SELECT octet_length((${JSON.stringify(valor)}::jsonb)::text)::int AS n`;
  return filas[0]!.n;
}

beforeAll(async () => {
  const base = (await db.$queryRaw<{ db: string }[]>`SELECT current_database() AS db`)[0]?.db ?? "";
  if (!base.endsWith("_test")) throw new Error(`Se negó a correr sobre «${base}»`);
  duenoId = (await db.usuario.create({ data: { email: `dueno-pb-${corrida}@ejemplo.invalid`, rol: "DUENO" } })).id;
}, 60_000);
afterAll(async () => {
  await db.$disconnect();
});

const BATERIA: ReadonlyArray<readonly [string, JsonValor]> = [
  ["textos con ñ, á y emoji", { a: "ñandú", b: "á", c: "😀 fin", "ñ": "k" }],
  ["escapes", { a: 'comilla " y barra \\', b: "salto\nytab\t", c: "control\u0001fin" }],
  ["U+007F, U+2028 y U+2029 crudos (sin escapar)", { a: "del\u007Fls\u2028ps\u2029fin", "k\u2028": "v" }],
  ["cero", { a: 0 }],
  ["menos cero", { a: -0 }],
  ["decimal corto", { a: 0.1 }],
  ["decimal largo", { a: 0.30000000000000004 }],
  ["1e-7", { a: 1e-7 }],
  ["5e-7", { a: 5e-7, b: "ñ" }],
  ["-1e-7", { a: -1e-7 }],
  ["1.2345e-7", { a: 1.2345e-7 }],
  ["1e21", { a: 1e21 }],
  ["1.5e21", { a: 1.5e21 }],
  ["entero seguro máximo", { a: 9007199254740991 }],
  ["1e-6 (sin exponente en JS) y 1e-7 (con exponente)", [1e-6, 1e-7]],
  ["5e-324", { a: 5e-324 }],
  ["Number.MAX_VALUE", { a: Number.MAX_VALUE }],
  ["1.2345678901234568e25", { a: 1.2345678901234568e25 }],
  ["-1e21", { a: -1e21 }],
  ["exponentes en una lista", [1e-7, 1e21, -1.5e21, 2.5e-10, 123456789012345680000]],
  ["anidados", { a: { b: [1, { c: [] }, { d: {} }] }, e: [[], [[]]] }],
  ["objeto vacío", {}],
  ["lista vacía", []],
  ["booleanos y nulo", { t: true, f: false, n: null }],
  ["no finitos (JSON.stringify los manda como null)", { a: Number.NaN, b: Number.POSITIVE_INFINITY, c: Number.NEGATIVE_INFINITY }],
];

describe("octetosJsonb cuenta como Postgres (solo lectura)", () => {
  it.each(BATERIA)("%s", async (_nombre, valor) => {
    // El texto completo (no solo los octetos): un dígito mal puesto del mismo largo no pasa. (El orden de las claves lo decide jsonb y no cambia los octetos.)
    expect(textoJsonb(enOrdenJsonb(valor))).toBe(await textoPostgres(valor));
    expect(octetosJsonb(valor)).toBe(await medidaPostgres(valor));
  });
});

describe("el borde de 65536 octetos con «ñ» y un número 1e-7", () => {
  /** El resultado con `n` «ñ» (2 octetos) y, si `impar`, una «x» más; `chico` es el número del medio. Medido por Postgres, no por la app. */
  const resultadoCon = (n: number, impar: boolean, chico: number) => {
    const base = partesFicticias();
    const tecnica: JsonObjeto = { chico, r: "ñ".repeat(n) + (impar ? "x" : "") };
    return { ...base, resultado: { ...base.resultado, practica: null, tecnica } };
  };
  /** Los dos resultados que miden 65536 y 65537 en Postgres. */
  async function bordes(chico: number) {
    const hueco = TOPES_JSONB.resultado - (await medidaPostgres(resultadoCon(0, false, chico).resultado));
    const justo = resultadoCon(Math.floor(hueco / 2), hueco % 2 === 1, chico);
    const pasado = resultadoCon(Math.floor((hueco + 1) / 2), (hueco + 1) % 2 === 1, chico);
    expect(await medidaPostgres(justo.resultado)).toBe(65536);
    expect(await medidaPostgres(pasado.resultado)).toBe(65537);
    return { justo, pasado };
  }
  const codigoDe = (f: () => unknown): string => {
    try {
      f();
      return "NO_LANZO";
    } catch (e) {
      return e instanceof ErrorFilaSimulacion ? e.code : `OTRO:${(e as Error).name}`;
    }
  };

  it("con un número seguro (lo que sí pasa por armarFila): 65536 entra por armarFila e insertarSimulacion y la base mide 65536; 65537, TOPE_RESULTADO y nunca un 23514", async () => {
    const { justo, pasado } = await bordes(9007199254740991);
    const fila = armarFila(justo);
    // D-038 ALTO-1: el escritor solo acepta la tx de enFotoYGuardar (la misma transacción REPEATABLE READ de la ruta).
    const insertada = await enFotoYGuardar(db, async () => fila, (tx, f) => insertarSimulacion(tx, f, duenoId));
    const guardada = await db.$queryRaw<{ n: number }[]>`SELECT octet_length(resultado::text)::int AS n FROM simulacion_guardada WHERE numero = ${insertada.numero}`;
    expect(guardada[0]!.n).toBe(65536);
    expect(codigoDe(() => armarFila(pasado))).toBe("TOPE_RESULTADO");
  }, 60_000);

  // Esta prueba es de SOLO LECTURA y no inserta: basta la medida de Postgres. `medidaPostgres` calcula octet_length((json::jsonb)::text), la misma expresión del CHECK
  // de la tabla (prisma/migrations/20261204160000_simulacion_guardada/migration.sql:82: octet_length("resultado"::text) <= 65536). Un 1e-7 no puede llegar a la base por
  // el producto: armarFila lo rechaza (la última prueba de este archivo, TypeError) y el escritor solo acepta la fila de armarFila. Un INSERT directo aquí reabriría el atajo que A1 cierra.
  it("con 1e-7 dentro (solo lectura, sin INSERT): verificarTopes deja pasar 65536 y rechaza 65537 con TOPE_RESULTADO, y la medida de Postgres (la expresión del CHECK) da 65536 y 65537", async () => {
    const { justo, pasado } = await bordes(1e-7);
    expect(codigoDe(() => verificarTopes(justo))).toBe("NO_LANZO");
    expect(codigoDe(() => verificarTopes(pasado))).toBe("TOPE_RESULTADO");
    expect(await medidaPostgres(justo.resultado)).toBe(65536);
    expect(await medidaPostgres(pasado.resultado)).toBe(65537);
  }, 60_000);

  it("armarFila no admite un decimal en el resultado (TypeError antes de cualquier tope): el 1e-7 no puede llegar por ese camino", () => {
    const { justo } = { justo: resultadoCon(0, false, 1e-7) };
    expect(codigoDe(() => armarFila(justo))).toBe("OTRO:TypeError");
  });
});
