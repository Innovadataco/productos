/**
 * Abrir, validar y cerrar una sesión, con los roles reales: solo el ingreso abre, la app valida y cierra, y solo está
 * viva la que no está cerrada, vencida ni inactiva y es de un usuario activo. El tiempo se simula sembrando filas con
 * fechas pasadas. Datos inventados.
 */
import { createHash } from "node:crypto";
import { Prisma, type PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { huellaDeToken, nuevoToken } from "@/sesion/token";
import { conectar } from "./apoyo/conexiones";
import { vaciarBase } from "./apoyo/limpieza";
import {
  abrir,
  cerrar,
  desenlace,
  hastaBloqueadaOTerminada,
  huellaAlAzar,
  huellasDeCuenta,
  INACTIVIDAD_MAXIMA_MIN,
  sembrarSesion,
  sesionesDe,
  validar,
  VIDA_MAXIMA_MIN,
  type Siembra,
} from "./apoyo/sesiones";

const uuidDe = (digito: string): string => [8, 4, 4, 4, 12].map((largo) => digito.repeat(largo)).join("-");
const CLIENTE = uuidDe("c");
const USUARIO = uuidDe("f");
const ADMIN = uuidDe("8");
const DE_BAJA = uuidDe("6");
const MS_POR_MINUTO = 60_000;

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
    `INSERT INTO usuario (id, correo) VALUES ('${USUARIO}', 'uno@ejemplo.example'), ('${ADMIN}', 'admin@ejemplo.example')`,
    `INSERT INTO usuario (id, correo, estado) VALUES ('${DE_BAJA}', 'baja@ejemplo.example', 'baja')`,
    `INSERT INTO usuario_cliente (cliente_id, usuario_id, rol) VALUES ('${CLIENTE}', '${USUARIO}', 'ejecutivo')`,
    `INSERT INTO administrador_idc (usuario_id) VALUES ('${ADMIN}')`,
  ]) {
    await migrador.$executeRawUnsafe(sentencia);
  }
});

afterAll(async () => {
  if (arranque) await vaciarBase(arranque);
  await Promise.all([arranque, migrador, app, agente, ingreso].map((db) => db?.$disconnect()));
});

const sembrar = (cambios: Partial<Siembra> = {}) => sembrarSesion(migrador, { usuario: USUARIO, ...cambios });
const darDeBaja = (usuario = USUARIO) =>
  migrador.$executeRawUnsafe(`UPDATE usuario SET estado = 'baja' WHERE id = '${usuario}'`);
const reactivar = () => migrador.$executeRawUnsafe(`UPDATE usuario SET estado = 'activo' WHERE id = '${USUARIO}'`);
const abiertas = async (usuario = USUARIO) => (await sesionesDe(arranque, usuario)).filter((s) => s.cerrada === null);

describe("quién ejecuta cada función de sesión", () => {
  const H = "decode(repeat('ab', 32), 'hex')";
  const LLAMADAS = {
    abrir: `SELECT vs010_sesion_abrir('${USUARIO}', ${H}, 60, 10)`,
    tomar: `SELECT * FROM vs010_sesion_tomar(${H})`,
    validar: `SELECT * FROM vs010_sesion_validar(${H})`,
    cerrar: `SELECT vs010_sesion_cerrar(${H})`,
    fijar: `SELECT vs010_sesion_fijar_cliente(${H}, ${H}, '${CLIENTE}')`,
  };

  test.each([
    ["vs010_app", () => app, ["validar", "cerrar", "fijar"]],
    ["vs010_agente", () => agente, []],
    ["vs010_ingreso", () => ingreso, ["abrir"]],
  ] as const)("%s: solo ejecuta lo suyo", async (_rol, db, permitidas) => {
    for (const [nombre, sentencia] of Object.entries(LLAMADAS)) {
      const { error } = await desenlace(db().$queryRawUnsafe(sentencia));
      if ((permitidas as readonly string[]).includes(nombre)) expect(error, nombre).not.toMatch(/permission denied/);
      else expect(error, nombre).toMatch(/permission denied/);
    }
  });

  test("ataque: la app no se abre una sesión, ni por la función ni escribiendo la tabla", async () => {
    await expect(abrir(app, USUARIO)).rejects.toThrow(/permission denied/);
    await expect(sembrarSesion(app, { usuario: USUARIO })).rejects.toThrow(/permission denied/);
    expect(await sesionesDe(arranque, USUARIO)).toEqual([]);
  });
});

describe("abrir", () => {
  test("guarda la sesión con sus topes, devuelve cuándo vence y deja huella", async () => {
    const vence = await abrir(ingreso, USUARIO);
    const [sesion, ...otras] = await sesionesDe(arranque, USUARIO);
    expect(otras).toEqual([]);
    expect(sesion).toMatchObject({ usuario: USUARIO, cliente: null, cerrada: null });
    expect(vence).toEqual(sesion!.vence);
    expect(sesion!.vence.getTime() - sesion!.creada.getTime()).toBe(VIDA_MAXIMA_MIN * MS_POR_MINUTO);
    expect(await huellasDeCuenta(arranque)).toEqual([{ usuario: USUARIO, sesion: sesion!.id, accion: "SESION_ABIERTA" }]);
  });

  test("en la base no está el token, solo su huella", async () => {
    const token = nuevoToken();
    await abrir(ingreso, USUARIO, huellaDeToken(token)!);
    const [sesion] = await sesionesDe(arranque, USUARIO);
    expect(Buffer.from(sesion!.huella)).toEqual(createHash("sha256").update(token, "utf8").digest());
    const [fila] = await arranque.$queryRaw<Array<{ texto: string }>>`SELECT s::text AS texto FROM sesion AS s`;
    expect(fila!.texto).not.toContain(token);
    expect(fila!.texto).not.toContain(Buffer.from(token).toString("hex"));
  });

  test.each([
    ["un minuto más de vida", VIDA_MAXIMA_MIN + 1, INACTIVIDAD_MAXIMA_MIN, /sesion_vida_tope/],
    ["un minuto más de inactividad", VIDA_MAXIMA_MIN, INACTIVIDAD_MAXIMA_MIN + 1, /sesion_inactividad_tope/],
    ["sin vida", null, INACTIVIDAD_MAXIMA_MIN, /vence_en|23502/],
    ["sin inactividad", VIDA_MAXIMA_MIN, null, /inactividad_min|23502/],
  ])("con %s no abre ni deja huella", async (_caso, vida, inactividad, motivo) => {
    await expect(abrir(ingreso, USUARIO, huellaAlAzar(), vida, inactividad)).rejects.toThrow(motivo);
    expect(await sesionesDe(arranque, USUARIO)).toEqual([]);
    expect(await huellasDeCuenta(arranque)).toEqual([]);
  });

  test("a un usuario de baja y a uno que no existe les responde lo mismo", async () => {
    const baja = await desenlace(abrir(ingreso, DE_BAJA));
    const inexistente = await desenlace(abrir(ingreso, uuidDe("1")));
    expect(baja.error).toMatch(/no se puede abrir una sesión/);
    expect(baja.error).toMatch(/42501/);
    expect(inexistente.error).toBe(baja.error);
    expect(await huellasDeCuenta(arranque)).toEqual([]);
  });
});

describe("validar", () => {
  const viva = (cliente: string | null, usuario = USUARIO) => [
    { motivo: null, usuario, cliente, vence: expect.any(Date) },
  ];
  const INACTIVA = [{ motivo: "inactividad", usuario: null, cliente: null, vence: null }];
  const PASADA_LA_INACTIVIDAD = INACTIVIDAD_MAXIMA_MIN + 1;

  test("una sesión recién abierta: una fila sin motivo, sin cliente y con su vencimiento", async () => {
    const huella = huellaAlAzar();
    const vence = await abrir(ingreso, USUARIO, huella);
    expect(await validar(app, huella)).toEqual([{ motivo: null, usuario: USUARIO, cliente: null, vence }]);
  });

  test("devuelve el cliente de la sesión al miembro y al administrador de IDC", async () => {
    expect(await validar(app, await sembrar({ cliente: CLIENTE }))).toEqual(viva(CLIENTE));
    expect(await validar(app, await sembrar({ usuario: ADMIN, cliente: CLIENTE }))).toEqual(viva(CLIENTE, ADMIN));
  });

  test.each([
    ["el cliente está de baja", `UPDATE cliente SET estado = 'baja', baja_en = now() WHERE id = '${CLIENTE}'`],
    ["se retiró la relación", `DELETE FROM usuario_cliente WHERE usuario_id = '${USUARIO}'`],
  ])("si %s, sigue viva y sin cliente", async (_caso, cambio) => {
    const huella = await sembrar({ cliente: CLIENTE });
    await arranque.$executeRawUnsafe(cambio);
    expect(await validar(app, huella)).toEqual(viva(null));
  });

  test("por poco: dentro de la inactividad y de la vida sigue viva", async () => {
    const huella = await sembrar({ creadaHace: VIDA_MAXIMA_MIN - 1, usoHace: INACTIVIDAD_MAXIMA_MIN - 1 });
    expect(await validar(app, huella)).toEqual(viva(null));
  });

  test.each([
    ["con 30 minutos", { creadaHace: 60, usoHace: PASADA_LA_INACTIVIDAD }],
    ["con un tope más corto", { creadaHace: 60, usoHace: 6, inactividad: 5 }],
  ])("la inactiva %s lo dice, no dice nada más y no se renueva", async (_caso, cambios) => {
    const huella = await sembrar(cambios);
    const antes = await sesionesDe(arranque, USUARIO);
    expect(await validar(app, huella)).toEqual(INACTIVA);
    expect(await validar(app, huella)).toEqual(INACTIVA);
    expect(await sesionesDe(arranque, USUARIO)).toEqual(antes);
  });

  const INACTIVA_HACE_RATO = { creadaHace: 60, usoHace: PASADA_LA_INACTIVIDAD };

  test.each([
    ["vencida", { creadaHace: VIDA_MAXIMA_MIN + 1, usoHace: 1 }],
    ["cerrada", { cerrada: true }],
    ["de un usuario de baja", { usuario: DE_BAJA }],
    ["inactiva y además vencida", { creadaHace: VIDA_MAXIMA_MIN + 1, usoHace: PASADA_LA_INACTIVIDAD }],
    ["inactiva y además cerrada", { ...INACTIVA_HACE_RATO, cerrada: true }],
    ["inactiva y además de un usuario de baja", { ...INACTIVA_HACE_RATO, usuario: DE_BAJA }],
  ])("una sesión %s no devuelve ninguna fila", async (_caso, cambios) => {
    expect(await validar(app, await sembrar(cambios))).toEqual([]);
  });

  test("una baja y un token inventado dan exactamente lo mismo", async () => {
    const reciente = await sembrar();
    const inactiva = await sembrar(INACTIVA_HACE_RATO);
    await darDeBaja();
    const inventado = await validar(app, huellaDeToken(nuevoToken())!);
    expect(inventado).toEqual([]);
    expect(await validar(app, reciente)).toStrictEqual(inventado);
    expect(await validar(app, inactiva)).toStrictEqual(inventado);
  });

  test("al reactivar al usuario, sus sesiones no reviven", async () => {
    const huella = await sembrar();
    await darDeBaja();
    await reactivar();
    expect(await validar(app, huella)).toEqual([]);
  });

  test.each([
    ["no escribe si el último uso es de hace medio minuto", 0.5, INACTIVIDAD_MAXIMA_MIN, false],
    ["lo renueva si es de hace más de un minuto", 2, INACTIVIDAD_MAXIMA_MIN, true],
    // Con un tope de un minuto, esperar un minuto entero mataría una sesión en uso.
    ["con un tope de un minuto, lo renueva a medio camino", 0.75, 1, true],
  ])("el último uso: %s", async (_caso, usoHace, inactividad, renueva) => {
    const huella = await sembrar({ creadaHace: 10, usoHace, inactividad });
    const [antes] = await sesionesDe(arranque, USUARIO);
    expect(await validar(app, huella)).toEqual(viva(null));
    const [despues] = await sesionesDe(arranque, USUARIO);
    expect(despues!.uso.getTime() > antes!.uso.getTime()).toBe(renueva);
    expect(despues!.vence).toEqual(antes!.vence);
  });
});

describe("cerrar", () => {
  test("cierra esa sesión, deja una sola huella y repetir da falso", async () => {
    const huella = await sembrar();
    const otra = await sembrar();
    expect(await cerrar(app, huella)).toBe(true);
    expect(await cerrar(app, huella)).toBe(false);
    expect(await validar(app, huella)).toEqual([]);
    expect(await validar(app, otra)).toHaveLength(1);
    const cerrada = (await sesionesDe(arranque, USUARIO)).find((s) => s.cerrada !== null);
    expect(await huellasDeCuenta(arranque)).toEqual([{ usuario: USUARIO, sesion: cerrada!.id, accion: "SESION_CERRADA" }]);
  });

  test.each([
    ["vencida", { creadaHace: VIDA_MAXIMA_MIN + 1, usoHace: 1 }],
    ["inactiva", { creadaHace: 60, usoHace: INACTIVIDAD_MAXIMA_MIN + 1 }],
    ["de un usuario de baja", { usuario: DE_BAJA }],
  ])("una sesión %s: falso y sin huella", async (_caso, cambios) => {
    expect(await cerrar(app, await sembrar(cambios))).toBe(false);
    expect(await huellasDeCuenta(arranque)).toEqual([]);
  });

  test("un token inventado: falso", async () => {
    expect(await cerrar(app, huellaAlAzar())).toBe(false);
  });
});

describe("abrir a la vez que se da de baja", () => {
  test("si la baja va primero, abrir espera y se niega: no queda ninguna sesión", async () => {
    let pedido!: ReturnType<typeof desenlace<Date>>;
    await migrador.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(`UPDATE usuario SET estado = 'baja' WHERE id = '${USUARIO}'`);
      pedido = desenlace(abrir(ingreso, USUARIO));
      await hastaBloqueadaOTerminada(arranque, "vs010_ingreso", pedido);
    });
    const { error } = await pedido;
    expect(await abiertas()).toEqual([]);
    expect(error).toMatch(/no se puede abrir una sesión/);
  });

  test("si abrir va primero, la baja espera y cierra la sesión recién abierta", async () => {
    let baja!: ReturnType<typeof desenlace<number>>;
    await ingreso.$transaction(async (tx) => {
      await abrir(tx, USUARIO);
      baja = desenlace(darDeBaja());
      await hastaBloqueadaOTerminada(arranque, "vs010_migrador", baja);
    });
    expect((await baja).error).toBe("");
    expect(await sesionesDe(arranque, USUARIO)).toHaveLength(1);
    expect(await abiertas()).toEqual([]);
  });
});

/**
 * Límite documentado, sin mutación: en REPEATABLE READ la foto es la del inicio, así que una transacción ya abierta
 * sigue viendo activo al usuario después de la baja. Las transacciones de la app van en READ COMMITTED.
 */
describe("límite: una transacción abierta antes de la baja", () => {
  const escribirTrasLaBaja = (isolationLevel: Prisma.TransactionIsolationLevel) =>
    desenlace(
      app.$transaction(
        async (tx) => {
          await tx.$executeRaw`SELECT set_config('app.cliente_id', ${CLIENTE}::text, true)`;
          await tx.$executeRaw`SELECT set_config('app.usuario_id', ${USUARIO}::text, true)`;
          expect(await tx.cliente.count()).toBe(1);
          await darDeBaja();
          return tx.auditoria.createMany({ data: { clienteId: CLIENTE, actorId: USUARIO, accion: "CAMBIO_PARAMETRO" } });
        },
        { isolationLevel },
      ),
    );

  test("en READ COMMITTED la sentencia siguiente ya no escribe", async () => {
    expect((await escribirTrasLaBaja(Prisma.TransactionIsolationLevel.ReadCommitted)).error).toMatch(/row-level security/);
  });

  test("en REPEATABLE READ todavía escribe", async () => {
    expect((await escribirTrasLaBaja(Prisma.TransactionIsolationLevel.RepeatableRead)).error).toBe("");
  });
});
