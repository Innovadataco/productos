// Ayuda de las pruebas de la segunda ronda de E2' (no es una prueba): una fila v5 válida armada de la fixture v4, con huella recalculada. Datos inventados.
// E3' T5a · la v5 guardada lleva SIEMPRE «senales-v1» (literal: la constante vigente ya es «senales-v2»).
export const SENALES_DE_LA_V5 = "senales-v1";
import { huellaSimulacion } from "@/operar/guardadas/huella";
import { simulacionV4Ficticia } from "../../../../e2e/apoyo/simulacion-v4.ficticio";

export const copiaJson = <T>(x: T): T => JSON.parse(JSON.stringify(x, (_k, v: unknown) => (typeof v === "bigint" ? v.toString() : v))) as T;

export const LISTA_V5_FICTICIA = [
  { clave: "dividendo", estado: "SIN_DATO", valor: null, umbral: null, motivoSinDato: "SIN_DECRETO" },
  { clave: "comision", estado: "INFORMATIVA", valor: { total: "330.0000", pct: "0.3000" }, umbral: null, motivoSinDato: null },
  { clave: "no-perder", estado: "INFORMATIVA", valor: { precio: "2207", distanciaPct: "0.3000" }, umbral: null, motivoSinDato: null },
  { clave: "ganancia-real", estado: "INFORMATIVA", valor: { aplica: false, nota: "NO_APLICA_EN_COMPRA" }, umbral: null, motivoSinDato: null },
  { clave: "tendencia", estado: "SIN_DATO", valor: null, umbral: null, motivoSinDato: "HISTORIA_INSUFICIENTE" },
  { clave: "puntas", estado: "SIN_DATO", valor: null, umbral: null, motivoSinDato: "PUNTAS_NO_ESCRITAS" },
] as const;

/** La fila v5 (o la versión de veredicto que se pida, para probar la lista de versiones con señales), con su huella recalculada desde las partes. */
export function filaConSenales(veredicto = "veredicto-v5") {
  const f = copiaJson(simulacionV4Ficticia("u-ficticio")) as unknown as Record<string, any>;
  f.versiones = { ...f.versiones, veredicto, senales: SENALES_DE_LA_V5 };
  f.resultado = { ...f.resultado, tecnica: { ...f.resultado.tecnica, tipo: "DUENO" }, senales: { version: SENALES_DE_LA_V5, lista: copiaJson(LISTA_V5_FICTICIA), historia: { usados: 3, noVerificados: 1 } } };
  f.huella = huellaSimulacion({ formato: f.formato, entradas: f.entradas, precio: f.precio, versiones: f.versiones });
  return f;
}
