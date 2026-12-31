/** La baja borra todo lo leído o no se confirma. Con el comando real, su plazo y el conteo como superusuario. */
import type { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { bajaEnTransaccion } from "@/comandos/baja";
import { conMigrador } from "@/db/migrador";
import { conectar } from "./apoyo/conexiones";
import { CLIENTE_A, CLIENTE_B, sembrarClientes } from "./apoyo/gasto";
import { contarLectura, sembrarLectura, TABLAS_DE_LECTURA } from "./apoyo/lectura";
import { vaciarBase } from "./apoyo/limpieza";
import { intentar, pasarARol, sinDejarRastro } from "./apoyo/transacciones";

const PROPIAS = 3_200;
const NADA = Object.fromEntries(TABLAS_DE_LECTURA.map((t) => [t, 0]));

let arranque: PrismaClient;

beforeAll(() => {
  arranque = conectar("ARRANQUE");
});

beforeEach(async () => {
  await sembrarClientes(arranque);
  // Todo cliente nace con su llave: sin ella la baja se niega.
  await arranque.$executeRawUnsafe(
    `INSERT INTO llave_cliente (cliente_id, version, sobre, kid_maestra) VALUES ('${CLIENTE_A}', 1, '{}', 'ficticia')`,
  );
  await sembrarLectura(arranque, CLIENTE_A, { propias: PROPIAS, menciones: 200 });
  await sembrarLectura(arranque, CLIENTE_B, { propias: 3, menciones: 2 });
}, 60_000);

afterAll(async () => {
  if (arranque) await vaciarBase(arranque);
  await arranque?.$disconnect();
});

const estado = async () => {
  const [fila] = await arranque.$queryRawUnsafe<Array<{ estado: string }>>(
    `SELECT estado FROM cliente WHERE id = '${CLIENTE_A}'`,
  );
  return fila!.estado;
};

describe("la baja", () => {
  test("con 3.200 propias y 8 días de cifras cabe en el plazo y no deja una fila", async () => {
    const otro = await contarLectura(arranque, CLIENTE_B);
    await conMigrador((tx) => bajaEnTransaccion(tx, CLIENTE_A));
    expect(await estado()).toBe("baja");
    expect(await contarLectura(arranque, CLIENTE_A)).toEqual(NADA);
    expect(await contarLectura(arranque, CLIENTE_B)).toEqual(otro);
  });

  test("si algo no se puede borrar, la baja no se confirma", async () => {
    const r = await sinDejarRastro(arranque, "DROP POLICY publicacion_huella_migrador_borra ON publicacion_huella", async (tx) => {
      await pasarARol(tx, "vs010_migrador");
      return intentar(tx, `UPDATE cliente SET estado = 'baja', baja_en = now() WHERE id = '${CLIENTE_A}'`);
    });
    expect(r.error).toMatch(/la baja no se confirma/);
    expect(await estado()).toBe("activo");
  });
});
