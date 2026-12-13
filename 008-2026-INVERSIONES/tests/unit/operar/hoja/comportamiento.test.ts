// La sección única «Comportamiento y riesgo» de la hoja de vida (diseño v1.2): el comportamiento por rango y el riesgo de
// la acción, juntos, sin cálculo propio. Puro. Datos inventados (FICTICIA-*, 2026 y 2027).
import { describe, expect, it } from "vitest";
import { analizar } from "@/analisis/analizar";
import { comportamientoYRiesgo } from "@/operar/hoja/comportamiento";
import { comportamientoDeRangos, RANGOS } from "@/operar/hoja/rangos";
import { ESPECIE_CERRADA, riesgoDeLaEspecie } from "@/operar/hoja/riesgo";
import { cerrada, portafolio } from "../../analisis/fixtures/portafolio.ficticio";
import type { AccionEntrada } from "@/proyecciones/tipos";
import { DIAS_300, FESTIVOS, retornosRepetidos, serieDeRetornos } from "./apoyo.ficticio";
import { porcentaje } from "@/operar/hoja/fila-riesgo";

const CIERRES = serieDeRetornos(DIAS_300, 1237.4, retornosRepetidos(299, 1.3));
const entradas = portafolio([{ id: "FICTICIA-A", cantidad: 37, cierres: CIERRES }], { historia: { noHabiles: FESTIVOS }, cerradas: [cerrada("FICTICIA-X", null)] });
const analisis = analizar(entradas);

describe("comportamiento y riesgo, juntos", () => {
  it("entrega los cinco rangos, el elegido y el riesgo, iguales a lo que dan sus partes", () => {
    const r = comportamientoYRiesgo({ analisis, historia: entradas.historia, instrumentoId: "FICTICIA-A", rango: "3M" });
    expect(Object.keys(r.rangos)).toEqual([...RANGOS]);
    expect(r.rangos).toEqual(comportamientoDeRangos(entradas.historia, entradas.historia.posiciones[0] as AccionEntrada));
    expect(r.elegido).toBe(r.rangos["3M"]);
    expect(r.riesgo).toEqual(riesgoDeLaEspecie(analisis, "FICTICIA-A"));
  });

  it("el rango por omisión es 1A", () => {
    const r = comportamientoYRiesgo({ analisis, historia: entradas.historia, instrumentoId: "FICTICIA-A" });
    expect(r.elegido).toBe(r.rangos["1A"]);
  });

  it("una especie que ya no está en las posiciones: riesgo cerrado y rangos «datos insuficientes» por SIN_POSICION, no por falta de cierres", () => {
    const r = comportamientoYRiesgo({ analisis, historia: entradas.historia, instrumentoId: "FICTICIA-X", rango: "TODO" });
    expect(r.riesgo.estado).toBe("CERRADA");
    for (const k of RANGOS) expect(r.rangos[k]).toMatchObject({ estado: "DATOS_INSUFICIENTES", motivo: "SIN_POSICION", ruedas: 0, texto: ESPECIE_CERRADA });
  });
});

describe("dos volatilidades, dos rótulos", () => {
  // A tiene 300 cierres y empieza agitada; B tiene 260 (empieza 40 ruedas después): la ventana común del portafolio es la de B.
  const retornosA = [...retornosRepetidos(40, 4), ...retornosRepetidos(259, 1)];
  const A = { id: "FICTICIA-A", cantidad: 37, cierres: serieDeRetornos(DIAS_300, 1237.4, retornosA) };
  const B = { id: "FICTICIA-B", cantidad: 11, cierres: serieDeRetornos(DIAS_300.slice(40), 4613.27, retornosRepetidos(259, 2)) };
  const dos = portafolio([A, B], { historia: { noHabiles: FESTIVOS } });
  const analisisDos = analizar(dos);
  const r = comportamientoYRiesgo({ analisis: analisisDos, historia: dos.historia, instrumentoId: "FICTICIA-A", rango: "TODO" });

  it("la volatilidad del rango (historia propia) y la de la fila (ventana común) pueden diferir, y cada una trae su rótulo", () => {
    if (r.elegido.estado !== "CALCULADO" || r.riesgo.estado !== "EN_PORTAFOLIO") throw new Error("debía estar calculado y en el portafolio");
    const delMotor = analisisDos.especies.find((e) => e.instrumentoId === "FICTICIA-A")!.riesgo;
    if (delMotor.estado !== "CUBIERTA") throw new Error("el motor debía cubrir la especie");
    expect(r.elegido.ruedas).toBe(299);
    expect(r.elegido.volatilidadAnual).not.toBe(delMotor.volatilidadAnual);
    expect(r.riesgo.volatilidad).toBe(porcentaje(delMotor.volatilidadAnual));
    expect(r.riesgo.volatilidad).not.toBe(porcentaje(r.elegido.volatilidadAnual));
    expect(r.elegido.rotuloVolatilidad).toBe("volatilidad de la acción en el rango");
    expect(r.riesgo.rotuloVolatilidad).toBe("volatilidad en la ventana común del portafolio");
  });

  it("todos los rangos calculados traen el rótulo de la volatilidad de la acción en el rango", () => {
    for (const k of RANGOS) {
      const x = r.rangos[k];
      if (x.estado === "CALCULADO") expect(x.rotuloVolatilidad).toBe("volatilidad de la acción en el rango");
    }
  });
});
