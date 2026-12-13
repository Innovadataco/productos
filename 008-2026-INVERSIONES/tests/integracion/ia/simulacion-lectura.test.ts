// Las filas SIMULACION de `resumen_ia` contra la base de PRUEBAS (frente C, C7):
//  - una fila SIMULACION se lee por su hash (`leerResultadoExplicacion`: solo SIMULACION, la más nueva primero);
//  - las lecturas de la familia (`resumenDelDia` y las tarjetas) y `ultimoPublicadoDe(DIARIO)` NUNCA ven SIMULACION;
// La tabla `resumen_ia` es compartida con otros archivos: cada prueba de lectura corre en una transacción que la bloquea,
// la deja vacía y se deshace al terminar. Datos inventados: días de 2027 y especies FICTICIA-*.
import { Prisma, PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { reiniciarMemoParaPruebas, resumenDelDia } from "@/app/_comun/resumen-ia/leer";
import { ultimoFallidoDe, ultimoPublicadoDe, ultimoRechazadoDe } from "@/app/_comun/resumen-ia/publicado";
import { reiniciarTurnoParaPruebas } from "@/app/proyecciones/turno";
import { TIPOS_DIARIOS, TIPOS_RESUMEN, type PaqueteHechos } from "@/ia/contrato";
import { sha256Hex } from "@/ia/hash";
import { construirPaquete, leerPaquete } from "@/ia/paquete";
import { registrarResumen } from "@/ia/registro/registro";
import { leerResultadoExplicacion } from "@/operar/pantalla/explicar";
import { fechaEnBogota } from "@/precios/horario";
import { ENTRADAS_FICTICIAS, entradaSimulacion } from "../../unit/ia/apoyo/hechos.ficticio";
import { paqueteFicticio } from "../../unit/resumen-ia/apoyo.ficticio";

const db = new PrismaClient();
const marca = Date.now().toString(36).toUpperCase();
const PROMPT = { version: "resumen-simulacion-v1", hash: sha256Hex(`prompt ficticio de la simulación ${marca}`) };
const SALIDA_INVALIDA = '{"frases":[],"revisar":[]}';

type Cliente = Prisma.TransactionClient;
class Deshacer extends Error {}

/** Corre `cuerpo` con la tabla bloqueada contra otras escrituras, vacía, y deshace todo al terminar (también si falla). */
async function aislado(cuerpo: (tx: Cliente) => Promise<void>): Promise<void> {
  try {
    await db.$transaction(async (tx) => {
      await tx.$executeRaw`LOCK TABLE resumen_ia IN SHARE ROW EXCLUSIVE MODE`;
      await tx.$executeRawUnsafe("SET LOCAL session_replication_role = replica");
      await tx.$executeRawUnsafe("DELETE FROM resumen_ia");
      await tx.$executeRawUnsafe("SET LOCAL session_replication_role = origin");
      await cuerpo(tx);
      throw new Deshacer();
    }, { timeout: 30_000 });
  } catch (error) {
    if (!(error instanceof Deshacer)) throw error;
  }
}

const simulacion = (aviso = `SIM_${marca}`, hoy = "2027-05-19") => construirPaquete({ ...entradaSimulacion(), hoy, avisos: [aviso] });
const exito = (puerta: "local" | "nube" = "local", salidaCruda = SALIDA_INVALIDA, tokens = { entrada: 1237, salida: 211 }) =>
  ({ ok: true, puerta, salidaCruda, modelo: "ficticio-modelo:7b", modeloDigest: "sha256:ficticio7193", latenciaMs: 4127, tokensEntrada: tokens.entrada, tokensSalida: tokens.salida }) as const;

async function publicar(tx: Cliente, paquete: PaqueteHechos, salidaCruda = SALIDA_INVALIDA): Promise<void> {
  await registrarResumen(tx, { paquete, prompt: PROMPT, opciones: { temperature: 0, seed: 42 }, validadorVersion: "validador-v4", estado: "PUBLICADO", texto: `Texto guardado ${marca}.`, exito: exito("local", salidaCruda) });
}
const rechazar = (tx: Cliente, paquete: PaqueteHechos, motivos: readonly string[]) =>
  registrarResumen(tx, { paquete, prompt: PROMPT, opciones: {}, validadorVersion: "validador-v4", estado: "RECHAZADO", motivos, exito: exito() });
const fallar = (tx: Cliente, paquete: PaqueteHechos, motivo: "TIEMPO_AGOTADO" | "MODELO_NO_DISPONIBLE") =>
  registrarResumen(tx, { paquete, prompt: PROMPT, opciones: {}, validadorVersion: "validador-v4", estado: "FALLIDO", puerta: "local", motivo, detalles: ["SIN_RESPUESTA"] });

beforeAll(async () => {
  const base = (await db.$queryRaw<{ db: string }[]>`SELECT current_database() AS db`)[0]?.db ?? "";
  if (!base.endsWith("_test")) throw new Error(`Se negó a correr sobre «${base}»: solo bases *_test`);
});
beforeEach(() => {
  reiniciarMemoParaPruebas();
  reiniciarTurnoParaPruebas();
});
afterAll(async () => {
  await db.$disconnect();
});

describe("una fila SIMULACION se lee por su hash", () => {
  it("la fila guarda el paquete: se reconstruye con `leerPaquete` y su hash es el de la clave de búsqueda", () => aislado(async (tx) => {
    const p = simulacion();
    await fallar(tx, p, "TIEMPO_AGOTADO");
    const fila = await tx.resumenIa.findFirstOrThrow({ where: { tipo: "SIMULACION", hechosHash: p.hash } });
    expect(fila.hechosVersion).toBe("hechos-v2");
    expect(leerPaquete(fila.hechos).hash).toBe(p.hash);
  }));

  it("un FALLIDO y un RECHAZADO se dicen en palabras, y manda el más nuevo", () => aislado(async (tx) => {
    const p = simulacion();
    await fallar(tx, p, "TIEMPO_AGOTADO");
    expect(await leerResultadoExplicacion(tx as unknown as PrismaClient, p.hash)).toEqual({ estado: "FALLIDO", motivo: "la IA tardó más de lo permitido" });
    await rechazar(tx, p, ["ATRIBUCION"]);
    expect(await leerResultadoExplicacion(tx as unknown as PrismaClient, p.hash)).toEqual({ estado: "RECHAZADO", motivos: ["atribuyó el cambio a una acción, y el sistema solo describe cómo queda"] });
    await fallar(tx, p, "MODELO_NO_DISPONIBLE");
    expect(await leerResultadoExplicacion(tx as unknown as PrismaClient, p.hash)).toEqual({ estado: "FALLIDO", motivo: "el modelo de IA no está disponible" });
  }));

  it("un PUBLICADO cuya salida ya no pasa el validador no se muestra: «ya no pasa la revisión» (nunca el texto guardado)", () => aislado(async (tx) => {
    const p = simulacion();
    await publicar(tx, p);
    const r = await leerResultadoExplicacion(tx as unknown as PrismaClient, p.hash);
    expect(r).toEqual({ estado: "RECHAZADO", motivos: ["El análisis guardado ya no pasa la revisión."] });
    expect(JSON.stringify(r)).not.toContain("Texto guardado");
  }));

  it("el hash de otra simulación no encuentra nada; tampoco el de un paquete de otro tipo", () => aislado(async (tx) => {
    const p = simulacion();
    await fallar(tx, p, "TIEMPO_AGOTADO");
    expect(await leerResultadoExplicacion(tx as unknown as PrismaClient, simulacion(`SIM_OTRA_${marca}`).hash)).toBeNull();
    const diario = construirPaquete({ ...ENTRADAS_FICTICIAS.DIARIO(), hoy: "2027-05-19", avisos: [`DIA_${marca}`] } as never);
    await registrarResumen(tx, { paquete: diario, prompt: PROMPT, opciones: {}, validadorVersion: "validador-v4", estado: "RECHAZADO", motivos: ["LONGITUD"], exito: exito() });
    expect(await leerResultadoExplicacion(tx as unknown as PrismaClient, diario.hash)).toBeNull();
  }));
});

describe("la familia y las tarjetas nunca ven SIMULACION", () => {
  const diario = (hoy = "2027-05-19") => paqueteFicticio("DIARIO", `TARJETA_${marca}`, hoy);

  it("con solo filas SIMULACION en la tabla, ninguna lectura de los tres tipos de hoy trae algo", () => aislado(async (tx) => {
    const p = simulacion();
    await publicar(tx, p);
    await rechazar(tx, simulacion(`SIM_R_${marca}`), ["ATRIBUCION"]);
    await fallar(tx, simulacion(`SIM_F_${marca}`), "TIEMPO_AGOTADO");
    for (const tipo of TIPOS_DIARIOS) {
      expect(await ultimoPublicadoDe(tx as unknown as PrismaClient, tipo), tipo).toBeNull();
      expect(await ultimoRechazadoDe(tx as unknown as PrismaClient, tipo), tipo).toBeNull();
      expect(await ultimoFallidoDe(tx as unknown as PrismaClient, tipo), tipo).toBeNull();
    }
  }));

  it("`ultimoPublicadoDe(DIARIO)` devuelve el DIARIO aunque la fila SIMULACION sea más nueva", () => aislado(async (tx) => {
    const d = diario();
    await registrarResumen(tx, { paquete: d, prompt: { version: "resumen-diario-v4", hash: sha256Hex(`d ${marca}`) }, opciones: {}, validadorVersion: "validador-v4", estado: "PUBLICADO", texto: "Diario.", exito: exito() });
    await publicar(tx, simulacion());
    const r = await ultimoPublicadoDe(tx as unknown as PrismaClient, "DIARIO");
    expect(r?.tipo).toBe("DIARIO");
    expect(r?.hechosHash).toBe(d.hash);
  }));

  it("la tarjeta de la familia (y la del dueño) de cada tipo de hoy no muestra la fila SIMULACION", () => aislado(async (tx) => {
    await publicar(tx, simulacion());
    for (const dueno of [false, true]) {
      for (const tipo of TIPOS_DIARIOS) {
        const p = paqueteFicticio(tipo, `TARJETA_${marca}`, "2027-05-19");
        const vista = await resumenDelDia(tx as unknown as PrismaClient, tipo, "u-ficticio", { ahora: new Date("2027-05-19T20:13:00.000Z"), paquetes: vi.fn().mockResolvedValue({ paquetes: [p], omitidos: [], avisos: [] }), dueno });
        expect(vista.estado, `${tipo} dueño=${dueno}`).not.toBe("IA");
        expect(JSON.stringify(vista)).not.toContain("Texto guardado");
        expect(JSON.stringify(vista)).not.toContain("SIMULACION");
      }
    }
  }));

  it("las lecturas de las tarjetas no aceptan SIMULACION como tipo (CLAVE_INVALIDA)", async () => {
    for (const lectura of [ultimoPublicadoDe, ultimoRechazadoDe, ultimoFallidoDe]) {
      await expect(lectura(db, "SIMULACION" as never)).rejects.toMatchObject({ codigo: "CLAVE_INVALIDA" });
    }
    expect([...TIPOS_DIARIOS]).not.toContain("SIMULACION");
    expect([...TIPOS_RESUMEN]).toContain("SIMULACION");
  });
});
