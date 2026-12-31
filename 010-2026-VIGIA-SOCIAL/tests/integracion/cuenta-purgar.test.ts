/** `cuenta:purgar` contra la base real: una transacción y una línea de auditoría por cada tanda que borró. */
import type { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { conMigrador } from "@/db/migrador";
import { conectar } from "./apoyo/conexiones";
import { comando, cuantas, foto, OPERADORA, proceso, PURGAR, sembrarCuentas, type EnTransaccion } from "./apoyo/cuentas";
import { vaciarBase } from "./apoyo/limpieza";

/** Una más que la tanda de la base (500 por tabla). */
const VENCIDOS = 501;

let arranque: PrismaClient;
let migrador: PrismaClient;

beforeAll(() => {
  arranque = conectar("ARRANQUE");
  migrador = conectar("MIGRADOR");
});

beforeEach(async () => {
  await vaciarBase(arranque);
  await sembrarCuentas(migrador);
  await migrador.$executeRawUnsafe(`INSERT INTO reto_gastado (huella, proposito, vence_en)
    SELECT sha256(convert_to(n::text, 'UTF8')), 'entrada', now() - interval '2 days'
    FROM generate_series(1, ${VENCIDOS}) AS n`);
});

afterAll(async () => {
  if (arranque) await vaciarBase(arranque);
  await Promise.all([arranque, migrador].map((db) => db?.$disconnect()));
});

const retos = () => cuantas(arranque, "reto_gastado");
const lineas = () =>
  arranque.$queryRaw<Array<{ usuario: string; actor: string; en: string }>>`
    SELECT usuario_id::text AS usuario, actor_id::text AS actor, en::text AS en
    FROM auditoria_cuenta WHERE accion = 'PURGA' ORDER BY en`;

describe("cuenta:purgar", () => {
  test("borra en dos tandas, con dos líneas del operador; repetirlo no agrega nada", async () => {
    expect(proceso(PURGAR)).toEqual({
      codigo: 0,
      salida: `${JSON.stringify({ borradas: VENCIDOS, quedan: false })}\n`,
      error: "",
    });
    expect(await retos()).toBe(0);
    const hechas = await lineas();
    expect(hechas.map((l) => [l.usuario, l.actor])).toEqual(Array(2).fill([OPERADORA.id, OPERADORA.id]));
    // La hora es la de la transacción: distinta en cada tanda.
    expect(new Set(hechas.map((l) => l.en)).size).toBe(2);

    const antes = await foto(arranque);
    expect((await comando(PURGAR)).resultado).toEqual({ borradas: 0, quedan: false });
    expect(await foto(arranque)).toBe(antes);
  });

  test("si falla la segunda tanda, la primera queda hecha", async () => {
    let tandas = 0;
    const fallaLaSegunda: EnTransaccion = (fn) => {
      const falla = (tandas += 1) === 2;
      return conMigrador(async (tx) => {
        const resultado = await fn(tx);
        if (falla) throw new Error("corte sembrado antes de confirmar");
        return resultado;
      });
    };

    await expect(comando(PURGAR, fallaLaSegunda)).rejects.toThrow(
      /^Se borraron 500 filas y se detuvo\. Repita el comando\.$/,
    );

    expect([await retos(), (await lineas()).length]).toEqual([VENCIDOS - 500, 1]);
    expect((await comando(PURGAR)).resultado).toEqual({ borradas: VENCIDOS - 500, quedan: false });
  });
});
