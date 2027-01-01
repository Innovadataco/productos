/** Cada paso de la cola y de la baja recibe de `x_autorizacion` a lo sumo una fila, haya las que haya. */
import { randomUUID } from "node:crypto";
import { describe, expect, test } from "vitest";
import { crearAlmacenAgenteBase } from "@/conexion-x/almacen-agente-base";
import { crearAlmacenBajaBase } from "@/conexion-x/baja-base";
import { SIN_CONSTANCIA } from "@/conexion-x/constancia";
import { AJUSTES_CONEXION } from "@/conexion-x/tipos";
import type { Transaccion } from "@/db/con-cliente";
import { CUENTA, INICIO, permiso, RETIRO, uuid } from "./apoyo/escenario";
import { vivasSegun, type FilaSimulada } from "./apoyo/consultas-simuladas";

const CLIENTE = uuid(501);
const fila = (n: number): FilaSimulada => ({
  id: uuid(n), estado: "por_retirar", motivo: "pedido", permisoSobre: permiso("p").sobre, llaveVersion: 1,
  permisos: permiso("p").permisos, accesoVenceEn: INICIO, accesoEmitidoEn: INICIO, tokenVersion: 1,
  cuentaId: CUENTA.id, turnoId: null, turnoVenceEn: null, proximoEn: null, venceEn: null, renovacionEnvios: 0,
  retiroPedidoEn: INICIO, retirosEnviados: 0, intentos: 0,
});

function montar(n: number) {
  const filas = Array.from({ length: n }, (_, i) => fila(i + 1));
  const recibidas: number[] = [];
  const entregar = <T>(r: T[]): T[] => (recibidas.push(r.length), r);
  const tx = {
    $queryRaw: async (partes: TemplateStringsArray) => {
      const sql = partes.join("?");
      if (sql.includes("current_setting(")) return [{ es: true }];
      if (sql.includes("string_agg")) return entregar([{ ids: filas.map((f) => f.id).join(",") }]);
      if (sql.includes("count(*) FILTER")) return entregar([{ porRetirar: n, ocupadas: 0, revisarEnX: false }]);
      if (sql.includes("FROM x_autorizacion AS a")) return entregar(vivasSegun(filas, sql, [CLIENTE]));
      if (sql.includes("FROM x_autorizacion")) return entregar(filas);
      return [];
    },
    $queryRawUnsafe: async (sql: string, ...valores: unknown[]) => entregar(vivasSegun(filas, sql, valores)),
    $executeRaw: async () => 1,
    $executeRawUnsafe: async () => 1,
  } as unknown as Transaccion;
  const comun = {
    clienteId: CLIENTE, ahora: () => INICIO, ajustes: AJUSTES_CONEXION,
    enTransaccion: <T>(fn: (t: Transaccion) => Promise<T>) => fn(tx),
  };
  return { recibidas, agente: crearAlmacenAgenteBase(comun), baja: crearAlmacenBajaBase(comun) };
}

describe("con 5.000 filas por retirar", () => {
  test("ningún paso de la cola ni de la baja recibe más de una", async () => {
    const m = montar(5_000);
    expect(await m.agente.tomarRetiro(randomUUID())).toMatchObject({ estado: "por_retirar" });
    await m.agente.terminarRetiro(uuid(9), RETIRO.no_confirmado());
    await m.agente.apartarVencidas();
    await m.agente.tomarIdentificacion(randomUUID());
    await m.agente.vigente();
    await m.agente.tomarRenovacion(randomUUID(), uuid(1), 1);
    await m.agente.guardarRenovacion(randomUUID(), permiso("n"));
    await m.agente.guardarCuenta(randomUUID(), CUENTA);
    const ids = await m.baja.cortar();
    expect(ids).toHaveLength(5_000);
    expect(await m.baja.estado(ids)).toMatchObject({ porRetirar: 5_000 });
    expect(m.recibidas.length).toBeGreaterThan(8);
    expect(Math.max(...m.recibidas)).toBe(1);
  });
});
