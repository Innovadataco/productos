/**
 * La 0011 sobre una base con datos: si algún correo ya guardado no cumple la forma nueva, falla diciendo cuántos son,
 * sin mostrar ninguno y sin cambiar nada; corregidos, se aplica. Se corren las migraciones REALES en una base aparte,
 * con vs010_migrador, hasta la 0010 y después la 0011. Datos inventados.
 */
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { crearBaseAparte, type BaseAparte } from "./apoyo/migraciones";

const NUEVA = "0011_usuario_correo_ascii";
const PLAZO_MS = 120_000;
// Los dos entraban con la forma anterior.
const NO_CUMPLEN = ["josé@ejemplo.example", "аna@ejemplo.example"];
const CUMPLE = "bien@ejemplo.example";

let base: BaseAparte;

beforeAll(async () => {
  base = await crearBaseAparte("migracion");
  base.copiar(/^00(0\d|10)_/);
}, PLAZO_MS);

afterAll(async () => {
  await base?.borrar();
});

describe("0011 sobre una base con datos", () => {
  test("con correos que no cumplen falla con su número, sin mostrarlos y sin cambiar nada", async () => {
    expect(base.prisma("migrate", "deploy").codigo).toBe(0);
    await base.comoMigrador(async (db) => {
      for (const correo of [...NO_CUMPLEN, CUMPLE]) await db.$executeRaw`INSERT INTO usuario (correo) VALUES (${correo})`;
    });

    base.copiar(new RegExp(`^${NUEVA}$`));
    const { codigo, salida } = base.prisma("migrate", "deploy");
    expect(codigo).not.toBe(0);
    expect(salida).toContain("0011: 2 correo(s) de usuario no cumplen la forma nueva");
    for (const correo of [...NO_CUMPLEN, CUMPLE]) expect(salida).not.toContain(correo);
    const columnas = await base.comoMigrador((db) =>
      db.$queryRaw<unknown[]>`SELECT 1 AS hay FROM information_schema.columns
        WHERE table_name = 'usuario' AND column_name = 'clave_hash'`,
    );
    expect(columnas).toHaveLength(1);
  }, PLAZO_MS);

  // En este punto el migrador no tiene política de UPDATE sobre usuario (llega con la 0012): los corrige el superusuario.
  test("corregidos los correos, se aplica", async () => {
    await base.comoArranque(async (db) => {
      for (const [i, correo] of NO_CUMPLEN.entries()) {
        const nuevo = `corregido${i}@ejemplo.example`;
        expect(await db.$executeRaw`UPDATE usuario SET correo = ${nuevo} WHERE correo = ${correo}`).toBe(1);
      }
    });
    expect(base.prisma("migrate", "resolve", "--rolled-back", NUEVA).codigo).toBe(0);
    expect(base.prisma("migrate", "deploy").codigo).toBe(0);
  }, PLAZO_MS);
});
