/**
 * Correcciones de la revisión del frente D (corrida): SIMULACION va con el esquema de salida v3 (`esquemaSalidaDe`), y la
 * cabecera de las corridas guarda el límite REAL de cada tipo (60 s en SIMULACION), no el pedido al arnés.
 */
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { crearGeneradorFalso } from "@/ia/generador-falso";
import { ESQUEMA_SALIDA, ESQUEMA_SALIDA_V3 } from "@/ia/prompts/esquema";
import { salidaDePlantilla } from "@/ia/validador/plantilla";
import { abrirCorridas, leerCorridas } from "@/ia/evaluacion/archivos";
import { casosInventados, casosSimulacion, hashDeCasos } from "@/ia/evaluacion/casos";
import { correrCaso, LIMITE_EVALUACION_MS, limitesDeLosCasos, type EntradaCorrida } from "@/ia/evaluacion/corrida";
import { abrirCarpeta } from "@/ia/evaluacion/salida";
import type { CasoEvaluacion } from "@/ia/evaluacion/tipos";

function entrada(caso: CasoEvaluacion) {
  const generador = crearGeneradorFalso({ puerta: "local", conducta: { tipo: "RESPONDER", salidaCruda: salidaDePlantilla(caso.paquete) } });
  const e: EntradaCorrida = { caso, modelo: "ficticio-a:7b", pasada: 1, orden: 1, generador, limiteMs: LIMITE_EVALUACION_MS, senal: new AbortController().signal, reloj: () => 1, ahoraIso: () => "2027-03-17T19:00:13.000Z" };
  return { e, generador };
}

describe("el esquema de salida por tipo", () => {
  it("la primera llamada de un caso SIMULACION usa ESQUEMA_SALIDA_V3; la de DIARIO sigue con ESQUEMA_SALIDA", async () => {
    const sim = entrada(casosSimulacion()[0]!);
    await correrCaso(sim.e);
    expect(sim.generador.llamadas()[0]?.esquemaSalida).toEqual(ESQUEMA_SALIDA_V3);
    const diario = entrada(casosInventados().find((c) => c.tipo === "DIARIO")!);
    await correrCaso(diario.e);
    expect(diario.generador.llamadas()[0]?.esquemaSalida).toEqual(ESQUEMA_SALIDA);
  });
});

describe("el límite real por tipo en la cabecera", () => {
  it("limitesDeLosCasos: solo los tipos que hay, con el menor entre el pedido y el del tipo", () => {
    expect(limitesDeLosCasos(casosSimulacion(), LIMITE_EVALUACION_MS)).toEqual({ SIMULACION: 60_000 });
    expect(limitesDeLosCasos([...casosInventados().slice(0, 1), ...casosSimulacion().slice(0, 1)], LIMITE_EVALUACION_MS)).toEqual({ DIARIO: 120_000, SIMULACION: 60_000 });
    expect(limitesDeLosCasos(casosSimulacion(), 30_000)).toEqual({ SIMULACION: 30_000 });
  });

  it("la cabecera de corridas los guarda y se lee de vuelta", () => {
    const c = abrirCarpeta(path.join(mkdtempSync(path.join(tmpdir(), "d-cab-")), "r"), { raicesProhibidas: [] });
    const casos = casosSimulacion();
    abrirCorridas(c, { modelo: "ficticio-a:7b", origen: "INVENTADOS", casosHash: hashDeCasos(casos), pasadas: 2, limiteMs: LIMITE_EVALUACION_MS, limitesPorTipoMs: limitesDeLosCasos(casos, LIMITE_EVALUACION_MS) });
    expect(leerCorridas(c, "ficticio-a:7b").cabecera).toMatchObject({ limiteMs: 120_000, limitesPorTipoMs: { SIMULACION: 60_000 } });
  });
});
