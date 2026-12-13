// Datos inventados de «Mi plan» para las pruebas de pantalla (FICT*, 2027). No es una prueba.
import { FILA_LIBRE } from "@/app/mi-plan/formulario";
import type { DatosMiPlan, EspecieMiPlan, FilaFormulario } from "@/app/mi-plan/tipos";

export const especie = (id: string, nemotecnico: string, fila: Partial<FilaFormulario> = {}, o: Partial<EspecieMiPlan> = {}): EspecieMiPlan => ({
  id, nemotecnico, fila: { ...FILA_LIBRE, ...fila }, origen: "GUARDADA", conservadas: [], otrasReglas: 5, conReglas: false, soloTecnico: false, reglas: [], reglasTexto: [], ...o,
});

export const DATOS: DatosMiPlan = {
  estado: "LISTO",
  hoy: "2027-06-09",
  versionBase: 7,
  vigente: { numero: 7, desde: "2027-05-01" },
  programada: null,
  especies: [
    especie("esp-a", "FICTA", { comprar: "NO", vender: "SOLO_SI", sentido: "BAJO", nivel: "1.250", cantidadModo: "NUMERO", cantidad: "300", hasta: "2027-09-30", nota: "revisar en junio" }, { conReglas: true }),
    especie("esp-b", "FICTB", { comprar: null, vender: "NO", hastaPorDefinir: true, nota: "Mantener hasta su dividendo" }, { origen: "PROPUESTA", conReglas: true }),
    especie("esp-c", "FICTC"),
  ],
  generales: { minimo: "100.000", excepciones: ["una venta total"], sinTopeDePeso: true },
  generalesOrigen: "GUARDADA",
  generalesConservadas: [],
  generalesTextoMinimo: null,
  generalesOtras: 6,
};
