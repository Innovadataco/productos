// globalSetup de vitest.config.ts: la compuerta de carga SOLO con la suite completa (sin filtros de archivo
// ni de nombre). Las corridas focalizadas no esperan. Si la compuerta no pasa, la corrida termina sin lanzar nada.
import { esSuiteCompleta, exigirCompuerta } from "./compuerta.mjs";

export default async function setup(): Promise<void> {
  if (!esSuiteCompleta(process.argv)) return;
  await exigirCompuerta();
}
