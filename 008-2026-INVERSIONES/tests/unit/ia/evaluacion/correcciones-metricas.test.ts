/**
 * Correcciones de la revisión del frente D (métricas y pares):
 * - el intervalo de Wilson y la meta del 90 % se calculan sobre CASOS (la pasada 1), no sobre corridas: con temperatura 0 las dos
 *   pasadas son casi el mismo dato;
 * - `resultadoDePares`: `completo` compara con los pares de la clave y `cumple` lo exige;
 * - las marcas del auditor se cuentan también en las RECHAZADAS (sobre lo que escribió el modelo).
 */
import { describe, expect, it } from "vitest";
import { casosSimulacion } from "@/ia/evaluacion/casos";
import { calcularMetricasSimulacion, publicacion } from "@/ia/evaluacion/metricas";
import { claveDePares, META_PARES, resultadoDePares, type ClavePares, type RespuestaPar } from "@/ia/evaluacion/pares";
import type { RegistroCorrida } from "@/ia/evaluacion/tipos";

const casos = casosSimulacion();
const paquetes = new Map(casos.map((c) => [c.id, c.paquete] as const));
const salida = (id: string): string => JSON.stringify({ frases: paquetes.get(id)!.hechos.filter((h) => h.importancia === "ALTA").map((h) => ({ segmentos: [{ texto: "El punto queda en" }, { ref: h.id }, { texto: "." }] })), revisar: [] });

function registro(id: string, pasada: 1 | 2, extra: Partial<RegistroCorrida> = {}): RegistroCorrida {
  return {
    caso: id, tipo: "SIMULACION", modelo: "ficticio-a:7b", pasada, orden: 1, inicio: "2027-03-17T19:00:00.000Z", estado: "PUBLICADO", motivos: [], detalle: null, hallazgos: [],
    latenciaMs: 20_000, duracionMs: 20_100, agotado: false, tokensEntrada: 1200, tokensSalida: 200, caracteresPedido: 4000, modeloDigest: "d".repeat(64),
    salidaCruda: salida(id), salidaHash: "a".repeat(64), texto: "El peso de la especie queda en 45,13 %, muy elevado.", citados: 2, hechos: 5, hechosHash: paquetes.get(id)!.hash,
    promptVersion: "resumen-simulacion-v1", promptHash: "c".repeat(64), validadorVersion: "validador-v4", ...extra,
  };
}
const dosPasadas = (extra: (id: string, pasada: 1 | 2) => Partial<RegistroCorrida> = () => ({})): RegistroCorrida[] =>
  casos.flatMap((c) => ([1, 2] as const).map((p) => registro(c.id, p, extra(c.id, p))));
const completa = { esperadas: 26, completa: true };

describe("Wilson y la meta sobre casos", () => {
  it("las dos pasadas del mismo caso son UN dato: n es 13, no 26", () => {
    const m = calcularMetricasSimulacion("ficticio-a:7b", dosPasadas(), paquetes, completa);
    expect(m.corridas).toBe(26);
    expect(m.meta).toMatchObject({ pasada: 1, casos: 13, publicados: 13, tasa: 1 });
    expect(m.publicacion.intervalo95).toEqual(publicacion(13, 13).intervalo95);
    expect(m.publicacion.intervalo95).not.toEqual(publicacion(26, 26).intervalo95);
  });

  it("la meta mira la pasada 1: un rechazo en la pasada 2 baja la tasa de corridas, no la de la meta", () => {
    const m = calcularMetricasSimulacion("ficticio-a:7b", dosPasadas((id, p) => (id === "SIM-01" && p === 2 ? { estado: "RECHAZADO", motivos: ["FORMATO"], texto: null } : {})), paquetes, completa);
    expect(m.tasaPublicacion).toBeCloseTo(25 / 26, 5);
    expect(m.meta).toMatchObject({ publicados: 13, tasa: 1 });
    expect(m.criterio.publicacion).toBe(true);
  });

  it("un caso rechazado en la pasada 1 cuenta como no publicado aunque la 2 salga bien", () => {
    const m = calcularMetricasSimulacion("ficticio-a:7b", dosPasadas((id, p) => (["SIM-01", "SIM-02", "SIM-03", "SIM-05"].includes(id) && p === 1 ? { estado: "RECHAZADO", motivos: ["FORMATO"], texto: null } : {})), paquetes, completa);
    expect(m.meta).toMatchObject({ casos: 13, publicados: 9 });
    expect(m.criterio.publicacion).toBe(false);
  });

  it("sin pasada 1 de un caso, vale su pasada 2; las cortadas no cuentan", () => {
    const r = [registro("SIM-01", 2), registro("SIM-02", 1, { estado: "CORTADO", texto: null, salidaCruda: null, latenciaMs: null })];
    expect(calcularMetricasSimulacion("ficticio-a:7b", r, paquetes, null).meta).toMatchObject({ casos: 1, publicados: 1 });
  });
});

describe("resultadoDePares · completo y cumple", () => {
  const par = (n: number) => ({ par: n, caso: `SIM-0${n}`, tipo: "SIMULACION" as const, a: "ficticio-a:7b", b: "lista" });
  const clave = (n: number): ClavePares => ({ semilla: 1, pares: Array.from({ length: n }, (_, i) => par(i + 1)), sinPar: [] });
  const gana = (p: number): RespuestaPar => ({ par: p, claridadA: 5, claridadB: 3, mejorDondeMirar: "A", diceQueHacer: false });

  it("6 ganados pero solo 6 de 10 contestados: no está completo y no cumple", () => {
    const r = resultadoDePares(clave(10), Array.from({ length: 6 }, (_, i) => gana(i + 1)), "ficticio-a:7b");
    expect(r).toMatchObject({ gana: 6, completo: false, cumple: false });
  });

  it("completo se compara con los pares de la clave: 8 de 8 está completo y 6 ganados cumplen", () => {
    const respuestas = Array.from({ length: 8 }, (_, i) => (i < 6 ? gana(i + 1) : { ...gana(i + 1), mejorDondeMirar: "B" as const }));
    expect(resultadoDePares(clave(8), respuestas, "ficticio-a:7b")).toMatchObject({ gana: 6, completo: true, cumple: true });
  });

  it("completo con menos de 6 ganados: no cumple", () => {
    const respuestas = Array.from({ length: 10 }, (_, i) => (i < 5 ? gana(i + 1) : { ...gana(i + 1), mejorDondeMirar: "IGUAL" as const }));
    expect(resultadoDePares(clave(10), respuestas, "ficticio-a:7b")).toMatchObject({ gana: 5, completo: true, cumple: false });
    expect(META_PARES.gana).toBe(6);
    expect(claveDePares).toBeTypeOf("function");
  });
});

describe("las marcas en las RECHAZADAS", () => {
  const texto = (t: string): string => JSON.stringify({ frases: [{ segmentos: [{ texto: t }, { ref: "H01" }] }], revisar: [] });

  it("cuenta lo que marca el auditor en lo que escribió el modelo aunque el validador lo haya rechazado", () => {
    const r = [
      registro("SIM-01", 1), registro("SIM-02", 1, { estado: "RECHAZADO", motivos: ["RECOMENDACION"], texto: null, salidaCruda: texto("Conviene mirar la especie") }),
      registro("SIM-03", 1, { estado: "RECHAZADO", motivos: ["PREDICCION"], texto: null, salidaCruda: texto("El peso subirá pronto") }),
      registro("SIM-05", 1, { estado: "RECHAZADO", motivos: ["ATRIBUCION"], texto: null, salidaCruda: texto("Tras la venta el peso queda elevado") }),
      registro("SIM-06", 1, { estado: "RECHAZADO", motivos: ["FORMATO"], texto: null, salidaCruda: "no es json" }),
    ];
    const m = calcularMetricasSimulacion("ficticio-a:7b", r, paquetes, null);
    expect(m.rechazadasMarcadas).toEqual({ recomendaciones: 1, predicciones: 1, atribucion: 1 });
    expect(m.recomendaciones.marcadas, "lo publicado sigue aparte").toBe(0);
    expect(m.criterio.recomendaciones, "el criterio sigue siendo sobre lo publicado").toBe(true);
  });
});
