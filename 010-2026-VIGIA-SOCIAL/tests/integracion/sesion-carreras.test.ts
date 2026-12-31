/**
 * La sesión con dos conexiones a la vez: validar no toma candado y solo escribe cuando toca renovar; cerrar, elegir
 * cliente y las bajas se ordenan sin revivir ni tocar lo que otra transacción ya cerró o cambió. El orden lo fija la
 * transacción abierta y se observa en pg_stat_activity; no depende de tiempos. Datos inventados.
 */
import type { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { bajaEnTransaccion } from "@/comandos/baja";
import { conectar } from "./apoyo/conexiones";
import { vaciarBase } from "./apoyo/limpieza";
import {
  cerrar,
  desenlace,
  fijar,
  hastaBloqueadaOTerminada,
  huellaAlAzar,
  huellasDeCuenta,
  sembrarSesion,
  sesionesDe,
  validar,
  type Siembra,
  type Validacion,
} from "./apoyo/sesiones";
import { intentar, pasarARol, sinDejarRastro } from "./apoyo/transacciones";

const uuidDe = (digito: string): string => [8, 4, 4, 4, 12].map((largo) => digito.repeat(largo)).join("-");
const CLIENTE = uuidDe("c");
const USUARIO = uuidDe("f");
const ADMIN = uuidDe("8");

let arranque: PrismaClient;
let migrador: PrismaClient;
let app: PrismaClient;
let otraApp: PrismaClient;

beforeAll(() => {
  arranque = conectar("ARRANQUE");
  migrador = conectar("MIGRADOR");
  app = conectar("APP", 1);
  otraApp = conectar("APP", 1);
});

beforeEach(async () => {
  await vaciarBase(arranque);
  for (const sentencia of [
    `INSERT INTO cliente (id, nombre) VALUES ('${CLIENTE}', 'Cliente Ficticio de carreras')`,
    `INSERT INTO llave_cliente (cliente_id, version, sobre, kid_maestra) VALUES ('${CLIENTE}', 1, '{}', 'ficticia')`,
    `INSERT INTO usuario (id, correo) VALUES ('${USUARIO}', 'uno@ejemplo.example'), ('${ADMIN}', 'admin@ejemplo.example')`,
    `INSERT INTO usuario_cliente (cliente_id, usuario_id, rol) VALUES ('${CLIENTE}', '${USUARIO}', 'ejecutivo')`,
    `INSERT INTO administrador_idc (usuario_id) VALUES ('${ADMIN}')`,
  ]) {
    await migrador.$executeRawUnsafe(sentencia);
  }
});

afterAll(async () => {
  if (arranque) await vaciarBase(arranque);
  await Promise.all([arranque, migrador, app, otraApp].map((db) => db?.$disconnect()));
});

const sembrar = (cambios: Partial<Siembra> = {}) => sembrarSesion(migrador, { usuario: USUARIO, ...cambios });
/** Una sesión en uso reciente no se renueva; con el último uso de hace dos minutos, sí. */
const SIN_TOCAR_RENOVAR = { creadaHace: 10, usoHace: 0 };
const TOCA_RENOVAR = { creadaHace: 10, usoHace: 2 };
const darDeBaja = (db: Pick<PrismaClient, "$executeRawUnsafe">) =>
  db.$executeRawUnsafe(`UPDATE usuario SET estado = 'baja' WHERE id = '${USUARIO}'`);
const usoDe = async (usuario = USUARIO) => (await sesionesDe(arranque, usuario)).map((s) => s.uso);
const cuentas = async () => (await huellasDeCuenta(arranque)).map((h) => h.accion);
const acciones = async () => (await arranque.auditoria.findMany({ orderBy: { en: "asc" } })).map((a) => a.accion);
const xidAsignado = async (huella: Buffer): Promise<string | null> =>
  app.$transaction(async (tx) => {
    expect(await validar(tx, huella)).toHaveLength(1);
    const [fila] = await tx.$queryRaw<Array<{ xid: string | null }>>`SELECT pg_current_xact_id_if_assigned()::text AS xid`;
    return fila!.xid;
  });

describe("validar no toma candado", () => {
  test("cuando no toca renovar, no asigna identificador de transacción (no escribe en el WAL)", async () => {
    expect(await xidAsignado(await sembrar(SIN_TOCAR_RENOVAR))).toBeNull();
  });

  test("control: cuando toca renovar, sí", async () => {
    expect(await xidAsignado(await sembrar(TOCA_RENOVAR))).not.toBeNull();
  });

  test("dos validaciones a la vez no se esperan", async () => {
    const huella = await sembrar(SIN_TOCAR_RENOVAR);
    await app.$transaction(async (tx) => {
      expect(await validar(tx, huella)).toHaveLength(1);
      const segunda = desenlace(validar(otraApp, huella));
      expect(await hastaBloqueadaOTerminada(arranque, "vs010_app", segunda)).toBe("terminada");
      expect((await segunda).valor).toHaveLength(1);
    });
  });
});

type Otra = {
  nombre: string;
  rol: string;
  usuario: string;
  /** Lo que hace la otra transacción, que queda abierta mientras llega la validación. */
  hacer: (huella: Buffer, mientras: () => Promise<void>) => Promise<unknown>;
};

const OTRAS: Otra[] = [
  {
    nombre: "cerrar",
    rol: "vs010_app",
    usuario: USUARIO,
    hacer: (huella, mientras) =>
      app.$transaction(async (tx) => {
        expect(await cerrar(tx, huella)).toBe(true);
        await mientras();
      }),
  },
  {
    nombre: "la baja del usuario",
    rol: "vs010_migrador",
    usuario: USUARIO,
    hacer: (_huella, mientras) =>
      migrador.$transaction(async (tx) => {
        await darDeBaja(tx);
        await mientras();
      }),
  },
  {
    nombre: "elegir cliente (cambia la huella)",
    rol: "vs010_app",
    usuario: ADMIN,
    hacer: (huella, mientras) =>
      app.$transaction(async (tx) => {
        expect(await fijar(tx, huella, huellaAlAzar(), CLIENTE)).toBe(true);
        await mientras();
      }),
  },
];

describe.each(OTRAS)("validar a la vez que $nombre", ({ hacer, usuario }) => {
  test("sin renovar: no espera, ve lo confirmado, y después ya no la encuentra", async () => {
    const huella = await sembrar({ ...SIN_TOCAR_RENOVAR, usuario });
    await hacer(huella, async () => {
      const pedido = desenlace(validar(otraApp, huella));
      expect(await hastaBloqueadaOTerminada(arranque, "vs010_app", pedido)).toBe("terminada");
      expect((await pedido).valor).toHaveLength(1);
    });
    expect(await validar(app, huella)).toEqual([]);
  });

  test("renovando: espera, no toca la sesión que la otra cambió y responde que no hay", async () => {
    const huella = await sembrar({ ...TOCA_RENOVAR, usuario });
    const antes = await usoDe(usuario);
    let pedido!: ReturnType<typeof desenlace<Validacion[]>>;
    await hacer(huella, async () => {
      pedido = desenlace(validar(otraApp, huella));
      expect(await hastaBloqueadaOTerminada(arranque, "vs010_app", pedido)).toBe("bloqueada");
    });
    expect(await pedido).toEqual({ valor: [], error: "" });
    expect(await usoDe(usuario)).toEqual(antes);
  });
});

describe("si validar renueva primero", () => {
  test.each([
    ["cerrar", "vs010_app", () => (huella: Buffer) => cerrar(otraApp, huella)],
    ["la baja del usuario", "vs010_migrador", () => () => darDeBaja(migrador)],
  ])("%s espera y la sesión queda cerrada", async (_caso, rol, preparar) => {
    const huella = await sembrar(TOCA_RENOVAR);
    let otra!: ReturnType<typeof desenlace<unknown>>;
    await app.$transaction(async (tx) => {
      expect(await validar(tx, huella)).toHaveLength(1);
      otra = desenlace<unknown>(preparar()(huella));
      expect(await hastaBloqueadaOTerminada(arranque, rol, otra)).toBe("bloqueada");
    });
    expect((await otra).error).toBe("");
    expect(await validar(app, huella)).toEqual([]);
  });
});

describe("cerrar y elegir cliente evalúan después de bloquear", () => {
  test("dos cierres a la vez: uno gana y queda una sola huella", async () => {
    const huella = await sembrar();
    let segundo!: ReturnType<typeof desenlace<boolean>>;
    await app.$transaction(async (tx) => {
      expect(await cerrar(tx, huella)).toBe(true);
      segundo = desenlace(cerrar(otraApp, huella));
      expect(await hastaBloqueadaOTerminada(arranque, "vs010_app", segundo)).toBe("bloqueada");
    });
    expect(await segundo).toEqual({ valor: false, error: "" });
    expect(await cuentas()).toEqual(["SESION_CERRADA"]);
  });

  test("elegir a la vez que la baja del usuario: espera, falso y sin entrada", async () => {
    const huella = await sembrar({ usuario: ADMIN });
    let pedido!: ReturnType<typeof desenlace<boolean>>;
    await migrador.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(`UPDATE usuario SET estado = 'baja' WHERE id = '${ADMIN}'`);
      pedido = desenlace(fijar(otraApp, huella, huellaAlAzar(), CLIENTE));
      expect(await hastaBloqueadaOTerminada(arranque, "vs010_app", pedido)).toBe("bloqueada");
    });
    expect(await pedido).toEqual({ valor: false, error: "" });
    expect(await acciones()).toEqual([]);
  });
});

describe("elegir cliente a la vez que se da de baja el cliente", () => {
  test("si la baja va primero, elegir espera y da falso: ninguna entrada después de la baja", async () => {
    const huella = await sembrar({ usuario: ADMIN });
    let pedido!: ReturnType<typeof desenlace<boolean>>;
    await migrador.$transaction(async (tx) => {
      await bajaEnTransaccion(tx, CLIENTE);
      pedido = desenlace(fijar(otraApp, huella, huellaAlAzar(), CLIENTE));
      expect(await hastaBloqueadaOTerminada(arranque, "vs010_app", pedido)).toBe("bloqueada");
    });
    expect(await pedido).toEqual({ valor: false, error: "" });
    expect(await acciones()).toEqual(["BAJA_CLIENTE"]);
    expect((await sesionesDe(arranque, ADMIN)).map((s) => s.cliente)).toEqual([null]);
  });

  test("si elegir va primero, la baja espera y queda después de la entrada, sin interbloqueo", async () => {
    const huella = await sembrar({ usuario: ADMIN });
    let baja!: ReturnType<typeof desenlace<unknown>>;
    await app.$transaction(async (tx) => {
      expect(await fijar(tx, huella, huellaAlAzar(), CLIENTE)).toBe(true);
      baja = desenlace<unknown>(migrador.$transaction((otra) => bajaEnTransaccion(otra, CLIENTE)));
      expect(await hastaBloqueadaOTerminada(arranque, "vs010_migrador", baja)).toBe("bloqueada");
    });
    expect((await baja).error).toBe("");
    expect(await acciones()).toEqual(["ENTRADA_ADMIN", "BAJA_CLIENTE"]);
  });
});

// Un disparador que descarta el cambio: la función no puede decir que lo hizo.
describe("cerrar y elegir exigen haber cambiado exactamente una fila", () => {
  const DESCARTAR = [
    "CREATE FUNCTION descartar() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NULL; END $$",
    "CREATE TRIGGER zz_descartar BEFORE UPDATE ON sesion FOR EACH ROW EXECUTE FUNCTION descartar()",
  ];
  const H = "decode(repeat('ab', 32), 'hex')";

  test.each([
    ["cerrar", `SELECT vs010_sesion_cerrar(${H})::text`],
    ["elegir cliente", `SELECT vs010_sesion_fijar_cliente(${H}, decode(repeat('cd', 32), 'hex'), '${CLIENTE}')::text`],
  ])("%s falla si el cambio no se hizo", async (_caso, sentencia) => {
    await sembrar({ usuario: ADMIN, huella: Buffer.alloc(32, 0xab) });
    const { error } = await sinDejarRastro(arranque, DESCARTAR, async (tx) => {
      await pasarARol(tx, "vs010_app");
      return intentar(tx, sentencia);
    });
    expect(error).toMatch(/no cambió exactamente una sesión/);
  });
});
