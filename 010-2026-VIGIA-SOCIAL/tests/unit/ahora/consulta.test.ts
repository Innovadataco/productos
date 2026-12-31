/** Lo que da la consulta se compara con la base real en tests/integracion/ahora-consulta.test.ts. */
import { expect, test, vi } from "vitest";
import { contar } from "@/ahora/consulta";
import type { Transaccion } from "@/db/con-cliente";
import { hora } from "./apoyo";

const PERIODO = { desde: hora("14:21"), desdeHora: hora("14:00"), hasta: hora("15:21"), conTemas: true };
const QUE = {
  ahora: hora("15:21"), medianoche: hora("0:00"), gravesDesde: hora("0:00"), temas: ["el agua"], trasLectura: null, periodos: [PERIODO, PERIODO],
};
const con = (filas: unknown[]) => {
  const $queryRaw = vi.fn(async () => filas);
  return { $queryRaw, tx: { $queryRaw } as unknown as Transaccion };
};

test("todos los conteos salen de una sola sentencia: entre dos, un barrido los descuadraría", async () => {
  const { tx, $queryRaw } = con([{ periodos: [], temas: [], graves: { total: 0, deAyer: 0 }, gravesRecientes: [], pendientes: {} }]);
  expect((await contar(tx, QUE)).periodos).toHaveLength(2);
  expect($queryRaw).toHaveBeenCalledTimes(1);
});

test("si la base no responde su fila, falla: no cuenta cero", async () => {
  await expect(contar(con([]).tx, QUE)).rejects.toThrow(/no devolvió su fila/);
});
