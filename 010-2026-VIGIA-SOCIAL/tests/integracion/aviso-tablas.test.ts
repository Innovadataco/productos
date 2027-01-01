/** Lo que cada rol puede y no puede en las tablas de avisos, y lo que la base cuida sola. Datos inventados. */
import type { Prisma, PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import {
  A, ADMIN, AJENA, B, comoRol, DOBLE, DOBLE_EN_A, filasDe, forzar, HUELLA, OTRA, type Quien, sembrarAvisos, SOBRE, uuid,
} from "./apoyo/avisos";
import { conectar } from "./apoyo/conexiones";
import { vaciarBase } from "./apoyo/limpieza";
import { intentar, pasarARol } from "./apoyo/transacciones";

const SIN_PERMISO = /42501|permission denied|row-level security/;
const TODAS = [
  ...filasDe(DOBLE_EN_A, 1),
  ...filasDe({ cliente: A.id, usuario: OTRA }, 2),
  ...filasDe({ cliente: B.id, usuario: AJENA }, 3),
  // La misma persona en otro cliente: sin ella, el filtro por cliente no se prueba.
  ...filasDe({ cliente: B.id, usuario: DOBLE }, 4),
];

let arranque: PrismaClient;

beforeAll(async () => {
  arranque = conectar("ARRANQUE");
  await sembrarAvisos(arranque);
});

afterAll(async () => {
  if (arranque) await vaciarBase(arranque);
  await arranque?.$disconnect();
});

type Revision = (tx: Prisma.TransactionClient) => Promise<void>;

const comoWeb = (sembrar: string[], revisar: Revision, quien: Quien = DOBLE_EN_A) =>
  comoRol(arranque, "vs010_app", quien, sembrar, revisar);

const aceptar = (id: string, cliente: string = A.id, usuario: string = DOBLE, version = 1) =>
  `INSERT INTO aviso_aceptacion (id, cliente_id, usuario_id, texto_version)
    VALUES ('${id}', '${cliente}', '${usuario}', ${version})`;

const pedir = (id: string, aceptacion: string, sobre = SOBRE, cliente: string = A.id, usuario: string = DOBLE) =>
  `INSERT INTO aviso_solicitud (id, cliente_id, usuario_id, aceptacion_id, numero_sobre, llave_version)
    VALUES ('${id}', '${cliente}', '${usuario}', '${aceptacion}', ${sobre}, ${sobre === "NULL" ? "NULL" : "1"})`;

const intento = (solicitud: string, cliente: string = A.id, usuario: string = DOBLE) =>
  `INSERT INTO aviso_intento (id, cliente_id, usuario_id, solicitud_id, codigo_huella)
    VALUES ('${uuid(9)}', '${cliente}', '${usuario}', '${solicitud}', ${HUELLA("c")})`;

describe("la web no lee de vuelta el número ni las huellas", () => {
  test.each([
    "SELECT numero_sobre FROM aviso_solicitud",
    "SELECT numero_huella FROM aviso_solicitud",
    "SELECT codigo_huella FROM aviso_solicitud",
    "SELECT llave_version FROM aviso_solicitud",
    "SELECT * FROM aviso_solicitud",
    "SELECT id FROM aviso_intento",
    "SELECT numero_sobre FROM aviso_destino",
    "SELECT numero_huella FROM aviso_destino",
    "SELECT * FROM aviso_destino",
    "SELECT id FROM aviso_aceptacion",
    "SELECT id FROM aviso_despedida",
    "SELECT id FROM aviso_tope",
  ])("%s", async (sql) => {
    await comoWeb(TODAS, async (tx) => {
      expect((await intentar(tx, sql)).error).toMatch(SIN_PERMISO);
    });
  });
});

describe("una web comprometida no escribe el estado ni el destino", () => {
  test.each([
    "UPDATE aviso_solicitud SET estado = 'confirmada'",
    "UPDATE aviso_solicitud SET restantes = 5",
    "UPDATE aviso_intento SET evaluado_en = now()",
    `INSERT INTO aviso_destino (cliente_id, usuario_id) VALUES ('${A.id}', '${DOBLE}')`,
    "UPDATE aviso_destino SET ultimos = '99'",
    "UPDATE aviso_destino SET numero_sobre = '{}'::jsonb",
    "DELETE FROM aviso_destino",
    "DELETE FROM aviso_solicitud",
    "DELETE FROM aviso_intento",
    "DELETE FROM aviso_despedida",
    "UPDATE aviso_aceptacion SET texto = 'otro'",
    "DELETE FROM aviso_aceptacion",
    `INSERT INTO aviso_aceptacion (id, cliente_id, usuario_id, texto_version, texto)
      VALUES ('${uuid(9)}', '${A.id}', '${DOBLE}', 1, 'otro')`,
    `INSERT INTO aviso_solicitud (id, cliente_id, usuario_id, estado) VALUES ('${uuid(9)}', '${A.id}', '${DOBLE}', 'enviada')`,
    `INSERT INTO aviso_intento (id, cliente_id, usuario_id, solicitud_id, codigo_huella, evaluado_en)
      VALUES ('${uuid(9)}', '${A.id}', '${DOBLE}', '${uuid(201)}', ${HUELLA("c")}, now())`,
  ])("%s", async (sql) => {
    await comoWeb(TODAS, async (tx) => {
      expect((await intentar(tx, sql)).error).toMatch(SIN_PERMISO);
    });
  });

  test("solo cambia el horario, y solo el de su propio destino", async () => {
    await comoWeb(TODAS, async (tx) => {
      const r = await intentar(tx, "UPDATE aviso_destino SET horario_desde = '06:00', horario_hasta = '22:00'");
      expect(r).toEqual({ filas: 1, error: "" });
    });
  });
});

describe("el agente no tiene ninguna tabla", () => {
  test.each(["aceptacion", "solicitud", "intento", "destino", "despedida", "tope"])("aviso_%s", async (tabla) => {
    await comoRol(arranque, "vs010_agente", DOBLE_EN_A, TODAS, async (tx) => {
      expect((await intentar(tx, `SELECT 1 FROM aviso_${tabla}`)).error).toMatch(SIN_PERMISO);
      expect((await intentar(tx, `DELETE FROM aviso_${tabla}`)).error).toMatch(SIN_PERMISO);
    });
  });
});

describe("cliente cruzado y otra persona del mismo cliente", () => {
  test.each(["aviso_solicitud", "aviso_intento", "aviso_destino"])("en %s la web ve solo lo de la sesión", async (tabla) => {
    // Los intentos la web no los lee: con el permiso devuelto, la política sigue siendo la segunda barrera.
    await comoWeb([...TODAS, `GRANT SELECT (cliente_id, usuario_id) ON ${tabla} TO vs010_app`], async (tx) => {
      const sql = `SELECT usuario_id::text AS u, cliente_id::text AS c FROM ${tabla}`;
      expect(await tx.$queryRawUnsafe(sql)).toEqual([{ u: DOBLE, c: A.id }]);
    });
  });

  test.each([
    ["otro cliente", B.id, DOBLE],
    ["otra persona", A.id, OTRA],
  ])("no escribe a nombre de %s", async (_caso, cliente, usuario) => {
    await comoWeb(TODAS, async (tx) => {
      for (const sql of [aceptar(uuid(9), cliente, usuario), intento(uuid(201), cliente, usuario)]) {
        expect((await intentar(tx, sql)).error, sql).toMatch(/row-level security/);
      }
    });
  });

  test.each([
    ["otro cliente", B.id, DOBLE],
    ["otra persona", A.id, OTRA],
  ])("la solicitud a nombre de %s la niega la política, no solo el disparador", async (_caso, cliente, usuario) => {
    await comoRol(arranque, null, DOBLE_EN_A, [], async (tx) => {
      // La aceptación es de esta transacción y de ese dueño: solo la política puede negarla.
      await tx.$executeRawUnsafe(aceptar(uuid(9), cliente, usuario));
      await pasarARol(tx, "vs010_app", DOBLE_EN_A);
      expect((await intentar(tx, pedir(uuid(8), uuid(9), SOBRE, cliente, usuario))).error).toMatch(/row-level security/);
    });
  });

  test("no cambia el horario de otra persona", async () => {
    await comoWeb(filasDe({ cliente: A.id, usuario: OTRA }, 2), async (tx) => {
      const r = await intentar(tx, "UPDATE aviso_destino SET horario_desde = '06:00', horario_hasta = '22:00'");
      expect(r).toEqual({ filas: 0, error: "" });
    });
  });

  test("el administrador de IDC que no es miembro no escribe", async () => {
    await comoWeb([], async (tx) => {
      expect((await intentar(tx, aceptar(uuid(9), A.id, ADMIN))).error).toMatch(/row-level security/);
    }, { cliente: A.id, usuario: ADMIN });
  });

  test("un intento no se cuelga de la solicitud de otra persona", async () => {
    await comoWeb(TODAS, async (tx) => {
      expect((await intentar(tx, intento(uuid(202)))).error).toMatch(/aviso_intento_solicitud_fkey/);
    });
  });
});

const NUEVA = "SELECT texto, aceptada_en >= transaction_timestamp() AS ahora FROM aviso_aceptacion";

describe("la aceptación", () => {
  test("la base copia el texto de la versión y pone la hora", async () => {
    await comoWeb([], async (tx) => {
      await tx.$executeRawUnsafe(aceptar(uuid(9)));
      await tx.$executeRawUnsafe("RESET SESSION AUTHORIZATION");
      expect(await tx.$queryRawUnsafe(NUEVA)).toEqual([{
        texto: [
          "¿A qué número le escribo?",
          "Al continuar, acepta que Vigía le escriba por WhatsApp. Lo puede apagar cuando quiera.",
          "Su celular, con WhatsApp",
          "Enviarme un código",
        ].join("\n"),
        ahora: true,
      }]);
    });
  });

  test("una versión desconocida no se acepta", async () => {
    await comoWeb([], async (tx) => {
      expect((await intentar(tx, aceptar(uuid(9), A.id, DOBLE, 2))).error).toMatch(/versión del texto/);
    });
  });

  test.each(["vs010_migrador", null] as const)("no se cambia, no se borra ni se vacía (%s)", async (rol) => {
    await comoRol(arranque, rol, DOBLE_EN_A, TODAS, async (tx) => {
      for (const sql of [
        "UPDATE aviso_aceptacion SET texto = 'otro'",
        "DELETE FROM aviso_aceptacion",
        "TRUNCATE aviso_aceptacion CASCADE",
      ]) {
        expect((await intentar(tx, sql)).error, sql).toMatch(/aceptación no se/);
      }
    });
  });

  test.each([
    ["usuario", `UPDATE usuario SET estado = 'baja' WHERE id = '${DOBLE}'`],
    ["cliente", `UPDATE cliente SET estado = 'baja' WHERE id = '${A.id}'`],
  ])("solo se borra con el %s ya de baja", async (_caso, baja) => {
    const sola = filasDe(DOBLE_EN_A, 1).slice(0, 1);
    await comoRol(arranque, null, DOBLE_EN_A, [...sola, baja], async (tx) => {
      expect((await intentar(tx, "UPDATE aviso_aceptacion SET texto = 'otro'")).error).toMatch(/aceptación no se/);
      expect(await intentar(tx, "DELETE FROM aviso_aceptacion")).toEqual({ filas: 1, error: "" });
    });
  });
});

const SOLICITUDES = `SELECT id::text AS id, estado, restantes::int AS restantes, ultimos, numero_sobre IS NOT NULL AS sobre,
  codigo_huella IS NOT NULL AS codigo, numero_huella IS NOT NULL AS huella FROM aviso_solicitud ORDER BY pedida_en`;

const fila = (id: string, estado: string, ultimos: string | null, sobre: boolean) =>
  ({ id, estado, restantes: 5, ultimos, sobre, codigo: false, huella: false });

describe("la solicitud", () => {
  test("la de la web nace pedida, con 5 intentos y sin huellas", async () => {
    await comoWeb([], async (tx) => {
      await tx.$executeRawUnsafe(aceptar(uuid(9)));
      await tx.$executeRawUnsafe(pedir(uuid(8), uuid(9)));
      await tx.$executeRawUnsafe("RESET SESSION AUTHORIZATION");
      expect(await tx.$queryRawUnsafe(SOLICITUDES)).toEqual([fila(uuid(8), "pedida", null, true)]);
    });
  });

  test("anula la abierta, le borra sobre y huellas, y sin número copia el suyo", async () => {
    await comoWeb(filasDe(DOBLE_EN_A, 1), async (tx) => {
      await tx.$executeRawUnsafe(aceptar(uuid(9)));
      await tx.$executeRawUnsafe(pedir(uuid(8), uuid(9), "NULL"));
      await tx.$executeRawUnsafe("RESET SESSION AUTHORIZATION");
      expect(await tx.$queryRawUnsafe(SOLICITUDES)).toEqual([
        fila(uuid(201), "anulada", "12", false),
        fila(uuid(8), "pedida", "12", true),
      ]);
    });
  });

  test("sin número y sin ninguno anterior, se niega", async () => {
    await comoWeb([], async (tx) => {
      await tx.$executeRawUnsafe(aceptar(uuid(9)));
      expect((await intentar(tx, pedir(uuid(8), uuid(9), "NULL"))).error).toMatch(/aviso_sin_numero/);
    });
  });

  // Por la transacción y no por la hora: el reloj del servidor puede retroceder.
  test.each(["- interval '1 hour'", "+ interval '1 hour'"])(
    "una aceptación de otra transacción no sirve, diga la hora que diga (now() %s)", async (cuando) => {
      const vieja = filasDe(DOBLE_EN_A, 1)[0]!.replace("now())", `now() ${cuando})`);
      expect(vieja).toContain(cuando);
      await forzar(arranque, vieja);
      try {
        await comoWeb([], async (tx) => {
          expect((await intentar(tx, pedir(uuid(8), uuid(101)))).error).toMatch(/aceptación nueva/);
        });
      } finally {
        await forzar(arranque, "DELETE FROM aviso_aceptacion");
      }
    });

  test("la de esta transacción sirve aunque su hora quede antes del inicio", async () => {
    await comoWeb([], async (tx) => {
      await tx.$executeRawUnsafe(aceptar(uuid(9)));
      await tx.$executeRawUnsafe("RESET SESSION AUTHORIZATION");
      await tx.$executeRawUnsafe("SET LOCAL session_replication_role = replica");
      expect(await tx.$executeRawUnsafe("UPDATE aviso_aceptacion SET aceptada_en = now() - interval '150 milliseconds'")).toBe(1);
      await tx.$executeRawUnsafe("SET LOCAL session_replication_role = origin");
      await pasarARol(tx, "vs010_app", DOBLE_EN_A);
      expect(await intentar(tx, pedir(uuid(8), uuid(9)))).toEqual({ filas: 1, error: "" });
    });
  });

  test("la que carga el comando nace por aceptar y sin aceptación", async () => {
    await comoRol(arranque, "vs010_migrador", DOBLE_EN_A, [], async (tx) => {
      await tx.$executeRawUnsafe(`INSERT INTO aviso_solicitud
        (id, cliente_id, usuario_id, numero_sobre, llave_version, ultimos, estado)
        VALUES ('${uuid(8)}', '${A.id}', '${DOBLE}', ${SOBRE}, 1, '34', 'confirmada')`);
      expect(await tx.$queryRawUnsafe("SELECT estado, ultimos, aceptacion_id FROM aviso_solicitud"))
        .toEqual([{ estado: "por_aceptar", ultimos: "34", aceptacion_id: null }]);
    });
  });

  test("no cambian sus dueños y el sobre solo se borra", async () => {
    await comoRol(arranque, "vs010_migrador", DOBLE_EN_A, TODAS, async (tx) => {
      for (const sql of [
        `UPDATE aviso_solicitud SET usuario_id = '${OTRA}' WHERE id = '${uuid(201)}'`,
        `UPDATE aviso_solicitud SET aceptacion_id = '${uuid(102)}' WHERE id = '${uuid(201)}'`,
        `UPDATE aviso_solicitud SET numero_sobre = '{}'::jsonb WHERE id = '${uuid(201)}'`,
        `UPDATE aviso_destino SET usuario_id = '${ADMIN}' WHERE usuario_id = '${DOBLE}'`,
      ]) {
        expect((await intentar(tx, sql)).error, sql).toMatch(/no cambia/);
      }
    });
  });
});

describe("la base no admite filas imposibles", () => {
  const solicitud = (cambio: string) => `UPDATE aviso_solicitud SET ${cambio} WHERE id = '${uuid(201)}'`;
  const destino = (cambio: string) => `UPDATE aviso_destino SET ${cambio} WHERE usuario_id = '${DOBLE}'`;
  const GRANDE = "jsonb_build_object('ct', repeat('x', 1100))";

  test.each([
    ["aviso_solicitud_huellas", solicitud("numero_huella = '\\x00'")],
    ["aviso_solicitud_ultimos", solicitud("ultimos = '123'")],
    ["aviso_solicitud_restantes", solicitud("restantes = 6")],
    ["aviso_solicitud_plazo", solicitud("vence_en = vence_en + interval '1 second'")],
    ["aviso_solicitud_codigo_solo_enviada", solicitud("estado = 'agotada'")],
    ["aviso_solicitud_estado", solicitud("estado = 'otro', codigo_huella = NULL")],
    ["aviso_destino_ultimos", destino("ultimos = 'ab'")],
    ["aviso_destino_huella", destino("numero_huella = '\\x00'")],
    ["aviso_destino_sobre", destino(`numero_sobre = ${GRANDE}`)],
    ["aviso_destino_horario", destino("horario_desde = '22:00', horario_hasta = '06:00'")],
    ["aviso_destino_horario", destino("horario_desde = '06:00'")],
    ["aviso_despedida_plazo", "UPDATE aviso_despedida SET vence_en = creada_en + interval '25 hours'"],
  ])("%s", async (restriccion, sql) => {
    await comoRol(arranque, null, DOBLE_EN_A, TODAS, async (tx) => {
      expect((await intentar(tx, sql)).error).toContain(restriccion);
    });
  });

  test("un destino no existe sin aceptación", async () => {
    await comoRol(arranque, null, DOBLE_EN_A, TODAS, async (tx) => {
      expect((await intentar(tx, destino("aceptacion_id = NULL"))).error).toMatch(/23502|null value/);
    });
  });
});

test("las bajas y las consultas por persona o cliente tienen índice", async () => {
  const filas = await arranque.$queryRawUnsafe<Array<{ primera: string }>>(
    `SELECT c.relname || '.' || a.attname AS primera FROM pg_index AS i JOIN pg_class AS c ON c.oid = i.indrelid
      JOIN pg_attribute AS a ON a.attrelid = c.oid AND a.attnum = i.indkey[0] WHERE c.relname LIKE 'aviso\\_%'`);
  const indices = filas.map((f) => f.primera);
  for (const columna of ["destino.usuario_id", "destino.cliente_id", "despedida.usuario_id", "despedida.cliente_id",
    "aceptacion.usuario_id", "aceptacion.cliente_id"]) {
    expect(indices).toContain(`aviso_${columna}`);
  }
});
