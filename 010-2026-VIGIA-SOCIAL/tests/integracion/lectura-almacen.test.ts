/**
 * El almacén de lectura contra PostgreSQL real, con el rol del agente y dos conexiones: las mismas baterías que el
 * de memoria, con la hora inyectada.
 *
 * La base solo deja borrar lo vencido según SU reloj, y las baterías adelantan uno propio. Mientras corren, el
 * superusuario añade políticas sin esa condición y luego las quita. La condición real se prueba en
 * `lectura-permisos.test.ts`.
 */
import type { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { crearAlmacenBase } from "@/lectura/almacen-base";
import { contratoDelAlmacen, type AlmacenDePrueba, type FabricaAlmacen } from "../unit/lectura/apoyo/contrato-almacen";
import { clave, montar, nueva, uuid } from "../unit/lectura/apoyo/contrato-base";
import { conectar } from "./apoyo/conexiones";
import { CLIENTE_A, comoAgente, sembrarClientes } from "./apoyo/gasto";
import { vaciarBase } from "./apoyo/limpieza";
import { conPermisoDeOlvidar } from "./apoyo/olvidar";

const BORRABLES = ["publicacion", "publicacion_tercero", "publicacion_huella"] as const;

let arranque: PrismaClient;
let migrador: PrismaClient;
let agente: PrismaClient;
let otroAgente: PrismaClient;

beforeAll(async () => {
  arranque = conectar("ARRANQUE");
  migrador = conectar("MIGRADOR");
  agente = conectar("AGENTE", 5);
  otroAgente = conectar("AGENTE", 5);
  for (const tabla of BORRABLES) {
    const solo = tabla === "publicacion" ? " AND origen = 'mencion'" : "";
    const propio = `cliente_id = (SELECT vs010_cliente_actual())${solo}`;
    // Una corrida cortada pudo dejarlas puestas.
    await arranque.$executeRawUnsafe(`DROP POLICY IF EXISTS de_prueba_borra ON ${tabla}`);
    await arranque.$executeRawUnsafe(`DROP POLICY IF EXISTS de_prueba_bloquea ON ${tabla}`);
    await arranque.$executeRawUnsafe(`CREATE POLICY de_prueba_borra ON ${tabla} FOR DELETE TO vs010_agente USING (${propio})`);
    await arranque.$executeRawUnsafe(
      `CREATE POLICY de_prueba_bloquea ON ${tabla} FOR UPDATE TO vs010_agente USING (${propio}) WITH CHECK (false)`,
    );
  }
});

afterAll(async () => {
  if (arranque) {
    for (const tabla of BORRABLES) {
      await arranque.$executeRawUnsafe(`DROP POLICY IF EXISTS de_prueba_borra ON ${tabla}`);
      await arranque.$executeRawUnsafe(`DROP POLICY IF EXISTS de_prueba_bloquea ON ${tabla}`);
    }
    await vaciarBase(arranque);
  }
  await Promise.all([arranque, migrador, agente, otroAgente].map((db) => db?.$disconnect()));
});

const fechas = <T extends Record<string, unknown>>(filas: T[]) => filas.map((f) => ({ ...f }));

async function volcar(): Promise<Awaited<ReturnType<AlmacenDePrueba["volcar"]>>> {
  const filas = await arranque.$queryRaw<never[]>`
    SELECT id::text AS id, x_id AS "xId", origen, autor_x_id AS "autorXId", tipo, conversacion_x_id AS "conversacionXId",
      responde_a_x_id AS "respondeAXId", creada_en AS "creadaEn", vence_en AS "venceEn", texto_sobre AS "textoSobre",
      llave_version AS "llaveVersion"
    FROM publicacion ORDER BY x_id`;
  const terceros = await arranque.$queryRaw<never[]>`
    SELECT p.x_id AS "xId", t.responde_a_x_id AS "respondeAXId", t.conversacion_x_id AS "conversacionXId",
      t.vence_en AS "venceEn"
    FROM publicacion_tercero t JOIN publicacion p ON p.id = t.publicacion_id ORDER BY p.x_id`;
  const cifras = await arranque.$queryRaw<Array<Record<string, unknown>>>`
    SELECT p.x_id, c.leida_en, c.vistas::int, c.me_gusta::int, c.reposts::int, c.citas::int, c.respuestas::int
    FROM publicacion_cifras c JOIN publicacion p ON p.id = c.publicacion_id ORDER BY p.x_id, c.leida_en`;
  const seguidores = await arranque.$queryRaw<never[]>`
    SELECT to_char(dia, 'YYYY-MM-DD') AS dia, leida_en AS "leidaEn", seguidores::int AS seguidores
    FROM cuenta_seguidores ORDER BY dia`;
  const huellas = await arranque.$queryRaw<Array<{ vence_en: Date }>>`
    SELECT vence_en FROM publicacion_huella ORDER BY huella`;
  return {
    filas: fechas(filas),
    terceros: fechas(terceros),
    cifras: cifras.map((c) => ({
      xId: c.x_id as string,
      leidaEn: c.leida_en as Date,
      cifras: {
        vistas: c.vistas as number,
        meGusta: c.me_gusta as number,
        reposts: c.reposts as number,
        citas: c.citas as number,
        respuestas: c.respuestas as number,
      },
    })),
    seguidores: fechas(seguidores),
    huellas: huellas.map((h) => h.vence_en),
  };
}

const fabrica: FabricaAlmacen = async ({ ahora, turnoMs }) => {
  await sembrarClientes(arranque);
  const crear = (db: PrismaClient) => crearAlmacenBase({ clienteId: CLIENTE_A, enTransaccion: comoAgente(db, CLIENTE_A), ahora, turnoMs });
  return {
    almacen: crear(agente),
    otraConexion: () => crear(otroAgente),
    volcar,
    // La función pone 8 días; la batería pide otro plazo y lo ajusta el superusuario.
    async olvidar({ xId, huella }, venceEn) {
      await conPermisoDeOlvidar(arranque, CLIENTE_A)(
        (tx) => tx.$executeRaw`SELECT vs010_olvidar_publicacion(${xId}, ${huella}::bytea, 'solicitud')`,
      );
      await arranque.$executeRaw`
        UPDATE publicacion_huella SET vence_en = ${venceEn.toISOString()}::text::timestamptz WHERE huella = ${huella}::bytea`;
    },
    async borrarLoLeido() {
      await migrador.$executeRaw`SELECT vs010_borrar_lo_leido(${CLIENTE_A}::text::uuid)`;
    },
  };
};

contratoDelAlmacen("PostgreSQL", fabrica);

/** Cuántas sesiones esperan un bloqueo de aviso: así se sabe que el guardado está detenido, no solo lento. */
async function esperando(): Promise<number> {
  const [f] = await arranque.$queryRaw<Array<{ n: number }>>`
    SELECT count(*)::int AS n FROM pg_locks WHERE locktype = 'advisory' AND NOT granted`;
  return f!.n;
}

// La batería no fija el orden: aquí el olvido queda sin confirmar mientras llega el guardado.
describe("guardar mientras un olvido aún no confirma", () => {
  test("espera a que confirme y no vuelve a poner la publicación", async () => {
    await vaciarBase(arranque);
    const m = await montar(fabrica);
    await m.almacen.tomarTurno(uuid(1));
    const { xId, huella } = clave(1);
    let guardado: Promise<void> | undefined;
    await conPermisoDeOlvidar(arranque, CLIENTE_A)(async (tx) => {
      await tx.$executeRaw`SELECT vs010_olvidar_publicacion(${xId}, ${huella}::bytea, 'solicitud')`;
      guardado = m.almacen.guardarPagina(uuid(1), m.lote({ nuevas: [nueva(1)] }));
      await expect.poll(esperando, { timeout: 3_000 }).toBe(1);
    });
    await guardado;
    expect((await volcar()).filas).toEqual([]);
  });
});
