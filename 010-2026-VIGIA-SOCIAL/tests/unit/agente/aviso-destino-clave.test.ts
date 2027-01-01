/** Avisos sin la clave: la purga se confirma aparte, nada se da por perdido y nunca sale una lista vacía. */
import { randomBytes } from "node:crypto";
import { describe, expect, test } from "vitest";
import { ErrorAvisosSinLlave } from "@/agente/aviso-destino/abrir";
import { emitirCodigos } from "@/agente/aviso-destino/codigos";
import { despedidasDe } from "@/agente/aviso-destino/despedidas";
import { destinosDe } from "@/agente/aviso-destino/destinos";
import { generarLlaveCliente } from "@/cifrado/llave-cliente";
import type { Llavero } from "@/cifrado/llavero";
import type { Transaccion } from "@/db/con-cliente";

const CLIENTE = "00000000-0000-4000-8000-000000000001";
const OTRO = "00000000-0000-4000-8000-000000000002";
const LLAVERO: Llavero = { activa: "v1", claves: new Map([["v1", randomBytes(32)]]) };
const VACIO: Llavero = { activa: "", claves: new Map() };
const BUENA = generarLlaveCliente(CLIENTE, 1, LLAVERO).sobre;
const DANADA = generarLlaveCliente(OTRO, 1, LLAVERO).sobre;
const FILA = { solicitud: "s", usuario: "u", sobre: {}, version: 1, id: "d", desde: null, hasta: null };

/** Anota, por transacción, las sentencias y si se confirmó. */
function crearBase(llaves: unknown[], filas: unknown[] = [FILA]) {
  const transacciones: Array<{ sql: string[]; confirmada: boolean }> = [];
  const db = {
    $transaction: async <T>(fn: (tx: Transaccion) => Promise<T>) => {
      const actual = { sql: [] as string[], confirmada: false };
      transacciones.push(actual);
      const correr = async (partes: TemplateStringsArray) => {
        const sql = partes.join("?").replace(/\s+/g, " ").trim();
        actual.sql.push(sql);
        if (sql.includes("FROM llave_cliente")) return llaves.map((sobre) => ({ version: 1, sobre }));
        if (sql.includes("vs010_aviso_por_atender") || sql.includes("vs010_aviso_desp")) return filas;
        if (sql.includes("vs010_aviso_destinos")) return filas;
        if (sql.includes("vs010_aviso_emitir")) return [{ sale: false }];
        return [];
      };
      const resultado = await fn({ $queryRaw: correr, $executeRaw: correr } as unknown as Transaccion);
      actual.confirmada = true;
      return resultado;
    },
  };
  const todo = () => transacciones.flatMap((t) => t.sql);
  return { db: db as never, tx: (fn: (t: Transaccion) => Promise<unknown>) => db.$transaction(fn), transacciones, todo };
}

const SIN_LLAVE = [
  ["la clave no está comprobada", VACIO, [BUENA]],
  ["la llave del cliente está dañada", LLAVERO, [DANADA]],
  ["el cliente no tiene llaves vivas", LLAVERO, []],
] as const;

describe.each(SIN_LLAVE)("cuando %s", (_, llavero, llaves) => {
  test("códigos: la purga queda confirmada y la solicitud sigue pedida", async () => {
    const base = crearBase([...llaves]);
    const avisos: string[] = [];
    const salen = await emitirCodigos({
      clienteId: CLIENTE, llavero, llaveDeNumero: randomBytes(32), db: base.db,
      registrar: (evento) => void avisos.push(evento),
    });
    expect(salen).toEqual([]);
    const purga = base.transacciones.find((t) => t.sql.some((s) => s.includes("vs010_aviso_por_atender")))!;
    expect(purga.confirmada).toBe(true);
    expect(purga.sql.some((s) => s.includes("llave_cliente"))).toBe(false);
    expect(base.todo().some((s) => s.includes("vs010_aviso_emitir"))).toBe(false);
    expect(avisos).toEqual(["aviso_llave_no_disponible"]);
  });

  test("destinos y despedidas fallan con su error, sin devolver lista ni cerrar nada", async () => {
    const base = crearBase([...llaves]);
    await expect(base.tx((tx) => destinosDe(tx, CLIENTE, llavero, { entorno: {} })))
      .rejects.toBeInstanceOf(ErrorAvisosSinLlave);
    await expect(base.tx((tx) => despedidasDe(tx, CLIENTE, llavero))).rejects.toBeInstanceOf(ErrorAvisosSinLlave);
    expect(base.todo().some((s) => s.includes("despedida_cerrar"))).toBe(false);
  });
});

test("sin nada pendiente no se abre ninguna llave", async () => {
  const base = crearBase([DANADA], []);
  await expect(emitirCodigos({ clienteId: CLIENTE, llavero: VACIO, llaveDeNumero: randomBytes(32), db: base.db }))
    .resolves.toEqual([]);
  expect(base.todo().some((s) => s.includes("llave_cliente"))).toBe(false);
});
