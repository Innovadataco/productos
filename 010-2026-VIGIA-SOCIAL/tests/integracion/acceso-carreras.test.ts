/**
 * Las carreras del acceso, con dos conexiones reales: un enlace o un reto se gastan una sola vez, un contador no se
 * repite, y revocar, dar de baja, ascender o crear un enlace a la vez que alguien entra no dejan nada vivo de más ni se
 * interbloquean. El orden lo fija la transacción abierta y se observa en pg_stat_activity. Datos inventados.
 */
import type { Prisma, PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import {
  anotar,
  crearEnlace,
  entrar,
  entradaCon,
  purgar,
  registrar,
  registroPara,
  revocar,
  sembrarEnlace,
  sembrarLlave,
  sesionesDeAcceso,
} from "./apoyo/acceso";
import { conectar } from "./apoyo/conexiones";
import { vaciarBase } from "./apoyo/limpieza";
import { conHoraPorDelante } from "./apoyo/reloj";
import { desenlace, fijar, hastaBloqueadaOTerminada, huellaAlAzar, sembrarSesion, validar } from "./apoyo/sesiones";

const uuidDe = (digito: string): string => [8, 4, 4, 4, 12].map((largo) => digito.repeat(largo)).join("-");
const USUARIO = uuidDe("f");
const ADMIN = uuidDe("8");
const CLIENTE = uuidDe("c");
/** Lo que le debe quedar a la hora en curso para que dos anotaciones caigan en la misma. */
const MARGEN_DE_HORA_SEG = 15;

let arranque: PrismaClient;
let migrador: PrismaClient;
let ingreso: PrismaClient;
let otroIngreso: PrismaClient;

beforeAll(() => {
  arranque = conectar("ARRANQUE");
  migrador = conectar("MIGRADOR");
  ingreso = conectar("INGRESO", 1);
  otroIngreso = conectar("INGRESO", 1);
});

beforeEach(async () => {
  await vaciarBase(arranque);
  for (const sentencia of [
    `INSERT INTO usuario (id, correo) VALUES ('${USUARIO}', 'uno@ejemplo.example'), ('${ADMIN}', 'admin@ejemplo.example')`,
    `INSERT INTO administrador_idc (usuario_id) VALUES ('${ADMIN}')`,
  ]) {
    await migrador.$executeRawUnsafe(sentencia);
  }
});

afterAll(async () => {
  if (arranque) await vaciarBase(arranque);
  await Promise.all([arranque, migrador, ingreso, otroIngreso].map((db) => db?.$disconnect()));
});

const llave = (contador = 0) => sembrarLlave(migrador, { usuario: USUARIO, contador });
const enlace = () => sembrarEnlace(migrador, { usuario: USUARIO });
const cuantas = async (tabla: string): Promise<number> => {
  const [fila] = await arranque.$queryRawUnsafe<Array<{ n: number }>>(`SELECT count(*)::int AS n FROM ${tabla}`);
  return fila!.n;
};
const sesionesVivas = async () => (await sesionesDeAcceso(arranque)).filter((s) => s.cerrada === null).length;
const llavesVivas = () => cuantas("llave_acceso WHERE revocada_en IS NULL");
const enlacesAbiertos = () => cuantas("enlace_acceso WHERE cerrado_en IS NULL");

/**
 * `primero` corre en una transacción que queda abierta; `segundo` llega entonces por otra conexión, tiene que quedar
 * esperando y se resuelve al confirmar la primera.
 */
async function carrera<T>(
  duena: PrismaClient,
  primero: (tx: Prisma.TransactionClient) => Promise<unknown>,
  rolDelSegundo: string,
  segundo: () => Promise<T>,
): Promise<{ valor?: T; error: string }> {
  let pedido!: ReturnType<typeof desenlace<T>>;
  await duena.$transaction(async (tx) => {
    await primero(tx);
    pedido = desenlace(segundo());
    expect(await hastaBloqueadaOTerminada(arranque, rolDelSegundo, pedido)).toBe("bloqueada");
  });
  return pedido;
}

const baja = (db: Prisma.TransactionClient | PrismaClient) =>
  db.$executeRawUnsafe(`UPDATE usuario SET estado = 'baja' WHERE id = '${USUARIO}'`);

describe("se gasta una sola vez", () => {
  test("dos registros a la vez con el mismo enlace: gana uno y queda una llave", async () => {
    const { huella } = await enlace();
    const segundo = await carrera(
      ingreso,
      (tx) => registrar(tx, registroPara(huella)),
      "vs010_ingreso",
      () => registrar(otroIngreso, registroPara(huella)),
    );
    expect(segundo.error).toMatch(/V1001/);
    expect([await cuantas("llave_acceso"), await cuantas("sesion"), await cuantas("reto_gastado")]).toEqual([1, 1, 1]);
  });

  test("el mismo reto en dos entradas a la vez: entra una", async () => {
    const [una, otra] = [await llave(), await llave()];
    const reto = huellaAlAzar();
    const segundo = await carrera(
      ingreso,
      (tx) => entrar(tx, entradaCon(una.credencial, { reto })),
      "vs010_ingreso",
      () => entrar(otroIngreso, entradaCon(otra.credencial, { reto })),
    );
    expect(segundo.error).toMatch(/V1001/);
    expect(await cuantas("sesion")).toBe(1);
  });

  test("dos entradas a la vez con el mismo contador: entra una", async () => {
    const { credencial } = await llave(4);
    const segundo = await carrera(
      ingreso,
      (tx) => entrar(tx, entradaCon(credencial, { contador: 5 })),
      "vs010_ingreso",
      () => entrar(otroIngreso, entradaCon(credencial, { contador: 5 })),
    );
    expect(segundo.error).toMatch(/V1001/);
    expect(await cuantas("sesion")).toBe(1);
  });

  test("dos anotaciones a la vez suman las dos en la misma fila", { timeout: 45_000 }, async () => {
    const { credencial } = await llave();
    await conHoraPorDelante(arranque, MARGEN_DE_HORA_SEG);
    const segundo = await carrera(
      ingreso,
      (tx) => anotar(tx, "entrada", "contador", credencial, null),
      "vs010_ingreso",
      () => anotar(otroIngreso, "entrada", "contador", credencial, null),
    );
    expect(segundo).toEqual({ valor: true, error: "" });
    expect(await cuantas("intento_acceso WHERE cantidad = 2")).toBe(1);
  });
});

describe("revocar a la vez que se entra", () => {
  test("revocar primero: la entrada espera y se niega", async () => {
    const { credencial } = await llave();
    const entrada = await carrera(
      migrador,
      (tx) => revocar(tx, USUARIO, null, ADMIN),
      "vs010_ingreso",
      () => entrar(ingreso, entradaCon(credencial)),
    );
    expect(entrada.error).toMatch(/V1001/);
    expect(await sesionesVivas()).toBe(0);
  });

  test("entrar primero: revocar espera y cierra la sesión recién abierta", async () => {
    const { credencial } = await llave();
    const revocado = await carrera(
      ingreso,
      (tx) => entrar(tx, entradaCon(credencial)),
      "vs010_migrador",
      () => revocar(migrador, USUARIO, null, ADMIN),
    );
    expect(revocado).toEqual({ valor: { llaves: 1, enlaces: 0, sesiones: 1 }, error: "" });
    expect(await sesionesVivas()).toBe(0);
  });

  // Sin el candado del usuario, revocar no vería la llave que el registro aún no confirmó.
  test("registrar primero: revocar espera y revoca también la llave recién creada", async () => {
    const { huella } = await enlace();
    const revocado = await carrera(
      ingreso,
      (tx) => registrar(tx, registroPara(huella)),
      "vs010_migrador",
      () => revocar(migrador, USUARIO, null, ADMIN),
    );
    expect(revocado).toEqual({ valor: { llaves: 1, enlaces: 0, sesiones: 1 }, error: "" });
    expect([await llavesVivas(), await sesionesVivas()]).toEqual([0, 0]);
  });

  // El orden de candados: si la entrada tocara la llave antes de bloquear al usuario, aquí habría un interbloqueo.
  test.each(["la entrada", "el registro"])("con el usuario ya bloqueado, %s no retiene nada: sin interbloqueo", async (que) => {
    const { credencial, identificador } = await llave();
    const { huella } = await enlace();
    const pedido = () =>
      que === "la entrada"
        ? entrar(ingreso, entradaCon(credencial))
        : registrar(ingreso, registroPara(huella, { identificador }));
    let resultado!: ReturnType<typeof desenlace<Date>>;
    const revocacion = desenlace(
      migrador.$transaction(async (tx) => {
        await tx.$queryRawUnsafe(`SELECT 1 AS uno FROM usuario WHERE id = '${USUARIO}' FOR NO KEY UPDATE`);
        resultado = desenlace(pedido());
        expect(await hastaBloqueadaOTerminada(arranque, "vs010_ingreso", resultado)).toBe("bloqueada");
        return revocar(tx, USUARIO, null, ADMIN);
      }),
    );
    expect((await revocacion).error).toBe("");
    expect((await resultado).error).toMatch(/V1001/);
    expect([await sesionesVivas(), await llavesVivas()]).toEqual([0, 0]);
  });
});

describe("la baja a la vez que se entra o se registra", () => {
  const PEDIDOS = [
    ["entrar", async () => {
      const { credencial } = await llave();
      return (db: Prisma.TransactionClient | PrismaClient) => entrar(db, entradaCon(credencial));
    }],
    ["registrar", async () => {
      const { huella } = await enlace();
      return (db: Prisma.TransactionClient | PrismaClient) => registrar(db, registroPara(huella));
    }],
  ] as const;

  test.each(PEDIDOS)("si la baja va primero, %s espera y se niega", async (_caso, preparar) => {
    const pedir = await preparar();
    const resultado = await carrera(migrador, baja, "vs010_ingreso", () => pedir(ingreso));
    expect(resultado.error).toMatch(/V1001/);
    expect(await cuantas("sesion")).toBe(0);
  });

  test.each(PEDIDOS)("si %s va primero, la baja espera y no deja nada vivo", async (_caso, preparar) => {
    const pedir = await preparar();
    const resultado = await carrera(ingreso, pedir, "vs010_migrador", () => baja(migrador));
    expect(resultado.error).toBe("");
    expect([await sesionesVivas(), await llavesVivas(), await enlacesAbiertos()]).toEqual([0, 0, 0]);
  });
});

describe("crear un enlace a la vez que se registra", () => {
  test("crear primero: el registro con el anterior espera y se niega", async () => {
    const { huella } = await enlace();
    const registro = await carrera(
      migrador,
      (tx) => crearEnlace(tx, USUARIO, huellaAlAzar(), ADMIN),
      "vs010_ingreso",
      () => registrar(ingreso, registroPara(huella)),
    );
    expect(registro.error).toMatch(/V1001/);
    expect([await cuantas("llave_acceso"), await enlacesAbiertos()]).toEqual([0, 1]);
  });

  test("registrar primero: crear espera y deja el usado como usado", async () => {
    const { huella } = await enlace();
    const creado = await carrera(
      ingreso,
      (tx) => registrar(tx, registroPara(huella)),
      "vs010_migrador",
      () => crearEnlace(migrador, USUARIO, huellaAlAzar(), ADMIN),
    );
    expect(creado.error).toBe("");
    expect([await cuantas("enlace_acceso WHERE cierre = 'usado'"), await enlacesAbiertos()]).toEqual([1, 1]);
  });

  test("dos creaciones a la vez: queda un solo enlace abierto", async () => {
    const otra = conectar("MIGRADOR", 1);
    try {
      const segunda = await carrera(
        migrador,
        (tx) => crearEnlace(tx, USUARIO, huellaAlAzar(), ADMIN),
        "vs010_migrador",
        () => crearEnlace(otra, USUARIO, huellaAlAzar(), ADMIN),
      );
      expect(segunda.error).toBe("");
      expect([await cuantas("enlace_acceso"), await enlacesAbiertos()]).toEqual([2, 1]);
    } finally {
      await otra.$disconnect();
    }
  });
});

describe("volverse administrador a la vez que se entra", () => {
  // La entrada que esperó es posterior al ascenso: ya entra como administrador, con su llave de siempre.
  test("si ascender va primero, entrar espera: cierra la sesión de antes y la nueva queda", async () => {
    const { credencial } = await llave();
    const antes = await sembrarSesion(migrador, { usuario: USUARIO });
    const nueva = huellaAlAzar();
    const entrada = await carrera(
      migrador,
      (tx) => tx.$executeRawUnsafe(`INSERT INTO administrador_idc (usuario_id) VALUES ('${USUARIO}')`),
      "vs010_ingreso",
      () => entrar(ingreso, entradaCon(credencial, { sesion: nueva })),
    );
    expect(entrada.error).toBe("");
    const vivas = (await sesionesDeAcceso(arranque)).filter((s) => s.cerrada === null).map((s) => s.huella);
    expect(vivas).toEqual([nueva]);
    expect(vivas).not.toContainEqual(antes);
  });

  test("si entrar va primero, ascender espera y cierra la sesión recién abierta", async () => {
    const { credencial } = await llave();
    const ascenso = await carrera(
      ingreso,
      (tx) => entrar(tx, entradaCon(credencial)),
      "vs010_migrador",
      () => migrador.$executeRawUnsafe(`INSERT INTO administrador_idc (usuario_id) VALUES ('${USUARIO}')`),
    );
    expect(ascenso.error).toBe("");
    expect(await sesionesVivas()).toBe(0);
  });
});

describe("elegir cliente a la vez que se revoca o se da de baja", () => {
  let app: PrismaClient;
  beforeAll(() => {
    app = conectar("APP", 1);
  });
  afterAll(async () => {
    await app?.$disconnect();
  });

  type Consulta = Prisma.TransactionClient | PrismaClient;
  const CIERRES: ReadonlyArray<readonly [string, (db: Consulta) => Promise<unknown>]> = [
    ["revocar todas", (db) => revocar(db, USUARIO, null, ADMIN)],
    ["la baja", (db) => baja(db)],
  ];

  /** Un cliente del que es miembro y una sesión suya abierta con una llave. */
  async function conSesionAbierta(): Promise<Buffer> {
    for (const sentencia of [
      `INSERT INTO cliente (id, nombre) VALUES ('${CLIENTE}', 'Cliente Ficticio')`,
      `INSERT INTO usuario_cliente (cliente_id, usuario_id, rol) VALUES ('${CLIENTE}', '${USUARIO}', 'ejecutivo')`,
    ]) {
      await migrador.$executeRawUnsafe(sentencia);
    }
    const { credencial } = await llave();
    const huella = huellaAlAzar();
    await entrar(ingreso, entradaCon(credencial, { sesion: huella }));
    return huella;
  }

  test.each([...CIERRES])("si %s va primero, elegir espera y se niega", async (_caso, cerrar) => {
    const huella = await conSesionAbierta();
    const nueva = huellaAlAzar();
    const elegido = await carrera(migrador, cerrar, "vs010_app", () => fijar(app, huella, nueva, CLIENTE));
    expect(elegido).toEqual({ valor: false, error: "" });
    expect([await sesionesVivas(), await validar(app, nueva)]).toEqual([0, []]);
  });

  test.each([...CIERRES])("si elegir va primero, %s espera y cierra la sesión con su huella nueva", async (_caso, cerrar) => {
    const huella = await conSesionAbierta();
    const nueva = huellaAlAzar();
    const cerrado = await carrera(
      app,
      async (tx) => expect(await fijar(tx, huella, nueva, CLIENTE)).toBe(true),
      "vs010_migrador",
      () => cerrar(migrador),
    );
    expect(cerrado.error).toBe("");
    expect([await sesionesVivas(), await validar(app, nueva)]).toEqual([0, []]);
  });
});

describe("la purga a la vez que se entra", () => {
  /** De esa persona y esa llave, lo que la purga borra: una sesión y un reto viejos. */
  async function conVencidos() {
    const { id, credencial } = await llave();
    await migrador.$executeRaw`INSERT INTO sesion (usuario_id, huella, llave_id, creada_en, ultimo_uso, vence_en, inactividad_min)
      VALUES (${USUARIO}::uuid, ${huellaAlAzar()}, ${id}::uuid, now() - interval '31 days', now() - interval '31 days',
              now() - interval '31 days' + interval '8 hours', 30)`;
    await migrador.$executeRaw`INSERT INTO reto_gastado (huella, proposito, vence_en)
      VALUES (${huellaAlAzar()}, 'entrada', now() - interval '2 hours')`;
    return credencial;
  }

  test.each(["la purga", "la entrada"])("con %s sin confirmar, la otra no espera y queda lo nuevo", async (primera) => {
    const credencial = await conVencidos();
    const sesion = huellaAlAzar();
    const entrada = (db: Prisma.TransactionClient | PrismaClient) => entrar(db, entradaCon(credencial, { sesion }));
    let borradas: number | undefined;
    await ingreso.$transaction(async (tx) => {
      if (primera === "la purga") borradas = await purgar(tx);
      else await entrada(tx);
      const otra = desenlace<unknown>(primera === "la purga" ? entrada(otroIngreso) : purgar(otroIngreso));
      expect(await hastaBloqueadaOTerminada(arranque, "vs010_ingreso", otra)).toBe("terminada");
      const { valor, error } = await otra;
      expect(error).toBe("");
      if (primera === "la entrada") borradas = valor as number;
    });
    expect(borradas).toBe(2);
    expect((await sesionesDeAcceso(arranque)).map((s) => s.huella)).toEqual([sesion]);
    expect(await cuantas("reto_gastado")).toBe(1);
  });
});
