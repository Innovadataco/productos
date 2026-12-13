// La lectura del resultado de «Explicar con IA» por su hash (frente C, C5): SOLO filas SIMULACION; el PUBLICADO se valida
// de nuevo con `validarSalida` (el texto sale del validador, nunca del guardado); un RECHAZADO o un FALLIDO se dicen en
// palabras, sin códigos; el YA_PUBLICADO (la segunda de dos corridas a la vez) no es un rechazo. Base y validador dobles.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { VERSION_VALIDADOR } from "@/ia/validador/codigos";

const veredicto = vi.hoisted(() => ({ actual: null as unknown }));
vi.mock("@/ia/validador/validar", async (original) => ({ ...(await original<typeof import("@/ia/validador/validar")>()), validarSalida: vi.fn(() => veredicto.actual) }));

import { validarSalida } from "@/ia/validador/validar";
import { leerResultadoExplicacion } from "@/operar/pantalla/explicar";
import { PAQUETE } from "./apoyo.ficticio";

const AVISO = "Descripción informativa del portafolio simulado, con cifras calculadas por el sistema; no es una recomendación de compra ni de venta.";
const OK = { ok: true, resumen: { frases: [{ texto: "El peso queda en 45,13 %, muy elevado.", citados: [] }], revisar: [{ texto: "El peso de la especie", citados: [] }], aviso: AVISO } };
const GENERADO = new Date("2027-03-17T15:04:00.000Z");
const HECHOS = JSON.parse(JSON.stringify(PAQUETE)) as unknown;

const fila = (extra: Record<string, unknown> = {}) => ({
  id: "f1", estado: "PUBLICADO", hechos: HECHOS, hechosHash: PAQUETE.hash, salidaModelo: '{"frases":[],"revisar":[]}', motivos: [], generadoEn: GENERADO, ...extra,
});
const baseCon = (filas: unknown[]) => ({ resumenIa: { findMany: vi.fn(async () => filas) } });

beforeEach(() => { veredicto.actual = OK; vi.mocked(validarSalida).mockClear(); });

describe("la consulta", () => {
  it("solo filas SIMULACION de ese hash, las más nuevas primero, con tope", async () => {
    const db = baseCon([]);
    await leerResultadoExplicacion(db as never, PAQUETE.hash);
    expect(db.resumenIa.findMany).toHaveBeenCalledTimes(1);
    const arg = (db.resumenIa.findMany.mock.calls as unknown as [[{ where: Record<string, unknown>; orderBy: unknown; take: number; select: Record<string, boolean> }]])[0][0];
    expect(arg.where).toEqual({ tipo: "SIMULACION", hechosHash: PAQUETE.hash });
    expect(arg.orderBy).toEqual([{ generadoEn: "desc" }, { id: "desc" }]);
    expect(arg.take).toBeGreaterThan(0);
    expect(arg.take).toBeLessThanOrEqual(20);
    expect(Object.keys(arg.select).sort()).toEqual(["estado", "generadoEn", "hechos", "hechosHash", "id", "motivos", "salidaModelo"]);
  });

  it.each(["", "abc", "A".repeat(64), "g".repeat(64), `${PAQUETE.hash}0`, 7, null])("un hash que no es sha256 (%j) no consulta nada", async (h) => {
    const db = baseCon([]);
    expect(await leerResultadoExplicacion(db as never, h as never)).toBeNull();
    expect(db.resumenIa.findMany).not.toHaveBeenCalled();
  });

  it("sin filas: null", async () => {
    expect(await leerResultadoExplicacion(baseCon([]) as never, PAQUETE.hash)).toBeNull();
  });
});

describe("PUBLICADO: se valida de nuevo y el texto lo pone el validador", () => {
  it("las frases y los ítems del validador, el aviso fijo y la hora; el texto guardado no se usa", async () => {
    const r = await leerResultadoExplicacion(baseCon([fila({ texto: "TEXTO GUARDADO QUE NO DEBE SALIR" })]) as never, PAQUETE.hash);
    expect(r).toEqual({ estado: "PUBLICADO", frases: ["El peso queda en 45,13 %, muy elevado."], revisar: ["El peso de la especie"], aviso: AVISO, generadoEn: GENERADO.toISOString() });
    expect(JSON.stringify(r)).not.toContain("TEXTO GUARDADO");
    expect(validarSalida).toHaveBeenCalledTimes(1);
    expect(vi.mocked(validarSalida).mock.calls[0]![0]).toBe('{"frases":[],"revisar":[]}');
  });

  it("si ya no pasa el validador (cambió el validador desde que se guardó): se dice en palabras y no se muestra el texto", async () => {
    veredicto.actual = { ok: false, motivos: ["ATRIBUCION"], hallazgos: [] };
    const r = await leerResultadoExplicacion(baseCon([fila()]) as never, PAQUETE.hash);
    expect(r).toEqual({ estado: "RECHAZADO", motivos: ["El análisis guardado ya no pasa la revisión."] });
  });

  it("si el paquete guardado ya no cuadra (el catálogo cambió, el hash no coincide), no se muestra: en palabras", async () => {
    const hechos = { ...(HECHOS as Record<string, unknown>), hash: "0".repeat(64) };
    const r = await leerResultadoExplicacion(baseCon([fila({ hechos })]) as never, PAQUETE.hash);
    expect(r).toEqual({ estado: "RECHAZADO", motivos: ["El análisis guardado ya no pasa la revisión."] });
    expect(validarSalida).not.toHaveBeenCalled();
  });

  it("una fila PUBLICADA sin salida (o de otro hash que el pedido) no se muestra", async () => {
    expect(await leerResultadoExplicacion(baseCon([fila({ salidaModelo: null })]) as never, PAQUETE.hash)).toEqual({ estado: "RECHAZADO", motivos: ["El análisis guardado ya no pasa la revisión."] });
    expect(await leerResultadoExplicacion(baseCon([fila({ hechosHash: "1".repeat(64) })]) as never, PAQUETE.hash)).toEqual({ estado: "RECHAZADO", motivos: ["El análisis guardado ya no pasa la revisión."] });
  });
});

describe("RECHAZADO y FALLIDO: el motivo en palabras", () => {
  it("un RECHAZADO dice por qué con las frases de la tarjeta de resumen, sin códigos", async () => {
    const r = await leerResultadoExplicacion(baseCon([fila({ estado: "RECHAZADO", motivos: ["ATRIBUCION", "RECOMENDACION"], salidaModelo: "x" })]) as never, PAQUETE.hash);
    expect(r).toEqual({ estado: "RECHAZADO", motivos: ["atribuyó el cambio a una acción, y el sistema solo describe cómo queda", "usó un lenguaje de consejo, que el sistema no permite"] });
    expect(JSON.stringify(r)).not.toMatch(/ATRIBUCION|RECOMENDACION/);
  });

  it("un código que no se conoce: la frase general", async () => {
    const r = await leerResultadoExplicacion(baseCon([fila({ estado: "RECHAZADO", motivos: ["CODIGO_NUEVO"] })]) as never, PAQUETE.hash);
    expect(r).toEqual({ estado: "RECHAZADO", motivos: ["no cumplió las reglas de redacción"] });
  });

  it.each([
    ["TIEMPO_AGOTADO", "la IA tardó más de lo permitido"],
    ["MODELO_NO_DISPONIBLE", "el modelo de IA no está disponible"],
    ["PUERTA_APAGADA", "la IA local no está disponible"],
    ["ERROR_PROVEEDOR", "la IA respondió con un error"],
    ["VISTA_NO_CIEGA", "el sistema detuvo el pedido por seguridad"],
    ["OTRO_FALLO", "la IA no pudo responder"],
  ])("un FALLIDO con %s dice «%s»", async (motivo, palabras) => {
    const r = await leerResultadoExplicacion(baseCon([fila({ estado: "FALLIDO", motivos: [motivo, "DETALLE"], salidaModelo: null })]) as never, PAQUETE.hash);
    expect(r).toEqual({ estado: "FALLIDO", motivo: palabras });
    expect(JSON.stringify(r)).not.toContain(motivo);
  });

  it("el RECHAZADO con YA_PUBLICADO (la segunda de dos corridas a la vez) no cuenta: se sigue con la fila de abajo", async () => {
    const r = await leerResultadoExplicacion(baseCon([fila({ id: "f2", estado: "RECHAZADO", motivos: ["YA_PUBLICADO"] }), fila({ id: "f1" })]) as never, PAQUETE.hash);
    expect(r?.estado).toBe("PUBLICADO");
  });

  it("manda la fila más nueva: un FALLIDO posterior a un PUBLICADO viejo es lo que se dice", async () => {
    const r = await leerResultadoExplicacion(baseCon([fila({ id: "f2", estado: "FALLIDO", motivos: ["TIEMPO_AGOTADO"] }), fila({ id: "f1" })]) as never, PAQUETE.hash);
    expect(r).toEqual({ estado: "FALLIDO", motivo: "la IA tardó más de lo permitido" });
  });
});

describe("el resultado es de solo lectura y no filtra más de lo debido", () => {
  it("la salida pública solo trae los campos del contrato (sin paquete, sin hechos, sin la salida del modelo)", async () => {
    const r = await leerResultadoExplicacion(baseCon([fila()]) as never, PAQUETE.hash);
    expect(Object.keys(r as object).sort()).toEqual(["aviso", "estado", "frases", "generadoEn", "revisar"]);
    expect(VERSION_VALIDADOR).toMatch(/validador/);
  });
});
