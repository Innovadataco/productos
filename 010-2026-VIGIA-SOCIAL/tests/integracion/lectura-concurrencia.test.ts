/** El borrado con las políticas reales, y la baja a la vez que un guardado o un olvido, con el orden forzado. */
import { randomUUID } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { bajaEnTransaccion } from "@/comandos/baja";
import { conMigrador } from "@/db/migrador";
import type { EnTransaccion } from "@/gasto/transaccion";
import { crearAlmacenBase } from "@/lectura/almacen-base";
import { estadoInicial } from "@/lectura/recorrido";
import { conectar } from "./apoyo/conexiones";
import { CLIENTE_A, comoAgente, sembrarClientes } from "./apoyo/gasto";
import { contarLectura, sembrarLectura, TABLAS_DE_LECTURA } from "./apoyo/lectura";
import { vaciarBase } from "./apoyo/limpieza";
import { conPermisoDeOlvidar } from "./apoyo/olvidar";

const NADA = Object.fromEntries(TABLAS_DE_LECTURA.map((t) => [t, 0]));

let arranque: PrismaClient;
let agente: PrismaClient;

beforeAll(() => {
  arranque = conectar("ARRANQUE");
  agente = conectar("AGENTE", 3);
});
beforeEach(async () => {
  await vaciarBase(arranque);
  await sembrarClientes(arranque);
  await arranque.$executeRawUnsafe(
    `INSERT INTO llave_cliente (cliente_id, version, sobre, kid_maestra) VALUES ('${CLIENTE_A}', 1, '{}', 'ficticia')`,
  );
});
afterAll(async () => {
  if (arranque) await vaciarBase(arranque);
  await Promise.all([arranque?.$disconnect(), agente?.$disconnect()]);
});

const almacenCon = (enTransaccion: EnTransaccion) =>
  crearAlmacenBase({ clienteId: CLIENTE_A, enTransaccion, ahora: () => new Date(), turnoMs: 300_000 });
const almacen = () => almacenCon(comoAgente(agente, CLIENTE_A));

/** Alguien espera un bloqueo: así se sabe que el otro está detenido, no solo que tarda. */
const alguienEspera = () =>
  expect
    .poll(async () => {
      const [f] = await arranque.$queryRaw<Array<{ n: number }>>`
        SELECT count(*)::int AS n FROM pg_locks WHERE NOT granted`;
      return f!.n;
    }, { timeout: 1_500, interval: 20 })
    .toBeGreaterThan(0);

const PAGINA = {
  estado: { ...estadoInicial("propias"), marca: "9" },
  cifras: [],
  nuevas: [
    {
      fila: {
        id: randomUUID(), xId: "900", origen: "propia" as const, autorXId: null, tipo: "original" as const,
        conversacionXId: null, respondeAXId: null, creadaEn: new Date(), venceEn: null,
        textoSobre: { v: 1 as const, kid: "v1", iv: "", tag: "", ct: "" }, llaveVersion: 1,
      },
      terceros: null,
      huella: Buffer.alloc(32, 9),
      huellaVenceEn: null,
    },
  ],
};

const OLVIDAR = "SELECT vs010_olvidar_publicacion('900', sha256('900'::bytea), 'solicitud')";
const olvidar = () => conPermisoDeOlvidar(arranque, CLIENTE_A)((tx) => tx.$executeRawUnsafe(OLVIDAR));

/** Da la baja y, sin confirmarla, arranca `otro`; confirma cuando ya está esperando. */
async function bajaAntesDe<T>(otro: () => Promise<T>): Promise<PromiseSettledResult<T>> {
  let resultado: Promise<PromiseSettledResult<T>> | undefined;
  await conMigrador(async (tx) => {
    await bajaEnTransaccion(tx, CLIENTE_A);
    resultado = Promise.allSettled([otro()]).then(([r]) => r!);
    await alguienEspera();
  });
  return resultado!;
}

/** `antes` hace lo suyo y, sin confirmar, arranca la baja; confirma cuando la baja ya está esperando. */
async function bajaDespuesDe(
  antes: (retenida: EnTransaccion) => Promise<unknown>,
  abrir: EnTransaccion = comoAgente(agente, CLIENTE_A),
): Promise<void> {
  let baja: Promise<unknown> | undefined;
  await antes((fn) =>
    abrir(async (tx) => {
      const resultado = await fn(tx);
      baja = conMigrador((t) => bajaEnTransaccion(t, CLIENTE_A));
      await alguienEspera();
      return resultado;
    }),
  );
  await baja;
}

describe("borrar lo vencido con las políticas reales", () => {
  test("se lleva las menciones, los ids de terceros y las huellas vencidas, y deja lo vigente", async () => {
    await sembrarLectura(arranque, CLIENTE_A, { propias: 2, menciones: 4 });
    await arranque.$executeRawUnsafe(
      `UPDATE publicacion_tercero SET vence_en = now() - interval '1 minute'
       WHERE publicacion_id = (SELECT id FROM publicacion WHERE x_id = '1')`,
    );
    expect(await almacen().borrarVencido(500)).toEqual({ menciones: 2, terceros: 1, huellas: 2 });
    expect(await contarLectura(arranque, CLIENTE_A)).toMatchObject({
      publicacion: 4,
      publicacion_tercero: 1,
      publicacion_huella: 2,
    });
  });
});

describe("la baja a la vez que otra cosa", () => {
  beforeEach(async () => {
    await sembrarLectura(arranque, CLIENTE_A, { propias: 2, menciones: 2 });
    await arranque.$executeRawUnsafe("UPDATE lectura_cliente SET turno_id = NULL, turno_vence_en = NULL");
  });

  test("un guardado que la espera no deja nada", async () => {
    const turno = randomUUID();
    expect(await almacen().tomarTurno(turno)).toBe(true);
    const r = await bajaAntesDe(() => almacen().guardarPagina(turno, PAGINA));
    expect(r.status).toBe("rejected");
    expect(await contarLectura(arranque, CLIENTE_A)).toEqual(NADA);
  });

  test("un olvido que la espera falla y no deja la huella de un cliente dado de baja", async () => {
    const r = await bajaAntesDe(olvidar);
    expect(await contarLectura(arranque, CLIENTE_A)).toEqual(NADA);
    expect(String(r.status === "rejected" && r.reason)).toMatch(/no hay un cliente activo/);
  });

  test("ella espera a un guardado sin confirmar y borra también lo que trajo", async () => {
    const turno = randomUUID();
    expect(await almacen().tomarTurno(turno)).toBe(true);
    await bajaDespuesDe((retenida) => almacenCon(retenida).guardarPagina(turno, PAGINA));
    expect(await contarLectura(arranque, CLIENTE_A)).toEqual(NADA);
  });

  test("ella espera a un olvido sin confirmar y borra su huella", async () => {
    await bajaDespuesDe((retenida) => retenida((tx) => tx.$executeRawUnsafe(OLVIDAR)),
      conPermisoDeOlvidar(arranque, CLIENTE_A));
    expect(await contarLectura(arranque, CLIENTE_A)).toEqual(NADA);
  });
});
