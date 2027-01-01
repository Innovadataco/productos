/**
 * El recorrido completo de la entrada contra la versión COMPILADA y una base real de pruebas (`npm run test:e2e:conectada`).
 * Necesita VIGIA_URL_RECORRIDO. No compila: antes van `npm run build` y la preparación de `vigia_entrada_test`
 * (ver tests/e2e-conectada/apoyo/entorno.ts). En el CI la corre vigia-navegador.yml.
 * Sin traza, video ni capturas: el enlace de registro lleva un código y no debe quedar en ningún archivo.
 */
import { defineConfig, devices } from "@playwright/test";
import { entornoDelServidor, ORIGEN } from "./tests/e2e-conectada/apoyo/entorno";

const MS_POR_SEGUNDO = 1e3;
const SEGUNDOS_POR_PRUEBA = 30;
const SEGUNDOS_ARRANQUE_SERVIDOR = 120;

// Playwright suma process.env al del servidor: la vitrina no puede heredarse de la terminal.
delete process.env.VIGIA_VITRINA;

export default defineConfig({
  testDir: "./tests/e2e-conectada",
  testMatch: "**/*.spec.ts",
  outputDir: "node_modules/.cache/playwright/conectada",
  preserveOutput: "never",
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: 0,
  timeout: SEGUNDOS_POR_PRUEBA * MS_POR_SEGUNDO,
  reporter: "list",
  use: { ...devices["Desktop Chrome"], baseURL: ORIGEN, trace: "off", video: "off", screenshot: "off" },
  projects: [{ name: "conectada" }],
  webServer: {
    command: "npm run start",
    url: `${ORIGEN}/api/salud`,
    env: entornoDelServidor(),
    reuseExistingServer: false,
    timeout: SEGUNDOS_ARRANQUE_SERVIDOR * MS_POR_SEGUNDO,
  },
});
