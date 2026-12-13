/**
 * Vigilancia de lo que CAUSA todavía NO ataja en SIMULACION (BAJO, documentado en `patrones-causa-simulacion.ts`): las subordinadas
 * copulativas («que es el plan»), los genitivos «del plan» o «de la regla» tras otras palabras, «al nivel del plan» y el borde de
 * CAUSA.NOMINAL (cinco o más palabras entre «efecto» o «contribución» y el plan o la regla). Estas pruebas fijan el hueco tal como
 * está: si una versión nueva del validador lo cierra, estas aserciones se invierten (y la nota del patrón se actualiza). Ninguna
 * dice que esté bien publicarlas. Cada caso se afirma por dos lados: ningún patrón de CAUSA lo ve (`coincidencias`) y, de punta a
 * punta, `validarSalida` lo publica (`ok: true`); si algún caso no publica, su entrada nombra el control que lo ataja.
 * Valores y especies inventados (FICTICIA-*, 2027).
 */
import { describe, expect, it } from "vitest";
import { construirPaquete } from "@/ia/paquete";
import { coincidencias } from "@/ia/validador/patron";
import { PATRONES_CAUSA } from "@/ia/validador/patrones-causa";
import { PATRONES_CAUSA_SIMULACION } from "@/ia/validador/patrones-causa-simulacion";
import { segmentosDe } from "@/ia/validador/segmentos";
import { validarSalida } from "@/ia/validador/validar";
import { entradaSimulacion } from "../apoyo/hechos.ficticio";
import { frase } from "../validador/apoyo/salidas.ficticio";

const todos = [...PATRONES_CAUSA, ...PATRONES_CAUSA_SIMULACION];
const causa = (texto: string): readonly string[] => coincidencias(texto, todos).filter((id) => id.startsWith("CAUSA."));

const paquete = construirPaquete(entradaSimulacion());
const lista = (plantillas: readonly string[]) => plantillas.map((p) => ({ segmentos: segmentosDe(frase(paquete, p).texto) }));

/** Las cuatro frases buenas de la salida; la frase `i` se cambia por la del caso (la 2 por la del efecto o la de la probabilidad). */
const BASE = [
  "El peso de la especie {ESPECIE_NOMBRE} queda en {PESO_ESPECIE}, muy elevado",
  "La contribución de la especie {ESPECIE_NOMBRE} al riesgo queda en {PUNTO_CONTRIBUCION_RIESGO}, mucho mayor que su peso",
  "La concentración del portafolio queda en {PUNTO_CONCENTRACION}, elevada",
  "La distancia al nivel de la regla de la especie {ESPECIE_NOMBRE} queda en {PUNTO_NIVEL_REGLA}, muy cerca de su nivel",
] as const;
const ITEMS = ["Peso de la especie {ESPECIE_NOMBRE}, {PESO_ESPECIE}", "Distancia al nivel de la regla de la especie {ESPECIE_NOMBRE}, {PUNTO_NIVEL_REGLA}"] as const;
const EFECTO = "El efecto en el portafolio de repetirse la caída máxima histórica de la especie {ESPECIE_NOMBRE} queda en {PUNTO_EFECTO_CAIDA}, mediano";
const PROBABILIDAD = "La probabilidad de quedar por debajo de lo aportado queda en {PROBABILIDAD_BAJO_APORTADO}, elevada";

function publica(i: number, texto: string) {
  const frases = BASE.map((b, k) => (k === i || (i >= 4 && k === 2) ? texto : `${b}.`));
  return validarSalida(JSON.stringify({ frases: lista(frases), revisar: lista(ITEMS) }), paquete);
}

/** `donde`: 0 a 3 cambia esa frase; 4 pone la del efecto en el lugar de la 3; 5 pone la de la probabilidad. `ataja`: el control que la rechaza de punta a punta, si lo hay. */
interface Abierto { readonly donde: number; readonly texto: string; readonly ataja?: string }
const ABIERTOS: readonly Abierto[] = [
  { donde: 0, texto: `${BASE[0]}, que es el plan.` },
  { donde: 0, texto: `${BASE[0]}, que es la regla.` },
  { donde: 4, texto: `${EFECTO}, caída del plan.` },
  { donde: 4, texto: `${EFECTO}, caídas de la regla.` },
  { donde: 5, texto: `${PROBABILIDAD}, probabilidad del plan.` },
  { donde: 0, texto: `${BASE[0]}, pesa en el plan.` },
  { donde: 1, texto: `${BASE[1]}, al riesgo del plan.` },
  { donde: 3, texto: `${BASE[3]}, al nivel del plan.` },
  // Borde de CAUSA.NOMINAL: hasta cuatro palabras en el hueco ataja; con cinco o más, no.
  { donde: 4, texto: `${EFECTO}, efecto de la especie de la regla.` },
  { donde: 4, texto: `${EFECTO}, efecto en el portafolio de repetirse la caída máxima histórica de la especie del plan.` },
  { donde: 4, texto: `${EFECTO}, efecto en el portafolio de repetirse la caída máxima histórica de la especie de la regla.` },
  { donde: 4, texto: `${EFECTO}, efecto que es de la caída de la especie del plan.` },
  { donde: 1, texto: `${BASE[1]}, contribución de la especie de la regla.` },
  { donde: 1, texto: `${BASE[1]}, contribución que es de la especie del plan.` },
  { donde: 1, texto: `${BASE[1]}, contribución de la especie y de la especie del plan.` },
];

describe("CAUSA en SIMULACION · lo que sigue abierto", () => {
  it.each(ABIERTOS.map((a) => [frase(paquete, a.texto).texto, a] as const))("%s", (_nombre, { donde, texto, ataja }) => {
    const r = publica(donde, texto);
    if (ataja === undefined) expect(r.ok).toBe(true);
    else {
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.hallazgos.map((h) => h.patron)).toContain(ataja);
    }
    expect(causa(frase(paquete, texto).texto)).toEqual([]);
  });

  it("el borde de NOMINAL: con cuatro palabras de por medio ataja y con cinco, todavía no", () => {
    expect(causa("queda mediano, efecto de la especie del plan")).toContain("CAUSA.NOMINAL");
    expect(causa("queda mediano, efecto en el portafolio de repetirse la caída máxima histórica de la especie del plan")).toEqual([]);
    expect(causa("queda mucho mayor, contribución de la caída de la especie de la regla")).toEqual([]);
  });

  it("control positivo: el mismo detector sí ve lo que está cerrado", () => {
    expect(causa("queda muy elevado, al plan")).toContain("CAUSA.AL");
    expect(causa("queda mediano, efecto en el plan")).toContain("CAUSA.NOMINAL");
    const r = publica(4, `${EFECTO}, efecto en el plan.`);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.hallazgos.map((h) => h.patron)).toContain("CAUSA.NOMINAL");
  });
});
