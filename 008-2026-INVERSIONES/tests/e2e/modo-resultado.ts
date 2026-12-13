// Ayuda de los e2e del simulador de /operar: fija el modo del resultado en el navegador ANTES de cargar la página. Los casos que miran todo el
// resultado piden «portafolio»; el de omisión es «la acción sola». No es una prueba.
import type { Page } from "@playwright/test";
import { CLAVE_MODO } from "../../src/app/operar/modo-resultado";

export async function modoPortafolio(page: Page): Promise<void> {
  // El script corre también en `about:blank` (el alta de un familiar pasa por ahí) y allí `localStorage` niega el acceso: solo se salta ese protocolo; cualquier otro error se propaga.
  await page.addInitScript((clave) => { if (location.protocol === "about:") return; window.localStorage.setItem(clave, "portafolio"); }, CLAVE_MODO);
}
