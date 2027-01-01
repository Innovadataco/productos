/** Se llama al cargar la prueba. Lanza en vez de saltar: una prueba saltada parece una prueba pasada. */
export function exigirCiParaEncenderElAgente(entorno: Readonly<Record<string, string | undefined>> = process.env): void {
  if (entorno.GITHUB_ACTIONS === "true" || entorno.VIGIA_PRUEBAS_CON_AGENTE === "si") return;
  throw new Error(
    "Esta prueba enciende el agente: solo corre en el CI (GITHUB_ACTIONS=true) o con VIGIA_PRUEBAS_CON_AGENTE=si.",
  );
}
