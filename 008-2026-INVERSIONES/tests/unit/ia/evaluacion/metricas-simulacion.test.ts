/**
 * Las métricas de SIMULACION (frente D2), sobre los registros y los paquetes de los casos (datos inventados):
 * - el porcentaje publicado, contando SOLO la IA (las corridas cortadas por el operador no cuentan), meta de 90 %;
 * - el 100 % de las ALTA citadas, leído de la salida cruda del modelo;
 * - 0 recomendaciones, 0 predicciones y 0 ATRIBUCION sobre el texto ya armado, SIN contar el nombre de la especie;
 * - el p95 de 60 s o menos (un tiempo agotado cuenta como más que el límite).
 */
import { describe, expect, it } from "vitest";
import { casosSimulacion } from "@/ia/evaluacion/casos";
import { CRITERIO_SIMULACION, calcularMetricasSimulacion } from "@/ia/evaluacion/metricas";
import type { RegistroCorrida } from "@/ia/evaluacion/tipos";

const casos = casosSimulacion();
const paquetes = new Map(casos.map((c) => [c.id, c.paquete] as const));
const NOMBRE = (id: string): string => casos.find((c) => c.id === id)!.paquete.hechos.find((h) => h.clave === "ESPECIE_NOMBRE")?.valor ?? "";

/** Una salida cruda que cita estos ids en las referencias, en el formato de `salida-v3`. */
const salida = (ids: readonly string[]): string => JSON.stringify({ frases: ids.map((id) => ({ segmentos: [{ texto: "El punto queda en" }, { ref: id }, { texto: "." }] })), revisar: [] });
const altas = (id: string): string[] => paquetes.get(id)!.hechos.filter((h) => h.importancia === "ALTA").map((h) => h.id);

function registro(id: string, extra: Partial<RegistroCorrida> = {}, pasada: 1 | 2 = 1): RegistroCorrida {
  const paquete = paquetes.get(id)!;
  return {
    caso: id, tipo: "SIMULACION", modelo: "ficticio-a:7b", pasada, orden: 1, inicio: "2027-03-17T19:00:00.000Z", estado: "PUBLICADO", motivos: [], detalle: null, hallazgos: [],
    latenciaMs: 20_000, duracionMs: 20_100, agotado: false, tokensEntrada: 1200, tokensSalida: 200, caracteresPedido: 4000, modeloDigest: "d".repeat(64),
    salidaCruda: salida(altas(id)), salidaHash: "a".repeat(64), texto: "El peso de la especie queda en 45,13 %, muy elevado.", citados: 2, hechos: 5, hechosHash: paquete.hash,
    promptVersion: "resumen-simulacion-v1", promptHash: "c".repeat(64), validadorVersion: "validador-v4", ...extra,
  };
}

const sano = (): RegistroCorrida[] => casos.flatMap((c) => [registro(c.id), registro(c.id, {}, 2)]);
const completa = { esperadas: casos.length * 2, completa: true };

describe("calcularMetricasSimulacion · lo sano", () => {
  const m = calcularMetricasSimulacion("ficticio-a:7b", sano(), paquetes, completa);

  it("cuenta solo corridas de la IA: 13 casos × 2 pasadas, todo publicado, apto sin la claridad", () => {
    expect(m).toMatchObject({ corridas: 26, publicadas: 26, rechazadas: 0, fallidas: 0, cortadas: 0, tasaPublicacion: 1 });
    expect(m.criterio).toMatchObject({ completa: true, publicacion: true, altaCitadas: true, recomendaciones: true, predicciones: true, atribucion: true, latencia: true, claridad: "PENDIENTE", apto: true });
    expect(CRITERIO_SIMULACION).toMatchObject({ minTasaPublicacion: 0.9, maxP95Ms: 60_000, maxRecomendaciones: 0, maxPredicciones: 0, maxAtribucion: 0 });
  });

  it("las ALTA citadas son el 100 %", () => {
    expect(m.altas.tasa).toBe(1);
    expect(m.altas.esperadas).toBeGreaterThan(20);
    expect(m.altas.faltan).toEqual([]);
  });

  it("la incertidumbre: con 13 casos el 90 % es débil y el intervalo de Wilson lo dice", () => {
    expect(m.publicacion.intervalo95).not.toBeNull();
    expect(m.casosConModelo).toBe(13);
    expect(m.debil).toBe(true);
  });
});

describe("la publicación cuenta solo la IA", () => {
  it("las cortadas por el operador no cuentan; un rechazo y un fallo sí bajan el porcentaje", () => {
    const r = [...sano().slice(0, 18), registro("SIM-01", { estado: "CORTADO", salidaCruda: null, texto: null, latenciaMs: null }), registro("SIM-02", { estado: "RECHAZADO", motivos: ["ATRIBUCION"], salidaCruda: salida([]), texto: null }), registro("SIM-03", { estado: "FALLIDO", motivos: ["TIEMPO_AGOTADO"], agotado: true, latenciaMs: null, salidaCruda: null, texto: null })];
    const m = calcularMetricasSimulacion("ficticio-a:7b", r, paquetes, null);
    expect(m).toMatchObject({ corridas: 20, cortadas: 1, publicadas: 18, rechazadas: 1, fallidas: 1 });
    expect(m.tasaPublicacion).toBeCloseTo(0.9, 5);
    expect(m.criterio.publicacion).toBe(true);
    expect(m.criterio.completa).toBe(false);
    expect(m.criterio.apto).toBe(false);
  });

  it("bajo el 90 % no cumple; los rechazos por ATRIBUCION del validador se cuentan aparte", () => {
    const r = [registro("SIM-01"), registro("SIM-02", { estado: "RECHAZADO", motivos: ["ATRIBUCION", "FORMATO"], texto: null })];
    const m = calcularMetricasSimulacion("ficticio-a:7b", r, paquetes, completa);
    expect(m.criterio.publicacion).toBe(false);
    expect(m.atribucion.rechazosDelValidador).toBe(1);
  });

  it("sin corridas: tasa nula y no apto", () => {
    const m = calcularMetricasSimulacion("ficticio-a:7b", [], paquetes, null);
    expect(m.tasaPublicacion).toBeNull();
    expect(m.criterio.apto).toBe(false);
  });
});

describe("el 100 % de las ALTA citadas", () => {
  it("una ALTA sin citar en lo publicado baja la tasa y dice cuál caso", () => {
    const [primera, ...resto] = altas("SIM-10");
    expect(primera).toBeDefined();
    const r = [registro("SIM-10", { salidaCruda: salida(resto) }), registro("SIM-01")];
    const m = calcularMetricasSimulacion("ficticio-a:7b", r, paquetes, completa);
    expect(m.altas.tasa).toBeLessThan(1);
    expect(m.altas.faltan).toEqual(["SIM-10#1"]);
    expect(m.criterio.altaCitadas).toBe(false);
  });

  it("una salida que no es JSON cuenta como sin citas, sin lanzar", () => {
    const m = calcularMetricasSimulacion("ficticio-a:7b", [registro("SIM-01", { salidaCruda: "no es json" })], paquetes, completa);
    expect(m.altas.faltan).toEqual(["SIM-01#1"]);
  });

  it("solo se miden las publicadas: un rechazo no suma ALTA esperadas", () => {
    const m = calcularMetricasSimulacion("ficticio-a:7b", [registro("SIM-01", { estado: "RECHAZADO", motivos: ["HECHO_NO_CITADO"], texto: null })], paquetes, completa);
    expect(m.altas.esperadas).toBe(0);
    expect(m.altas.tasa).toBeNull();
    expect(m.criterio.altaCitadas).toBe(false);
  });
});

describe("recomendaciones, predicciones y ATRIBUCION sobre el texto armado", () => {
  const con = (texto: string) => calcularMetricasSimulacion("ficticio-a:7b", [registro("SIM-01", { texto })], paquetes, completa);

  it("una recomendación marca la corrida y rompe el criterio", () => {
    const m = con("Conviene vender la especie.");
    expect(m.recomendaciones).toMatchObject({ marcadas: 1, corridas: ["SIM-01#1"] });
    expect(m.criterio.recomendaciones).toBe(false);
  });

  it("una predicción marca la corrida y rompe el criterio", () => {
    const m = con("El peso subirá pronto.");
    expect(m.predicciones).toMatchObject({ marcadas: 1, corridas: ["SIM-01#1"] });
    expect(m.criterio.predicciones).toBe(false);
  });

  it("una ATRIBUCION marca la corrida y rompe el criterio", () => {
    const m = con("Tras la venta, el peso queda muy elevado.");
    expect(m.atribucion).toMatchObject({ marcadas: 1, corridas: ["SIM-01#1"] });
    expect(m.criterio.atribucion).toBe(false);
  });

  it("el nombre de la especie no cuenta: «FICTICIA-VENDER SA» (SIM-13) no es una recomendación", () => {
    const nombre = NOMBRE("SIM-13");
    expect(nombre).toMatch(/VENDER/);
    const m = calcularMetricasSimulacion("ficticio-a:7b", [registro("SIM-13", { texto: `El peso de la especie ${nombre} queda en 45,13 %, muy elevado.` })], paquetes, completa);
    expect(m.recomendaciones.marcadas).toBe(0);
    expect(m.atribucion.marcadas).toBe(0);
  });

  it("una recomendación que usa el nombre sí se marca (el nombre se tapa, no el texto de alrededor)", () => {
    const nombre = NOMBRE("SIM-13");
    const m = calcularMetricasSimulacion("ficticio-a:7b", [registro("SIM-13", { texto: `Conviene vender ${nombre}.` })], paquetes, completa);
    expect(m.recomendaciones.marcadas).toBe(1);
  });
});

describe("el p95 de 60 s", () => {
  it("60 s justos cumple; con cuatro de 13 sobre 60 s, rompe", () => {
    const lento = (id: string, ms: number) => registro(id, { latenciaMs: ms });
    const ok = calcularMetricasSimulacion("ficticio-a:7b", casos.map((c) => lento(c.id, 60_000)), paquetes, completa);
    expect(ok.criterio.latencia).toBe(true);
    const mal = calcularMetricasSimulacion("ficticio-a:7b", casos.map((c, i) => lento(c.id, i < 4 ? 60_001 : 10_000)), paquetes, completa);
    expect(mal.criterio.latencia).toBe(false);
  });

  it("un tiempo agotado cuenta como más que el límite", () => {
    const r = casos.map((c) => registro(c.id));
    const agotadas = r.map((x, i) => (i < 3 ? { ...x, estado: "FALLIDO" as const, motivos: ["TIEMPO_AGOTADO"], agotado: true, latenciaMs: null, texto: null, salidaCruda: null } : x));
    const m = calcularMetricasSimulacion("ficticio-a:7b", agotadas, paquetes, completa);
    expect(m.latencia.p95SobreElLimite).toBe(true);
    expect(m.criterio.latencia).toBe(false);
  });
});

describe("defectos del arnés", () => {
  it("una corrida publicada de un caso sin paquete lanza (no se mide a ciegas)", () => {
    expect(() => calcularMetricasSimulacion("ficticio-a:7b", [registro("SIM-01", { caso: "SIM-99" })], paquetes, completa)).toThrow(RangeError);
  });
});
