/** La política de contenido en la vitrina en desarrollo: ninguna pantalla choca con ella. */
import { expect, type Page, test } from "@playwright/test";
import { NOMBRES_ESCENARIO } from "../../../src/app/vitrina/ejemplos.ficticio";
import { VARIANTES } from "../../../src/app/vitrina/entrada/escenarios.ficticio";

const RUTAS = [
  ...VARIANTES.map((v) => `/vitrina/entrada?${new URLSearchParams(v.parametros as Record<string, string>)}`),
  ...NOMBRES_ESCENARIO.map((nombre) => `/vitrina?estado=${nombre}`),
  "/no-existe",
];

function vigilar(): void {
  const violaciones: string[] = [];
  Object.assign(window, { __violaciones: violaciones });
  document.addEventListener("securitypolicyviolation", (e) => violaciones.push(`${e.effectiveDirective} ${e.blockedURI}`));
}

const violaciones = (page: Page) => page.evaluate(() => (window as unknown as { __violaciones: string[] }).__violaciones);

for (const ruta of RUTAS) {
  test(`sin violaciones en ${ruta}`, async ({ page }) => {
    const errores: string[] = [];
    page.on("console", (m) => {
      // El 404 del propio documento no es una falla de la política.
      if (m.type() === "error" && !m.text().includes("status of 404")) errores.push(m.text());
    });
    page.on("pageerror", (error) => errores.push(error.message));
    await page.addInitScript(vigilar);

    const respuesta = await page.goto(ruta);
    await page.waitForLoadState("networkidle");

    // Sin la vitrina encendida, todas darían la 404 y la prueba pasaría sin mirar nada.
    expect(respuesta!.status()).toBe(ruta === "/no-existe" ? 404 : 200);
    expect(respuesta!.headers()["content-security-policy"]).toContain("default-src 'none'");
    await expect(page.getByRole("main")).toBeVisible();
    expect({ violaciones: await violaciones(page), errores }).toEqual({ violaciones: [], errores: [] });
  });
}
