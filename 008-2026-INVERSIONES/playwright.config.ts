/**
 * E2E de la pantalla (INV-SPEC-15), solo en local por ahora: `npm run test:e2e`.
 * El webServer siembra la base e2e (tests/e2e/sembrar.ts) y después levanta `next dev` en
 * 127.0.0.1:5008 contra esa base. Nunca reutiliza un servidor ya levantado: podría estar
 * conectado a la base real.
 */
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { defineConfig, devices } from "@playwright/test";
import { engancharCandado } from "./scripts/candado/candado.mjs";
import { APP, URL_E2E_POR_DEFECTO, baseDePruebas, hoyEnBogotaIso } from "./tests/e2e/base";

// Compuerta de carga del Mac. Va AQUÍ, al cargar la configuración, y no en `globalSetup`: Playwright levanta el
// webServer (que siembra la base) ANTES de correr el globalSetup, y el tiempo de espera del webServer (120 s)
// mataría una espera de hasta 40 min. Los workers vuelven a cargar este archivo: solo el proceso principal mide.
// Dentro de vitest (pruebas unitarias que importan esta configuración) tampoco se mide: la suite ya la midió en su globalSetup
// y medirla con los workers corriendo daría «CPU libre» ~0 % y una espera de minutos en medio de una prueba.
if (process.env.TEST_WORKER_INDEX === undefined && process.env.VITEST === undefined) {
  const compuerta = spawnSync(process.execPath, ["scripts/compuerta/cli.mjs"], { stdio: "inherit" });
  if (compuerta.status !== 0) process.exit(compuerta.status ?? 1);
  // Candado de e2e: un solo Playwright a la vez en el Mac (dos resembrando la base e2e compartida se la cortan). Va DESPUÉS de la
  // compuerta y ANTES del webServer, y por la misma razón que ella aquí y no en `globalSetup`: la espera puede pasar de los 120 s
  // del webServer. Se suelta al salir este proceso (también si las pruebas fallan) y con SIGINT/SIGTERM. Ruta y protocolo comunes
  // con ~/INV-008-FABRICA/e2e-candado.sh (si ese script lo tiene, INV_E2E_CANDADO_PID lo dice y aquí no se vuelve a tomar).
  engancharCandado();
}

const base = baseDePruebas(process.env.DATABASE_URL_E2E ?? URL_E2E_POR_DEFECTO);
// El secreto de la sesión se sortea UNA vez por corrida y viaja por el entorno: los procesos de las pruebas
// (que vuelven a leer este archivo) heredan el mismo y pueden firmar una pre-sesión vencida (totp.spec.ts).
const SECRETO_SESION = (process.env.E2E_AUTH_SECRET ??= randomBytes(32).toString("base64url"));
// El «hoy» de la corrida, una sola vez: lo usan la siembra del plan y sus pruebas (tests/e2e/base.ts, hoyDelE2E).
const HOY_E2E = (process.env.E2E_HOY ??= hoyEnBogotaIso());
// Las claves de cifrado de PRUEBA (frente «cifrado», #995): SIEMPRE una clave aleatoria propia (E2E_CIFRADO_CLAVE_V1, sorteada una vez por corrida y heredada por los
// workers), nunca la que la terminal tenga exportada (podría ser una real). Se asignan SIN `??=` en el entorno de este proceso (los workers y la siembra desde la prueba:
// importarArchivoTrii y los decretos cifran la fila cruda) y al servidor web: lo que cifra uno lo descifra el otro. Versión activa v1 y las demás vacías.
const CLAVE_E2E = (process.env.E2E_CIFRADO_CLAVE_V1 ??= randomBytes(32).toString("base64"));
const CLAVES_DE_CIFRADO_E2E = {
  CIFRADO_CLAVE_ACTIVA: "v1",
  CIFRADO_CLAVE_V1: CLAVE_E2E,
  ...Object.fromEntries([2, 3, 4, 5, 6, 7, 8, 9].map((v) => [`CIFRADO_CLAVE_V${v}`, ""])),
};
Object.assign(process.env, CLAVES_DE_CIFRADO_E2E);
const origen = `http://${APP.host}:${APP.puerto}`;
const SALIDA = "node_modules/.cache/playwright";
const LIMPIAR_CACHE_DEV = `node -e "require('node:fs').rmSync('.next/dev', { recursive: true, force: true })"`;

export default defineConfig({
  testDir: "./tests/e2e",
  testMatch: "**/*.spec.ts",
  outputDir: `${SALIDA}/resultados`,
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: 0,
  timeout: 60_000,
  reporter: "list",
  use: {
    baseURL: origen,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  // El caché local trae Chromium completo; el headless-shell no está instalado.
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"], channel: "chromium" } }],
  webServer: {
    // Antes de `next dev` se borra su caché (.next/dev): una caché escrita con otro grafo de módulos deja
    // a Turbopack en un bucle de recargas («HMR hash mismatch») y la página nunca hidrata.
    command: `${LIMPIAR_CACHE_DEV} && node_modules/.bin/tsx tests/e2e/sembrar.ts && node_modules/.bin/next dev -H ${APP.host} -p ${APP.puerto}`,
    url: `${origen}/api/salud`,
    reuseExistingServer: false,
    timeout: 120_000,
    gracefulShutdown: { signal: "SIGTERM", timeout: 5_000 },
    stdout: "ignore",
    stderr: "pipe",
    // Secretos aleatorios por corrida (nunca reales): la sesión (D-014) y el cifrado (frente «cifrado»).
    env: {
      DATABASE_URL: base.url,
      NEXT_TELEMETRY_DISABLED: "1",
      AUTH_SECRET: SECRETO_SESION,
      E2E_HOY: HOY_E2E,
      ...CLAVES_DE_CIFRADO_E2E,
    },
  },
});
