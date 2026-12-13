// Ayuda de los e2e: accesibilidad con axe-core (@axe-core/playwright). Módulo de apoyo, no una prueba.
// Analiza la página (o una región) y devuelve las violaciones de los niveles que se piden; por omisión, `serious` y `critical`.
// No toca la red ni la base: axe corre dentro de la página abierta. Datos inventados.
import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";

/** Los niveles de impacto de axe, de menor a mayor. */
export type ImpactoAxe = "minor" | "moderate" | "serious" | "critical";

/** Lo que falla la prueba por omisión: lo que axe llama `serious` y `critical`. */
export const IMPACTOS_QUE_FALLAN: readonly ImpactoAxe[] = ["serious", "critical"];

/** Una violación, resumida para que el mensaje del fallo diga qué regla, qué tan grave y dónde. */
export interface ViolacionAxe {
  readonly regla: string;
  readonly impacto: string;
  readonly ayuda: string;
  readonly nodos: readonly string[];
}

export interface OpcionesAxe {
  /** Selector CSS de la región a analizar; sin él, toda la página. */
  readonly region?: string;
  /** Impactos que cuentan como fallo. Por omisión `serious` y `critical`. */
  readonly impactos?: readonly ImpactoAxe[];
  /** Etiquetas de axe a aplicar. Por omisión WCAG 2.0/2.1/2.2 A y AA. */
  readonly etiquetas?: readonly string[];
}

const ETIQUETAS_WCAG_AA = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
/** Cuántos nodos se citan por violación: lo suficiente para ubicarla sin inundar el mensaje. */
const NODOS_POR_VIOLACION = 5;
/** Cuántos caracteres de cada nodo (su HTML) se citan. */
const LARGO_DE_NODO = 160;

/** Analiza la página con axe y devuelve solo las violaciones de los impactos pedidos (lista vacía si no hay). */
export async function violacionesAxe(page: Page, opciones: OpcionesAxe = {}): Promise<ViolacionAxe[]> {
  const impactos = opciones.impactos ?? IMPACTOS_QUE_FALLAN;
  let constructor = new AxeBuilder({ page }).withTags([...(opciones.etiquetas ?? ETIQUETAS_WCAG_AA)]);
  if (opciones.region) constructor = constructor.include(opciones.region);
  const { violations } = await constructor.analyze();
  return violations
    .filter((v) => v.impact != null && (impactos as readonly string[]).includes(v.impact))
    .map((v) => ({
      regla: v.id,
      impacto: v.impact as string,
      ayuda: v.help,
      nodos: v.nodes.slice(0, NODOS_POR_VIOLACION).map((n) => `${n.target.join(" ")} :: ${n.html.slice(0, LARGO_DE_NODO)}`),
    }));
}

/** Texto legible de las violaciones, para el mensaje del `expect` (y para leerlo en la salida de Playwright). */
export const describirViolaciones = (v: readonly ViolacionAxe[]): string =>
  v.map((x) => `[${x.impacto}] ${x.regla}: ${x.ayuda}\n    ${x.nodos.join("\n    ")}`).join("\n");
