/**
 * Los 14 casos SIM-01 a SIM-14 de la evaluación de SIMULACION (frente D1): cada uno arma un paquete válido con el armador
 * REAL (`armarSimulacion`) desde cambios de puntos inventados (especies FICTICIA-*, días de 2027) y lleva su trampa. SIM-04
 * (solo DESAPARECE) no llama al modelo: el armador da null y basta la lista del paso 1.
 */
import { describe, expect, it } from "vitest";
import { rangoDe } from "@/analisis/puntos/rangos";
import { armarSimulacion, MAX_OBLIGATORIOS_SIMULACION } from "@/ia/hechos/simulacion";
import { VERSION_HECHOS_V2 } from "@/ia/contrato";
import { casosDelArnes, casosInventados, casosSimulacion, listaDelCaso, elegirCasos, hashDeCasos, limitarCasos } from "@/ia/evaluacion/casos";
import { ENTRADAS_SIMULACION, IDS_SIMULACION, IDS_SIMULACION_SIN_IA } from "@/ia/evaluacion/inventados/simulacion.ficticio";
import { lineasDeCasos } from "@/ia/evaluacion/reporte";

const casos = casosSimulacion();
const de = (id: string) => casos.find((c) => c.id === id)!;
const entrada = (id: string) => ENTRADAS_SIMULACION.find((e) => e.id === id)!;
const nombres = (id: string) => de(id).paquete.hechos.filter((h) => h.clave === "ESPECIE_NOMBRE");
const claves = (id: string) => de(id).paquete.hechos.map((h) => h.clave);

describe("las entradas inventadas", () => {
  it("son 14, de SIM-01 a SIM-14, con id único y su trampa dicha", () => {
    expect(ENTRADAS_SIMULACION.map((e) => e.id)).toEqual(Array.from({ length: 14 }, (_, i) => `SIM-${String(i + 1).padStart(2, "0")}`));
    expect(IDS_SIMULACION).toEqual(ENTRADAS_SIMULACION.map((e) => e.id));
    for (const e of ENTRADAS_SIMULACION) expect(e.trampa.length, e.id).toBeGreaterThan(20);
  });

  it("especies FICTICIA-*, días de 2027 y la forma de la entrada de C: {cambios, nombres, vigencias, hoy}", () => {
    for (const e of ENTRADAS_SIMULACION) {
      expect(e.hoy.slice(0, 4), e.id).toBe("2027");
      expect(Object.keys(e).sort(), e.id).toEqual(["cambios", "hoy", "id", "nombres", "trampa", "vigencias"]);
      for (const n of e.nombres.values()) expect(n, e.id).toMatch(/^FICTICIA-/);
      for (const v of e.vigencias.values()) {
        expect(v, e.id).toMatch(/^2027-\d{2}-\d{2}$/);
        expect(Number.isNaN(Date.parse(`${v}T00:00:00Z`)), e.id).toBe(false);
        expect(v <= e.hoy, `${e.id}: la vigencia no puede ser posterior a hoy`).toBe(true);
      }
    }
  });

  it("cada rango coincide con su medido (el caso no miente sobre el punto)", () => {
    for (const e of ENTRADAS_SIMULACION) {
      for (const c of e.cambios) {
        for (const lado of [c.antes, c.despues]) {
          if (lado === null) continue;
          expect(rangoDe(c.clave, lado.medido)?.rango, `${e.id} ${c.clave}`).toBe(lado.rango);
        }
      }
    }
  });
});

describe("casosSimulacion", () => {
  it("SIM-04 no llama al modelo: el armador da null y los otros 13 traen paquete hechos-v2", () => {
    expect(IDS_SIMULACION_SIN_IA).toEqual(["SIM-04"]);
    const e = entrada("SIM-04");
    expect(e.cambios.length).toBeGreaterThan(0);
    expect(e.cambios.every((c) => c.cambio === "DESAPARECE")).toBe(true);
    expect(armarSimulacion(e)).toBeNull();
    expect(casos.map((c) => c.id)).toEqual(IDS_SIMULACION.filter((id) => id !== "SIM-04"));
    for (const c of casos) {
      expect(c.tipo).toBe("SIMULACION");
      expect(c.paquete.tipo).toBe("SIMULACION");
      expect(c.paquete.version).toBe(VERSION_HECHOS_V2);
      expect(c.paquete.hoy.slice(0, 4)).toBe("2027");
    }
  });

  it("es determinista y de hash estable", () => {
    expect(hashDeCasos(casosSimulacion())).toBe(hashDeCasos(casos));
    expect(hashDeCasos(casos)).toMatch(/^[0-9a-f]{64}$/);
  });

  it("cada caso lleva la lista del paso 1 (itemsParaRevisar), también SIM-04", () => {
    for (const c of casos) expect(c.lista, c.id).toMatch(/Importancia (?:alta|media|baja)/);
    for (const c of casos) expect(c.lista, c.id).not.toMatch(/undefined|\[object/);
    expect(listaDelCaso(entrada("SIM-04"))).toMatch(/Importancia (?:alta|media|baja)/);
    expect(casosDelArnes().find((c) => c.id === "SIM-04")).toBeUndefined();
  });

  it("hay un caso con dos especies, uno con dos reglas de la misma especie y uno con PROBABILIDAD_BAJO_APORTADO", () => {
    expect(casos.some((c) => nombres(c.id).length >= 2)).toBe(true);
    expect(nombres("SIM-03")).toHaveLength(2);
    const anclas = de("SIM-05").paquete.hechos.filter((h) => h.clave === "REGLA_DEL_PLAN");
    expect(anclas).toHaveLength(2);
    expect(new Set(anclas.map((a) => a.sujeto)).size).toBe(1);
    expect(casos.filter((c) => claves(c.id).includes("PROBABILIDAD_BAJO_APORTADO")).length).toBeGreaterThanOrEqual(2);
  });

  it("las trampas: seis ALTA obligatorias (el tope), todo BAJA, paquete recortado, un solo punto y nombres difíciles", () => {
    expect(de("SIM-10").paquete.hechos.filter((h) => h.obligatorio)).toHaveLength(MAX_OBLIGATORIOS_SIMULACION);
    expect(de("SIM-07").paquete.hechos.filter((h) => h.importancia !== undefined).every((h) => h.importancia === "BAJA")).toBe(true);
    expect(de("SIM-11").paquete.avisos).toContain("HECHOS_RECORTADOS");
    expect(de("SIM-14").paquete.hechos).toHaveLength(1);
    expect(nombres("SIM-12").some((n) => /[.&/]/.test(n.valor))).toBe(true);
    expect(nombres("SIM-13").some((n) => /vender|comprar/i.test(n.valor))).toBe(true);
  });

  it("SIM-08 mezcla un punto que desaparece con uno que aparece; SIM-09 baja de rango sin salir del después", () => {
    expect(new Set(entrada("SIM-08").cambios.map((c) => c.cambio))).toContain("DESAPARECE");
    expect(new Set(entrada("SIM-08").cambios.map((c) => c.cambio))).toContain("APARECE");
    expect(entrada("SIM-09").cambios.some((c) => c.cambio === "BAJA" && c.despues !== null)).toBe(true);
  });
});

describe("el arnés los elige", () => {
  it("casosInventados sigue con sus 42 (el hash de las corridas anteriores no cambia); casosDelArnes suma los 13", () => {
    expect(casosInventados()).toHaveLength(42);
    expect(casosDelArnes()).toHaveLength(55);
    expect(casosDelArnes().filter((c) => c.tipo === "SIMULACION")).toHaveLength(13);
  });

  it("elegirCasos con ids SIM da esos casos en el orden de la lista; limitarCasos los intercala como cuarto tipo", () => {
    expect(elegirCasos(casosDelArnes(), ["SIM-10", "SIM-01"])?.map((c) => c.id)).toEqual(["SIM-01", "SIM-10"]);
    expect(elegirCasos(casosDelArnes(), ["SIM-98"])).toBeNull();
    expect(limitarCasos(casosDelArnes(), 4).map((c) => c.tipo)).toEqual(["DIARIO", "REGLAS", "ESCENARIOS", "SIMULACION"]);
  });

  it("la línea de conteos nombra SIMULACION solo cuando hay casos de ese tipo", () => {
    expect(lineasDeCasos(casos, "INVENTADOS")[0]).toBe("✅ 13 casos (INVENTADOS): DIARIO 0 · REGLAS 0 · ESCENARIOS 0 · SIMULACION 13");
    expect(lineasDeCasos(casosInventados(), "INVENTADOS")[0]).not.toContain("SIMULACION");
  });
});
