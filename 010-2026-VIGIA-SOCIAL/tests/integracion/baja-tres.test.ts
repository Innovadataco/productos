/**
 * La baja y la purga con filas de la lectura, del análisis y de la conexión con X a la vez, por el comando real
 * (el proceso entero). Datos inventados.
 */
import type { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import type { EstadoFila } from "@/conexion-x/tipos";
import { altaDePersona, altaDeTotal, CLASIFICADA, contarAnalisis, sembrarAnalisis } from "./apoyo/analisis";
import { bajaConReloj } from "./apoyo/comandos-x";
import { conectar } from "./apoyo/conexiones";
import { CLIENTES, sembrarConexion, sembrarFilasX } from "./apoyo/conexion-x";
import { proceso, PURGAR, sembrarCuentas, sobre } from "./apoyo/cuentas";
import { contarLectura, sembrarLectura } from "./apoyo/lectura";
import { vaciarBase } from "./apoyo/limpieza";

const [A, B] = CLIENTES;
const QUIEN_EMPEZO = "persona00@ejemplo.example";
const PLAZO_MS = 60_000;

let arranque: PrismaClient;
let migrador: PrismaClient;

beforeAll(() => {
  arranque = conectar("ARRANQUE");
  migrador = conectar("MIGRADOR");
});

afterAll(async () => {
  if (arranque) await vaciarBase(arranque);
  await Promise.all([arranque, migrador].map((db) => db?.$disconnect()));
});

/** Los dos clientes con los tres; el A con su conexión en `estado`, el vecino conectado. */
async function sembrar(estado: EstadoFila, enviados = 0): Promise<void> {
  await sembrarConexion(arranque);
  await sembrarCuentas(arranque);
  for (const [n, c] of CLIENTES.entries()) {
    // Todo cliente nace con su llave: sin ella la baja se niega.
    await arranque.$executeRawUnsafe(
      `INSERT INTO llave_cliente (cliente_id, version, sobre, kid_maestra) VALUES ('${c.id}', 1, '{}', 'ficticia')`,
    );
    await sembrarLectura(arranque, c.id, { propias: 3, menciones: 2 });
    await sembrarAnalisis(arranque, c.id);
    await sembrarAnalisis(arranque, c.id, CLASIFICADA);
    await arranque.$executeRawUnsafe(altaDeTotal(c.id));
    await arranque.$executeRawUnsafe(altaDePersona(c.id, c.usuarios[0]));
    await arranque.$transaction(async (tx) => {
      await tx.$executeRawUnsafe("SET LOCAL session_replication_role = replica");
      await sembrarFilasX(tx, c, n, n === 0 ? estado : "vigente", n === 0 ? enviados : 0);
    });
  }
}

const una = async <T>(sql: string): Promise<T> => (await arranque.$queryRawUnsafe<T[]>(sql))[0]!;

/** Cuántas filas tiene el cliente en cada tabla de los tres. */
async function filas(cliente: string): Promise<Record<string, number>> {
  const x = await una<Record<string, number>>(`SELECT
    (SELECT count(*)::int FROM x_autorizacion WHERE cliente_id = '${cliente}') AS x_autorizacion,
    (SELECT count(*)::int FROM x_intento WHERE cliente_id = '${cliente}') AS x_intento,
    (SELECT count(*)::int FROM x_cuenta WHERE cliente_id = '${cliente}') AS x_cuenta`);
  return { ...x, ...(await contarLectura(arranque, cliente)), ...(await contarAnalisis(arranque, cliente)) };
}

const enCero = (f: Record<string, number>) => Object.fromEntries(Object.keys(f).map((t) => [t, 0]));

const cliente = () =>
  una<{ estado: string; llaves: number; revisar: number }>(`SELECT estado,
    (SELECT count(*)::int FROM llave_cliente WHERE cliente_id = c.id AND destruida_en IS NULL) AS llaves,
    (SELECT count(*)::int FROM auditoria WHERE cliente_id = c.id AND accion = 'X_REVISAR_EN_X') AS revisar
    FROM cliente c WHERE id = '${A.id}'`);

const darDeBaja = (...mas: string[]) => proceso(["baja", "--cliente", A.id, ...mas]);

describe("cliente:baja con filas de los tres", () => {
  test("los disparadores que corren al darla son estos, en este orden", async () => {
    const hechos = await arranque.$queryRawUnsafe<Array<{ nombre: string }>>(
      `SELECT tgname::text AS nombre FROM pg_trigger WHERE tgrelid = 'public.cliente'::regclass AND NOT tgisinternal
         AND tgconstraint = 0 AND (tgtype & 2) = 0 AND (tgtype & 16) <> 0 ORDER BY tgname::text COLLATE "C"`,
    );
    // PostgreSQL los corre por nombre: de él salen los bloqueos, lectura, análisis y conexión.
    expect(hechos.map((h) => h.nombre)).toEqual(
      ["cliente_baja_borra_lectura", "cliente_baja_borra_persona", "cliente_baja_conexion_x",
        "cliente_baja_numero_aviso", "cliente_baja_pico_aviso"],
    );
  });

  test.each([
    ["el retiro enviado sin confirmar", "por_retirar", 1, ["--aunque-x-no-responda"], 1, /Revisar en X/],
    ["el retiro hecho", "cerrada", 0, [], 0, /^$/],
  ] as const)("con %s pasa y no queda una fila; el vecino, intacto", async (...caso) => {
    const [, estado, enviados, opcion, revisar, dice] = caso;
    await sembrar(estado, enviados);
    const [antes, vecino] = [await filas(A.id), await filas(B.id)];
    expect(Object.values(antes).every((n) => n > 0)).toBe(true);
    const r = darDeBaja(...opcion);
    expect(r.codigo).toBe(0);
    expect(r.error).toMatch(dice);
    expect(await filas(A.id)).toEqual(enCero(antes));
    expect(await filas(B.id)).toEqual(vecino);
    expect(await cliente()).toEqual({ estado: "baja", llaves: 0, revisar });
  }, PLAZO_MS);

  // Con el reloj en la mano: por el proceso, cada una esperaría 3 minutos.
  test.each([
    ["una conexión abierta", "vigente", 0, "baja", /ya quedó cortada/],
    ["un retiro sin ningún envío", "por_retirar", 0, "pedido", /ya quedó cortada/],
    ["un retiro enviado sin confirmar y sin la opción", "por_retirar", 1, "pedido", /--aunque-x-no-responda/],
  ] as const)("con %s, sin el agente, se niega y no borra nada", async (...caso) => {
    const [, estado, enviados, motivo, dice] = caso;
    await sembrar(estado, enviados);
    const [antes, vecino] = [await filas(A.id), await filas(B.id)];
    await expect(bajaConReloj(migrador).correr()).rejects.toThrow(dice);
    // El corte sí ocurrió: los intentos ya no están.
    expect(await filas(A.id)).toEqual({ ...antes, x_intento: 0 });
    expect(await filas(B.id)).toEqual(vecino);
    expect(await cliente()).toEqual({ estado: "activo", llaves: 1, revisar: 0 });
    expect(await una(`SELECT estado, motivo, retiros_enviados AS enviados FROM x_autorizacion
      WHERE cliente_id = '${A.id}'`)).toEqual({ estado: "por_retirar", motivo, enviados });
  }, PLAZO_MS);
});

describe("cuenta:purgar con filas de los tres", () => {
  test.each([
    ["con el cliente activo", false],
    ["después de la baja del cliente", true],
  ] as const)("%s borra lo vencido y no toca lo de nadie", async (_caso, conBaja) => {
    await sembrar("por_retirar", 1);
    // Algo vencido de verdad, para que la purga borre.
    await arranque.$executeRawUnsafe(`INSERT INTO reto_gastado (huella, proposito, vence_en)
      VALUES (decode(repeat('ab', 32), 'hex'), 'entrada', now() - interval '2 days')`);
    if (conBaja) expect(darDeBaja("--aunque-x-no-responda").codigo).toBe(0);
    expect(proceso(sobre("baja-cuenta", QUIEN_EMPEZO)).codigo).toBe(0);
    const [antes, vecino] = [await filas(A.id), await filas(B.id)];
    const purga = proceso(PURGAR);
    expect(purga.codigo).toBe(0);
    expect((JSON.parse(purga.salida) as { borradas: number }).borradas).toBeGreaterThan(0);
    expect(await filas(A.id)).toEqual(antes);
    expect(await filas(B.id)).toEqual(vecino);
  }, PLAZO_MS);
});
