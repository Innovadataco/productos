import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      // Fuera de Next no existe la condición `react-server`: el paquete lanzaría al importarse.
      // Las pruebas corren en Node (lado servidor), así que usan su módulo vacío.
      "server-only": fileURLToPath(new URL("./node_modules/server-only/empty.js", import.meta.url)),
    },
  },
  test: {
    include: ["tests/unit/**/*.test.ts", "tests/unit/**/*.test.tsx"],
    environment: "node",
    coverage: {
      provider: "v8",
      include: ["src/**/*.{ts,tsx}"],
      exclude: [
        // Entrada del proceso: solo cablea `process`; la prueba el proceso real (tests/unit/agente/proceso.test.ts),
        // que corre en otro proceso y v8 no lo mide.
        "src/agente/principal.ts",
        // Entrada de los comandos: la prueba el proceso real (tests/integracion/comandos.test.ts).
        "src/comandos/principal.ts",
        // Marcado estático sin lógica; lo verifica `next build`.
        "src/app/layout.tsx",
        "src/app/page.tsx",
        // Página centinela de la vitrina: solo marcado; la prueba el build (scripts/comprobar-vitrina.mjs).
        "src/**/*.vitrina.tsx",
      ],
      reporter: ["text", "text-summary"],
      reportsDirectory: "node_modules/.cache/cobertura",
      thresholds: { lines: 80, functions: 80, branches: 80, statements: 80 },
    },
  },
});
