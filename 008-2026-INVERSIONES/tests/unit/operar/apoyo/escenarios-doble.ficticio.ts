/**
 * B3 · el lector ampliado de la señal 8 (`leerEntradasDeEscenarios`) como doble para las pruebas que pasan por `simularYGuardar` o por la ruta con una base falsa: devuelve la historia INVENTADA de la especie
 * operada (300 días hábiles, FICTICIA-*), la misma que antes daba el doble de `leerEntradas`. Sin este doble, el paso de los escenarios fallaría contra la base falsa y la decisión saldría «NO_CALCULADA» sin que la prueba lo notara.
 * Uso: `vi.mock("@/operar/senales-servidor/leer-escenarios", async () => (await import("../apoyo/escenarios-doble.ficticio")).dobleDelLector(idDe(A)))`.
 */
import { escenariosFicticios } from "../decision/apoyo/calculos.ficticio";

export function dobleDelLector(instrumentoId: string, referencia = 4613) {
  const historia = escenariosFicticios(instrumentoId, undefined, referencia).historia;
  return { leerEntradasDeEscenarios: async () => historia };
}
