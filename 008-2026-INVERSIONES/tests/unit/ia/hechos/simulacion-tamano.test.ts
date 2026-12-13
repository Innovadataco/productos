// C2: el paquete más grande de SIMULACION (20 hechos, con los nombres de especie más largos y las etiquetas más largas del
// catálogo) cabe (a) en el contexto de la puerta local con el prompt y el esquema v3 (`cabeEnElContexto`) y (b) en los 16 KiB
// del cuerpo de `/analizar-simulacion`, con el paquete envuelto en `{"paquete": …}`. Las medidas salen en el mensaje de la prueba.
import { describe, expect, it } from "vitest";
import { TRAMOS } from "@/analisis/puntos/rangos";
import type { ClavePunto, PuntoCambio } from "@/analisis/puntos/tipos";
import { CATALOGO } from "@/ia/catalogo";
import { MAX_LARGO_NOMBRE_ESPECIE } from "@/ia/contrato";
import { armarSimulacion, MAX_HECHOS_SIMULACION } from "@/ia/hechos/simulacion";
import { jsonCanonico } from "@/ia/hash";
import { cabeEnElContexto, CARACTERES_POR_TOKEN, RESERVA_SALIDA_TOKENS, tokensEstimados } from "@/ia/local/presupuesto";
import { NUM_CTX_LOCAL } from "@/ia/local/ollama";
import { ESQUEMA_SALIDA_V3 } from "@/ia/prompts/esquema";
import { PROMPTS } from "@/ia/prompts/prompts";
import { vistaCiega } from "@/ia/vista-ciega";
import { MAX_CUERPO_SIMULACION } from "@/servicio-ia/servidor";

const HOY = "2027-03-17";
const especie = (id: string) => ({ tipo: "ESPECIE", instrumentoId: id }) as const;
const nombreLargo = (i: number): string => `FICTICIA-${String(i).padStart(2, "0")}-`.padEnd(MAX_LARGO_NOMBRE_ESPECIE, "X");

/** El punto de una clave con su rango de MENOR importancia (para que ninguno sea obligatorio y no se recorte nada). */
function punto(clave: ClavePunto, sujeto: PuntoCambio["sujeto"]): PuntoCambio {
  const tramo = [...TRAMOS[clave]].sort((a, b) => (a.importancia === b.importancia ? 0 : a.importancia === "BAJA" ? -1 : 1))[0]!;
  return { clave, sujeto, cambio: "APARECE", antes: null, despues: { rango: tramo.rango, importancia: tramo.importancia, medido: 0.123456 }, importancia: tramo.importancia, pesoEspecie: 0.3 };
}

/** 20 hechos: `especies` especies con su nombre y sus puntos de especie, y el resto con anclas y niveles de regla. */
function paqueteGrande(variante: "ESPECIES" | "REGLAS") {
  const ids = Array.from({ length: 12 }, (_, i) => `id-${i}`);
  const nombres = new Map(ids.map((id, i) => [id, nombreLargo(i)]));
  const cambios: PuntoCambio[] = [];
  if (variante === "ESPECIES") {
    // 5 especies × (nombre + peso + contribución + efecto de la caída) = 20 hechos.
    for (const id of ids.slice(0, 5)) cambios.push(punto("PESO_ESPECIE", especie(id)), punto("PUNTO_CONTRIBUCION_RIESGO", especie(id)), punto("PUNTO_EFECTO_CAIDA", especie(id)));
  } else {
    // 4 especies × (nombre + ancla + nivel + peso) = 16, más el portafolio (HHI y probabilidad) = 18, más un peso = 20 con otra especie.
    ids.slice(0, 4).forEach((id, i) => cambios.push(punto("REGLA_DISTANCIA", { tipo: "ORDEN", reglaId: `regla-${i}`, instrumentoId: id }), punto("PESO_ESPECIE", especie(id))));
    cambios.push(punto("PUNTO_CONCENTRACION", { tipo: "PORTAFOLIO" }), punto("PROBABILIDAD_BAJO_APORTADO", { tipo: "PORTAFOLIO" }));
  }
  return armarSimulacion({ cambios, nombres, vigencias: new Map([0, 1, 2, 3].map((i) => [`regla-${i}`, "2027-02-03"])), hoy: HOY })!;
}

const medidas = (variante: "ESPECIES" | "REGLAS") => {
  const p = paqueteGrande(variante);
  const prompt = PROMPTS.SIMULACION.texto.length;
  const vista = jsonCanonico(vistaCiega(p)).length;
  const esquema = jsonCanonico(ESQUEMA_SALIDA_V3).length;
  const cuerpo = Buffer.byteLength(JSON.stringify({ paquete: p }), "utf8");
  return { hechos: p.hechos.length, prompt, vista, esquema, caracteres: prompt + vista + esquema, cuerpo };
};

describe("el paquete más grande de SIMULACION", () => {
  it.each(["ESPECIES", "REGLAS"] as const)("%s: llega a 20 hechos (o muy cerca) con los nombres más largos", (variante) => {
    const m = medidas(variante);
    expect(m.hechos).toBeLessThanOrEqual(MAX_HECHOS_SIMULACION);
    expect(m.hechos).toBeGreaterThanOrEqual(18);
  });

  it.each(["ESPECIES", "REGLAS"] as const)("%s: con el prompt y el esquema v3 cabe en el contexto de la puerta local", (variante) => {
    const m = medidas(variante);
    const tokens = tokensEstimados(m.caracteres) + RESERVA_SALIDA_TOKENS;
    expect(cabeEnElContexto(m.caracteres), `${m.caracteres} caracteres ≈ ${tokens} tokens de ${NUM_CTX_LOCAL} (${CARACTERES_POR_TOKEN} car/token): prompt ${m.prompt}, vista ${m.vista}, esquema ${m.esquema}`).toBe(true);
  });

  it.each(["ESPECIES", "REGLAS"] as const)("%s: su cuerpo `{\"paquete\"}` cabe en los 16 KiB de la ruta interna", (variante) => {
    const m = medidas(variante);
    expect(m.cuerpo, `cuerpo de ${m.cuerpo} bytes de ${MAX_CUERPO_SIMULACION}`).toBeLessThan(MAX_CUERPO_SIMULACION);
  });

  it("cota por hecho: el hecho más grande del catálogo (etiqueta, clave y rango más largos) × 20 también cabe en los dos", () => {
    const hechos = Object.values(CATALOGO.SIMULACION);
    const etiqueta = Math.max(...hechos.map((h) => h.etiqueta.length));
    const claves = Object.keys(CATALOGO.SIMULACION);
    const clave = Math.max(...claves.map((c) => c.length));
    const rango = Math.max(...hechos.flatMap((h) => h.rangos.map((r) => r.length)));
    // Una vista de hecho con todos los campos al máximo de su forma (ids de dos dígitos, calidad y frescura más largas).
    const vistaHecho = JSON.stringify({ id: "H20", clave: "X".repeat(clave), etiqueta: "X".repeat(etiqueta), sujeto: "H20", especie: "H20", direccion: "NO_APLICA", cercania: "NO_APLICA", frescura: "RECIENTE", calidad: "NO_VERIFICADO", obligatorio: false, rango: "X".repeat(rango), importancia: "MEDIA" }).length;
    const completo = JSON.stringify({ id: "H20", clave: "X".repeat(clave), etiqueta: "X".repeat(etiqueta), sujeto: "H20", valor: "9".repeat(40), presentacion: "9".repeat(64), fuente: "X".repeat(64), fecha: HOY, calidad: "NO_VERIFICADO", direccion: "NO_APLICA", cercania: "NO_APLICA", frescura: "RECIENTE", obligatorio: false, rango: "X".repeat(rango), importancia: "MEDIA", unidad: "PORCENTAJE" }).length;
    const caracteres = PROMPTS.SIMULACION.texto.length + 20 * vistaHecho + jsonCanonico(ESQUEMA_SALIDA_V3).length + 64;
    expect(cabeEnElContexto(caracteres), `${caracteres} caracteres`).toBe(true);
    expect(20 * completo + 600, `cota del cuerpo: ${20 * completo + 600} bytes`).toBeLessThan(MAX_CUERPO_SIMULACION);
  });
});
