/**
 * Apoyo de los e2e del simulador de /operar: el aviso del ±20 % (contra el último precio que conoce el sistema) bloquea Simular hasta elegir. Los casos que no
 * tratan del aviso y escriben un precio cualquiera lo eligen con «Seguir así» y siguen. Datos inventados.
 */
import type { Locator } from "@playwright/test";

const ESPERA_AVISO_MS = 1500;

/** Pulsa «Simular» y, si sale el aviso del precio, elige «Seguir así». */
export async function simularSiguiendoElAviso(seccion: Locator): Promise<void> {
  await seccion.getByRole("button", { name: "Simular", exact: true }).click();
  await seccion.getByRole("button", { name: "Seguir así", exact: true }).click({ timeout: ESPERA_AVISO_MS }).catch(() => undefined);
}
