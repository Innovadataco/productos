/**
 * Cambiar de cuenta cierra el pico, y no se cruza con el ciclo «avisar», la baja ni la web que desconecta. Cada cruce
 * deja a una transacción a medias y la suelta cuando la base muestra a la otra esperando. Datos inventados.
 */
import type { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { crearTareaAvisar } from "@/agente/avisar";
import { purgarCola } from "@/avisos/pico";
import { darDeBajaCliente } from "@/comandos/baja-cliente";
import { borrarLoLeidoEnTransaccion } from "@/comandos/x/borrar-lo-leido";
import { cambiarCuentaEnTransaccion } from "@/comandos/x/cambiar-cuenta";
import { tomarFilaDelCliente } from "@/comandos/x/candados";
import { bloquearConexion } from "@/conexion-x/base-comun";
import { conClienteDeAgente, type Transaccion } from "@/db/con-cliente";
import { crearRegistro } from "@/registro/log";
import { AGUA } from "../unit/ahora/apoyo";
import { hayQuienEspera } from "./apoyo/analisis";
import { AHORA, conectarX, dejarListo, hace, ponerFuente, sembrarMencion } from "./apoyo/ahora";
import { conectar } from "./apoyo/conexiones";
import { CLIENTE_A, sembrarClientes, USUARIO } from "./apoyo/gasto";
import { vaciarBase } from "./apoyo/limpieza";
import { conCliente } from "./apoyo/web";

let arranque: PrismaClient;
let agente: PrismaClient;
let migrador: PrismaClient;
let web: PrismaClient;

beforeAll(() => {
  arranque = conectar("ARRANQUE");
  agente = conectar("AGENTE", 2);
  migrador = conectar("MIGRADOR", 2);
  web = conectar("APP", 1);
});
beforeEach(async () => {
  await sembrarClientes(arranque);
  await dejarListo(arranque, CLIENTE_A);
});
afterAll(async () => {
  if (arranque) await vaciarBase(arranque);
  await Promise.all([arranque, agente, migrador, web].map((db) => db?.$disconnect()));
});

const CONFIRMADO = { clienteId: CLIENTE_A, confirmar: CLIENTE_A };
const PLAZO = { timeout: 15_000 };
type Sostener = () => Promise<void>;

const comoMigrador = <T>(fn: (tx: Transaccion) => Promise<T>) => migrador.$transaction(fn, PLAZO);
const cambiar = (sostener?: Sostener) => comoMigrador(async (tx) => {
  await cambiarCuentaEnTransaccion(tx, CONFIRMADO);
  await sostener?.();
});

/** Una vuelta del ciclo; con `sostener`, se queda a medias después de decidir y antes de confirmar. */
async function vuelta(sostener?: Sostener): Promise<void> {
  const lineas: string[] = [];
  const tarea = crearTareaAvisar({
    clientes: async () => [CLIENTE_A],
    enCliente: (cliente) => (trabajo) => conClienteDeAgente(cliente, async (tx) => {
      const hecho = await trabajo(tx);
      if ((trabajo as unknown) !== purgarCola && trabajo.name !== "revisarAjustes") await sostener?.();
      return hecho;
    }, agente),
    reloj: { ahora: () => AHORA, esperar: async () => {} },
    registro: crearRegistro({ nivel: "info", escribir: (l) => lineas.push(l) }),
    entorno: { VIGIA_ALERTA_AUTORES: "2", VIGIA_CICLO_X_DIA: "1" },
  });
  await tarea(new AbortController().signal);
  expect(lineas.join("")).not.toContain("falló");
}

/** `primero` se queda a medias; `segundo` arranca, y se suelta al verlo esperando en la base, o si ya terminó. */
async function cruzar(primero: (sostener: Sostener) => Promise<unknown>, segundo: () => Promise<unknown>) {
  let soltar!: () => void;
  let dentro!: () => void;
  const suelto = new Promise<void>((r) => (soltar = r));
  const tomado = new Promise<void>((r) => (dentro = r));
  const uno = primero(async () => {
    dentro();
    await suelto;
  });
  await Promise.race([tomado, uno]);
  let listo = false;
  const dos = segundo().finally(() => (listo = true));
  dos.catch(() => {});
  let espero = false;
  while (!listo && !(espero = await hayQuienEspera(arranque))) await new Promise((r) => setTimeout(r, 10));
  soltar();
  const [a, b] = await Promise.allSettled([uno, dos]);
  return { espero, primero: a!, segundo: b! };
}
const BIEN = { status: "fulfilled" };

async function alertar(): Promise<void> {
  for (const autor of ["1", "2"]) {
    await sembrarMencion(arranque, CLIENTE_A, {
      en: hace(5), autor, estado: "clasificada", enContra: true, tema: AGUA, alta: false,
    });
  }
}
async function abrirPico(): Promise<void> {
  await arranque.$executeRawUnsafe(`INSERT INTO aviso_pico (id, cliente_id, abierto_en, ultima_alerta_en)
    VALUES ('${CLIENTE_A}', '${CLIENTE_A}', now(), now())`);
  await arranque.$executeRawUnsafe(
    `INSERT INTO aviso_cola (cliente_id, tipo, pico_id) VALUES ('${CLIENTE_A}', 'alerta', '${CLIENTE_A}')`);
}
const avisos = async () => {
  const [fila] = await arranque.$queryRawUnsafe<Array<{ alertas: number; abiertos: number }>>(`SELECT
    (SELECT count(*)::int FROM aviso_cola WHERE cliente_id = '${CLIENTE_A}' AND tipo = 'alerta') AS alertas,
    (SELECT count(*)::int FROM aviso_pico WHERE cliente_id = '${CLIENTE_A}' AND cerrado_en IS NULL) AS abiertos`);
  return fila!;
};

describe.each([["con un pico abierto", true], ["sin pico", false]] as const)("%s", (_caso, conPico) => {
  beforeEach(async () => {
    if (conPico) await abrirPico();
    await alertar();
  });

  test("si el ciclo ya decidió, el cambio de cuenta espera y cierra lo que quedó abierto", async () => {
    const r = await cruzar(vuelta, () => cambiar());
    expect(r).toEqual({ espero: true, primero: expect.objectContaining(BIEN), segundo: expect.objectContaining(BIEN) });
    expect(await avisos()).toEqual({ alertas: 1, abiertos: 0 });
  });

  test("si el cambio va a medias, el ciclo espera y no abre nada; la cuenta nueva sí avisa", async () => {
    const r = await cruzar(cambiar, () => vuelta());
    expect(r).toEqual({ espero: true, primero: expect.objectContaining(BIEN), segundo: expect.objectContaining(BIEN) });
    const antes = conPico ? 1 : 0;
    expect(await avisos()).toEqual({ alertas: antes, abiertos: 0 });

    await conectarX(arranque, CLIENTE_A);
    await ponerFuente(arranque, CLIENTE_A, hace(1));
    await alertar();
    await vuelta();
    expect(await avisos()).toEqual({ alertas: antes + 1, abiertos: 1 });
  });
});

/** Sin pasos ni disparadores. La baja se niega con una conexión sin retirar, y borrar lo leído, con una abierta. */
const sinConexion = () => arranque.$transaction([
  arranque.$executeRawUnsafe("SET LOCAL session_replication_role = replica"),
  arranque.$executeRawUnsafe("DELETE FROM x_autorizacion"),
]);

/** La transacción, detenida justo antes de la sentencia que lleve `marca`. */
const detenidaAntesDe = (tx: Transaccion, marca: string, sostener: Sostener): Transaccion =>
  new Proxy(tx, {
    get: (real, clave) => clave !== "$executeRaw" ? Reflect.get(real, clave)
      : async (trozos: TemplateStringsArray, ...valores: unknown[]) => {
        if (trozos.join("").includes(marca)) await sostener();
        return real.$executeRaw(trozos, ...valores);
      },
  });

/** `cliente:baja` entero, el de verdad. */
const darDeBaja = (envolver: (tx: Transaccion) => Transaccion = (tx) => tx) =>
  darDeBajaCliente({ clienteId: CLIENTE_A }, {
    transaccion: (fn) => comoMigrador((tx) => fn(envolver(tx))),
    ahora: () => new Date(), esperar: async () => {}, avisar: () => {},
  });

const fallos = (...resultados: PromiseSettledResult<unknown>[]) =>
  resultados.flatMap((r) => r.status === "rejected" ? [(r.reason as Error).message] : []);

describe("cambiar de cuenta y cliente:baja a la vez", () => {
  beforeEach(async () => {
    await abrirPico();
    await arranque.$executeRawUnsafe(
      `INSERT INTO llave_cliente (cliente_id, version, sobre, kid_maestra) VALUES ('${CLIENTE_A}', 1, '{}', 'ficticia')`);
    await sinConexion();
  });

  test("con la baja a punto de marcar al cliente, el cambio espera y ya no lo halla", async () => {
    const r = await cruzar(
      (sostener) => darDeBaja((tx) => detenidaAntesDe(tx, "UPDATE cliente SET estado", sostener)),
      () => cambiar(),
    );
    expect(fallos(r.primero, r.segundo)).toEqual(["No hay un cliente activo con ese id."]);
    expect(r.espero).toBe(true);
    expect(r.primero).toMatchObject(BIEN);
  });

  test("con la fila retenida, la baja se rinde y dice que no se hizo", async () => {
    await arranque.$transaction(async (tx) => {
      await tomarFilaDelCliente(tx, CLIENTE_A);
      await expect(darDeBaja()).rejects.toThrow(
        "Hay otra operación en curso sobre este cliente: la baja no se hizo. Repítala en unos segundos.");
    }, PLAZO);
    expect(await avisos()).toEqual({ alertas: 1, abiertos: 1 });
  });

  test("con el cambio a punto de tomar sus candados, la baja espera y después pasa", async () => {
    const r = await cruzar(
      (sostener) => comoMigrador((tx) =>
        cambiarCuentaEnTransaccion(detenidaAntesDe(tx, "vs010:lectura", sostener), CONFIRMADO)),
      () => darDeBaja(),
    );
    expect(fallos(r.primero, r.segundo)).toEqual([]);
    expect(r.espero).toBe(true);
    expect(await avisos()).toEqual({ alertas: 0, abiertos: 0 });
  });
});

describe("cambiar de cuenta y lo demás", () => {
  beforeEach(abrirPico);

  test("la web que ya estaba desconectando termina, y el cambio espera por ella", async () => {
    const r = await cruzar((sostener) => conCliente(CLIENTE_A, USUARIO, async (tx) => {
      await bloquearConexion(tx, CLIENTE_A);
      await sostener();
      expect(await tx.$executeRawUnsafe("UPDATE x_autorizacion SET estado = 'por_retirar', motivo = 'pedido'")).toBe(1);
    }, web), () => cambiar());
    expect(r).toEqual({ espero: true, primero: expect.objectContaining(BIEN), segundo: expect.objectContaining(BIEN) });
    expect(await avisos()).toEqual({ alertas: 1, abiertos: 0 });
  });

  test("sin confirmar no cierra el pico, y x:borrar-lo-leido tampoco", async () => {
    await comoMigrador((tx) => cambiarCuentaEnTransaccion(tx, { clienteId: CLIENTE_A }));
    expect(await avisos()).toEqual({ alertas: 1, abiertos: 1 });
    await sinConexion();
    await comoMigrador((tx) => borrarLoLeidoEnTransaccion(tx, CONFIRMADO));
    expect(await avisos()).toEqual({ alertas: 1, abiertos: 1 });
  });
});
