/**
 * Mirar la sesión sin renovarla (0030): responde lo mismo que validar, no escribe, y la transacción que abre
 * `conSesionSinRenovar` es de solo lectura en la base. El tiempo no se espera: se atrasan las horas de la fila.
 * Datos inventados.
 */
import { Prisma, type PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import type { Transaccion } from "@/db/con-cliente";
import { conSesion, conSesionSinRenovar, SesionInvalida, SesionSinCliente } from "@/db/con-sesion";
import { mirarSesion, validarSesion } from "@/db/sesion";
import { nuevoToken, nuevoTokenConHuella } from "@/sesion/token";
import { conectar } from "./apoyo/conexiones";
import { vaciarBase } from "./apoyo/limpieza";
import {
  huellaAlAzar,
  INACTIVIDAD_MAXIMA_MIN,
  sembrarSesion,
  sesionesDe,
  validar,
  VIDA_MAXIMA_MIN,
  type Siembra,
  type Validacion,
} from "./apoyo/sesiones";

const uuidDe = (digito: string): string => [8, 4, 4, 4, 12].map((largo) => digito.repeat(largo)).join("-");
const CLIENTE = uuidDe("c");
const USUARIO = uuidDe("f");
const ADMIN = uuidDe("8");
const DE_BAJA = uuidDe("6");
const PASADA_LA_INACTIVIDAD = INACTIVIDAD_MAXIMA_MIN + 1;
const MINUTOS_SIMULADOS = 31;
/** En el minuto 30 se cumple el plazo: antes de él, 29 consultas entran. */
const CONSULTAS_QUE_ENTRAN = INACTIVIDAD_MAXIMA_MIN - 1;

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
    `INSERT INTO cliente (id, nombre) VALUES ('${CLIENTE}', 'Cliente Ficticio de la mirada')`,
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
const mirar = (db: PrismaClient | Prisma.TransactionClient, huella: Buffer) =>
  db.$queryRaw<Validacion[]>`SELECT * FROM public.vs010_sesion_mirar(${huella})`;

async function sesionConToken(cambios: Partial<Siembra> = {}): Promise<string> {
  const { token, huella } = nuevoTokenConHuella();
  await sembrar({ cliente: CLIENTE, ...cambios, huella });
  return token;
}

/** Atrasa todas las sesiones un minuto. Sin disparadores: el que impide alargar tampoco deja retroceder. */
const pasarUnMinuto = () =>
  arranque.$transaction([
    arranque.$executeRawUnsafe("SET LOCAL session_replication_role = replica"),
    arranque.$executeRawUnsafe(`UPDATE sesion SET creada_en = creada_en - interval '1 minute',
      ultimo_uso = ultimo_uso - interval '1 minute', vence_en = vence_en - interval '1 minute'`),
  ]);

/** Una consulta por minuto simulado; dice en cuáles entró. */
async function unaPorMinuto(consulta: () => Promise<boolean>): Promise<boolean[]> {
  const entradas: boolean[] = [];
  for (let minuto = 1; minuto <= MINUTOS_SIMULADOS; minuto += 1) {
    await pasarUnMinuto();
    entradas.push(await consulta());
  }
  return entradas;
}

const hastaLaInactividad = Array.from({ length: MINUTOS_SIMULADOS }, (_, i) => i < CONSULTAS_QUE_ENTRAN);

const viva = (cliente: string | null, usuario = USUARIO) => [{ motivo: null, usuario, cliente, vence: expect.any(Date) }];
const INACTIVA = [{ motivo: "inactividad", usuario: null, cliente: null, vence: null }];
const INACTIVA_HACE_RATO = { creadaHace: 60, usoHace: PASADA_LA_INACTIVIDAD };

type Caso = [caso: string, cambios: Partial<Siembra>, despues: string | null, esperado: unknown[]];

describe("vs010_sesion_mirar dice lo mismo que vs010_sesion_validar", () => {
  test.each<Caso>([
    ["viva sin cliente", {}, null, viva(null)],
    ["viva con cliente", { cliente: CLIENTE }, null, viva(CLIENTE)],
    ["de un administrador con cliente", { usuario: ADMIN, cliente: CLIENTE }, null, viva(CLIENTE, ADMIN)],
    ["por poco dentro de los dos plazos", { creadaHace: VIDA_MAXIMA_MIN - 1, usoHace: INACTIVIDAD_MAXIMA_MIN - 1 }, null, viva(null)],
    ["inactiva", INACTIVA_HACE_RATO, null, INACTIVA],
    ["inactiva con un tope corto", { creadaHace: 60, usoHace: 6, inactividad: 5 }, null, INACTIVA],
    ["vencida", { creadaHace: VIDA_MAXIMA_MIN + 1, usoHace: 1 }, null, []],
    ["cerrada", { cerrada: true }, null, []],
    ["de un usuario de baja", { usuario: DE_BAJA }, null, []],
    ["inactiva y además cerrada", { ...INACTIVA_HACE_RATO, cerrada: true }, null, []],
    [
      "con el cliente dado de baja",
      { cliente: CLIENTE },
      `UPDATE cliente SET estado = 'baja', baja_en = now() WHERE id = '${CLIENTE}'`,
      viva(null),
    ],
    [
      "con la relación retirada",
      { cliente: CLIENTE },
      `DELETE FROM usuario_cliente WHERE usuario_id = '${USUARIO}'`,
      viva(null),
    ],
  ])("una sesión %s", async (_caso, cambios, despues, esperado) => {
    const huella = await sembrar(cambios);
    if (despues) await arranque.$executeRawUnsafe(despues);
    const mirada = await mirar(app, huella);
    expect(mirada).toEqual(esperado);
    expect(await validar(app, huella)).toStrictEqual(mirada);
  });

  test("una huella inventada: ninguna fila, como validar", async () => {
    await sembrar();
    const inventada = huellaAlAzar();
    expect(await mirar(app, inventada)).toEqual([]);
    expect(await validar(app, inventada)).toEqual([]);
  });
});

describe("vs010_sesion_mirar no escribe", () => {
  test.each([
    ["que validar renovaría", { creadaHace: 10, usoHace: 5 }],
    ["inactiva", INACTIVA_HACE_RATO],
  ])("una sesión %s queda como estaba", async (_caso, cambios) => {
    const huella = await sembrar(cambios);
    const antes = await sesionesDe(arranque, USUARIO);
    await mirar(app, huella);
    await mirar(app, huella);
    expect(await sesionesDe(arranque, USUARIO)).toEqual(antes);
  });

  test("es STABLE: la base le prohíbe escribir y bloquear filas", async () => {
    await expect(
      arranque.$queryRaw`SELECT provolatile::text AS volatilidad FROM pg_proc WHERE proname = 'vs010_sesion_mirar'`,
    ).resolves.toEqual([{ volatilidad: "s" }]);
  });

  test("con una consulta por minuto, la sesión cumple igual su inactividad", async () => {
    const huella = await sembrar();
    const entradas = await unaPorMinuto(async () => (await mirar(app, huella))[0]?.motivo === null);
    expect(entradas).toEqual(hastaLaInactividad);
    expect(await mirar(app, huella)).toEqual(INACTIVA);
  });
});

describe("vs010_sesion_mirar solo en READ COMMITTED", () => {
  test.each([Prisma.TransactionIsolationLevel.RepeatableRead, Prisma.TransactionIsolationLevel.Serializable])(
    "se niega en %s, con el mensaje de validar",
    async (isolationLevel) => {
      const huella = await sembrar();
      const pedido = app.$transaction((tx) => mirar(tx, huella), { isolationLevel });
      await expect(pedido).rejects.toThrow(/una sesión solo se valida en READ COMMITTED/);
    },
  );
});

describe("quién ejecuta vs010_sesion_mirar", () => {
  test("la app sí; el agente y el ingreso no", async () => {
    const huella = await sembrar();
    await expect(mirar(app, huella)).resolves.toHaveLength(1);
    await expect(mirar(agente, huella)).rejects.toThrow(/permission denied/);
    await expect(mirar(ingreso, huella)).rejects.toThrow(/permission denied/);
  });
});

describe("mirarSesion", () => {
  test.each([
    ["viva", {}, "viva"],
    ["inactiva", INACTIVA_HACE_RATO, "inactividad"],
    ["cerrada", { cerrada: true }, "invalida"],
  ])("una sesión %s: el mismo estado que validarSesion", async (_caso, cambios, estado) => {
    const token = await sesionConToken(cambios);
    const mirada = await mirarSesion(token, app);
    expect(mirada.estado).toBe(estado);
    expect(await validarSesion(token, app)).toStrictEqual(mirada);
  });

  test("un token inventado es inválido", async () => {
    await expect(mirarSesion(nuevoToken(), app)).resolves.toEqual({ estado: "invalida" });
  });
});

/** Qué ve y cómo está la transacción que recibe la función. */
const loQueSeVe = async (tx: Transaccion) => ({
  clientes: (await tx.$queryRaw<Array<{ id: string }>>`SELECT id::text AS id FROM cliente`).map((c) => c.id),
  usuario: (await tx.$queryRaw<Array<{ id: string }>>`SELECT vs010_usuario_actual()::text AS id`)[0]?.id,
  soloLectura: (await tx.$queryRaw<Array<{ valor: string }>>`SELECT current_setting('transaction_read_only') AS valor`)[0]
    ?.valor,
});

const escribirUnParametro = (tx: Transaccion) =>
  tx.$executeRaw`INSERT INTO parametro (cliente_id, clave, valor, version, autor_id, motivo)
    VALUES (${CLIENTE}::uuid, 'intervalo_lectura_min', '5'::jsonb, 1, ${USUARIO}::uuid, 'ajuste inventado')`;

const parametros = () => arranque.parametro.count();

describe("conSesionSinRenovar", () => {
  test("lee con el usuario y el cliente de la sesión, en solo lectura", async () => {
    const token = await sesionConToken();
    await expect(
      conSesionSinRenovar(token, async (tx, contexto) => ({ ...(await loQueSeVe(tx)), contexto }), { base: app }),
    ).resolves.toEqual({
      clientes: [CLIENTE],
      usuario: USUARIO,
      soloLectura: "on",
      contexto: { usuarioId: USUARIO, clienteId: CLIENTE },
    });
  });

  test("un INSERT en parametro falla en la base por ser de solo lectura", async () => {
    const token = await sesionConToken();
    await expect(conSesionSinRenovar(token, escribirUnParametro, { base: app })).rejects.toMatchObject({
      meta: { code: "25006" },
    });
    expect(await parametros()).toBe(0);
  });

  test("la app sí puede insertarlo con conSesion, y la conexión no queda en solo lectura", async () => {
    const token = await sesionConToken();
    await conSesionSinRenovar(token, loQueSeVe, { base: app });
    await expect(conSesion(token, escribirUnParametro, { base: app })).resolves.toBe(1);
    expect(await parametros()).toBe(1);
  });

  test.each([
    ["SET TRANSACTION READ WRITE", "SET TRANSACTION READ WRITE"],
    ["set_config", "SELECT set_config('transaction_read_only', 'off', true)"],
  ])("desde dentro no se vuelve a escritura con %s", async (_caso, sentencia) => {
    const token = await sesionConToken();
    const intento = conSesionSinRenovar(token, (tx) => tx.$executeRawUnsafe(sentencia), { base: app });
    await expect(intento).rejects.toMatchObject({ meta: { code: "25001" } });
  });

  test("31 minutos con una consulta por minuto acaban en sesión no válida", async () => {
    const token = await sesionConToken();
    const entradas = await unaPorMinuto(() =>
      conSesionSinRenovar(token, async () => true, { base: app }).catch((error: unknown) => {
        if (error instanceof SesionInvalida) return false;
        throw error;
      }),
    );
    expect(entradas).toEqual(hastaLaInactividad);
  });

  test("control: con conSesion la misma simulación no la deja caer", async () => {
    const token = await sesionConToken();
    const entradas = await unaPorMinuto(() => conSesion(token, async () => true, { base: app }));
    expect(entradas).toEqual(Array.from({ length: MINUTOS_SIMULADOS }, () => true));
  });

  test("sin cliente en la sesión y con un token inventado falla como conSesion", async () => {
    const token = await sesionConToken({ cliente: null });
    await expect(conSesionSinRenovar(token, loQueSeVe, { base: app })).rejects.toBeInstanceOf(SesionSinCliente);
    await expect(conSesionSinRenovar(nuevoToken(), loQueSeVe, { base: app })).rejects.toBeInstanceOf(SesionInvalida);
  });
});
