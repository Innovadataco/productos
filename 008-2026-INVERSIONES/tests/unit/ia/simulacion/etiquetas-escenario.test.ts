/**
 * Dos etiquetas del catálogo de SIMULACION engañaban al dueño: «efecto de la caída de la especie en el portafolio» se leía como
 * una caída ya ocurrida (es un escenario: la caída máxima histórica de la especie, con las demás quietas) y «cercanía al nivel de
 * la regla» citaba una distancia (crece cuanto más lejos). Las etiquetas nuevas dicen lo que es; el prompt vigente es el v3; el v2
 * queda recalculable byte a byte; los demás prompts no cambian. Datos ficticios.
 */
import { describe, expect, it } from "vitest";
import { CATALOGO } from "@/ia/catalogo";
import { construirPaquete } from "@/ia/paquete";
import { HISTORIAL_SIMULACION, PROMPTS, PROMPTS_HISTORICOS_REGLAS, PROMPTS_HISTORICOS_SIMULACION } from "@/ia/prompts/prompts";
import { segmentosDe } from "@/ia/validador/segmentos";
import { validarSalida } from "@/ia/validador/validar";
import { entradaSimulacion } from "../apoyo/hechos.ficticio";
import { frase } from "../validador/apoyo/salidas.ficticio";

const ETIQUETA_EFECTO = "efecto en el portafolio de repetirse la caída máxima histórica de la especie";
const ETIQUETA_NIVEL = "distancia al nivel de la regla";
/** Los hashes de hoy (sha256 del texto) de los prompts que no cambian. */
const HASH_V2 = "4c4cf55fdaf98da5b2741896e0a6a1da7e3a2e67f5190701ca177695a7895d40";
const HASH_V1 = "5ce89d84dd259b7b34262359a07640c25328e1daeae4e2d69978fc90312fd3a1";
const HASH_DIARIO = "28c6f0843b00620be2771fb2f99d76a1f0b19f81cd113c951049b095a9768a2c";
const HASH_REGLAS = "276f369f69801eaeecb61bb6d3262802190c56b2f642cfc6746389c2c836faa3";
const HASH_ESCENARIOS = "f3ea6626c67314fa2c9140f5033814b5dfcc171a83e9347121f8a64cda1cdd97";

const paquete = construirPaquete(entradaSimulacion());
const lista = (plantillas: readonly string[]) => plantillas.map((p) => ({ segmentos: segmentosDe(frase(paquete, p).texto) }));
const salida = (frases: readonly string[], revisar: readonly string[] = []): string => JSON.stringify({ frases: lista(frases), revisar: lista(revisar) });

describe("etiquetas de escenario en SIMULACION", () => {
  it("el catálogo trae las dos etiquetas nuevas", () => {
    expect(CATALOGO.SIMULACION.PUNTO_EFECTO_CAIDA.etiqueta).toBe(ETIQUETA_EFECTO);
    expect(CATALOGO.SIMULACION.PUNTO_NIVEL_REGLA.etiqueta).toBe(ETIQUETA_NIVEL);
  });

  it("el prompt vigente es el v3 y nombra las etiquetas nuevas, no las viejas", () => {
    expect(PROMPTS.SIMULACION.version).toBe("resumen-simulacion-v3");
    expect(PROMPTS.SIMULACION.texto).toContain(ETIQUETA_EFECTO);
    expect(PROMPTS.SIMULACION.texto).toContain(ETIQUETA_NIVEL);
    expect(PROMPTS.SIMULACION.texto).not.toContain("cercanía al nivel");
    expect(PROMPTS.SIMULACION.texto).not.toContain("efecto de la caída de la especie");
    expect(HISTORIAL_SIMULACION["resumen-simulacion-v3"]).toBe(PROMPTS.SIMULACION.hash);
  });

  it("el v2 sigue recalculable con su hash de hoy y con sus etiquetas viejas; el v1 y los demás tipos no cambian", () => {
    const v2 = PROMPTS_HISTORICOS_SIMULACION["resumen-simulacion-v2"];
    expect(v2?.hash).toBe(HASH_V2);
    expect(v2?.texto).toContain("efecto de la caída de la especie en el portafolio");
    expect(v2?.texto).toContain("cercanía al nivel de la regla");
    expect(HISTORIAL_SIMULACION["resumen-simulacion-v2"]).toBe(HASH_V2);
    expect(PROMPTS_HISTORICOS_SIMULACION["resumen-simulacion-v1"]?.hash).toBe(HASH_V1);
    expect(HISTORIAL_SIMULACION["resumen-simulacion-v1"]).toBe(HASH_V1);
    expect(PROMPTS.DIARIO.hash).toBe(HASH_DIARIO);
    expect(PROMPTS_HISTORICOS_REGLAS["resumen-reglas-v3"]?.hash).toBe(HASH_REGLAS);
    expect(PROMPTS.ESCENARIOS.hash).toBe(HASH_ESCENARIOS);
  });

  it("una salida ideal que cita los dos puntos con su molde nuevo publica", () => {
    const efecto = `El ${ETIQUETA_EFECTO} {ESPECIE_NOMBRE} queda en {PUNTO_EFECTO_CAIDA}, mediano.`;
    const nivel = `La ${ETIQUETA_NIVEL} de la especie {ESPECIE_NOMBRE} queda en {PUNTO_NIVEL_REGLA}, muy cerca de su nivel.`;
    const peso = "El peso de la especie {ESPECIE_NOMBRE} queda en {PESO_ESPECIE}, muy elevado.";
    const contribucion = "La contribución de la especie {ESPECIE_NOMBRE} al riesgo queda en {PUNTO_CONTRIBUCION_RIESGO}, mucho mayor que su peso.";
    const r = validarSalida(salida([peso, contribucion, nivel, efecto], ["Peso de la especie {ESPECIE_NOMBRE}, {PESO_ESPECIE}"]), paquete);
    expect(r.ok, JSON.stringify(r)).toBe(true);
  });
});
