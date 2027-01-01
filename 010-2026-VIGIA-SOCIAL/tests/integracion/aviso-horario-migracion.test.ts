/** La 0058 sobre una base con franjas de menos de 4 h ya guardadas: pasan a «a cualquier hora». Datos inventados. */
import { afterAll, beforeAll, expect, test } from "vitest";
import { crearBaseAparte, type BaseAparte } from "./apoyo/migraciones";

const PLAZO_MS = 120_000;
const FRANJAS = [["06:00", "09:59"], ["06:00", "10:00"], ["08:00", "20:00"]] as const;

let base: BaseAparte;

beforeAll(async () => {
  base = await crearBaseAparte("horario");
  base.copiar(/^00([0-4]\d|5[0-7])_/);
}, PLAZO_MS);

afterAll(async () => {
  await base?.borrar();
});

test("la corta queda sin horario; las de 4 h o más, igual", async () => {
  expect(base.prisma("migrate", "deploy").codigo).toBe(0);
  await base.comoArranque((db) => db.$transaction([
    db.$executeRawUnsafe("SET LOCAL session_replication_role = replica"),
    ...FRANJAS.map(([desde, hasta], i) => db.$executeRawUnsafe(
      `INSERT INTO aviso_destino (cliente_id, usuario_id, numero_sobre, llave_version, ultimos, numero_huella,
         aceptacion_id, confirmado_en, horario_desde, horario_hasta)
       VALUES (gen_random_uuid(), gen_random_uuid(), '{}'::jsonb, 1, '1${i}', decode(repeat('aa', 32), 'hex'),
         gen_random_uuid(), now(), '${desde}', '${hasta}')`)),
  ]));

  base.copiar(/^0058_/);
  expect(base.prisma("migrate", "deploy").codigo).toBe(0);

  expect(await base.comoArranque((db) => db.$queryRawUnsafe(
    `SELECT ultimos, left(horario_desde::text, 5) AS desde, left(horario_hasta::text, 5) AS hasta
     FROM aviso_destino ORDER BY ultimos`))).toEqual([
    { ultimos: "10", desde: null, hasta: null },
    { ultimos: "11", desde: "06:00", hasta: "10:00" },
    { ultimos: "12", desde: "08:00", hasta: "20:00" },
  ]);
}, PLAZO_MS);
