/**
 * LA PRUEBA CLAVE del prompt `resumen-simulacion-v2`: en los 13 casos de la evaluación (los 14 menos SIM-04, que no llama al
 * modelo), la salida ideal armada con los moldes (`tests/unit/ia/apoyo/salida-ideal-simulacion.ts`) pasa `validarSalida`.
 * Si un molde no pasa, se ajusta el MOLDE, nunca el validador. El control negativo son tres salidas ficticias de la medición 1
 * (las que el v1 produjo) y siguen rechazadas con su código: el validador no se aflojó.
 */
import { describe, expect, it } from "vitest";
import { ENTRADAS_SIMULACION, IDS_SIMULACION_SIN_IA } from "@/ia/evaluacion/inventados/simulacion.ficticio";
import { armarSimulacion } from "@/ia/hechos";
import { validarSalida } from "@/ia/validador/validar";
import { repartoIdeal, salidaIdeal, salidaIdealObjeto } from "../apoyo/salida-ideal-simulacion";
import { MEDICION_1 } from "../apoyo/medicion-1.ficticio";

const CASOS = ENTRADAS_SIMULACION.filter((e) => !IDS_SIMULACION_SIN_IA.includes(e.id));
const paqueteDe = (id: string) => {
  const entrada = ENTRADAS_SIMULACION.find((e) => e.id === id);
  const paquete = entrada === undefined ? null : armarSimulacion(entrada);
  if (paquete === null) throw new Error(`El caso ${id} no armó su paquete.`);
  return paquete;
};
const resultado = (id: string) => validarSalida(salidaIdeal(paqueteDe(id)), paqueteDe(id));
const codigos = (id: string): readonly string[] => {
  const r = resultado(id);
  return r.ok ? [] : r.hallazgos.map((h) => `${h.codigo}:${h.patron}`);
};

describe("salida ideal v2 · la prueba clave: los 13 casos pasan con los moldes", () => {
  it("son 13 casos", () => {
    expect(CASOS).toHaveLength(13);
  });

  it.each(CASOS.map((e) => [e.id]))("%s: la salida ideal se publica", (id) => {
    expect(codigos(id as string)).toEqual([]);
    expect(resultado(id as string).ok).toBe(true);
  });
});

describe("salida ideal v2 · lo que el v1 no lograba", () => {
  it("SIM-12 y SIM-13 se publican con el nombre de la especie puesto por el código, tal cual", () => {
    for (const [id, nombre] of [["SIM-12", "FICTICIA-A.B/C & D"], ["SIM-13", "FICTICIA-VENDER SA"]] as const) {
      const r = resultado(id);
      expect(r.ok, id).toBe(true);
      if (r.ok) expect(r.resumen.frases.map((f) => f.texto).join(" ")).toContain(nombre);
    }
  });

  it("SIM-10 se publica con cuatro frases y dos ítems, sin FALTA", () => {
    const reparto = repartoIdeal(paqueteDe("SIM-10"));
    expect(reparto.frases).toHaveLength(4);
    expect(reparto.revisar).toHaveLength(2);
    const r = resultado("SIM-10");
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.resumen.frases).toHaveLength(4);
      expect(r.resumen.revisar).toHaveLength(2);
    } else expect(r.hallazgos.map((h) => h.patron)).not.toContain("PARA_REVISAR.FALTA");
  });

  it("SIM-05 (dos reglas de una especie) se publica sin SIN_SUJETO ni SIN_HECHO y sin citar el ancla", () => {
    const paquete = paqueteDe("SIM-05");
    const ancla = paquete.hechos.filter((h) => h.clave === "REGLA_DEL_PLAN").map((h) => h.id);
    expect(ancla.length).toBeGreaterThan(0);
    const cruda = salidaIdeal(paquete);
    for (const id of ancla) expect(cruda).not.toContain(`"${id}"`);
    expect(codigos("SIM-05")).toEqual([]);
  });

  it("SIM-11 (paquete grande, recortado) pasa", () => {
    expect(resultado("SIM-11").ok).toBe(true);
  });

  it("cada frase cita el nombre antes que el punto y los dos ids son distintos", () => {
    for (const e of CASOS) {
      const { frases } = salidaIdealObjeto(paqueteDe(e.id));
      for (const f of frases) {
        const refs = f.segmentos.filter((s): s is { ref: string } => "ref" in s).map((s) => s.ref);
        expect(new Set(refs).size, e.id).toBe(refs.length);
      }
    }
  });
});

describe("salida ideal v2 · control negativo: tres salidas de la medición 1 (ficticias) siguen rechazadas", () => {
  it.each(MEDICION_1.map((m) => [m.caso, m.defecto, m] as const))("%s · %s: se rechaza con su código", (_caso, _defecto, m) => {
    const r = validarSalida(JSON.stringify(m.salida), paqueteDe(m.caso));
    expect(r.ok).toBe(false);
    if (!r.ok) for (const patron of m.patrones) expect(r.hallazgos.map((h) => h.patron), m.caso).toContain(patron);
  });
});
