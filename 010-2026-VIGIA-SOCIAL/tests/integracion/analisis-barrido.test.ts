/** Lo que pasa a las 72 horas y a los 90 días, con las políticas y restricciones reales. */
import { Prisma, type PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { pasarATotales, vencer } from "@/analisis/barrido";
import { pedirCandado } from "@/analisis/candado";
import type { Cola } from "@/analisis/cola";
import { crearColaBase } from "@/analisis/cola-base";
import type { Transaccion } from "@/db/con-cliente";
import {
  CLASIFICADA, filaDeAnalisis, PENDIENTE, POR_REVISAR, sembrarAnalisis, SIN_TEXTO, SIN_VINCULO, type Campos,
} from "./apoyo/analisis";
import { conectar } from "./apoyo/conexiones";
import { CLIENTE_A, CLIENTE_B, comoAgente, sembrarClientes } from "./apoyo/gasto";
import { vaciarBase } from "./apoyo/limpieza";

const ZONA = "America/Bogota";
/** El segundo exacto en que vence `PENDIENTE`. */
const VENCE = new Date(PENDIENTE.vence_en as string);

let arranque: PrismaClient;
let agente: PrismaClient;

beforeAll(() => {
  arranque = conectar("ARRANQUE");
  agente = conectar("AGENTE");
});
beforeEach(() => sembrarClientes(arranque));
afterAll(async () => {
  if (arranque) await vaciarBase(arranque);
  await Promise.all([arranque?.$disconnect(), agente?.$disconnect()]);
});

const vencerEn = (ahora: Date, zona = ZONA) => comoAgente(agente, CLIENTE_A)(async (tx) => (await vencer(tx, { ahora, zona, maximo: 500 })).vencidas);

describe("a las 72 horas se corta el vínculo", () => {
  test("de una clasificada quedan las etiquetas, el modelo y la hora; columna por columna", async () => {
    const id = await sembrarAnalisis(arranque, CLIENTE_A, { ...CLASIFICADA, fallos_propios: 2 });
    expect(await vencerEn(VENCE)).toBe(0);
    // Todas las columnas de la tabla: una nueva rompe esta prueba hasta que se decida si puede quedar.
    expect(await filaDeAnalisis(arranque, id)).toEqual({
      id,
      cliente_id: CLIENTE_A,
      estado: "clasificada",
      postura: CLASIFICADA.postura,
      tema: CLASIFICADA.tema,
      gravedad: CLASIFICADA.gravedad,
      modelo: CLASIFICADA.modelo,
      version_instrucciones: CLASIFICADA.version_instrucciones,
      creada_en: "2030-01-01T12:00:00+00:00",
      cerrada_en: "2030-01-01T12:00:00+00:00",
      publicacion_id: null,
      leida_en: null,
      vence_en: null,
      ultimo_intento_en: null,
      proximo_en: null,
      turno_id: null,
      turno_vence_en: null,
      motivo: null,
      contexto: null,
      duracion_ms: null,
      fallos_propios: 0,
    });
  });

  test.each<[string, Campos]>([
    ["pendiente", PENDIENTE],
    ["pendiente con turno puesto", {
      ...PENDIENTE, turno_id: "11111111-1111-4111-8111-111111111111", turno_vence_en: "2030-01-05T00:00:00Z",
      fallos_propios: 2, proximo_en: "2030-01-05T00:00:00Z", motivo: "modelo_no_responde", ultimo_intento_en: "2030-01-04T12:00:00Z",
    }],
    ["por revisar", POR_REVISAR],
  ])("una %s pasa a vencida, sin etiquetas, y se cuenta", async (_nombre, campos) => {
    const id = await sembrarAnalisis(arranque, CLIENTE_A, campos);
    expect(await vencerEn(VENCE)).toBe(1);
    expect(await filaDeAnalisis(arranque, id)).toEqual({
      id, cliente_id: CLIENTE_A, estado: "vencida",
      creada_en: "2030-01-01T12:00:00+00:00", cerrada_en: "2030-01-04T12:00:00+00:00",
      publicacion_id: null, leida_en: null, vence_en: null, ultimo_intento_en: null, proximo_en: null, turno_id: null,
      turno_vence_en: null, motivo: null, contexto: null, duracion_ms: null, fallos_propios: 0,
      postura: null, tema: null, gravedad: null, modelo: null, version_instrucciones: null,
    });
  });

  test("un milisegundo antes no toca nada, lo del otro cliente tampoco, y repetirlo no cambia nada", async () => {
    const mia = await sembrarAnalisis(arranque, CLIENTE_A);
    const ajena = await sembrarAnalisis(arranque, CLIENTE_B);
    expect(await vencerEn(new Date(VENCE.getTime() - 1))).toBe(0);
    expect(await filaDeAnalisis(arranque, mia)).toMatchObject({ estado: "pendiente" });
    expect(await vencerEn(VENCE)).toBe(1);
    const antes = await filaDeAnalisis(arranque, mia);
    expect(await vencerEn(new Date(VENCE.getTime() + 3_600_000))).toBe(0);
    expect(await filaDeAnalisis(arranque, mia)).toEqual(antes);
    expect(await filaDeAnalisis(arranque, ajena)).toMatchObject({ estado: "pendiente" });
  });

  test("la hora se recorta en la zona del cliente, también con media hora de diferencia", async () => {
    const id = await sembrarAnalisis(arranque, CLIENTE_A, SIN_TEXTO);
    await vencerEn(VENCE, "Asia/Kolkata");
    // 12:34 UTC son las 18:04 allá: su hora en punto es 12:30 UTC.
    expect(await filaDeAnalisis(arranque, id)).toMatchObject({ creada_en: "2030-01-01T12:30:00+00:00" });
  });
});

describe("R12 · a los 90 días, totales", () => {
  const DIA_MS = 86_400_000;
  const CREADA = new Date(SIN_VINCULO.creada_en as string);
  const A_LOS_90 = new Date(CREADA.getTime() + 90 * DIA_MS);
  const VIEJA: Campos = { ...CLASIFICADA, ...SIN_VINCULO };
  const pasar = (o: { ahora?: Date; maximo?: number; zona?: string } = {}) =>
    comoAgente(agente, CLIENTE_A)((tx) => pasarATotales(tx, { ahora: A_LOS_90, dias: 90, zona: ZONA, maximo: 500, ...o }));
  const totales = () =>
    arranque.$queryRaw<Array<{ dia: string; estado: string; tema: string; n: number }>>`
      SELECT dia::text AS dia, estado, tema, cantidad::int AS n FROM analisis_total_dia ORDER BY dia, estado, tema`;
  const quedan = async () =>
    (await arranque.$queryRaw<Array<{ n: number }>>`SELECT count(*)::int AS n FROM analisis_mencion`)[0]!.n;

  test("agrupa por día del cliente y etiquetas, y borra las filas", async () => {
    await sembrarAnalisis(arranque, CLIENTE_A, VIEJA);
    await sembrarAnalisis(arranque, CLIENTE_A, VIEJA);
    await sembrarAnalisis(arranque, CLIENTE_A, { ...VIEJA, tema: "otro" });
    // Las 3:00 UTC del 1 son las 22:00 del día anterior en Bogotá.
    await sembrarAnalisis(arranque, CLIENTE_A, { ...SIN_VINCULO, estado: "vencida", creada_en: "2030-01-01T03:00:00Z" });
    expect(await pasar()).toBe(4);
    expect(await quedan()).toBe(0);
    expect(await totales()).toEqual([
      { dia: "2029-12-31", estado: "vencida", tema: "", n: 1 },
      { dia: "2030-01-01", estado: "clasificada", tema: "el corte de agua", n: 2 },
      { dia: "2030-01-01", estado: "clasificada", tema: "otro", n: 1 },
    ]);
  });

  test("antes de los 90 días, o con su publicación todavía, no se toca", async () => {
    await sembrarAnalisis(arranque, CLIENTE_A, VIEJA);
    await sembrarAnalisis(arranque, CLIENTE_A, CLASIFICADA);
    expect(await pasar({ ahora: new Date(A_LOS_90.getTime() - 1) })).toBe(0);
    expect(await pasar({ ahora: new Date(A_LOS_90.getTime() + DIA_MS) })).toBe(1);
    expect(await quedan()).toBe(1);
  });

  test("por tandas suma sobre lo que ya había", async () => {
    for (let i = 0; i < 5; i++) await sembrarAnalisis(arranque, CLIENTE_A, VIEJA);
    expect([await pasar({ maximo: 2 }), await pasar({ maximo: 2 }), await pasar({ maximo: 2 })]).toEqual([2, 2, 1]);
    expect(await totales()).toMatchObject([{ n: 5 }]);
  });

  test("un corte en medio no pierde ni duplica", async () => {
    for (let i = 0; i < 3; i++) await sembrarAnalisis(arranque, CLIENTE_A, VIEJA);
    const corte = new Error("se cortó");
    const cortado = comoAgente(agente, CLIENTE_A)(async (tx) => {
      await pasarATotales(tx, { ahora: A_LOS_90, dias: 90, zona: ZONA, maximo: 500 });
      throw corte;
    });
    await expect(cortado).rejects.toBe(corte);
    expect([await quedan(), await totales()]).toEqual([3, []]);
    await pasar();
    expect([await quedan(), (await totales())[0]!.n]).toEqual([0, 3]);
  });

  test("si no se puede sumar, tampoco se borra", async () => {
    await sembrarAnalisis(arranque, CLIENTE_A, VIEJA);
    await arranque.$executeRawUnsafe("ALTER TABLE analisis_total_dia ADD CONSTRAINT nadie CHECK (cantidad < 0) NOT VALID");
    try {
      await expect(pasar()).rejects.toThrow(/nadie/);
    } finally {
      await arranque.$executeRawUnsafe("ALTER TABLE analisis_total_dia DROP CONSTRAINT nadie");
    }
    expect(await quedan()).toBe(1);
  });
});

test("sin cliente activo el candado lo dice, y nada se corta ni se suma", async () => {
  await sembrarAnalisis(arranque, CLIENTE_A);
  // El superusuario salta las políticas: si no se mirara el candado, aquí se cortaría.
  const sinCliente = await arranque.$transaction(async (tx) => [
    await pedirCandado(tx),
    await vencer(tx, { ahora: VENCE, zona: ZONA, maximo: 500 }),
    await pasarATotales(tx, { ahora: VENCE, dias: 90, zona: ZONA, maximo: 500 }),
  ]);
  expect(sinCliente).toEqual([false, { cortadas: 0, vencidas: 0 }, 0]);
});

describe("lo que corre a cada rato no recorre los 90 días", () => {
  /** El plan de cada consulta, sin ejecutarla. */
  async function planesDe(correr: (tx: Transaccion) => Promise<unknown>): Promise<string> {
    const planes: string[] = [];
    await comoAgente(agente, CLIENTE_A)(async (tx) => {
      await tx.$executeRawUnsafe("SET LOCAL enable_seqscan = off");
      const explicar = async (partes: TemplateStringsArray, ...valores: unknown[]) => {
        const sql = Prisma.sql(partes, ...valores);
        const filas = await tx.$queryRaw<Array<Record<string, string>>>(Prisma.sql`EXPLAIN ${sql}`);
        planes.push(filas.map((f) => Object.values(f)[0]).join("\n"));
        // La primera es la del candado, que exige un cliente activo.
        return planes.length === 1 ? [{ activo: true }] : [];
      };
      await correr({ $queryRaw: explicar, $executeRaw: explicar } as unknown as Transaccion);
    });
    return planes.join("\n");
  }
  /** 90 días de filas ya cortadas y ninguna en el aire: con la tabla vacía cualquier índice cuesta lo mismo. */
  beforeEach(async () => {
    await arranque.$executeRawUnsafe(`INSERT INTO analisis_mencion (cliente_id, creada_en, cerrada_en, estado)
      SELECT '${CLIENTE_A}', '2029-10-01T12:00:00Z'::timestamptz + n * interval '1 hour', '2029-12-31T12:00:00Z', 'vencida'
      FROM generate_series(1, 2000) AS n`);
    await arranque.$executeRawUnsafe("ANALYZE analisis_mencion");
  });
  const cola = (tx: Transaccion) =>
    crearColaBase({ clientes: async () => [], leerSobre: async () => null, leerSello: async () => "sello inventado", enCliente: () => (fn) => fn(tx) });

  test("vencer usa el índice de lo que todavía tiene vínculo", async () => {
    expect(await planesDe((tx) => vencer(tx, { ahora: VENCE, zona: ZONA, maximo: 500 }))).toContain("analisis_mencion_vence_idx");
  });
  test.each<[string, (c: Cola) => Promise<unknown>]>([
    ["barrer", (c) => c.barrerTurnosVencidos(CLIENTE_A, VENCE)],
    ["cerrar", (c) => c.cerrar(CLIENTE_A, CLIENTE_A, { tipo: "sin_texto" }, VENCE)],
    ["soltar", (c) => c.soltar(CLIENTE_A, CLIENTE_A, { ahora: VENCE })],
  ])("%s usa el índice de los turnos", async (_nombre, operacion) => {
    expect(await planesDe((tx) => operacion(cola(tx)))).toContain("analisis_mencion_turno_idx");
  });
  test("tomar usa el índice de la cola", async () => {
    const plan = await planesDe((tx) => cola(tx).tomar(CLIENTE_A, { ahora: VENCE, turnoMs: 1 }));
    expect(plan).toContain("analisis_mencion_cola_idx");
  });
});
