/** Con 5.000 filas de un cliente, cada paso de la cola, de la baja y de la web recibe de la base a lo sumo una. */
import { randomUUID } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { crearAlmacenAgenteBase } from "@/conexion-x/almacen-agente-base";
import { crearAlmacenBajaBase } from "@/conexion-x/baja-base";
import { crearAlmacenWebBase } from "@/conexion-x/almacen-web-base";
import { AJUSTES_CONEXION } from "@/conexion-x/tipos";
import { conClienteDeAgente, type Transaccion } from "@/db/con-cliente";
import { conMigrador } from "@/db/migrador";
import { conMostrada } from "../unit/conexion-x/apoyo/mostrada";
import { CUENTA, huellas, intento, permiso, RETIRO, uuid } from "../unit/conexion-x/apoyo/escenario";
import { conectar } from "./apoyo/conexiones";
import { CLIENTES, sembrarConexion } from "./apoyo/conexion-x";
import { vaciarBase } from "./apoyo/limpieza";
import { conCliente } from "./apoyo/web";

const [A, B] = CLIENTES;
const POR_RETIRAR = 5_000;
const PLAZO_MS = 60_000;
let arranque: PrismaClient;
let agente: PrismaClient;
let app: PrismaClient;

/** Las filas por retirar y, la última, un canje a medias. */
async function sembrar(): Promise<void> {
  await arranque.$transaction([
    arranque.$executeRawUnsafe("SET LOCAL session_replication_role = replica"),
    arranque.$executeRawUnsafe(`INSERT INTO x_autorizacion (id, cliente_id, iniciada_por, creada_en, orden, estado,
      permiso_sobre, llave_version, permisos, acceso_vence_en, acceso_emitido_en, motivo, retiro_pedido_en, proximo_en)
      SELECT gen_random_uuid(), '${A.id}', '${A.usuarios[0]}', now(), n, 'por_retirar',
        '{"v":1,"kid":"v1","iv":"aXY=","tag":"dGFn","ct":"x"}'::jsonb, 1,
        ARRAY['tweet.read','users.read','offline.access'], now() + interval '1 hour', now(), 'pedido', now(),
        now() - interval '1 minute' FROM generate_series(1, ${POR_RETIRAR}) AS n`),
    arranque.$executeRawUnsafe(`INSERT INTO x_autorizacion (id, cliente_id, iniciada_por, creada_en, orden, estado,
      vence_en) VALUES (gen_random_uuid(), '${A.id}', '${A.usuarios[0]}', now(), ${POR_RETIRAR + 1}, 'canjeando',
      now() + interval '1 hour')`),
    // La más antigua espera y la segunda la tiene otro: la cola debe saltarlas.
    arranque.$executeRawUnsafe(`UPDATE x_autorizacion SET proximo_en = now() + interval '1 hour'
      WHERE cliente_id = '${A.id}' AND orden = 1`),
    arranque.$executeRawUnsafe(`UPDATE x_autorizacion SET turno_id = gen_random_uuid(),
      turno_vence_en = now() + interval '1 hour' WHERE cliente_id = '${A.id}' AND orden = 2`),
  ]);
}

/** Anota cuántas filas devuelve cada consulta que mira `x_autorizacion`. */
function contando(tx: Transaccion, recibidas: number[]): Transaccion {
  return new Proxy(tx, {
    get(objeto, nombre) {
      const valor: unknown = Reflect.get(objeto, nombre);
      if (typeof valor !== "function") return valor;
      if (nombre !== "$queryRaw" && nombre !== "$queryRawUnsafe") return valor.bind(objeto);
      return async (sql: unknown, ...valores: unknown[]) => {
        const filas = (await valor.call(objeto, sql, ...valores)) as unknown[];
        if (String(sql).includes("x_autorizacion")) recibidas.push(filas.length);
        return filas;
      };
    },
  });
}

beforeAll(() => {
  arranque = conectar("ARRANQUE");
  agente = conectar("AGENTE", 1);
  app = conectar("APP", 1);
});
beforeEach(async () => {
  await sembrarConexion(arranque);
  await sembrar();
}, PLAZO_MS);
afterAll(async () => {
  if (arranque) await vaciarBase(arranque);
  await Promise.all([arranque, agente, app].map((db) => db?.$disconnect()));
}, PLAZO_MS);

const comun = { clienteId: A.id, ahora: () => new Date(), ajustes: AJUSTES_CONEXION };

test("ningún paso de la cola ni de la baja recibe más de una fila", async () => {
  const recibidas: number[] = [];
  const cola = crearAlmacenAgenteBase({
    ...comun, enTransaccion: (fn) => conClienteDeAgente(A.id, (tx) => fn(contando(tx, recibidas)), agente),
  });
  const baja = crearAlmacenBajaBase({ ...comun, enTransaccion: (fn) => conMigrador((tx) => fn(contando(tx, recibidas))) });

  const turno = randomUUID();
  const tomada = await cola.tomarRetiro(turno);
  const [primera] = await arranque.$queryRawUnsafe<Array<{ id: string }>>(
    `SELECT id::text AS id FROM x_autorizacion WHERE cliente_id = '${A.id}' AND orden = 3`,
  );
  expect(tomada?.id).toBe(primera!.id);
  await cola.terminarRetiro(turno, RETIRO.no_confirmado());
  await cola.apartarVencidas();
  await cola.tomarIdentificacion(randomUUID());
  await cola.vigente();
  await cola.tomarRenovacion(randomUUID(), primera!.id, 1);
  await cola.guardarRenovacion(randomUUID(), permiso("n"));
  await cola.guardarCuenta(randomUUID(), CUENTA);
  const ids = await baja.cortar();
  expect(new Set(ids).size).toBe(POR_RETIRAR + 1);
  expect(await baja.estado(ids)).toEqual({ porRetirar: POR_RETIRAR, ocupadas: 1, revisarEnX: true });

  expect(recibidas.length).toBeGreaterThan(8);
  expect(Math.max(...recibidas)).toBe(1);
  const [queda] = await arranque.$queryRawUnsafe<Array<{ n: number }>>(
    `SELECT count(*)::int AS n FROM x_autorizacion WHERE cliente_id = '${A.id}' AND proximo_en IS NOT NULL`,
  );
  expect(queda!.n).toBe(0);
}, PLAZO_MS);

test("ningún paso de la web recibe más de una fila", async () => {
  const recibidas: number[] = [];
  const enTransaccion: Parameters<typeof conMostrada>[1] = (fn) =>
    conCliente(A.id, A.usuarios[0], (tx) => fn(contando(tx, recibidas)), app);
  const web = conMostrada(
    crearAlmacenWebBase({ ...comun, sesionViva: async () => true, enTransaccion }),
    enTransaccion,
  );
  const abierta = await web.ultima();
  expect(abierta).toMatchObject({ estado: "canjeando", revisarEnX: false });
  expect(await web.estadoDe(abierta!.id)).toBe("canjeando");
  expect(await web.guardarIntento(intento(1))).toBe("comprobando");
  expect(await web.rechazar(abierta!.id)).toBe(false);
  expect(await web.confirmar(abierta!.id)).toBe(false);
  await web.cerrarCanje(abierta!.id, { motivo: "permisos", revisarEnX: true });
  // Sin abierta, la última que se está retirando.
  expect(await web.ultima()).toMatchObject({ estado: "por_retirar", revisarEnX: true });
  // Las 5.000 son de la última hora: el tope se alcanza sin contarlas todas.
  expect(await web.guardarIntento(intento(1))).toBe("demasiados");
  expect(await web.tomarIntento(huellas(1), true)).toBeNull();
  expect(await web.guardarCanje(uuid(9), permiso("n"))).toBe(false);

  expect(recibidas.length).toBeGreaterThan(8);
  expect(Math.max(...recibidas)).toBe(1);
}, PLAZO_MS);

describe("el cliente del bloqueo", () => {
  const filas = () => arranque.$queryRawUnsafe(
    `SELECT id::text, estado, intentos, turno_id::text, proximo_en FROM x_autorizacion ORDER BY orden`,
  );

  test("con el cliente ya inactivo no lanza: la renovación dice «turno_perdido»", async () => {
    await arranque.$transaction([
      arranque.$executeRawUnsafe("SET LOCAL session_replication_role = replica"),
      arranque.$executeRawUnsafe(`UPDATE cliente SET estado = 'baja', baja_en = now() WHERE id = '${A.id}'`),
    ]);
    const cola = crearAlmacenAgenteBase({ ...comun, enTransaccion: (fn) => conClienteDeAgente(A.id, fn, agente) });
    await expect(cola.guardarRenovacion(randomUUID(), permiso("n"))).resolves.toEqual({ estado: "turno_perdido" });
  }, PLAZO_MS);

  test.each([
    ["de otro cliente", <T>(fn: (tx: Transaccion) => Promise<T>) => conClienteDeAgente(B.id, fn, agente)],
    ["sin cliente fijado", <T>(fn: (tx: Transaccion) => Promise<T>) => agente.$transaction(fn)],
  ])("en una transacción %s falla sin tocar nada", async (_, enTransaccion) => {
    const cola = crearAlmacenAgenteBase({ ...comun, enTransaccion });
    const antes = await filas();
    await expect(cola.tomarRetiro(randomUUID())).rejects.toThrow(/no es del cliente/);
    await expect(cola.apartarVencidas()).rejects.toThrow(/no es del cliente/);
    expect(await filas()).toEqual(antes);
  }, PLAZO_MS);
});
