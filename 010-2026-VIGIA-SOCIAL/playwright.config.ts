/**
 * Pruebas de navegador de 010 (`npm run test:e2e`), configuración mínima (E1-PR0). En el CI las corre vigia-navegador.yml, con la vitrina.
 * Ancho de celular (375 px) por omisión; el puerto sale de VIGIA_PUERTO con la misma validación que la app.
 * Nunca reutiliza un servidor ya levantado: podría ser otro proceso en ese puerto.
 */
import { defineConfig, devices } from "@playwright/test";
import { leerEntorno } from "./src/config/entorno";

const MS_POR_SEGUNDO = 1e3;
/** Ancho y alto del celular de referencia del boceto. */
export const ANCHO_CELULAR = 375;
export const ALTO_CELULAR = 812;
const SEGUNDOS_POR_PRUEBA = 30;
const SEGUNDOS_ARRANQUE_SERVIDOR = 120;

/**
 * Origen local de la web para las pruebas, con el puerto de VIGIA_PUERTO (o el de omisión). Es `localhost` y no
 * `127.0.0.1` porque las llaves de acceso no admiten una IP como dominio. `npm run dev` escucha en `127.0.0.1`: donde
 * `localhost` resuelve primero a `::1`, el cliente pasa a la otra dirección.
 */
export function origenDePruebas(entorno: Readonly<Record<string, string | undefined>>): string {
  return `http://localhost:${leerEntorno(entorno).puerto}`;
}

const ORIGEN = origenDePruebas(process.env);

export default defineConfig({
  testDir: "./tests/e2e",
  testMatch: "**/*.spec.ts",
  outputDir: "node_modules/.cache/playwright/resultados",
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: 0,
  timeout: SEGUNDOS_POR_PRUEBA * MS_POR_SEGUNDO,
  reporter: "list",
  use: {
    baseURL: ORIGEN,
    trace: "retain-on-failure",
  },
  projects: [
    {
      name: "celular",
      use: { ...devices["Desktop Chrome"], viewport: { width: ANCHO_CELULAR, height: ALTO_CELULAR } },
    },
  ],
  webServer: {
    command: "npm run dev",
    url: `${ORIGEN}/api/salud`,
    reuseExistingServer: false,
    timeout: SEGUNDOS_ARRANQUE_SERVIDOR * MS_POR_SEGUNDO,
  },
});
