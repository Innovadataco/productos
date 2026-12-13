// Datos INVENTADOS de «Explicar con IA» (frente C): cambios de puntos, el paquete de SIMULACION y filas de resumen_ia.
import type { PuntoCambio } from "@/analisis/puntos/tipos";
import { construirPaquete } from "@/ia/paquete";
import { entradaSimulacion } from "../../ia/apoyo/hechos.ficticio";

export const ID_ESPECIE = "inst-ficticio-4613";
export const NOMBRES = new Map([[ID_ESPECIE, "FICTICIA-A"]]);

/** Un cambio de punto inventado; por omisión, un peso que SUBE de elevado a muy elevado. */
export function cambio(extra: Partial<PuntoCambio> = {}): PuntoCambio {
  return {
    clave: "PESO_ESPECIE", sujeto: { tipo: "ESPECIE", instrumentoId: ID_ESPECIE }, cambio: "SUBE",
    antes: { rango: "ELEVADO", importancia: "MEDIA", medido: 0.3 }, despues: { rango: "MUY_ELEVADO", importancia: "ALTA", medido: 0.45 }, importancia: "ALTA", pesoEspecie: 0.45,
    ...extra,
  };
}
export const DESAPARECE: PuntoCambio = cambio({ clave: "PUNTO_CONCENTRACION", sujeto: { tipo: "PORTAFOLIO" }, cambio: "DESAPARECE", antes: { rango: "ELEVADA", importancia: "MEDIA", medido: 0.3 }, despues: null, importancia: "MEDIA", pesoEspecie: 1 });

export const PAQUETE = construirPaquete(entradaSimulacion());

/** El cuerpo de la simulación (las siete claves) que manda la pantalla. */
export const CUERPO_SIMULACION = { instrumentoId: ID_ESPECIE, lado: "COMPRAR", cantidad: "3", precioLimite: "4.613,27", comisionista: "TRII", saldoComisionista: "", precioActual: "" };
