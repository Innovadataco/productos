/**
 * Las tablas `sesion` y `auditoria_cuenta`: los topes los pone la base, una sesión no se alarga ni se reabre, la baja
 * de un usuario las cierra y ningún rol de servicio las toca. Con los roles reales y datos inventados.
 */
import { Prisma, type PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { conectar } from "./apoyo/conexiones";
import { problemasDeInmutabilidad } from "./apoyo/inmutabilidad";
import { vaciarBase } from "./apoyo/limpieza";
import {
  huellasDeCuenta,
  INACTIVIDAD_MAXIMA_MIN,
  sembrarSesion,
  sesionesDe,
  VIDA_MAXIMA_MIN,
} from "./apoyo/sesiones";
import { intentar, pasarARol, sinDejarRastro } from "./apoyo/transacciones";

const uuidDe = (digito: string): string => [8, 4, 4, 4, 12].map((largo) => digito.repeat(largo)).join("-");
const CLIENTE = uuidDe("c");
const USUARIO = uuidDe("f");
const OTRO = uuidDe("9");

let arranque: PrismaClient;
let migrador: PrismaClient;
let app: PrismaClient;
let agente: PrismaClient;
let ingreso: PrismaClient;

beforeAll(() => {
  arranque = conectar("ARRANQUE");
  migrador = conectar("MIGRADOR");
  app = conectar("APP", 1);
  agente = conectar("AGENTE", 1);
  ingreso = conectar("INGRESO", 1);
});

beforeEach(async () => {
  await vaciarBase(arranque);
  for (const sentencia of [
    `INSERT INTO cliente (id, nombre) VALUES ('${CLIENTE}', 'Cliente Ficticio de sesiones')`,
    `INSERT INTO usuario (id, correo) VALUES ('${USUARIO}', 'uno@ejemplo.example'), ('${OTRO}', 'otro@ejemplo.example')`,
  ]) {
    await migrador.$executeRawUnsafe(sentencia);
  }
});

afterAll(async () => {
  if (arranque) await vaciarBase(arranque);
  await Promise.all([arranque, migrador, app, agente, ingreso].map((db) => db?.$disconnect()));
});

describe("topes de una sesión", () => {
  const sembrar = (cambios: Partial<Parameters<typeof sembrarSesion>[1]>) =>
    sembrarSesion(migrador, { usuario: USUARIO, ...cambios });

  test("8 horas de vida y 30 minutos de inactividad entran", async () => {
    await sembrar({ vida: VIDA_MAXIMA_MIN, inactividad: INACTIVIDAD_MAXIMA_MIN });
    expect(await sesionesDe(arranque, USUARIO)).toHaveLength(1);
  });

  test.each([
    ["un minuto más de vida", { vida: VIDA_MAXIMA_MIN + 1 }, "sesion_vida_tope"],
    ["vida cero", { vida: 0 }, "sesion_vida_positiva"],
    ["vida negativa", { vida: -1 }, "sesion_vida_positiva"],
    ["un minuto más de inactividad", { inactividad: INACTIVIDAD_MAXIMA_MIN + 1 }, "sesion_inactividad_tope"],
    ["inactividad cero", { inactividad: 0 }, "sesion_inactividad_minima"],
    ["una huella de 31 bytes", { huella: Buffer.alloc(31, 1) }, "sesion_huella_32"],
    ["una huella de 33 bytes", { huella: Buffer.alloc(33, 1) }, "sesion_huella_32"],
    // Lo que ocupa un token sin convertir en huella.
    ["un token en lugar de su huella", { huella: Buffer.from("t".repeat(43)) }, "sesion_huella_32"],
  ])("%s no entra", async (_caso, cambios, restriccion) => {
    await expect(sembrar(cambios)).rejects.toThrow(restriccion);
  });

  test("dos sesiones no comparten huella", async () => {
    const huella = await sembrar({});
    await expect(sembrar({ huella })).rejects.toThrow(/23505|already exists|Unique/);
  });
});

/** Todo lo que alargaría o reabriría una sesión. */
const PROHIBIDOS = [
  "id = gen_random_uuid()",
  `usuario_id = '${OTRO}'`,
  "creada_en = creada_en + interval '1 minute'",
  "vence_en = vence_en + interval '1 minute'",
  "vence_en = vence_en - interval '1 minute'",
  "inactividad_min = inactividad_min - 1",
  "cerrada_en = NULL",
  "ultimo_uso = ultimo_uso - interval '1 second'",
];

/** Como el dueño de la tabla y como el superusuario: el disparador no distingue. */
async function problemasDeAlargar(db: PrismaClient, mutaciones: string[] = []): Promise<string[]> {
  return sinDejarRastro(db, mutaciones, async (tx) => {
    await sembrarSesion(tx, { usuario: USUARIO, creadaHace: 10, usoHace: 5, cerrada: true });
    const problemas: string[] = [];
    for (const rol of ["vs010_migrador", "superusuario"] as const) {
      if (rol !== "superusuario") await pasarARol(tx, rol);
      for (const cambio of PROHIBIDOS) {
        const { error } = await intentar(tx, `UPDATE sesion SET ${cambio}`);
        if (!/no se alarga ni se reabre/.test(error)) problemas.push(`${rol}: ${cambio}`);
      }
      await tx.$executeRawUnsafe("RESET SESSION AUTHORIZATION");
    }
    return problemas;
  });
}

describe("una sesión no se alarga ni se reabre", () => {
  test("ni el dueño ni el superusuario cambian lo que la limita", async () => {
    expect(await problemasDeAlargar(arranque)).toEqual([]);
  });

  test("mutación: sin el disparador, todo eso se puede y la revisión lo ve", async () => {
    const problemas = await problemasDeAlargar(arranque, ["ALTER TABLE sesion DISABLE TRIGGER sesion_sin_alargar"]);
    expect(problemas).toEqual(
      ["vs010_migrador", "superusuario"].flatMap((rol) => PROHIBIDOS.map((cambio) => `${rol}: ${cambio}`)),
    );
  });

  test("lo que sí cambia: la huella, el cliente activo, el último uso y el cierre", async () => {
    await sembrarSesion(migrador, { usuario: USUARIO, creadaHace: 10 });
    const cambios = `huella = decode(repeat('ab', 32), 'hex'), cliente_activo = '${CLIENTE}', ultimo_uso = now()`;
    expect(await migrador.$executeRawUnsafe(`UPDATE sesion SET ${cambios}`)).toBe(1);
    expect(await migrador.$executeRawUnsafe("UPDATE sesion SET cerrada_en = now()")).toBe(1);
  });
});

describe("la baja de un usuario cierra sus sesiones", () => {
  const darDeBaja = () => migrador.$executeRawUnsafe(`UPDATE usuario SET estado = 'baja' WHERE id = '${USUARIO}'`);
  const cerradas = async (usuario: string) => (await sesionesDe(arranque, usuario)).map((s) => s.cerrada !== null);

  beforeEach(async () => {
    await sembrarSesion(migrador, { usuario: OTRO });
  });

  test("cierra las vivas, deja una sola huella y no toca las de otro", async () => {
    await sembrarSesion(migrador, { usuario: USUARIO, creadaHace: 2 });
    await sembrarSesion(migrador, { usuario: USUARIO, creadaHace: 1 });
    await darDeBaja();
    expect(await cerradas(USUARIO)).toEqual([true, true]);
    expect(await cerradas(OTRO)).toEqual([false]);
    expect(await huellasDeCuenta(arranque)).toEqual([
      { usuario: USUARIO, sesion: null, accion: "SESIONES_CERRADAS_POR_BAJA" },
    ]);
  });

  test("al reactivarlo no reviven", async () => {
    await sembrarSesion(migrador, { usuario: USUARIO });
    await darDeBaja();
    await migrador.$executeRawUnsafe(`UPDATE usuario SET estado = 'activo' WHERE id = '${USUARIO}'`);
    expect(await cerradas(USUARIO)).toEqual([true]);
  });

  test("sin ninguna abierta y sin vencer, no deja huella; repetir la baja tampoco", async () => {
    await sembrarSesion(migrador, { usuario: USUARIO, cerrada: true });
    await sembrarSesion(migrador, { usuario: USUARIO, creadaHace: VIDA_MAXIMA_MIN + 1 });
    await darDeBaja();
    await darDeBaja();
    expect(await huellasDeCuenta(arranque)).toEqual([]);
  });

  test("sin cambiar el estado no se cierra nada", async () => {
    await sembrarSesion(migrador, { usuario: USUARIO });
    await migrador.$executeRawUnsafe(`UPDATE usuario SET estado = 'activo' WHERE id = '${USUARIO}'`);
    expect(await cerradas(USUARIO)).toEqual([false]);
  });
});

describe("la baja de un usuario solo va en READ COMMITTED", () => {
  // En otro nivel la foto es la del inicio: podría no ver una sesión recién abierta, que reviviría al reactivar.
  test.each([
    Prisma.TransactionIsolationLevel.RepeatableRead,
    Prisma.TransactionIsolationLevel.Serializable,
  ])("en %s se rechaza, con su motivo, y no cambia nada", async (isolationLevel) => {
    await sembrarSesion(migrador, { usuario: USUARIO });
    const pedido = migrador.$transaction(
      (tx) => tx.$executeRawUnsafe(`UPDATE usuario SET estado = 'baja' WHERE id = '${USUARIO}'`),
      { isolationLevel },
    );
    await expect(pedido).rejects.toThrow(/la baja de un usuario solo se hace en READ COMMITTED/);
    await expect(arranque.usuario.findUniqueOrThrow({ where: { id: USUARIO } })).resolves.toMatchObject({ estado: "activo" });
    expect((await sesionesDe(arranque, USUARIO)).map((s) => s.cerrada)).toEqual([null]);
  });
});

describe("índices de sesion", () => {
  test("son estos: también el de cliente_activo, para no recorrer la tabla al mirar un cliente", async () => {
    const filas = await arranque.$queryRaw<Array<{ nombre: string }>>`
      SELECT indexname::text AS nombre FROM pg_indexes WHERE schemaname = 'public' AND tablename = 'sesion'`;
    expect(filas.map((f) => f.nombre).sort()).toEqual([
      "sesion_cliente_activo_idx",
      "sesion_huella_key",
      "sesion_pase_key",
      "sesion_pkey",
      "sesion_usuario_id_idx",
      "sesion_vence_en_idx",
    ]);
  });
});

describe("nadie más toca las sesiones", () => {
  const roles = () =>
    [
      ["vs010_app", () => app],
      ["vs010_agente", () => agente],
      ["vs010_ingreso", () => ingreso],
    ] as const;

  test.each(roles())("%s no lee ni escribe sesion ni auditoria_cuenta", async (_rol, db) => {
    for (const tabla of ["sesion", "auditoria_cuenta"]) {
      for (const sentencia of [
        `SELECT * FROM ${tabla}`,
        `INSERT INTO ${tabla} DEFAULT VALUES`,
        `UPDATE ${tabla} SET usuario_id = usuario_id`,
        `DELETE FROM ${tabla}`,
      ]) {
        await expect(db().$executeRawUnsafe(sentencia)).rejects.toThrow(/permission denied/);
      }
    }
  });

  const insertarSesion = `INSERT INTO sesion (usuario_id, huella, creada_en, ultimo_uso, vence_en, inactividad_min)
    VALUES ('${USUARIO}', decode(repeat('cd', 32), 'hex'), now(), now(), now() + interval '1 hour', 30)`;

  test("mutación: hacen falta el permiso y además una política para que la app se abra una sesión", async () => {
    const probar = (mutaciones: string[]) =>
      sinDejarRastro(arranque, mutaciones, async (tx) => {
        await pasarARol(tx, "vs010_app", { usuario: USUARIO });
        return (await intentar(tx, insertarSesion)).error;
      });
    const permiso = "GRANT INSERT ON sesion TO vs010_app";
    expect(await probar([])).toMatch(/permission denied/);
    expect(await probar([permiso])).toMatch(/row-level security/);
    expect(await probar([permiso, "CREATE POLICY de_mas ON sesion FOR INSERT TO vs010_app WITH CHECK (true)"])).toBe("");
  });
});

describe("auditoría de la cuenta", () => {
  const huella = (accion: string): string =>
    `INSERT INTO auditoria_cuenta (usuario_id, accion) VALUES ('${USUARIO}', '${accion}')`;

  test("la acción sale de una lista cerrada", async () => {
    const probar = (sentencia: string) => sinDejarRastro(arranque, [], (tx) => intentar(tx, sentencia));
    for (const accion of ["SESION_ABIERTA", "SESION_CERRADA", "SESIONES_CERRADAS_POR_BAJA"]) {
      expect((await probar(huella(accion))).filas).toBe(1);
    }
    expect((await probar(huella("OTRA_COSA"))).error).toMatch(/auditoria_cuenta_accion_valida/);
  });

  const revisar = (mutaciones: string[]) =>
    sinDejarRastro(arranque, [huella("SESION_ABIERTA"), ...mutaciones], (tx) =>
      problemasDeInmutabilidad(tx, "auditoria_cuenta", "accion", CLIENTE),
    );

  test("es de solo inserción, también para el dueño y el superusuario", async () => {
    expect(await revisar([])).toEqual([]);
  });

  test("mutación DISABLE TRIGGER: el dueño la cambia y la vacía", async () => {
    expect(await revisar(["ALTER TABLE auditoria_cuenta DISABLE TRIGGER USER"])).toEqual(
      expect.arrayContaining(["vs010_migrador: TRUNCATE en auditoria_cuenta no lo frena lo esperado"]),
    );
  });

  // Sin llave foránea a `sesion`: una purga de sesiones viejas no tiene que tocar la auditoría.
  test("la huella no está atada a la fila de la sesión", async () => {
    await arranque.$executeRawUnsafe(
      `INSERT INTO auditoria_cuenta (usuario_id, sesion_id, accion) VALUES ('${USUARIO}', gen_random_uuid(), 'SESION_CERRADA')`,
    );
    expect((await huellasDeCuenta(arranque)).map((h) => h.accion)).toEqual(["SESION_CERRADA"]);
  });
});
