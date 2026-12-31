/** Permisos, aislamiento y restricciones de las tres tablas del gasto, con los roles reales. Datos inventados. */
import type { Prisma, PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { conectar } from "./apoyo/conexiones";
import { CLIENTE_A, CLIENTE_B, sembrarClientes, USUARIO } from "./apoyo/gasto";
import { vaciarBase } from "./apoyo/limpieza";
import { intentar, pasarARol, sinDejarRastro } from "./apoyo/transacciones";

const TABLAS = ["gasto_ciclo", "gasto_reserva", "x_estado"];
const INICIO = "2030-01-07T00:00:00Z";
const FIN = "2030-02-07T00:00:00Z";
const SIGUIENTE_FIN = "2030-03-07T00:00:00Z";

let arranque: PrismaClient;

const ciclo = (cliente: string, inicio = INICIO, fin = FIN, extra: [string, string] = ["", ""]) =>
  `INSERT INTO gasto_ciclo (cliente_id, servicio, inicio, fin, tope_propio_micro${extra[0]})
   VALUES ('${cliente}', 'x', '${inicio}', '${fin}', 100${extra[1]})`;
const reserva = (cliente: string) =>
  `INSERT INTO gasto_reserva (cliente_id, servicio, ciclo_inicio, dia, abierta_en, peor_micro, propio)
   VALUES ('${cliente}', 'x', '${INICIO}', '2030-01-08', '2030-01-08T01:00:00Z', 10, false)`;

beforeAll(() => {
  arranque = conectar("ARRANQUE");
});

beforeEach(async () => {
  await sembrarClientes(arranque);
  for (const cliente of [CLIENTE_A, CLIENTE_B]) {
    await arranque.$executeRawUnsafe(ciclo(cliente));
    await arranque.$executeRawUnsafe(reserva(cliente));
    await arranque.$executeRawUnsafe(`INSERT INTO x_estado (cliente_id) VALUES ('${cliente}')`);
  }
});

afterAll(async () => {
  if (arranque) await vaciarBase(arranque);
  await arranque?.$disconnect();
});

type Rol = "vs010_app" | "vs010_agente" | "vs010_ingreso";

/** Con el rol y el cliente A; todo se deshace. */
const como = <T>(rol: Rol, revisar: (tx: Prisma.TransactionClient) => Promise<T>) =>
  sinDejarRastro(arranque, [], async (tx) => {
    await pasarARol(tx, rol, { cliente: CLIENTE_A, usuario: rol === "vs010_app" ? USUARIO : "" });
    return revisar(tx);
  });
const prueba = (rol: Rol, sentencia: string) => como(rol, (tx) => intentar(tx, sentencia));

describe("aislamiento entre dos clientes", () => {
  test.each(TABLAS)("en %s cada rol ve solo lo de su cliente", async (tabla) => {
    for (const rol of ["vs010_app", "vs010_agente"] as const) {
      const filas = await como(rol, (tx) =>
        tx.$queryRawUnsafe<Array<{ cliente: string }>>(`SELECT cliente_id::text AS cliente FROM ${tabla}`),
      );
      expect(filas).toEqual([{ cliente: CLIENTE_A }]);
    }
  });

  test.each([
    ["gasto_ciclo", ciclo(CLIENTE_B, FIN, SIGUIENTE_FIN)],
    ["gasto_reserva", reserva(CLIENTE_B)],
    ["x_estado", `INSERT INTO x_estado (cliente_id) VALUES ('${CLIENTE_B}')`],
  ])("el agente no inserta en %s de otro cliente", async (_tabla, sentencia) => {
    expect((await prueba("vs010_agente", sentencia)).error).toMatch(/row-level security/);
  });

  test.each([
    "UPDATE gasto_ciclo SET total_micro = 0",
    "UPDATE gasto_reserva SET estado = 'liberada', cerrada_en = now()",
    "UPDATE x_estado SET fallas = 1",
  ])("el agente solo cambia lo suyo: %s", async (sentencia) => {
    expect(await prueba("vs010_agente", sentencia)).toEqual({ filas: 1, error: "" });
  });
});

describe("el agente", () => {
  test.each([
    ...TABLAS.map((tabla) => `DELETE FROM ${tabla}`),
    ...TABLAS.map((tabla) => `TRUNCATE ${tabla}`),
    "UPDATE gasto_ciclo SET previo_micro = 0",
    ciclo(CLIENTE_A, FIN, SIGUIENTE_FIN, [", previo_micro", ", 0"]),
    ciclo(CLIENTE_A, FIN, SIGUIENTE_FIN, [", total_micro", ", 0"]),
    `UPDATE gasto_ciclo SET fin = '${SIGUIENTE_FIN}'`,
    "UPDATE gasto_reserva SET peor_micro = 1",
    "UPDATE gasto_reserva SET dia = '2030-01-09'",
    "UPDATE gasto_reserva SET propio = true",
    `UPDATE x_estado SET cliente_id = '${CLIENTE_B}'`,
  ])("no puede: %s", async (sentencia) => {
    expect((await prueba("vs010_agente", sentencia)).error).toMatch(/permission denied/);
  });
});

describe("la web", () => {
  test.each([
    ...TABLAS.map((tabla) => `DELETE FROM ${tabla}`),
    ciclo(CLIENTE_A, FIN, SIGUIENTE_FIN),
    reserva(CLIENTE_A),
    `INSERT INTO x_estado (cliente_id) VALUES ('${CLIENTE_A}')`,
    "UPDATE gasto_ciclo SET total_micro = 0",
    "UPDATE gasto_ciclo SET previo_micro = 0",
    "UPDATE gasto_reserva SET estado = 'liberada'",
    "UPDATE x_estado SET fallas = 0",
    "SELECT * FROM gasto_reserva",
    "SELECT id FROM gasto_reserva",
    "SELECT abierta_en FROM gasto_reserva",
    "SELECT cerrada_en FROM gasto_reserva",
  ])("no puede: %s", async (sentencia) => {
    expect((await prueba("vs010_app", sentencia)).error).toMatch(/permission denied/);
  });

  test("lee lo que dice si el freno está puesto y cuánto lleva lo propio", async () => {
    const sentencia =
      "SELECT cliente_id, servicio, ciclo_inicio, dia, estado, peor_micro, costo_micro, propio FROM gasto_reserva";
    expect(await prueba("vs010_app", sentencia)).toEqual({ filas: 1, error: "" });
  });
});

describe("el día de cobro está cerrado para la web", () => {
  const alta = (clave: string) =>
    `INSERT INTO parametro (cliente_id, clave, valor, version, autor_id, motivo)
     VALUES ('${CLIENTE_A}', '${clave}', to_jsonb(7), 1, '${USUARIO}', 'prueba')`;

  test("la web no puede escribir «ciclo_x_dia»", async () => {
    expect((await prueba("vs010_app", alta("ciclo_x_dia"))).error).toMatch(/row-level security/);
  });

  test("y sí otro parámetro, con la misma sentencia", async () => {
    expect(await prueba("vs010_app", alta("tope_x_ciclo_microusd"))).toEqual({ filas: 1, error: "" });
  });

  test("tampoco puede cambiar ni borrar una fila que ya esté", async () => {
    for (const sentencia of ["UPDATE parametro SET clave = 'ciclo_x_dia'", "DELETE FROM parametro"]) {
      expect((await prueba("vs010_app", sentencia)).error).toMatch(/permission denied/);
    }
  });
});

describe("el tope de lo propio fijado en un ciclo", () => {
  test("el agente puede bajarlo", async () => {
    expect(await prueba("vs010_agente", "UPDATE gasto_ciclo SET tope_propio_micro = 99")).toEqual({
      filas: 1,
      error: "",
    });
  });

  test("ni el agente lo sube", async () => {
    const { error } = await prueba("vs010_agente", "UPDATE gasto_ciclo SET tope_propio_micro = 101");
    expect(error).toMatch(/no sube/);
  });
});

describe("el ingreso", () => {
  test.each(TABLAS)("no lee %s", async (tabla) => {
    expect((await prueba("vs010_ingreso", `SELECT 1 FROM ${tabla}`)).error).toMatch(/permission denied/);
  });
});

/** El error de una sentencia del superusuario tras preparar otras; se deshace. */
const error = async (sentencia: string, antes: string[] = []) =>
  (await sinDejarRastro(arranque, antes, (tx) => intentar(tx, sentencia))).error;
const cerrar = "UPDATE gasto_reserva SET estado = 'dudosa', cerrada_en = now()";

describe("lo que la base no admite, tampoco al superusuario", () => {
  test.each([
    "UPDATE gasto_reserva SET estado = 'abierta', cerrada_en = NULL",
    "UPDATE gasto_reserva SET estado = 'liberada'",
    "UPDATE gasto_reserva SET cerrada_en = now()",
  ])("lo cerrado no cambia ni se reabre: %s", async (sentencia) => {
    expect(await error(sentencia, [cerrar])).toMatch(/una reserva cerrada no cambia/);
  });

  test("de una abierta no cambia lo inmutable", async () => {
    for (const cambio of ["peor_micro = 1", "propio = true"]) {
      expect(await error(`UPDATE gasto_reserva SET ${cambio}`)).toMatch(/una reserva cerrada no cambia/);
    }
  });

  test.each([
    ["UPDATE gasto_reserva SET estado = 'confirmada', cerrada_en = now()", /gasto_reserva_segun_estado/],
    ["UPDATE gasto_reserva SET estado = 'confirmada', costo_micro = -1, cerrada_en = now()", /gasto_reserva_segun_estado/],
    ["UPDATE gasto_reserva SET estado = 'liberada', costo_micro = 1, cerrada_en = now()", /gasto_reserva_segun_estado/],
    ["UPDATE gasto_reserva SET costo_micro = 1", /gasto_reserva_segun_estado/],
    ["UPDATE gasto_ciclo SET total_micro = -1", /gasto_ciclo_total_valido/],
    ["UPDATE gasto_ciclo SET tope_propio_micro = -1", /gasto_ciclo_tope_propio_valido/],
    ["UPDATE gasto_ciclo SET tope_propio_micro = 101", /no sube/],
    [ciclo(CLIENTE_A, FIN, "2030-02-20T00:00:00Z"), /gasto_ciclo_duracion/],
    [ciclo(CLIENTE_A, FIN, "2030-05-07T00:00:00Z"), /gasto_ciclo_duracion/],
    [ciclo(CLIENTE_A, "2030-02-07T01:00:00Z", "2030-03-09T00:00:00Z"), /gasto_ciclo_a_medianoche/],
    ["UPDATE x_estado SET fallas = 1001", /x_estado_fallas_validas/],
    ["UPDATE x_estado SET motivo = 'otro'", /x_estado_motivo_valido/],
    ["UPDATE x_estado SET freno_dia = '2030-01-08'", /x_estado_freno_entero/],
  ])("%s", async (sentencia, motivo) => {
    expect(await error(sentencia)).toMatch(motivo);
  });

  // Con total de sobra, lo único que puede fallar es el CHECK del previo.
  test("un previo negativo no entra", async () => {
    const antes = ["UPDATE gasto_ciclo SET total_micro = 10"];
    expect(await error("UPDATE gasto_ciclo SET previo_micro = -1", antes)).toMatch(/gasto_ciclo_previo_valido/);
  });

  test("el costo confirmado puede pasar del peor caso", async () => {
    expect(await error("UPDATE gasto_reserva SET estado = 'confirmada', costo_micro = 99, cerrada_en = now()")).toBe("");
  });
});

describe("el previo al nacer un ciclo", () => {
  const filas = (tx: Prisma.TransactionClient) =>
    tx.$queryRawUnsafe<Array<{ total: bigint; previo: bigint | null }>>(
      `SELECT total_micro AS total, previo_micro AS previo FROM gasto_ciclo WHERE cliente_id = '${CLIENTE_A}' ORDER BY inicio`,
    );

  test("un valor explícito se conserva y entra en el total", async () => {
    const alta = ciclo(CLIENTE_A, FIN, SIGUIENTE_FIN, [", previo_micro", ", 500"]);
    expect((await sinDejarRastro(arranque, alta, filas))[1]).toEqual({ total: 500n, previo: 500n });
  });

  test("registrarlo después suma al total, y corregirlo solo suma la diferencia", async () => {
    const pasos = ["UPDATE gasto_ciclo SET previo_micro = 500", "UPDATE gasto_ciclo SET previo_micro = 700"];
    expect(await sinDejarRastro(arranque, pasos, filas)).toEqual([{ total: 700n, previo: 700n }]);
  });

  test("el registro de otro cliente no cuenta", async () => {
    const pasos = [
      `UPDATE gasto_ciclo SET previo_micro = 0 WHERE cliente_id = '${CLIENTE_B}'`,
      ciclo(CLIENTE_A, FIN, SIGUIENTE_FIN),
    ];
    expect((await sinDejarRastro(arranque, pasos, filas))[1]).toEqual({ total: 0n, previo: null });
  });
});
