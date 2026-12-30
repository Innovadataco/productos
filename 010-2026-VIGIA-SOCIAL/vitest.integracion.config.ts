import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

/** Integración contra PostgreSQL real. Se corre solo con `npm run test:integracion` (base recreada y roles puestos). */
const MS_POR_SEGUNDO = 1e3;
const SEGUNDOS_POR_PRUEBA = 20;

export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      "server-only": fileURLToPath(new URL("./node_modules/server-only/empty.js", import.meta.url)),
    },
  },
  test: {
    include: ["tests/integracion/**/*.test.ts"],
    environment: "node",
    fileParallelism: false,
    testTimeout: SEGUNDOS_POR_PRUEBA * MS_POR_SEGUNDO,
  },
});
