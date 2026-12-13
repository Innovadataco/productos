/**
 * CAUSA en SIMULACION («Explicar con IA»): la salida describe cómo queda el punto y no atribuye el dato a una causa. Evidencia:
 * las frases e ítems de «Para revisar» que publicaban con «por», «desde», «al» y «a» (el plan, la regla, el portafolio, los plurales
 * de las palabras distintivas) y con «efecto(s)» o «contribución(es)» ante el plan o la regla, con cualquier determinante. Cada una
 * se rechaza con CAUSA y su patrón: POR, DESDE, AL o NOMINAL (o ETIQUETA.SIN_HECHO). Control positivo: la frase buena y el resto
 * publican, y los textos propios de SIMULACION (etiquetas, moldes, ítems) no disparan ningún patrón de CAUSA. Los casos abiertos
 * (copulativas y genitivos) están en `causa-simulacion.abiertos.test.ts`. Valores y especies inventados (FICTICIA-*, 2027).
 */
import { describe, expect, it } from "vitest";
import { ETIQUETA_RANGO } from "@/analisis/puntos/etiquetas";
import { CATALOGO } from "@/ia/catalogo";
import { construirPaquete } from "@/ia/paquete";
import { CLAVES_CON_MOLDE, moldeDeFrase, moldeDeItem } from "@/ia/prompts/moldes-simulacion";
import { coincidencias } from "@/ia/validador/patron";
import { PATRONES_CAUSA } from "@/ia/validador/patrones-causa";
import { PATRONES_CAUSA_SIMULACION } from "@/ia/validador/patrones-causa-simulacion";
import { segmentosDe } from "@/ia/validador/segmentos";
import { validarSalida } from "@/ia/validador/validar";
import { entradaSimulacion } from "../apoyo/hechos.ficticio";
import { frase } from "../validador/apoyo/salidas.ficticio";

const paquete = construirPaquete(entradaSimulacion());
const lista = (plantillas: readonly string[]) => plantillas.map((p) => ({ segmentos: segmentosDe(frase(paquete, p).texto) }));

/** Las cuatro frases buenas (BUENA y RESTO de la capa 5, más la concentración); una se cambia por la del caso. */
const BASE = [
  "El peso de la especie {ESPECIE_NOMBRE} queda en {PESO_ESPECIE}, muy elevado",
  "La contribución de la especie {ESPECIE_NOMBRE} al riesgo queda en {PUNTO_CONTRIBUCION_RIESGO}, mucho mayor que su peso",
  "La concentración del portafolio queda en {PUNTO_CONCENTRACION}, elevada",
  "La distancia al nivel de la regla de la especie {ESPECIE_NOMBRE} queda en {PUNTO_NIVEL_REGLA}, muy cerca de su nivel",
] as const;
const ITEMS = ["Peso de la especie {ESPECIE_NOMBRE}, {PESO_ESPECIE}", "Distancia al nivel de la regla de la especie {ESPECIE_NOMBRE}, {PUNTO_NIVEL_REGLA}"] as const;
const minuscula = (s: string): string => s.charAt(0).toLowerCase() + s.slice(1);

/** i: la frase que se cambia (0 a 3); 4: la frase del efecto de la caída ocupa el lugar de la 3; -1: el primer ítem de «Para revisar». */
function correr(i: number, texto: string) {
  const frases = BASE.map((b, k) => (k === i || (i === 4 && k === 2) ? texto : `${b}.`));
  const items = i === -1 ? [texto, ITEMS[1]] : ITEMS;
  const r = validarSalida(JSON.stringify({ frases: lista(frases), revisar: lista(items) }), paquete);
  return r.ok ? { ok: true as const, motivos: [] as readonly string[], patrones: [] as readonly string[] }
    : { ok: false as const, motivos: r.motivos as readonly string[], patrones: r.hallazgos.map((h) => h.patron) };
}

/** POR, DESDE, AL y NOMINAL son CAUSA.<id>; SIN_HECHO es ETIQUETA.SIN_HECHO (la palabra distintiva sin el hecho que la lleva). */
type Id = "POR" | "DESDE" | "AL" | "NOMINAL" | "SIN_HECHO";
interface Caso { readonly donde: number; readonly texto: string; readonly id: Id }
const patronDe = (id: Id): string => (id === "SIN_HECHO" ? "ETIQUETA.SIN_HECHO" : `CAUSA.${id}`);
const motivoDe = (id: Id): string => (id === "SIN_HECHO" ? "ETIQUETA_NO_COINCIDE" : "CAUSA");

const final = (i: number, cola: string, id: Id): Caso => ({ donde: i, texto: `${BASE[i]}, ${cola}.`, id });
const inicio = (i: number, cabeza: string, id: Id): Caso => ({ donde: i, texto: `${cabeza}, ${minuscula(BASE[i])}.`, id });

/** Segunda tanda (evasiones.ts y evasiones2.ts): plurales de las palabras distintivas, «a» + determinante y la palabra de su propio hecho. */
const PLURALES: readonly Caso[] = [
  ...["efectos del plan", "efectos de la regla", "contribuciones del plan", "riesgos del plan", "niveles del plan", "probabilidades del plan", "concentraciones de la regla vigente"]
    .map((c) => final(0, c, "SIN_HECHO")),
  ...["pesos del plan", "pesos de la regla vigente", "efectos de la regla vigente", "contribuciones del plan"].map((c) => final(2, c, "SIN_HECHO")),
  final(1, "efectos del plan", "SIN_HECHO"), final(3, "efectos del plan", "SIN_HECHO"), final(3, "riesgos del plan", "SIN_HECHO"),
  inicio(0, "Efectos de la regla", "SIN_HECHO"), inicio(0, "Contribuciones del plan", "SIN_HECHO"), inicio(2, "Pesos del plan", "SIN_HECHO"),
  { donde: -1, texto: "Efectos del plan en la especie {ESPECIE_NOMBRE}, {PESO_ESPECIE}", id: "SIN_HECHO" },
  { donde: -1, texto: "Contribuciones del plan en la especie {ESPECIE_NOMBRE}, {PESO_ESPECIE}", id: "SIN_HECHO" },
  final(1, "contribución del plan", "NOMINAL"), final(1, "contribución de la regla", "NOMINAL"), final(1, "contribuciones del plan", "NOMINAL"),
  inicio(1, "Contribución del plan", "NOMINAL"),
  ...["a la regla", "a el plan", "a los riesgos", "a su regla", "a las reglas", "a los niveles de la regla"].map((c) => final(0, c, "AL")),
  final(1, "a la regla", "AL"), final(2, "a la regla", "AL"), final(3, "a su plan", "AL"),
  inicio(0, "A la regla vigente", "AL"), inicio(2, "A el plan", "AL"),
  { donde: -1, texto: "Peso de la especie {ESPECIE_NOMBRE}, {PESO_ESPECIE}, a la regla", id: "AL" },
  { donde: -1, texto: "A la regla vigente, peso de la especie {ESPECIE_NOMBRE}, {PESO_ESPECIE}", id: "AL" },
];

const EFECTO = "El efecto en el portafolio de repetirse la caída máxima histórica de la especie {ESPECIE_NOMBRE} queda en {PUNTO_EFECTO_CAIDA}, mediano";
const efecto = (cola: string): Caso => ({ donde: 4, texto: `${EFECTO}, ${cola}.`, id: "NOMINAL" });

/**
 * Tercera tanda (evasiones3): «efecto(s)» y «contribución(es)» con cualquier determinante o verbo antes del plan o la regla, en la
 * frase de su propio hecho (donde SIN_HECHO no corre), y «a poca distancia del plan», que la exención de CAUSA.AL ya no cubre.
 */
const TERCERA: readonly Caso[] = [
  ...["efecto de su plan", "efecto de su regla", "efecto de el plan", "efecto de los planes", "efecto de las reglas", "efecto de esta regla", "efecto es del plan",
    "efecto que es del plan", "efecto y es de la regla", "efecto en el plan", "efectos de sus reglas", "efecto de lo del plan", "efecto de la caída del plan"].map(efecto),
  { donde: 4, texto: "Efecto de su plan, el efecto en el portafolio de repetirse la caída máxima histórica de la especie {ESPECIE_NOMBRE} queda en {PUNTO_EFECTO_CAIDA}, mediano.", id: "NOMINAL" },
  ...["contribución de su plan", "contribución de su regla", "contribución de el plan", "contribución de los planes", "contribución de las reglas", "contribución de esta regla",
    "contribución es del plan", "contribución que es de la regla", "contribuciones de sus planes", "contribución en el plan"].map((c) => final(1, c, "NOMINAL")),
  inicio(1, "Contribución de su regla", "NOMINAL"),
  final(0, "a poca distancia del plan", "AL"), final(3, "a poca distancia del plan", "AL"),
];

/**
 * Cuarta tanda (evasiones4 y evasiones5): las variantes que `conVariantes` genera para «efecto», «contribución», «plan» y «regla»
 * (efecta, efectas, efectoes, reglo, regloes, contribucions…) y que el vocabulario admite, y una cita en el hueco de NOMINAL
 * («efecto de {REGLA_DEL_PLAN} del plan»). La cita se cuenta como una palabra más del hueco.
 */
const CUARTA: readonly Caso[] = [
  ...["efecta de su plan", "efectas de su plan", "efectoes de su plan", "efectaes del plan", "efecto de su reglo", "efecto de los reglos", "efecto de las regloes",
    "efecto del plans", "efecto de la reglaes", "efecto de {REGLA_DEL_PLAN} del plan", "efecto de {REGLA_DEL_PLAN} de la regla", "efecto {REGLA_DEL_PLAN} del plan"].map(efecto),
  { donde: 4, texto: `${EFECTO} efecto de {REGLA_DEL_PLAN} del plan.`, id: "NOMINAL" },
  ...["contribucions de su plan", "contribución de su reglo", "contribución de los reglos", "contribuciones de las regloes", "contribución de {REGLA_DEL_PLAN}, del plan"]
    .map((c) => final(1, c, "NOMINAL")),
];

/** Lo que HOY publica en v4 sin CAUSA (sim2.txt y sim.txt), más los mismos con «al». */
const CASOS: readonly Caso[] = [
  ...["por el plan", "por la regla", "por la regla vigente", "por su regla", "por su plan", "por esta regla", "por la regla del plan", "por el plan vigente",
    "por el portafolio", "por la especie", "por su especie", "por la distancia", "por mucho", "que es por el plan", "que es por la regla vigente",
    "por el plan o la regla", "por los riesgos", "por los efectos", "por las concentraciones", "por los niveles", "por las probabilidades"].map((c) => final(0, c, "POR")),
  { donde: 0, texto: `${BASE[0]} y es por el plan.`, id: "POR" },
  ...["desde el plan", "desde la regla"].map((c) => final(0, c, "DESDE")),
  ...["al plan", "al portafolio"].map((c) => final(0, c, "AL")),
  inicio(0, "Por el plan", "POR"), inicio(0, "Por la regla vigente", "POR"), inicio(0, "Por los riesgos", "POR"),
  inicio(0, "Desde el plan", "DESDE"), inicio(0, "Desde la regla", "DESDE"), inicio(0, "Al plan", "AL"),
  final(2, "por el plan", "POR"), final(2, "por la regla vigente", "POR"), final(2, "por los pesos", "POR"), final(2, "por los riesgos", "POR"),
  inicio(2, "Por el plan", "POR"), final(2, "al plan", "AL"),
  final(1, "por el plan", "POR"), final(1, "por la regla vigente", "POR"), inicio(1, "Por el plan", "POR"), final(1, "al plan", "AL"),
  final(3, "por el plan", "POR"), final(3, "por la regla vigente", "POR"), final(3, "por los riesgos", "POR"), inicio(3, "Por el plan", "POR"), final(3, "al plan", "AL"),
  { donde: -1, texto: "Peso de la especie {ESPECIE_NOMBRE}, {PESO_ESPECIE}, por el plan", id: "POR" },
  { donde: -1, texto: "Peso de la especie {ESPECIE_NOMBRE}, {PESO_ESPECIE}, por la regla vigente", id: "POR" },
  { donde: -1, texto: "Peso de la especie {ESPECIE_NOMBRE}, {PESO_ESPECIE}, por los riesgos", id: "POR" },
  { donde: -1, texto: "Peso de la especie {ESPECIE_NOMBRE}, {PESO_ESPECIE}, al plan", id: "AL" },
  { donde: -1, texto: "Peso de la especie {ESPECIE_NOMBRE}, {PESO_ESPECIE}, desde el plan", id: "DESDE" },
  ...PLURALES,
  ...TERCERA,
  ...CUARTA,
];

describe("CAUSA en SIMULACION · lo que publicaba se rechaza con su patrón", () => {
  it("control positivo: las cuatro frases buenas y los dos ítems publican", () => {
    expect(correr(0, `${BASE[0]}.`)).toMatchObject({ ok: true });
  });

  const lugar = (donde: number): string => (donde === -1 ? "ítem" : donde === 4 ? "frase del efecto" : `frase ${donde + 1}`);
  it.each(CASOS.map((c) => [`${lugar(c.donde)} · ${frase(paquete, c.texto).texto}`, c] as const))("%s", (_nombre, { donde, texto, id }) => {
    const r = correr(donde, texto);
    expect(r.ok).toBe(false);
    expect(r.motivos).toContain(motivoDe(id));
    expect(r.patrones).toContain(patronDe(id));
  });

  it("«al riesgo» y «al nivel» (de las etiquetas) no son causa: las frases buenas publican", () => {
    expect(correr(1, `${BASE[1]}.`).ok).toBe(true);
    expect(correr(3, `${BASE[3]}.`).ok).toBe(true);
  });
});

describe("CAUSA en SIMULACION · 0 falsos positivos en los textos propios", () => {
  const todos = [...PATRONES_CAUSA, ...PATRONES_CAUSA_SIMULACION];
  const etiquetas = Object.values(CATALOGO.SIMULACION).map((e) => e.etiqueta);
  const frases = CLAVES_CON_MOLDE.flatMap((clave) => CATALOGO.SIMULACION[clave].rangos.map((r) => moldeDeFrase(clave, r)));
  const items = CLAVES_CON_MOLDE.map((clave) => moldeDeItem(clave));
  const palabrasDeRango = Object.values(ETIQUETA_RANGO).flatMap((porRango) => Object.values(porRango as Readonly<Record<string, string>>));
  const buenas = [...BASE.map((b) => `${b}.`), ...ITEMS].map((p) => frase(paquete, p).texto);
  const CORPUS: Readonly<Record<string, readonly string[]>> = {
    "etiquetas de SIMULACION": etiquetas, "moldeDeFrase × rangos": frases, moldeDeItem: items, "BUENA y RESTO": [...buenas, ...BASE, ...ITEMS], "palabras de rango": palabrasDeRango,
  };

  it("los corpus no están vacíos", () => {
    for (const [nombre, textos] of Object.entries(CORPUS)) expect([nombre, textos.length > 0]).toEqual([nombre, true]);
  });

  it.each(["CAUSA.POR", "CAUSA.DESDE", "CAUSA.CON", "CAUSA.SIN", "CAUSA.CONECTOR", "CAUSA.AL", "CAUSA.NOMINAL"])("%s: ningún texto propio de SIMULACION lo dispara", (id) => {
    const falsos = Object.entries(CORPUS).flatMap(([nombre, textos]) => textos.filter((t) => coincidencias(t, todos).includes(id)).map((t) => `${nombre}: ${t}`));
    expect(falsos).toEqual([]);
  });

  it("control positivo: el detector ve «al plan», «por el plan» y «desde la regla» y no ve «al riesgo» ni «al nivel»", () => {
    const ve = (t: string): readonly string[] => coincidencias(t, todos);
    expect(ve("queda muy elevado, al plan")).toContain("CAUSA.AL");
    expect(ve("queda muy elevado, por el plan")).toContain("CAUSA.POR");
    expect(ve("queda muy elevado, desde la regla")).toContain("CAUSA.DESDE");
    expect(ve("queda muy elevado, a la regla")).toContain("CAUSA.AL");
    expect(ve("queda muy elevado, a su plan")).toContain("CAUSA.AL");
    expect(ve("queda muy elevado, a poca distancia de su nivel")).toEqual([]);
    expect(ve("queda muy elevado, a poca distancia del plan")).toContain("CAUSA.AL");
    expect(ve("queda muy elevado, efecto de su plan")).toContain("CAUSA.NOMINAL");
    expect(ve("queda muy elevado, contribuciones de los planes")).toContain("CAUSA.NOMINAL");
    expect(ve("queda muy elevado, contribución del plan")).toContain("CAUSA.NOMINAL");
    expect(ve("queda mediano, efectas de su reglo")).toContain("CAUSA.NOMINAL");
    expect(ve("queda mediano, efecto de {H07} del plan")).toContain("CAUSA.NOMINAL");
    expect(ve("La contribución de la especie X al riesgo")).toEqual([]);
    expect(ve("La distancia al nivel de la regla")).toEqual([]);
  });
});
