/** R20 · la vuelta de borrado: corre por cada cliente, cuenta lo que se va y ningún paso detiene a los demás. */
import type { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { crearTareaBorrar } from "@/agente/borrar";
import { purgarAvisos } from "@/db/con-cliente";
import type { Registro } from "@/registro/log";
import {
  altaDe, altaDePersona, CLASIFICADA, estadosDeAnalisis, sembrarAnalisis, sembrarPublicacion, SIN_VINCULO,
} from "./apoyo/analisis";
import { conectar } from "./apoyo/conexiones";
import { CLIENTE_A, CLIENTE_B, comoAgente, ponerParametro, sembrarClientes, USUARIO } from "./apoyo/gasto";
import { vaciarBase } from "./apoyo/limpieza";
import { ponerDanado } from "./apoyo/parametros";

/** De 2020: la base solo deja borrar lo que venció por su propio reloj. */
const AHORA = new Date("2020-01-04T12:00:00Z");
const VIGENTE = "2020-01-05T12:00:00Z";

let arranque: PrismaClient;
let agente: PrismaClient;

beforeAll(() => {
  arranque = conectar("ARRANQUE");
  agente = conectar("AGENTE", 3);
});
beforeEach(async () => {
  await sembrarClientes(arranque);
  for (const cliente of [CLIENTE_A, CLIENTE_B]) {
    await arranque.$executeRawUnsafe(
      `INSERT INTO llave_cliente (cliente_id, version, sobre, kid_maestra) VALUES ('${cliente}', 1, '{}', 'ficticia')`,
    );
  }
});
afterAll(async () => {
  if (arranque) await vaciarBase(arranque);
  await Promise.all([arranque?.$disconnect(), agente?.$disconnect()]);
});

const publicar = (cliente: string, xId: string, venceEn = AHORA.toISOString()) =>
  sembrarPublicacion(arranque, cliente, {
    xId, creadaEn: "2020-01-01T11:20:00Z", leidaEn: "2020-01-01T12:00:00Z", venceEn,
  });
const publicaciones = async (cliente: string) =>
  (await arranque.$queryRawUnsafe<Array<{ n: number }>>(
    `SELECT count(*)::int AS n FROM publicacion WHERE cliente_id = '${cliente}'`))[0]!.n;

function montar(
  opciones: { clientes?: readonly string[]; alEntrar?: (cliente: string) => void; entorno?: Record<string, string> } = {},
) {
  const lineas: Array<[string, string, Record<string, unknown>]> = [];
  const anotar = (nivel: string) => (mensaje: string, datos: Record<string, unknown> = {}) =>
    void lineas.push([nivel, mensaje, datos]);
  const registro = { debug: vi.fn(), info: anotar("info"), warn: anotar("warn"), error: anotar("error") } as unknown as Registro;
  const tarea = crearTareaBorrar({
    purgarAvisos: () => purgarAvisos(agente),
    clientes: async () => opciones.clientes ?? [CLIENTE_A, CLIENTE_B],
    enCliente: (cliente) => {
      opciones.alEntrar?.(cliente);
      return comoAgente(agente, cliente);
    },
    reloj: { ahora: () => AHORA, esperar: async () => {} },
    registro,
    entorno: opciones.entorno ?? {},
  });
  return { correr: (senal = new AbortController().signal) => tarea(senal), lineas };
}

describe("una vuelta", () => {
  test("borra lo vencido de cada cliente, lo cuenta, y encola lo que sigue vigente", async () => {
    await publicar(CLIENTE_A, "1");
    const vigente = await publicar(CLIENTE_A, "2", VIGENTE);
    await publicar(CLIENTE_B, "3");
    const { correr, lineas } = montar();
    await correr();
    expect([await publicaciones(CLIENTE_A), await publicaciones(CLIENTE_B)]).toEqual([1, 0]);
    expect((await estadosDeAnalisis(arranque, CLIENTE_A)).sort()).toEqual(
      [["sin vínculo", "vencida"], [vigente, "pendiente"]].sort(),
    );
    expect(await estadosDeAnalisis(arranque, CLIENTE_B)).toEqual([["sin vínculo", "vencida"]]);
    expect(lineas.filter(([nivel]) => nivel === "error")).toEqual([]);
  });

  test("no encola lo recién leído: su lectura puede no haber traído aún la publicación a la que responde", async () => {
    const hace = (min: number) => new Date(AHORA.getTime() - min * 60_000).toISOString();
    const leida = (xId: string, min: number) =>
      sembrarPublicacion(arranque, CLIENTE_A, { xId, creadaEn: hace(90), leidaEn: hace(min), venceEn: VIGENTE });
    await leida("1", 4);
    const olvidada = await leida("2", 5);
    await montar().correr();
    expect(await estadosDeAnalisis(arranque, CLIENTE_A)).toEqual([[olvidada, "pendiente"]]);
  });

  test("no necesita permiso, temas, persona ni día de cobro, y quien no tiene nada no deja línea", async () => {
    const { correr, lineas } = montar();
    await correr();
    expect(lineas).toEqual([]);
  });

  test("lo olvidado se lleva su análisis, y lo de más de 90 días pasa a totales", async () => {
    await arranque.$executeRawUnsafe(altaDePersona(CLIENTE_A, USUARIO));
    await sembrarAnalisis(arranque, CLIENTE_A, { ...CLASIFICADA, vence_en: VIGENTE, creada_en: "2020-01-01T11:20:00Z" });
    await sembrarAnalisis(arranque, CLIENTE_A, {
      ...CLASIFICADA, ...SIN_VINCULO, creada_en: "2019-09-01T12:00:00Z", cerrada_en: "2019-09-01T12:00:00Z",
    });
    await montar().correr();
    expect(await estadosDeAnalisis(arranque, CLIENTE_A)).toEqual([]);
    const totales = await arranque.$queryRaw`SELECT cantidad::int AS n FROM analisis_total_dia`;
    expect(totales).toEqual([{ n: 1 }]);
  });
});

test("con más de un lote sin publicación lo corta todo en la misma vuelta, aunque pocas cuenten como vencidas", async () => {
  const de2020 = { creada_en: "2020-01-01T11:20:00Z", leida_en: "2020-01-01T12:00:00Z" };
  const clasificada = { ...CLASIFICADA, ...de2020, ultimo_intento_en: "2020-01-01T12:01:00Z", cerrada_en: "2020-01-01T12:01:00Z" };
  // Las 1.000 primeras las corta el borrado de publicaciones. De lo que queda, las clasificadas vencen antes: el primer
  // lote de `vencidas` corta 500 y solo 100 pasan a vencidas.
  const altas = [
    ...Array.from({ length: 1_000 }, () => altaDe(CLIENTE_A, { ...clasificada, vence_en: "2020-01-01T13:00:00Z" })),
    ...Array.from({ length: 400 }, () => altaDe(CLIENTE_A, { ...clasificada, vence_en: "2020-01-02T00:00:00Z" })),
    ...Array.from({ length: 300 }, () => altaDe(CLIENTE_A, { ...de2020, vence_en: "2020-01-03T00:00:00Z" })),
  ];
  await arranque.$transaction(altas.map((alta) => arranque.$executeRawUnsafe(alta)));
  await montar().correr();
  const filas = await arranque.$queryRaw`
    SELECT estado, count(*)::int AS n, count(publicacion_id)::int AS con_vinculo FROM analisis_mencion GROUP BY estado ORDER BY estado`;
  expect(filas).toEqual([
    { estado: "clasificada", n: 1_400, con_vinculo: 0 },
    { estado: "vencida", n: 300, con_vinculo: 0 },
  ]);
});

describe("ningún fallo detiene el borrado", () => {
  test("con la zona dañada usa la de omisión y borra", async () => {
    await publicar(CLIENTE_A, "1");
    await ponerDanado(arranque, CLIENTE_A, "zona_horaria", 7, USUARIO);
    const { correr, lineas } = montar();
    await correr();
    expect(await estadosDeAnalisis(arranque, CLIENTE_A)).toEqual([["sin vínculo", "vencida"]]);
    expect(lineas.filter(([nivel]) => nivel === "error")).toEqual([]);
  });

  /** Clasificada hace unos 125 días y ya sin publicación: con 90 pasa a totales y con 365 se queda. */
  const antigua = () => sembrarAnalisis(arranque, CLIENTE_A, {
    ...CLASIFICADA, ...SIN_VINCULO, creada_en: "2019-09-01T12:00:00Z", cerrada_en: "2019-09-01T12:00:00Z",
  });

  /** Clasificada hace unos 490 días: pasa del máximo del catálogo. */
  const pasadaDelMaximo = () => sembrarAnalisis(arranque, CLIENTE_A, {
    ...CLASIFICADA, ...SIN_VINCULO, creada_en: "2018-09-01T12:00:00Z", cerrada_en: "2018-09-01T12:00:00Z",
  });

  test("con la retención dañada se conserva el detalle hasta el máximo del catálogo, aunque se pidiera menos", async () => {
    await antigua();
    await ponerDanado(arranque, CLIENTE_A, "retencion_clasificacion_dias", -1, USUARIO);
    await montar({ entorno: { VIGIA_RETENCION_CLASIFICACION_DIAS: "30" } }).correr();
    expect(await estadosDeAnalisis(arranque, CLIENTE_A)).toEqual([["sin vínculo", "clasificada"]]);
  });

  test("con la retención dañada, pasado el máximo pasa a totales", async () => {
    await pasadaDelMaximo();
    await ponerDanado(arranque, CLIENTE_A, "retencion_clasificacion_dias", -1, USUARIO);
    await montar().correr();
    expect(await estadosDeAnalisis(arranque, CLIENTE_A)).toEqual([]);
  });

  test("con la zona dañada se respetan igual los días de retención", async () => {
    await antigua();
    await ponerDanado(arranque, CLIENTE_A, "zona_horaria", 7, USUARIO);
    await montar({ entorno: { VIGIA_RETENCION_CLASIFICACION_DIAS: "365" } }).correr();
    expect(await estadosDeAnalisis(arranque, CLIENTE_A)).toEqual([["sin vínculo", "clasificada"]]);
  });

  test("un cliente que falla no detiene al otro, y cada paso falla por su cuenta", async () => {
    await publicar(CLIENTE_B, "1");
    const { correr, lineas } = montar({
      alEntrar: (cliente) => {
        if (cliente === CLIENTE_A) throw new Error("sin base para el texto ajeno");
      },
    });
    await correr();
    expect(await publicaciones(CLIENTE_B)).toBe(0);
    const pasos = lineas.filter(([nivel]) => nivel === "error").map(([, , datos]) => datos.paso);
    expect(pasos).toEqual(["parametros", "parametros", "publicaciones", "olvidadas", "encolar", "vencidas"]);
    expect(JSON.stringify(lineas)).not.toContain("texto ajeno");
  });

  test("con el análisis de un cliente retenido borra lo suyo, y el otro no espera más que una vez", async () => {
    await publicar(CLIENTE_A, "1");
    await publicar(CLIENTE_B, "2");
    const { correr, lineas } = montar();
    const empezo = Date.now();
    await arranque.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(
        `SELECT pg_advisory_xact_lock(hashtextextended('vs010:analisis:${CLIENTE_A}', 0))`);
      await correr();
    }, { timeout: 60_000 });
    // Espera 2 s, una vez. Dos esperas serían 4; con el plazo del rol, 5.
    expect(Date.now() - empezo).toBeLessThan(4_000);
    expect([await publicaciones(CLIENTE_A), await publicaciones(CLIENTE_B)]).toEqual([0, 0]);
    expect(lineas.map(([, mensaje]) => mensaje)).toContain("se borró lo vencido sin contarlo");
    expect(lineas.filter(([, m]) => m.startsWith("el análisis está ocupado")).map(([nivel, , d]) => [nivel, d.cliente]))
      .toEqual([["warn", CLIENTE_A]]);
  }, 60_000);

  test("un cliente dado de baja a mitad de la ronda no es una falla", async () => {
    await arranque.$executeRawUnsafe(`UPDATE llave_cliente SET destruida_en = now(), sobre = NULL WHERE cliente_id = '${CLIENTE_A}'`);
    await arranque.$executeRawUnsafe(`UPDATE cliente SET estado = 'baja', baja_en = now() WHERE id = '${CLIENTE_A}'`);
    const { correr, lineas } = montar();
    await correr();
    expect(lineas).toEqual([]);
  });

  test("al apagarse deja de empezar clientes", async () => {
    await publicar(CLIENTE_A, "1");
    const corte = new AbortController();
    corte.abort();
    await montar().correr(corte.signal);
    expect(await publicaciones(CLIENTE_A)).toBe(1);
  });
});
