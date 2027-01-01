/** La 0060 sobre una conexión con hora de confirmación futura: se recorta, y desde ahí la pone la base. Datos inventados. */
import { afterAll, beforeAll, expect, test } from "vitest";
import { CLIENTES, sembrarFilasX } from "./apoyo/conexion-x";
import { crearBaseAparte, type BaseAparte } from "./apoyo/migraciones";

const PLAZO_MS = 120_000;

let base: BaseAparte;

beforeAll(async () => {
  base = await crearBaseAparte("confirmada");
  base.copiar(/^00[0-5]\d_/);
}, PLAZO_MS);

afterAll(async () => {
  await base?.borrar();
});

test("la futura queda en la hora de migrar; la pasada, igual; y los disparadores siguen puestos", async () => {
  expect(base.prisma("migrate", "deploy").codigo).toBe(0);
  await base.comoArranque((db) => db.$transaction(async (tx) => {
    await tx.$executeRawUnsafe("SET LOCAL session_replication_role = replica");
    for (const [n, hora] of ["9999-01-01", "2026-01-01"].entries()) {
      await sembrarFilasX(tx, CLIENTES[n]!, n, "cerrada");
      await tx.$executeRawUnsafe(
        `UPDATE x_autorizacion SET confirmada_en = '${hora}' WHERE cliente_id = '${CLIENTES[n]!.id}'`);
    }
  }));

  base.copiar(/^0060_/);
  expect(base.prisma("migrate", "deploy").codigo).toBe(0);

  const leer = (sql: string) => base.comoArranque((db) => db.$queryRawUnsafe(sql));
  expect(await leer(`SELECT confirmada_en = '2026-01-01' AS igual,
    confirmada_en BETWEEN now() - interval '2 minutes' AND now() + interval '5 seconds' AS recortada FROM x_autorizacion ORDER BY orden, cliente_id`))
    .toEqual(expect.arrayContaining([{ igual: false, recortada: true }, { igual: true, recortada: false }]));
  expect(await leer(`SELECT count(*)::int AS n FROM pg_trigger
    WHERE tgrelid = 'x_autorizacion'::regclass AND NOT tgisinternal AND tgenabled <> 'O'`)).toEqual([{ n: 0 }]);
}, PLAZO_MS);
