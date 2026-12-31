/**
 * La 0015 sobre una base que llega hasta la 0014 con sesiones abiertas: no saben con qué llave se abrieron, así que
 * revocar una llave no las alcanzaría. Quedan cerradas. Migraciones reales en una base aparte; datos inventados.
 */
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { crearBaseAparte, type BaseAparte } from "./apoyo/migraciones";
import { sembrarSesion, VIDA_MAXIMA_MIN } from "./apoyo/sesiones";

const PLAZO_MS = 120_000;
const USUARIO = [8, 4, 4, 4, 12].map((largo) => "f".repeat(largo)).join("-");

let base: BaseAparte;

beforeAll(async () => {
  base = await crearBaseAparte("migracion_sesiones");
  base.copiar(/^00(0\d|1[0-4])_/);
}, PLAZO_MS);

afterAll(async () => {
  await base?.borrar();
});

describe("0015 sobre una base con sesiones", () => {
  test("cierra las abiertas sin llave, y no toca las cerradas ni las vencidas", async () => {
    expect(base.prisma("migrate", "deploy").codigo).toBe(0);
    const [viva, cerrada, vencida] = await base.comoMigrador(async (db) => {
      await db.$executeRawUnsafe(`INSERT INTO usuario (id, correo) VALUES ('${USUARIO}', 'uno@ejemplo.example')`);
      return [
        await sembrarSesion(db, { usuario: USUARIO }),
        await sembrarSesion(db, { usuario: USUARIO, creadaHace: 60, cerrada: true }),
        await sembrarSesion(db, { usuario: USUARIO, creadaHace: VIDA_MAXIMA_MIN + 1 }),
      ];
    });
    const sesiones = () =>
      base.comoArranque((db) =>
        db.$queryRaw<Array<{ huella: Buffer; cerrada: Date | null }>>`SELECT huella, cerrada_en AS cerrada FROM sesion`,
      );
    const cierreDe = async (huella: Buffer) => (await sesiones()).find((s) => s.huella.equals(huella))!.cerrada;
    const antes = await cierreDe(cerrada!);
    expect([await cierreDe(viva!), await cierreDe(vencida!)]).toEqual([null, null]);

    base.copiar(/^00(1[5-9]|2\d)_/);
    expect(base.prisma("migrate", "deploy").codigo).toBe(0);

    expect(await cierreDe(viva!)).toBeInstanceOf(Date);
    expect(await cierreDe(cerrada!)).toEqual(antes);
    expect(await cierreDe(vencida!)).toBeNull();
  }, PLAZO_MS);
});
