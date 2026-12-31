/**
 * Revocar, dar de baja, volverse administrador y purgar (migraciones 0019 y 0020). El tiempo se siembra: 29 días no se
 * purgan y 31 sí. Datos inventados.
 */
import { Prisma, type PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import {
  auditoriaDeCuenta,
  entrar,
  entradaCon,
  fotoDelAcceso,
  leerLlave,
  purgar,
  revocar,
  sembrarEnlace,
  sembrarLlave,
  sesionesDeAcceso,
  type SiembraDeEnlace,
  type SiembraDeLlave,
} from "./apoyo/acceso";
import { conectar } from "./apoyo/conexiones";
import { vaciarBase } from "./apoyo/limpieza";
import { huellaAlAzar, sembrarSesion, VIDA_MAXIMA_MIN, type Siembra } from "./apoyo/sesiones";

const uuidDe = (digito: string): string => [8, 4, 4, 4, 12].map((largo) => digito.repeat(largo)).join("-");
const USUARIO = uuidDe("f");
const OTRO = uuidDe("9");
const ADMIN = uuidDe("8");
const RECHAZO = /V1001.*acceso rechazado/;

let arranque: PrismaClient;
let migrador: PrismaClient;
let ingreso: PrismaClient;

beforeAll(() => {
  arranque = conectar("ARRANQUE");
  migrador = conectar("MIGRADOR");
  ingreso = conectar("INGRESO", 1);
});

beforeEach(async () => {
  await vaciarBase(arranque);
  for (const sentencia of [
    `INSERT INTO usuario (id, correo) VALUES ('${USUARIO}', 'uno@ejemplo.example'), ('${OTRO}', 'otro@ejemplo.example'),
       ('${ADMIN}', 'admin@ejemplo.example')`,
    `INSERT INTO administrador_idc (usuario_id) VALUES ('${ADMIN}')`,
  ]) {
    await migrador.$executeRawUnsafe(sentencia);
  }
});

afterAll(async () => {
  if (arranque) await vaciarBase(arranque);
  await Promise.all([arranque, migrador, ingreso].map((db) => db?.$disconnect()));
});

const llave = (cambios: Partial<SiembraDeLlave> = {}) => sembrarLlave(migrador, { usuario: USUARIO, ...cambios });
const enlace = (cambios: Partial<SiembraDeEnlace> = {}) => sembrarEnlace(migrador, { usuario: USUARIO, ...cambios });

/** Una sesión abierta con esa llave. */
async function sesionCon(llaveId: string | null, cambios: Partial<Siembra> = {}): Promise<Buffer> {
  const huella = huellaAlAzar();
  const usuario = cambios.usuario ?? USUARIO;
  const { creadaHace = 0, cerrada = false } = cambios;
  const hace = creadaHace * 60;
  await migrador.$executeRaw`
    INSERT INTO sesion (usuario_id, huella, llave_id, creada_en, ultimo_uso, vence_en, inactividad_min, cerrada_en)
    VALUES (${usuario}::uuid, ${huella}, ${llaveId}::uuid, now() - make_interval(secs => ${hace}),
            now() - make_interval(secs => ${hace}), now() - make_interval(secs => ${hace}) + interval '8 hours', 30,
            CASE WHEN ${cerrada} THEN now() END)`;
  return huella;
}

const abiertas = async () => (await sesionesDeAcceso(arranque)).filter((s) => s.cerrada === null).map((s) => s.huella);
const llaves = () =>
  arranque.$queryRaw<Array<{ id: string; revocada: boolean }>>`
    SELECT id::text AS id, revocada_en IS NOT NULL AS revocada FROM llave_acceso`;
const revocada = async (id: string) => (await llaves()).find((l) => l.id === id)!.revocada;
const cierreDe = async (id: string) => {
  const [fila] = await arranque.$queryRaw<Array<{ cierre: string | null }>>`
    SELECT cierre FROM enlace_acceso WHERE id = ${id}::uuid`;
  return fila!.cierre;
};
const acciones = async () => (await auditoriaDeCuenta(arranque)).map((a) => a.accion).sort();

describe("vs010_llaves_revocar", () => {
  test("sin llave: revoca todas, cierra sus sesiones y sus enlaces, y audita con el actor", async () => {
    const [una, dos] = [await llave(), await llave()];
    const ajena = await llave({ usuario: OTRO });
    const abierto = await enlace();
    const ajeno = await enlace({ usuario: OTRO });
    await sesionCon(una.id);
    await sesionCon(null);
    await sesionCon(dos.id, { cerrada: true });
    const deOtro = await sesionCon(ajena.id, { usuario: OTRO });

    expect(await revocar(migrador, USUARIO, null, ADMIN)).toEqual({ llaves: 2, enlaces: 1, sesiones: 2 });
    expect([await revocada(una.id), await revocada(dos.id), await revocada(ajena.id)]).toEqual([true, true, false]);
    expect([await cierreDe(abierto.id), await cierreDe(ajeno.id)]).toEqual(["revocado", null]);
    expect(await abiertas()).toEqual([deOtro]);
    expect(await auditoriaDeCuenta(arranque)).toEqual([
      { usuario: USUARIO, actor: ADMIN, llave: null, enlace: null, accion: "LLAVES_REVOCADAS" },
      { usuario: USUARIO, actor: ADMIN, llave: null, enlace: null, accion: "SESIONES_CERRADAS_POR_REVOCACION" },
    ]);
  });

  test("con una llave: solo esa y sus sesiones; los enlaces vivos se cierran igual", async () => {
    const [una, dos] = [await llave(), await llave()];
    const abierto = await enlace();
    await sesionCon(una.id);
    const deLaOtra = await sesionCon(dos.id);
    const sinLlave = await sesionCon(null);

    expect(await revocar(migrador, USUARIO, una.id, ADMIN)).toEqual({ llaves: 1, enlaces: 1, sesiones: 1 });
    expect([await revocada(una.id), await revocada(dos.id)]).toEqual([true, false]);
    expect(await cierreDe(abierto.id)).toBe("revocado");
    expect((await abiertas()).sort()).toEqual([deLaOtra, sinLlave].sort());
    expect((await auditoriaDeCuenta(arranque)).map((a) => a.llave)).toEqual([una.id, una.id]);
    expect(await leerLlave(ingreso, una.credencial)).toEqual([]);
    await expect(entrar(ingreso, entradaCon(una.credencial))).rejects.toThrow(RECHAZO);
    await expect(entrar(ingreso, entradaCon(dos.credencial))).resolves.toBeInstanceOf(Date);
  });

  test("sin nada que revocar no deja huella: lo vencido no cuenta", async () => {
    await llave({ revocada: true });
    const vencido = await enlace({ creadoHace: 31 });
    await sesionCon(null, { creadaHace: VIDA_MAXIMA_MIN + 1 });
    expect(await revocar(migrador, USUARIO, null, null)).toEqual({ llaves: 0, enlaces: 0, sesiones: 0 });
    expect(await cierreDe(vencido.id)).toBeNull();
    expect(await acciones()).toEqual([]);
  });

  test("con solo un enlace vivo, cerrarlo queda auditado", async () => {
    await enlace();
    expect(await revocar(migrador, USUARIO, null, ADMIN)).toEqual({ llaves: 0, enlaces: 1, sesiones: 0 });
    expect(await acciones()).toEqual(["LLAVES_REVOCADAS"]);
  });

  test.each([
    Prisma.TransactionIsolationLevel.RepeatableRead,
    Prisma.TransactionIsolationLevel.Serializable,
  ])("en %s se rechaza y no cambia nada", async (isolationLevel) => {
    await sesionCon((await llave()).id);
    const antes = await fotoDelAcceso(arranque);
    const pedido = migrador.$transaction((tx) => revocar(tx, USUARIO, null, ADMIN), { isolationLevel });
    await expect(pedido).rejects.toThrow(/revocar llaves solo se hace en READ COMMITTED/);
    expect(await fotoDelAcceso(arranque)).toBe(antes);
  });

  test.each([
    ["la llave de otra persona", async () => [USUARIO, (await llave({ usuario: OTRO })).id] as const],
    ["una llave que no existe", async () => [USUARIO, uuidDe("1")] as const],
    ["un usuario que no existe", async () => [uuidDe("1"), null] as const],
  ])("con %s rechaza y no cierra nada", async (_caso, preparar) => {
    await sesionCon((await llave()).id);
    await enlace();
    const [usuario, id] = await preparar();
    const antes = await fotoDelAcceso(arranque);
    await expect(revocar(migrador, usuario, id, ADMIN)).rejects.toThrow(RECHAZO);
    expect(await fotoDelAcceso(arranque)).toBe(antes);
  });
});

const darDeBaja = () => migrador.$executeRawUnsafe(`UPDATE usuario SET estado = 'baja' WHERE id = '${USUARIO}'`);
const reactivar = () => migrador.$executeRawUnsafe(`UPDATE usuario SET estado = 'activo' WHERE id = '${USUARIO}'`);

describe("la baja de un usuario", () => {
  test("cierra sesiones y enlaces y revoca llaves; al reactivarlo no reviven", async () => {
    const suya = await llave();
    const ajena = await llave({ usuario: OTRO });
    const abierto = await enlace();
    const ajeno = await enlace({ usuario: OTRO });
    await sesionCon(suya.id);
    const deOtro = await sesionCon(ajena.id, { usuario: OTRO });

    await darDeBaja();
    await reactivar();

    expect([await revocada(suya.id), await revocada(ajena.id)]).toEqual([true, false]);
    expect([await cierreDe(abierto.id), await cierreDe(ajeno.id)]).toEqual(["revocado", null]);
    expect(await abiertas()).toEqual([deOtro]);
    expect(await leerLlave(ingreso, suya.credencial)).toEqual([]);
    expect(await acciones()).toEqual(["LLAVES_REVOCADAS", "SESIONES_CERRADAS_POR_BAJA"]);
  });

  test("sin llaves ni sesiones no deja huella, y un enlace ya vencido no se marca", async () => {
    await llave({ revocada: true });
    const vencido = await enlace({ creadoHace: 31 });
    await darDeBaja();
    expect(await cierreDe(vencido.id)).toBeNull();
    expect(await acciones()).toEqual([]);
  });
});

describe("volverse administrador de IDC", () => {
  const ascender = (db: Pick<PrismaClient, "$executeRawUnsafe">) =>
    db.$executeRawUnsafe(`INSERT INTO administrador_idc (usuario_id) VALUES ('${USUARIO}')`);

  test("cierra sus sesiones y su enlace abierto y revoca sus llaves, no los de otros, y lo audita", async () => {
    const suya = await llave();
    const ajena = await llave({ usuario: OTRO });
    const abierto = await enlace();
    const ajeno = await enlace({ usuario: OTRO });
    await sesionCon(suya.id);
    const deOtro = await sesionCon(null, { usuario: OTRO });
    await ascender(migrador);
    expect(await abiertas()).toEqual([deOtro]);
    expect([await cierreDe(abierto.id), await cierreDe(ajeno.id)]).toEqual(["revocado", null]);
    expect([await revocada(suya.id), await revocada(ajena.id)]).toEqual([true, false]);
    expect(await leerLlave(ingreso, suya.credencial)).toEqual([]);
    const linea = { usuario: USUARIO, actor: null, llave: null, enlace: null };
    expect(await auditoriaDeCuenta(arranque)).toEqual([
      { ...linea, enlace: abierto.id, accion: "ENLACE_CERRADO_POR_ADMIN" },
      { ...linea, accion: "LLAVES_REVOCADAS" },
      { ...linea, accion: "SESIONES_CERRADAS_POR_ADMIN" },
    ]);
  });

  test("sin nada vivo que cerrar no deja huella, y un enlace ya vencido no se marca", async () => {
    await llave({ revocada: true });
    const vencido = await enlace({ creadoHace: 31 });
    await sesionCon(null, { cerrada: true });
    await sesionCon(null, { creadaHace: VIDA_MAXIMA_MIN + 1 });
    await ascender(migrador);
    expect(await acciones()).toEqual([]);
    expect(await cierreDe(vencido.id)).toBeNull();
  });

  test.each([
    Prisma.TransactionIsolationLevel.RepeatableRead,
    Prisma.TransactionIsolationLevel.Serializable,
  ])("en %s se rechaza y no cambia nada", async (isolationLevel) => {
    await sesionCon(null);
    const pedido = migrador.$transaction((tx) => ascender(tx), { isolationLevel });
    await expect(pedido).rejects.toThrow(/ascender a administrador solo se hace en READ COMMITTED/);
    expect(await abiertas()).toHaveLength(1);
  });
});

describe("purga", () => {
  const DIAS = 24 * 60;
  const HORAS = 60;
  /** Siembra en cada tabla una fila vencida hace `dias` días (el reto, hace `horas` horas). */
  async function sembrarVencidos(dias: number, horas: number, usuario = USUARIO): Promise<void> {
    const hace = dias * DIAS;
    const { id } = await llave({ usuario });
    await sembrarSesion(migrador, { usuario, creadaHace: hace + VIDA_MAXIMA_MIN, usoHace: hace });
    await enlace({ usuario, creadoHace: hace + 30, cierre: "usado" });
    await migrador.$executeRaw`INSERT INTO intento_acceso (hora, operacion, motivo, llave_id, cantidad)
      VALUES (now() - make_interval(mins => ${hace}::int), 'entrada', 'contador', ${id}::uuid, 1)`;
    await migrador.$executeRaw`INSERT INTO reto_gastado (huella, proposito, vence_en)
      VALUES (${huellaAlAzar()}, 'entrada', now() - make_interval(mins => ${horas * HORAS}::int))`;
  }
  const quedan = async () => {
    const [fila] = await arranque.$queryRaw<
      Array<{ sesiones: number; enlaces: number; intentos: number; retos: number }>
    >`SELECT (SELECT count(*)::int FROM sesion) AS sesiones, (SELECT count(*)::int FROM enlace_acceso) AS enlaces,
             (SELECT count(*)::int FROM intento_acceso) AS intentos, (SELECT count(*)::int FROM reto_gastado) AS retos`;
    return fila!;
  };
  const UNA_DE_CADA = { sesiones: 1, enlaces: 1, intentos: 1, retos: 1 };
  const NINGUNA = { sesiones: 0, enlaces: 0, intentos: 0, retos: 0 };

  test("a los 29 días (y el reto a los 30 minutos) no borra nada", async () => {
    await sembrarVencidos(29, 0.5);
    expect(await purgar(ingreso)).toBe(0);
    expect(await quedan()).toEqual(UNA_DE_CADA);
  });

  test.each([
    ["el ingreso", () => ingreso],
    ["el migrador", () => migrador],
  ])("a los 31 días (y el reto a las 2 horas) %s lo borra todo, y deja las llaves y la auditoría", async (_caso, db) => {
    await sembrarVencidos(31, 2);
    await migrador.$executeRawUnsafe(
      `INSERT INTO auditoria_cuenta (usuario_id, accion) VALUES ('${USUARIO}', 'SESION_ABIERTA')`,
    );
    expect(await purgar(db())).toBe(4);
    expect(await quedan()).toEqual(NINGUNA);
    expect(await llaves()).toHaveLength(1);
    expect(await acciones()).toEqual(["SESION_ABIERTA"]);
  });

  test("borra por tandas de 500 por tabla, empezando por lo más viejo", async () => {
    await migrador.$executeRawUnsafe(`INSERT INTO reto_gastado (huella, proposito, vence_en)
      SELECT sha256(convert_to(n::text, 'UTF8')), 'entrada', now() - interval '2 days' FROM generate_series(1, 501) AS n`);
    expect(await purgar(ingreso)).toBe(500);
    expect(await purgar(ingreso)).toBe(1);
    expect(await purgar(ingreso)).toBe(0);
  });

  // El plazo está en la política de borrado: ni el dueño de las tablas borra antes.
  test.each(["sesion", "enlace_acceso", "intento_acceso", "reto_gastado"])(
    "un DELETE sin condición del migrador en %s solo alcanza lo vencido",
    async (tabla) => {
      await sembrarVencidos(29, 0.5);
      await sembrarVencidos(31, 2, OTRO);
      expect(await migrador.$executeRawUnsafe(`DELETE FROM ${tabla}`)).toBe(1);
      expect(await migrador.$executeRawUnsafe(`DELETE FROM ${tabla}`)).toBe(0);
    },
  );
});
