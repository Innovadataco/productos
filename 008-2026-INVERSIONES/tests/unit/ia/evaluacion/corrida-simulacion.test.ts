/**
 * La corrida de SIMULACION (frente D1): un límite por tipo (60 s para SIMULACION, 120 s para los demás) y, con el generador
 * falso, la plantilla sin IA de cada caso pasa el validador v4 (el paquete es válido de punta a punta). Sin red.
 */
import { describe, expect, it } from "vitest";
import { crearGeneradorFalso } from "@/ia/generador-falso";
import { leerPaquete } from "@/ia/paquete";
import { jsonCanonico } from "@/ia/hash";
import { vistaCiega } from "@/ia/vista-ciega";
import { salidaDePlantilla } from "@/ia/validador/plantilla";
import { casosInventados, casosSimulacion } from "@/ia/evaluacion/casos";
import { correrCaso, LIMITE_EVALUACION_MS, LIMITES_POR_TIPO_MS, limiteDeEvaluacion, type EntradaCorrida } from "@/ia/evaluacion/corrida";
import type { CasoEvaluacion } from "@/ia/evaluacion/tipos";

const MODELO = "ficticio-local:7b";

function entrada(caso: CasoEvaluacion, limiteMs: number) {
  const generador = crearGeneradorFalso({ puerta: "local", conducta: { tipo: "RESPONDER", salidaCruda: salidaDePlantilla(caso.paquete) } });
  const e: EntradaCorrida = {
    caso, modelo: MODELO, pasada: 1, orden: 1, generador, limiteMs, senal: new AbortController().signal, reloj: () => 1, ahoraIso: () => "2027-03-17T19:00:13.000Z",
  };
  return { e, generador };
}

describe("el límite por tipo", () => {
  it("60 s para SIMULACION y 120 s para los tres de hoy", () => {
    expect(LIMITES_POR_TIPO_MS).toEqual({ DIARIO: 120_000, REGLAS: 120_000, ESCENARIOS: 120_000, SIMULACION: 60_000 });
    expect(limiteDeEvaluacion("SIMULACION", LIMITE_EVALUACION_MS)).toBe(60_000);
    expect(limiteDeEvaluacion("DIARIO", LIMITE_EVALUACION_MS)).toBe(120_000);
  });

  it("nunca sube el límite pedido: gana el menor", () => {
    expect(limiteDeEvaluacion("SIMULACION", 30_000)).toBe(30_000);
    expect(limiteDeEvaluacion("REGLAS", 30_000)).toBe(30_000);
  });

  it("el pedido de un caso SIMULACION sale con 60 s aunque el arnés pida 120 s; el de un DIARIO, con 120 s", async () => {
    const sim = entrada(casosSimulacion()[0]!, LIMITE_EVALUACION_MS);
    await correrCaso(sim.e);
    expect(sim.generador.llamadas()[0]?.limiteMs).toBe(60_000);
    const diario = entrada(casosInventados().find((c) => c.tipo === "DIARIO")!, LIMITE_EVALUACION_MS);
    await correrCaso(diario.e);
    expect(diario.generador.llamadas()[0]?.limiteMs).toBe(120_000);
  });
});

describe("el paquete de cada caso es válido de punta a punta", () => {
  it.each(casosSimulacion().map((c) => [c.id, c] as const))("%s: se lee de vuelta y arma su vista ciega, sin nombres ni cifras", (_id, caso) => {
    expect(leerPaquete(JSON.parse(JSON.stringify(caso.paquete)) as unknown).hash).toBe(caso.paquete.hash);
    const vista = jsonCanonico(vistaCiega(caso.paquete));
    for (const h of caso.paquete.hechos) {
      if (h.clave === "ESPECIE_NOMBRE") expect(vista, caso.id).not.toContain(h.valor);
      else expect(vista, caso.id).not.toContain(h.presentacion);
    }
  });
});
