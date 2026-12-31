/** Candado de playwright.config.ts (E1-PR0): ancho de celular, carpeta tests/e2e, puerto por VIGIA_PUERTO y servidor propio. */
import { describe, expect, test } from "vitest";
import { PUERTO_OMISION } from "@/config/entorno";
import configuracion, { ALTO_CELULAR, ANCHO_CELULAR, origenDePruebas } from "../../../playwright.config";

describe("playwright.config", () => {
  test("las pruebas viven en tests/e2e y solo cuentan los .spec.ts", () => {
    expect(configuracion.testDir).toMatch(/tests\/e2e$/);
    expect(configuracion.testMatch).toBe("**/*.spec.ts");
  });

  test("el único proyecto mide 375 px de ancho", () => {
    expect(ANCHO_CELULAR).toBe(375);
    expect(configuracion.projects).toHaveLength(1);
    expect(configuracion.projects?.[0]?.use?.viewport).toEqual({ width: ANCHO_CELULAR, height: ALTO_CELULAR });
  });

  // Las llaves de acceso no admiten una IP como dominio (§2.4): el navegador abre `localhost`.
  test("el puerto sale de VIGIA_PUERTO, con el de omisión de la app y en localhost", () => {
    const otroPuerto = PUERTO_OMISION + 1;
    expect(origenDePruebas({})).toBe(`http://localhost:${PUERTO_OMISION}`);
    expect(origenDePruebas({ VIGIA_PUERTO: String(otroPuerto) })).toBe(`http://localhost:${otroPuerto}`);
  });

  test("un VIGIA_PUERTO inválido no se usa: falla nombrando la variable", () => {
    expect(() => origenDePruebas({ VIGIA_PUERTO: "80;rm" })).toThrow(/VIGIA_PUERTO inválido/);
  });

  test("levanta su propio servidor y nunca reutiliza uno ya abierto", () => {
    const servidor = configuracion.webServer;
    expect(Array.isArray(servidor)).toBe(false);
    expect(servidor).toMatchObject({ command: "npm run dev", reuseExistingServer: false });
    expect(configuracion.use?.baseURL).toMatch(/^http:\/\/localhost:\d+$/);
    expect((servidor as { url: string }).url).toBe(`${configuracion.use?.baseURL}/api/salud`);
  });
});
