/** La baja de un cliente, la de una cuenta y la purga, con las funciones reales y filas de X en cada estado. */
import { randomBytes, randomUUID } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { generarLlaveCliente } from "@/cifrado/llave-cliente";
import { bajaEnTransaccion } from "@/comandos/baja";
import { bajaDeCuentaEnTransaccion } from "@/comandos/cuenta/baja";
import { purgarCuentas } from "@/comandos/cuenta/purgar";
import { crearAlmacenAgenteBase } from "@/conexion-x/almacen-agente-base";
import { retirarParaBaja } from "@/conexion-x/baja";
import { crearAlmacenBajaBase } from "@/conexion-x/baja-base";
import { abrirCifradorDePermiso } from "@/conexion-x/cifrar-permiso";
import { retirarPendientes } from "@/conexion-x/retirar-pendientes";
import { AJUSTES_CONEXION, ESTADOS_FILA, type EstadoFila } from "@/conexion-x/tipos";
import { conClienteDeAgente } from "@/db/con-cliente";
import { conMigrador } from "@/db/migrador";
import { crearContador } from "@/gasto/contador";
import { Secreto } from "@/x/secreto";
import { APP } from "../unit/conexion-x/apoyo/montaje";
import { RETIRO } from "../unit/conexion-x/apoyo/escenario";
import { dependencias, xQueRetira } from "../unit/x/apoyo/x-simulado";
import { conectar } from "./apoyo/conexiones";
import { CLIENTES, sembrarConexion, sembrarFilasX } from "./apoyo/conexion-x";
import { vaciarBase } from "./apoyo/limpieza";
import { abrirPase, conCliente } from "./apoyo/web";

const [A, B] = CLIENTES;
const QUIEN_EMPEZO = "persona00@ejemplo.example";
const OPERADORA = "persona10@ejemplo.example";
let arranque: PrismaClient;
let agente: PrismaClient;
let web: PrismaClient;

async function sembrar(estado: EstadoFila, enviados = 0): Promise<void> {
  await arranque.$transaction(async (tx) => {
    await tx.$executeRawUnsafe("SET LOCAL session_replication_role = replica");
    for (const [n, c] of CLIENTES.entries()) await sembrarFilasX(tx, c, n, estado, enviados);
    await tx.$executeRawUnsafe("SET LOCAL session_replication_role = origin");
    // Todo cliente nace con su llave: sin ella la baja se niega.
    await tx.$executeRawUnsafe(
      `INSERT INTO llave_cliente (cliente_id, version, sobre, kid_maestra) VALUES ('${A.id}', 1, '{}', 'ficticia')`,
    );
    await tx.$executeRawUnsafe(`INSERT INTO administrador_idc (usuario_id) VALUES ('${B.usuarios[0]}')`);
  });
}

const filasDe = async (clienteId: string) => {
  const [n] = await arranque.$queryRawUnsafe<Array<Record<"autorizaciones" | "intentos" | "cuentas", number>>>(
    `SELECT (SELECT count(*)::int FROM x_autorizacion WHERE cliente_id = '${clienteId}') AS autorizaciones,
      (SELECT count(*)::int FROM x_intento WHERE cliente_id = '${clienteId}') AS intentos,
      (SELECT count(*)::int FROM x_cuenta WHERE cliente_id = '${clienteId}') AS cuentas`,
  );
  return n!;
};
const UNA = { autorizaciones: 1, intentos: 1, cuentas: 1 };
const NADA = { autorizaciones: 0, intentos: 0, cuentas: 0 };

const darDeBajaAlCliente = () => conMigrador((tx) => bajaEnTransaccion(tx, A.id));

beforeAll(() => {
  arranque = conectar("ARRANQUE");
  agente = conectar("AGENTE", 1);
  web = conectar("APP", 1);
});

beforeEach(async () => void (await sembrarConexion(arranque)));

afterAll(async () => {
  if (arranque) await vaciarBase(arranque);
  await Promise.all([arranque, agente, web].map((db) => db?.$disconnect()));
});

describe("cliente:baja con filas de X", () => {
  const SIN_RETIRAR: EstadoFila[] = ["canjeando", "identificando", "por_confirmar", "vigente", "por_retirar"];

  test.each(SIN_RETIRAR)("en %s sin un retiro enviado se detiene, dice por qué y no cambia nada", async (estado) => {
    await sembrar(estado);
    await expect(darDeBajaAlCliente()).rejects.toThrow(/conexión con X sin retirar/);
    expect(await filasDe(A.id)).toEqual(UNA);
  });

  test.each([["por_retirar", 1], ["cerrada", 0]] as const)("en %s con %i envíos no deja una fila", async (e, n) => {
    await sembrar(e, n);
    await darDeBajaAlCliente();
    expect(await filasDe(A.id)).toEqual(NADA);
    expect(await filasDe(B.id)).toEqual(UNA);
    const [linea] = await arranque.$queryRawUnsafe<Array<{ n: number }>>(
      `SELECT count(*)::int AS n FROM auditoria WHERE cliente_id = '${A.id}' AND accion = 'X_REVISAR_EN_X'`,
    );
    expect(linea!.n).toBe(e === "por_retirar" ? 1 : 0);
  });

  test.each(ESTADOS_FILA)("desde %s, retirarParaBaja con los roles reales destraba la baja", async (estado) => {
    await sembrar(estado);
    const almacen = crearAlmacenBajaBase({
      clienteId: A.id, ahora: () => new Date(), enTransaccion: (fn) => conMigrador(fn),
    });
    const cola = crearAlmacenAgenteBase({
      clienteId: A.id, ahora: () => new Date(), ajustes: AJUSTES_CONEXION,
      enTransaccion: (fn) => conClienteDeAgente(A.id, fn, agente),
    });
    const retirar = async () => {
      const turno = randomUUID();
      if (await cola.tomarRetiro(turno)) await cola.terminarRetiro(turno, RETIRO.no_confirmado());
    };
    const resultado = { canjeando: "revisar_en_x", cerrada: "nada" }[estado as string] ?? "pendiente";
    expect(await retirarParaBaja({ almacen, retirar })).toBe(resultado);
    await darDeBajaAlCliente();
    expect(await filasDe(A.id)).toEqual(NADA);
  });
});

describe("el corte hecho por un comando", () => {
  test("queda sin persona en la auditoría, aunque alguien deje fijadas las variables viejas o un pase", async () => {
    await sembrar("vigente");
    const persona = A.usuarios[0];
    const { pase } = await abrirPase(arranque, persona, A.id);
    // Para el migrador la variable vieja no dice quién es: sin pase, nadie.
    const conSoloLaVieja = await conMigrador(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.usuario_id', ${persona}::text, true)`;
      const [fila] = await tx.$queryRaw<Array<{ id: string | null }>>`SELECT vs010_usuario_actual()::text AS id`;
      return fila!.id;
    });
    expect(conSoloLaVieja).toBeNull();
    const almacen = crearAlmacenBajaBase({
      clienteId: A.id, ahora: () => new Date(),
      enTransaccion: (fn) => conMigrador(async (tx) => {
        await tx.$executeRaw`SELECT set_config('app.usuario_id', ${persona}::text, true)`;
        await tx.$executeRaw`SELECT set_config('app.sesion', ${pase}::text, true)`;
        return fn(tx);
      }),
    });
    expect(await retirarParaBaja({ almacen, retirar: async () => {} })).toBe("pendiente");
    const cortes = await arranque.$queryRawUnsafe<Array<{ accion: string; actor: string | null }>>(
      `SELECT accion, actor_id::text AS actor FROM auditoria WHERE cliente_id = '${A.id}' AND accion LIKE 'X\\_%'`,
    );
    expect(cortes.length).toBeGreaterThan(0);
    expect(cortes.filter((c) => c.actor !== null)).toEqual([]);
  });
});

const contador = () =>
  crearContador({ clienteId: A.id, ahora: () => new Date(), enTransaccion: (fn) => conClienteDeAgente(A.id, fn, agente) });

describe("un retiro que no sale hacia X", () => {
  test("no cuenta como enviado y la baja se niega", async () => {
    await sembrar("por_retirar");
    const cola = crearAlmacenAgenteBase({
      clienteId: A.id, ahora: () => new Date(), ajustes: AJUSTES_CONEXION,
      enTransaccion: (fn) => conClienteDeAgente(A.id, fn, agente),
    });
    const llavero = { activa: "v1", claves: new Map([["v1", randomBytes(32)]]) };
    const { sobre } = generarLlaveCliente(A.id, 1, llavero);
    const cifrador = abrirCifradorDePermiso({ clienteId: A.id, version: 1, sobre, llavero });
    const [fila] = await arranque.$queryRawUnsafe<Array<{ id: string }>>(
      `SELECT id::text AS id FROM x_autorizacion WHERE cliente_id = '${A.id}'`,
    );
    const tokens = { acceso: new Secreto("acceso-inventado"), renovacion: new Secreto("renovacion-inventada") };
    await arranque.$executeRawUnsafe(`UPDATE x_autorizacion SET permiso_sobre =
      '${JSON.stringify(cifrador.cifrarPermiso(fila!.id, tokens))}'::jsonb, token_version = 2 WHERE id = '${fila!.id}'`);
    const fetch = (async () => {
      throw Object.assign(new TypeError("fetch failed"), { cause: { code: "ENOTFOUND" } });
    }) as unknown as typeof globalThis.fetch;
    await retirarPendientes({
      almacen: cola, cifrador, app: APP, ajustes: AJUSTES_CONEXION, x: dependencias(fetch, { ahora: () => new Date() }).d,
      nuevoId: randomUUID, registro: { warn: () => {}, error: () => {} }, contador: contador(),
    });
    const [n] = await arranque.$queryRawUnsafe<Array<{ enviados: number; intentos: number }>>(
      `SELECT retiros_enviados AS enviados, intentos FROM x_autorizacion WHERE id = '${fila!.id}'`,
    );
    expect(n).toEqual({ enviados: 0, intentos: 1 });
    await expect(darDeBajaAlCliente()).rejects.toThrow(/conexión con X sin retirar/);
  });
});

describe("la web no traba el retiro", () => {
  test("tras intentar cambiar la llave y la hora, el permiso abre, el retiro sale y la baja pasa", async () => {
    await sembrar("por_retirar");
    const llavero = { activa: "v1", claves: new Map([["v1", randomBytes(32)]]) };
    const { sobre } = generarLlaveCliente(A.id, 1, llavero);
    const cifrador = abrirCifradorDePermiso({ clienteId: A.id, version: 1, sobre, llavero });
    const [fila] = await arranque.$queryRawUnsafe<Array<{ id: string }>>(
      `SELECT id::text AS id FROM x_autorizacion WHERE cliente_id = '${A.id}'`,
    );
    const tokens = { acceso: new Secreto("acceso-inventado"), renovacion: new Secreto("renovacion-inventada") };
    await arranque.$executeRawUnsafe(`UPDATE x_autorizacion SET permiso_sobre =
      '${JSON.stringify(cifrador.cifrarPermiso(fila!.id, tokens))}'::jsonb, token_version = 2 WHERE id = '${fila!.id}'`);
    for (const cambio of ["llave_version = 2", "retiro_pedido_en = now() + interval '30 days'"]) {
      const intento = conCliente(A.id, A.usuarios[0], (tx) => tx.$executeRawUnsafe(`UPDATE x_autorizacion SET ${cambio}`), web);
      await intento.catch(() => {});
    }
    const cola = crearAlmacenAgenteBase({
      clienteId: A.id, ahora: () => new Date(), ajustes: AJUSTES_CONEXION,
      enTransaccion: (fn) => conClienteDeAgente(A.id, fn, agente),
    });
    await retirarPendientes({
      almacen: cola, cifrador, app: APP, ajustes: AJUSTES_CONEXION, x: dependencias(xQueRetira(), { ahora: () => new Date() }).d,
      nuevoId: randomUUID, registro: { warn: () => {}, error: () => {} }, contador: contador(),
    });
    const [n] = await arranque.$queryRawUnsafe<Array<{ estado: string; revisar: boolean }>>(
      `SELECT estado, revisar_en_x AS revisar FROM x_autorizacion WHERE id = '${fila!.id}'`,
    );
    expect(n).toEqual({ estado: "cerrada", revisar: false });
    await darDeBajaAlCliente();
    expect(await filasDe(A.id)).toEqual(NADA);
  });
});

describe("un sobre que nunca abre", () => {
  test("a los 7 días se abandona a revisar en X y la baja del cliente pasa", async () => {
    await sembrar("por_retirar");
    const despues = new Date(Date.now() + AJUSTES_CONEXION.abandonoRetiroMs + 60_000);
    const cola = crearAlmacenAgenteBase({
      clienteId: A.id, ahora: () => despues, ajustes: AJUSTES_CONEXION,
      enTransaccion: (fn) => conClienteDeAgente(A.id, fn, agente),
    });
    const turno = randomUUID();
    expect(await cola.tomarRetiro(turno)).not.toBeNull();
    await expect(darDeBajaAlCliente()).rejects.toThrow(/conexión con X sin retirar/);
    await cola.terminarRetiro(turno, RETIRO.no_abre());
    await darDeBajaAlCliente();
    expect(await filasDe(A.id)).toEqual(NADA);
  });
});

describe("cuenta:baja y cuenta:purgar de quien empezó la conexión", () => {
  test.each(ESTADOS_FILA)("en %s no se traban ni dejan nada suelto", async (estado) => {
    await sembrar(estado);
    // Algo vencido de verdad, para que la purga borre.
    await arranque.$executeRawUnsafe(`INSERT INTO reto_gastado (huella, proposito, vence_en)
      VALUES (decode(repeat('ab', 32), 'hex'), 'entrada', now() - interval '2 days')`);
    await conMigrador((tx) => bajaDeCuentaEnTransaccion(tx, { correo: QUIEN_EMPEZO, operador: OPERADORA }));
    const purga = await purgarCuentas({ operador: OPERADORA }, (fn) => conMigrador(fn));
    expect(purga.borradas).toBeGreaterThan(0);
    // La conexión es del cliente: sigue ahí, con su cuenta, y la cola del agente la alcanza.
    expect(await filasDe(A.id)).toEqual(UNA);
  });
});
