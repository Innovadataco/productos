// Lanzador de la compuerta para quien necesita un proceso aparte (playwright.config.ts). Sale con 1 si no pasa.
import { exigirCompuerta } from "./compuerta.mjs";

await exigirCompuerta();
