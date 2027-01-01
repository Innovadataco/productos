/** Avisos sin la clave: atender se confirma aparte, nada se da por perdido y nunca sale una lista vacía. */
import type { LlaveroVigente } from "@/agente/vigilante-de-clave";
import { randomBytes } from "node:crypto";
import { describe, expect, test } from "vitest";
import { ErrorAvisosSinLlave } from "@/agente/aviso-destino/abrir";
import { emitirCodigos } from "@/agente/aviso-destino/codigos";
import { despedidasDe } from "@/agente/aviso-destino/despedidas";
import { destinosDe } from "@/agente/aviso-destino/destinos";
import type { DepsCiclos } from "@/agente/ciclos";
import type { DepsLector } from "@/agente/lector-de-cliente";
import type { DepsPreparador } from "@/agente/preparar-cliente";
import { generarLlaveCliente } from "@/cifrado/llave-cliente";
import type { Transaccion } from "@/db/con-cliente";

const CLIENTE = "00000000-0000-4000-8000-000000000001";
const OTRO = "00000000-0000-4000-8000-000000000002";
const LLAVERO: LlaveroVigente = { activa: "v1", claves: new Map([["v1", randomBytes(32)]]), tandas: new Map() };
const VACIO: LlaveroVigente = { activa: "", claves: new Map(), tandas: new Map() };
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
  test("códigos: atender queda confirmado y la solicitud sigue pedida", async () => {
    const base = crearBase([...llaves]);
    const avisos: string[] = [];
    const salen = await emitirCodigos({
      clienteId: CLIENTE, llavero, llaveDeNumero: randomBytes(32), db: base.db,
      registrar: (evento) => void avisos.push(evento),
    });
    expect(salen).toEqual([]);
    const atendida = base.transacciones.find((t) => t.sql.some((s) => s.includes("vs010_aviso_por_atender")))!;
    expect(atendida.confirmada).toBe(true);
    expect(atendida.sql.some((s) => s.includes("llave_cliente"))).toBe(false);
    expect(base.todo().some((s) => s.includes("vs010_aviso_emitir"))).toBe(false);
    expect(avisos).toEqual(["aviso_llave_no_disponible"]);
  });

  test("destinos falla con su error, sin devolver lista", async () => {
    const base = crearBase([...llaves]);
    await expect(base.tx((tx) => destinosDe(tx, CLIENTE, llavero, { entorno: {} })))
      .rejects.toBeInstanceOf(ErrorAvisosSinLlave);
  });

  test("despedidas marca las entregadas y dice «sin llave» sin lanzar, así las marcas se confirman", async () => {
    const base = crearBase([...llaves], [FILA, { ...FILA, id: "e" }]);
    const avisos: unknown[] = [];
    await expect(base.tx((tx) =>
      despedidasDe(tx, CLIENTE, llavero, { registrar: (...args) => void avisos.push(args) })))
      .resolves.toEqual({ despedidas: [], sinLlave: true });
    expect(base.todo().filter((s) => s.includes("despedida_no_abre"))).toHaveLength(2);
    expect(base.todo().some((s) => s.includes("despedida_cerrar"))).toBe(false);
    expect(base.transacciones[0]!.confirmada).toBe(true);
    expect(avisos).toEqual([["aviso_llave_no_disponible", { cliente: CLIENTE }]]);
  });
});

test("sin nada pendiente no se abre ninguna llave", async () => {
  const base = crearBase([DANADA], []);
  await expect(emitirCodigos({ clienteId: CLIENTE, llavero: VACIO, llaveDeNumero: randomBytes(32), db: base.db }))
    .resolves.toEqual([]);
  expect(base.todo().some((s) => s.includes("llave_cliente"))).toBe(false);
});

test("sin nada pendiente, despedidas no dice «sin llave»", async () => {
  const base = crearBase([DANADA], []);
  await expect(base.tx((tx) => despedidasDe(tx, CLIENTE, VACIO))).resolves.toEqual({ despedidas: [], sinLlave: false });
});

test("el agente y sus avisos no admiten un llavero sin comprobar: lo impide el tipo", () => {
  const delEntorno = { activa: LLAVERO.activa, claves: LLAVERO.claves };
  const leer = () => delEntorno;
  const tx = {} as Transaccion;
  // Nunca se llama: lo mira `typecheck`. Sin `tandas` no viene del vigilante.
  const noSeLlama = () => [
    // @ts-expect-error destinos
    destinosDe(tx, CLIENTE, delEntorno, { entorno: {} }),
    // @ts-expect-error despedidas
    despedidasDe(tx, CLIENTE, delEntorno),
    // @ts-expect-error códigos
    emitirCodigos({ clienteId: CLIENTE, llavero: delEntorno, llaveDeNumero: randomBytes(32), db: {} as never }),
    // @ts-expect-error ciclos
    ({ llavero: leer }) satisfies Pick<DepsCiclos, "llavero">,
    // @ts-expect-error clasificar
    ({ llavero: leer }) satisfies Pick<DepsPreparador, "llavero">,
    // @ts-expect-error leer
    ({ llavero: leer }) satisfies Pick<DepsLector, "llavero">,
  ];
  expect(noSeLlama).toBeTypeOf("function");
});

test("un sobre que no abre se marca y las demás salen", async () => {
  const base = crearBase([BUENA], [FILA]);
  await expect(base.tx((tx) => despedidasDe(tx, CLIENTE, LLAVERO, { registrar: () => {} })))
    .resolves.toEqual({ despedidas: [], sinLlave: false });
  expect(base.todo().filter((s) => s.includes("despedida_no_abre"))).toHaveLength(1);
});

test("un error que no es de la llave se lanza: nada se marca", async () => {
  const caida = new Error("caída");
  const correr = async (partes: TemplateStringsArray) => {
    const sql = partes.join("?");
    if (sql.includes("llave_cliente")) throw caida;
    return sql.includes("vs010_aviso_desp") ? [FILA] : [];
  };
  const tx = { $queryRaw: correr, $executeRaw: correr } as unknown as Transaccion;
  await expect(despedidasDe(tx, CLIENTE, LLAVERO)).rejects.toBe(caida);
});

test("una emisión que falla registra la clase del error, nunca su mensaje", async () => {
  class FalloDeBase extends Error {
    readonly code = "P2010";
    readonly meta = { code: "55P03" };
  }
  const base = crearBase([BUENA], [{ ...FILA, usuario: "00000000-0000-4000-8000-0000000000aa" }]);
  let transacciones = 0;
  const db = {
    $transaction: <T>(fn: (tx: Transaccion) => Promise<T>) => (transacciones += 1) === 3
      ? Promise.reject(new FalloDeBase("+999 000 con el código 123456"))
      : (base.tx(fn) as Promise<T>),
  };
  const registrado: Array<[string, Record<string, string>]> = [];
  await emitirCodigos({
    clienteId: CLIENTE, llavero: LLAVERO, llaveDeNumero: randomBytes(32), db: db as never,
    registrar: (evento, datos) => void registrado.push([evento, { ...datos }]),
  });
  expect(registrado.filter(([evento]) => evento === "aviso_no_se_emitio")).toEqual([["aviso_no_se_emitio", {
    cliente: CLIENTE, usuario: "00000000-0000-4000-8000-0000000000aa", error: "FalloDeBase", codigo: "55P03",
  }]]);
  expect(JSON.stringify(registrado)).not.toContain("123456");
});
