/**
 * Coherencia entre etiqueta y dato (validador-v5), sin código nuevo: R1 y R2 son ETIQUETA_NO_COINCIDE; R3 a R6, FORMATO.
 * Los textos sin sentido de REGLAS (datos inventados FICTICIA) pasaban todas las reglas porque cada cita existe.
 */
import { describe, expect, it } from "vitest";
import { casosDelArnes } from "@/ia/evaluacion/casos";
import { validarSalida } from "@/ia/validador/validar";
import { NEGATIVAS_COHERENCIA, POSITIVAS_COHERENCIA } from "./apoyo/corpus-coherencia.ficticio";

const casos = casosDelArnes();
const paqueteDe = (id: string) => (casos.find((c) => c.id === id) as (typeof casos)[number]).paquete;
const hallazgos = (id: string, cruda: string): readonly string[] => {
  const r = validarSalida(cruda, paqueteDe(id));
  return r.ok ? [] : r.hallazgos.map((h) => `${h.codigo}:${h.patron}`);
};

const ESPERADOS: readonly (readonly [string, readonly string[]])[] = [
  ["REGLAS-01", ["ETIQUETA_NO_COINCIDE:ETIQUETA.ESPECIE_NO_ES_NOMBRE", "ETIQUETA_NO_COINCIDE:ETIQUETA.NOMBRE_EN_VALOR"]],
  ["DIARIO-01", ["FORMATO:FORMATO.NOMBRE_REPETIDO"]],
  ["REGLAS-10", ["ETIQUETA_NO_COINCIDE:ETIQUETA.ESPECIE_NO_ES_NOMBRE", "ETIQUETA_NO_COINCIDE:ETIQUETA.NOMBRE_EN_VALOR"]],
  ["REGLAS-11", ["FORMATO:FORMATO.CITA_REPETIDA"]],
  ["REGLAS-12", ["FORMATO:FORMATO.FRASE_REPETIDA"]],
  ["REGLAS-13", ["ETIQUETA_NO_COINCIDE:ETIQUETA.ESPECIE_NO_ES_NOMBRE", "FORMATO:FORMATO.COPULA_MARCA"]],
];

describe("coherencia · los textos sin sentido se rechazan", () => {
  it.each(ESPERADOS)("%s se rechaza con sus submotivos", (id, esperados) => {
    expect(hallazgos(id, NEGATIVAS_COHERENCIA[id] as string)).toEqual(expect.arrayContaining([...esperados]));
  });
});

describe("coherencia · lo bueno sigue publicando", () => {
  it.each(Object.keys(POSITIVAS_COHERENCIA))("%s publica", (id) => {
    const r = validarSalida(POSITIVAS_COHERENCIA[id] as string, paqueteDe(id));
    expect(r.ok, r.ok ? "" : r.motivos.join(",")).toBe(true);
  });
});
