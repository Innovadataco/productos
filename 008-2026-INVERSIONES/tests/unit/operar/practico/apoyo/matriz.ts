// La matriz de casos del resultado práctico (venta y compra, tres tarifas, el análisis con y sin cambios, distintas historias, con y sin precio
// escrito): la usan los barridos de lenguaje. No es una prueba.
import { CLAVES_PUNTO } from "@/analisis/puntos/tipos";
import { sensibilidadDePrecio } from "@/operar/practico/sensibilidad";
import { simularOperacion } from "@/operar/simulador/simular";
import { A, B, CONTEXTO, D, ESTADO, SIN_HISTORIA, exito, idDe, operacion, regla } from "../../simulador/apoyo/estado.ficticio";
import { tarifaSimple } from "../../tarifa/apoyo/tarifa.ficticio";
import { cambioFicticio, entradaCompleta, especieConHistoria } from "./entrada-vista";

export function matriz() {
  const casos = [];
  for (const lado of ["VENDER", "COMPRAR"] as const) {
    for (const ctx of [{ ...CONTEXTO, tarifas: { [lado === "VENDER" ? "VENTA" : "COMPRA"]: tarifaSimple(lado === "VENDER" ? "VENTA" : "COMPRA") } }, CONTEXTO, SIN_HISTORIA]) {
      const op = operacion(A, lado, lado === "VENDER" ? 100n : 9n, "4613.27");
      const reglas = [regla({ id: "m", condicion: "MONTO_ORDEN_BAJO", nivel: D("500000") }), regla({ id: "n", instrumentoId: idDe(A), condicion: "CIERRE_SOBRE", nivel: D("4600.13"), accion: "VENDER", cantidad: 41n })];
      const s = exito(simularOperacion({ ...ESTADO, reglas }, op, ctx));
      const base = { operacion: op, simulacion: s, sensibilidad: sensibilidadDePrecio(ESTADO, op, ctx) };
      const cambios = CLAVES_PUNTO.flatMap((c) => (["APARECE", "DESAPARECE", "SUBE", "BAJA"] as const).map((t) => cambioFicticio(c, t)));
      const nombres = new Map([[idDe(A), "FICTICIA-A"]]);
      for (const analisis of [null, { cambios: [], nombres, volatilidad: { antes: 0.2, despues: 0.2 } }, { cambios, nombres, volatilidad: { antes: 0.2, despues: 0.3 } }, { cambios: cambios.slice(0, 2), nombres, volatilidad: { antes: 0.3, despues: 0.2 } }]) {
        for (const especie of [null, especieConHistoria(), { estado: "HISTORIA_CORTA", dias: 90 } as const, { estado: "SIN_CIERRES" } as const]) {
          casos.push(entradaCompleta({ ...base, analisis, especie, precioEscrito: casos.length % 2 === 0 ? D("4600") : null, proyeccion: casos.length % 3 === 0 ? null : entradaCompleta().proyeccion }));
        }
      }
    }
  }
  void B;
  return casos;
}
