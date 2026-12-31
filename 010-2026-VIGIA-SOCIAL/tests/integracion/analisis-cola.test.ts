/** La cola sobre PostgreSQL: el mismo contrato que la de memoria y lo que solo se ve con dos conexiones. */
import { randomUUID } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { crearColaBase } from "@/analisis/cola-base";
import type { Transaccion } from "@/db/con-cliente";
import { contratoDeLaCola, type BancoDeCola } from "../unit/analisis/apoyo/contrato-cola";
import { filaDeAnalisis, hayQuienEspera, PENDIENTE, sembrarAnalisis } from "./apoyo/analisis";
import { conectar } from "./apoyo/conexiones";
import { CLIENTE_A, CLIENTE_B, comoAgente, sembrarClientes } from "./apoyo/gasto";
import { vaciarBase } from "./apoyo/limpieza";

let arranque: PrismaClient;
let agente: PrismaClient;

beforeAll(() => {
  arranque = conectar("ARRANQUE");
  agente = conectar("AGENTE", 3);
});
afterAll(async () => {
  if (arranque) await vaciarBase(arranque);
  await Promise.all([arranque?.$disconnect(), agente?.$disconnect()]);
});

const leerSobre = async (_tx: Transaccion, publicacionId: string): Promise<unknown> => ({ de: publicacionId });
const leerSello = async () => "sello inventado";
const clientes = async () => {
  const filas = await agente.$queryRaw<Array<{ id: string }>>`SELECT c::text AS id FROM vs010_clientes_activos() c`;
  return filas.map((f) => f.id);
};
const crear = () => crearColaBase({ clientes, enCliente: (cliente) => comoAgente(agente, cliente), leerSobre, leerSello });

async function banco(): Promise<BancoDeCola> {
  await sembrarClientes(arranque);
  return {
    cola: crear(),
    clientes: [CLIENTE_A, CLIENTE_B],
    sembrar: (cliente, { creadaEn, venceEn }) =>
      sembrarAnalisis(arranque, cliente, {
        creada_en: creadaEn.toISOString(),
        leida_en: creadaEn.toISOString(),
        vence_en: venceEn.toISOString(),
      }),
    mirar: async (_cliente, id) => {
      const fila = (await filaDeAnalisis(arranque, id))!;
      return {
        estado: fila.estado as string,
        fallosPropios: fila.fallos_propios as number,
        motivo: fila.motivo as string | null,
        proximoEn: fila.proximo_en ? new Date(fila.proximo_en as string) : null,
      };
    },
  };
}

contratoDeLaCola("PostgreSQL", banco);

const AHORA = new Date("2030-01-01T13:00:00Z");
const TOMA = { ahora: AHORA, turnoMs: 180_000 };

describe("lo que queda escrito", () => {
  test("al tomar: turno, plazo e intento; el sobre es el de su publicación", async () => {
    const { cola } = await banco();
    const publicacion_id = randomUUID();
    const id = await sembrarAnalisis(arranque, CLIENTE_A, { ...PENDIENTE, publicacion_id });
    const tomada = await cola.tomar(CLIENTE_A, TOMA);
    expect(tomada).toMatchObject({ id, fallosPropios: 0, sobre: { de: publicacion_id } });
    const fila = (await filaDeAnalisis(arranque, id))!;
    expect(fila.turno_id).toBe(tomada!.turnoId);
    expect(new Date(fila.turno_vence_en as string)).toEqual(new Date(AHORA.getTime() + 180_000));
    expect(new Date(fila.ultimo_intento_en as string)).toEqual(AHORA);
  });

  test("al clasificar, cada campo en su columna y nada más", async () => {
    const { cola } = await banco();
    const id = await sembrarAnalisis(arranque, CLIENTE_A, { ...PENDIENTE, motivo: "modelo_no_responde", fallos_propios: 1 });
    const { turnoId } = (await cola.tomar(CLIENTE_A, TOMA))!;
    const cierre = {
      tipo: "clasificada" as const,
      etiquetas: { postura: "a_favor" as const, tema: "la feria", gravedad: "baja" as const },
      contexto: "sin_contexto" as const,
      sello: "sello inventado",
      modelo: "gemma2:27b",
      versionInstrucciones: "vigia-clasificador-2",
      duracionMs: 4_400,
    };
    expect(await cola.cerrar(CLIENTE_A, turnoId, cierre, AHORA)).toBe(true);
    expect(await filaDeAnalisis(arranque, id)).toMatchObject({
      estado: "clasificada", postura: "a_favor", tema: "la feria", gravedad: "baja", contexto: "sin_contexto",
      modelo: "gemma2:27b", version_instrucciones: "vigia-clasificador-2", duracion_ms: 4_400,
      turno_id: null, turno_vence_en: null, proximo_en: null, motivo: null, fallos_propios: 1,
    });
  });

  test("al marcar, la hora en que se supo caído", async () => {
    const { cola } = await banco();
    const id = await sembrarAnalisis(arranque, CLIENTE_A);
    await cola.marcarSinRespuesta(CLIENTE_A, AHORA);
    const fila = (await filaDeAnalisis(arranque, id))!;
    expect(fila).toMatchObject({ motivo: "modelo_no_responde", fallos_propios: 0 });
    expect(new Date(fila.ultimo_intento_en as string)).toEqual(AHORA);
  });
});

describe("R11 · dos conexiones", () => {
  /** Toma con la transacción abierta hasta que `otra` esté esperando el candado del cliente. */
  async function mientrasToma<T>(otra: () => Promise<T>) {
    let segunda: Promise<T> | undefined;
    const retenida = crearColaBase({
      leerSello,
      clientes,
      leerSobre: async () => {
        segunda = otra();
        await expect.poll(() => hayQuienEspera(arranque), { timeout: 1_500, interval: 20 }).toBe(true);
        return null;
      },
      enCliente: (cliente) => comoAgente(agente, cliente),
    });
    const primera = await retenida.tomar(CLIENTE_A, TOMA);
    return { primera, segunda: await segunda! };
  }

  test("no toman la misma: con una sola, la segunda se va sin nada", async () => {
    const { cola } = await banco();
    await sembrarAnalisis(arranque, CLIENTE_A);
    const { primera, segunda } = await mientrasToma(() => cola.tomar(CLIENTE_A, TOMA));
    expect(primera).not.toBeNull();
    expect(segunda).toBeNull();
  });

  test("con dos, cada una se lleva la suya", async () => {
    const { cola } = await banco();
    await sembrarAnalisis(arranque, CLIENTE_A);
    await sembrarAnalisis(arranque, CLIENTE_A);
    const { primera, segunda } = await mientrasToma(() => cola.tomar(CLIENTE_A, TOMA));
    expect(segunda).not.toBeNull();
    expect(segunda!.id).not.toBe(primera!.id);
  });

  test("el lento que vuelve no guarda sobre el turno de otro", async () => {
    const { cola } = await banco();
    const id = await sembrarAnalisis(arranque, CLIENTE_A);
    const lento = (await cola.tomar(CLIENTE_A, TOMA))!;
    const luego = new Date(AHORA.getTime() + 181_000);
    expect(await cola.barrerTurnosVencidos(CLIENTE_A, luego)).toBe(1);
    const despues = new Date(luego.getTime() + 60_000);
    const otro = (await cola.tomar(CLIENTE_A, { ...TOMA, ahora: despues }))!;
    expect(otro.id).toBe(id);
    expect(await cola.cerrar(CLIENTE_A, lento.turnoId, { tipo: "sin_texto" }, despues)).toBe(false);
    expect(await cola.cerrar(CLIENTE_A, otro.turnoId, { tipo: "sin_texto" }, despues)).toBe(true);
  });

  test("con el cliente ya de baja, nada", async () => {
    const { cola } = await banco();
    await sembrarAnalisis(arranque, CLIENTE_A);
    await arranque.$transaction([
      arranque.$executeRawUnsafe("SET LOCAL session_replication_role = replica"),
      arranque.$executeRawUnsafe(`UPDATE cliente SET estado = 'baja', baja_en = now() WHERE id = '${CLIENTE_A}'`),
    ]);
    expect(await cola.clientes()).toEqual([CLIENTE_B]);
    expect(await cola.tomar(CLIENTE_A, TOMA)).toBeNull();
    expect(await cola.barrerTurnosVencidos(CLIENTE_A, TOMA.ahora)).toBe(0);
    expect(await cola.cerrar(CLIENTE_A, CLIENTE_A, { tipo: "sin_texto" }, TOMA.ahora)).toBe(false);
    expect(await cola.soltar(CLIENTE_A, CLIENTE_A, { ahora: TOMA.ahora })).toBe(false);
  });
});
