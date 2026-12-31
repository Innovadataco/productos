/**
 * Los órdenes en que pueden llegar la 0040 y la 0041. Se corren las migraciones REALES en una base aparte, con
 * vs010_migrador. La 0021_prueba es inventada y solo existe en la carpeta temporal.
 */
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { crearBaseAparte, type BaseAparte } from "./apoyo/migraciones";

const PLAZO_MS = 120_000;
const HASTA_LA_0020 = /^00([01]\d|20)_/;
const DEL_GASTO = /^004[01]_/;
const INVENTADA = "0021_prueba";
const SQL_INVENTADO = "CREATE TABLE prueba_0021 (id integer);\n";
const TRES = ["gasto_ciclo", "gasto_reserva", "x_estado"];

let base: BaseAparte;

beforeEach(async () => {
  base = await crearBaseAparte("gasto");
}, PLAZO_MS);

afterEach(() => base.borrar());

function desplegar(): void {
  const { codigo, salida } = base.prisma("migrate", "deploy");
  expect(codigo, salida).toBe(0);
}

const aplicadas = () =>
  base.comoArranque(async (db) => {
    const filas = await db.$queryRaw<Array<{ nombre: string }>>`
      SELECT migration_name AS nombre FROM _prisma_migrations WHERE finished_at IS NOT NULL ORDER BY 1`;
    return filas.map((f) => f.nombre);
  });

const tablasDelGasto = () =>
  base.comoArranque(async (db) => {
    const filas = await db.$queryRaw<Array<{ tabla: string }>>`
      SELECT tablename::text AS tabla FROM pg_tables
      WHERE tablename IN ('gasto_ciclo', 'gasto_reserva', 'x_estado') ORDER BY 1`;
    return filas.map((f) => f.tabla);
  });

describe("órdenes de migración", () => {
  test("base nueva: todas de una vez", async () => {
    base.copiar(/^\d{4}_/);
    desplegar();
    expect(await tablasDelGasto()).toEqual(TRES);
  }, PLAZO_MS);

  test("base hasta la 0020 con datos, que recibe la 0040 y la 0041", async () => {
    base.copiar(HASTA_LA_0020);
    desplegar();
    await base.comoArranque((db) => db.$executeRawUnsafe("INSERT INTO cliente (nombre) VALUES ('Cliente Ficticio')"));
    expect(await tablasDelGasto()).toEqual([]);
    base.copiar(DEL_GASTO);
    desplegar();
    expect(await tablasDelGasto()).toEqual(TRES);
    expect(await base.comoArranque((db) => db.cliente.count())).toBe(1);
  }, PLAZO_MS);

  test("la 0040 y la 0041 llegan antes que una 0021 posterior", async () => {
    base.copiar(HASTA_LA_0020);
    base.copiar(DEL_GASTO);
    desplegar();
    const antes = await aplicadas();
    base.inventar(INVENTADA, SQL_INVENTADO);
    desplegar();
    expect(await aplicadas()).toEqual([...antes, INVENTADA].sort());
    expect(await tablasDelGasto()).toEqual(TRES);
  }, PLAZO_MS);

  test("una 0021 ya aplicada, y después llegan la 0040 y la 0041", async () => {
    base.copiar(HASTA_LA_0020);
    base.inventar(INVENTADA, SQL_INVENTADO);
    desplegar();
    const antes = await aplicadas();
    base.copiar(DEL_GASTO);
    desplegar();
    expect(await aplicadas()).toEqual([...antes, "0040_gasto_x", "0041_estado_x"].sort());
    expect(await tablasDelGasto()).toEqual(TRES);
  }, PLAZO_MS);
});
