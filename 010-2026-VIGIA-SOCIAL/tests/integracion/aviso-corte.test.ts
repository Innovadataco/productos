/** El corte de la conexión encola su aviso en la misma transacción, por los caminos reales de cada rol. */
import type { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { tomarFilaDelCliente } from "@/comandos/x/candados";
import { AJUSTES_CONEXION } from "@/conexion-x/tipos";
import { conClienteDeAgente, type Transaccion } from "@/db/con-cliente";
import { conectar } from "./apoyo/conexiones";
import { CLIENTES, fabricaEnBase, sembrarFilasX, type Roles } from "./apoyo/conexion-x";
import { vaciarBase } from "./apoyo/limpieza";

const [A] = CLIENTES;
let roles: Roles;

beforeAll(() => {
  roles = {
    arranque: conectar("ARRANQUE"),
    webs: [conectar("APP", 1), conectar("APP", 1)],
    agentes: [conectar("AGENTE", 1), conectar("AGENTE", 1)],
    migrador: conectar("MIGRADOR", 1),
  };
});
afterAll(async () => {
  if (!roles) return;
  await vaciarBase(roles.arranque);
  await Promise.all([roles.arranque, roles.migrador, ...roles.webs, ...roles.agentes].map((db) => db.$disconnect()));
});

/** El cliente A conectado; la fila, sembrada sin disparadores. */
async function conectado() {
  const e = await fabricaEnBase(() => roles)({ ahora: () => new Date(), ajustes: AJUSTES_CONEXION });
  await roles.arranque.$transaction(async (tx) => {
    await tx.$executeRawUnsafe("SET LOCAL session_replication_role = replica");
    await sembrarFilasX(tx, A, 0, "vigente");
  });
  const [fila] = await roles.arranque.$queryRaw<Array<{ id: string }>>`SELECT id::text FROM x_autorizacion`;
  return { e, id: fila!.id };
}

const cola = () => roles.arranque.$queryRaw<Array<{ cliente: string; tipo: string; pico: string | null }>>`
  SELECT cliente_id::text AS cliente, tipo, pico_id::text AS pico FROM aviso_cola ORDER BY en`;
/** El retiro, como lo escribe cada rol. */
const RETIRAR = (motivo: string) => `UPDATE x_autorizacion SET estado = 'por_retirar', motivo = '${motivo}'`;
const UN_CORTE = [{ cliente: A.id, tipo: "corte", pico: null }];

describe("el aviso de corte", () => {
  let c: Awaited<ReturnType<typeof conectado>>;
  beforeEach(async () => void (c = await conectado()));

  test("desconectar a propósito encola un corte, y cerrarlo después no lo repite", async () => {
    await c.e.web(A.id, A.usuarios[0]).pedirRetiro(c.id, "pedido");
    expect(await cola()).toEqual(UN_CORTE);
    await conClienteDeAgente(A.id, (tx) => tx.$executeRawUnsafe(
      "UPDATE x_autorizacion SET estado = 'cerrada', revisar_en_x = true"), roles.agentes[0]);
    expect(await cola()).toEqual(UN_CORTE);
  });

  test.each([
    "UPDATE x_autorizacion SET revisar_en_x = true", "UPDATE x_autorizacion SET permiso_sobre = permiso_sobre",
  ])("lo que el agente cambia sin dejar de estar vigente no es un corte: %s", async (sql) => {
    expect(await conClienteDeAgente(A.id, (tx) => tx.$executeRawUnsafe(sql), roles.agentes[0])).toBe(1);
    expect(await c.e.volcar(A.id)).toMatchObject([{ estado: "vigente" }]);
    expect(await cola()).toEqual([]);
  });

  const auditorias = () => roles.arranque.$queryRaw<unknown[]>`SELECT accion FROM auditoria`;

  test.each<[string, () => Promise<unknown>]>([
    ["la web", () => c.e.web(A.id, A.usuarios[0]).pedirRetiro(c.id, "pedido")],
    ["el agente", () => conClienteDeAgente(A.id,
      (tx: Transaccion) => tx.$executeRawUnsafe(RETIRAR("renovacion_incierta")), roles.agentes[0])],
    ["el migrador", () => roles.migrador.$transaction((tx) => tx.$executeRawUnsafe(RETIRAR("pedido")))],
  ])("si el aviso no se puede guardar, el corte de %s no queda a medias", async (_quien, cortar) => {
    await roles.arranque.$executeRawUnsafe("ALTER TABLE aviso_cola ADD CONSTRAINT sin_cortes CHECK (tipo <> 'corte')");
    try {
      await expect(cortar()).rejects.toThrow(/sin_cortes/);
      expect(await c.e.volcar(A.id)).toMatchObject([{ estado: "vigente", motivo: null }]);
      expect(await cola()).toEqual([]);
      expect(await auditorias()).toEqual([]);
    } finally {
      await roles.arranque.$executeRawUnsafe("ALTER TABLE aviso_cola DROP CONSTRAINT sin_cortes");
    }
  });

  test.each<[string, () => Promise<unknown>]>([
    ["la desconexión de la web", () => c.e.web(A.id, A.usuarios[0]).pedirRetiro(c.id, "pedido")],
    ["el corte del agente", () => conClienteDeAgente(A.id,
      (tx: Transaccion) => tx.$executeRawUnsafe(RETIRAR("renovacion_incierta")), roles.agentes[0])],
  ])("con la fila del cliente tomada como la toma el cambio de cuenta, %s no espera", async (_quien, cortar) => {
    // Solo la fila, sin los candados: la baja y `x:cambiar-cuenta` la toman así.
    await roles.migrador.$transaction(async (tx) => {
      await tomarFilaDelCliente(tx, A.id);
      await cortar();
    }, { timeout: 3_000 });
    expect(await cola()).toEqual(UN_CORTE);
  });
});
