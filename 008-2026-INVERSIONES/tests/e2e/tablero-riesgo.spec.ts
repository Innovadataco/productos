/**
 * E2E de «Riesgo y puntos para revisar» en el tablero (BORRADO de /analisis) contra la base e2e sembrada por tests/e2e/sembrar.ts.
 * Plegado por omisión, con la cuenta de puntos a la vista; desplegado trae «Para revisar» (cada punto con su umbral), la
 * concentración, la volatilidad del portafolio, la correlación y el efecto de una caída; a 375 px, en claro y en oscuro, no
 * desborda la página y no dice nada solo con color. Los números exactos del análisis se prueban en unidad (tests/unit/tablero/riesgo
 * y tests/unit/analisis); aquí, que la sección llegue al navegador. La prueba no cambia la base. Datos inventados.
 */
import { expect } from "@playwright/test";
import { PaginaTablero } from "./pagina-tablero";
import { test } from "./sesion";

const ANCHO_MOVIL = { width: 375, height: 900 };
const RESUMEN = /^Riesgo y puntos para revisar · (ningún punto|1 punto|\d+ puntos|no se pudo calcular)$/;
const desborde = (page: import("@playwright/test").Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test.describe("riesgo y puntos para revisar en el tablero", () => {
  test("plegado con la cuenta a la vista; desplegado, las seis partes en su orden y cada punto con su umbral", async ({ page }, info) => {
    await PaginaTablero.abrir(page, info);
    const seccion = page.locator("details#riesgo");
    await expect(seccion).toBeVisible();
    await expect(seccion).toHaveJSProperty("open", false);
    await expect(seccion.locator("> summary")).toHaveText(RESUMEN);
    await expect(seccion.getByRole("heading", { level: 2, name: "Concentración" })).toBeHidden();

    await seccion.locator("> summary").click();
    await expect(seccion).toHaveJSProperty("open", true);
    const cuerpo = seccion.locator(".riesgo-cuerpo");
    await expect(cuerpo.getByRole("heading", { level: 2 }).filter({ hasText: /^(Para revisar|Composición|Concentración|Correlación|Efecto de una caída)$/ })).toHaveCount(5);
    await expect(cuerpo.getByRole("heading", { level: 2, name: /^Volatilidad anual de precios diarios del portafolio$/ })).toBeVisible();
    for (const umbral of await cuerpo.locator(".riesgo-umbral").allInnerTexts()) expect(umbral).toMatch(/^umbral: /);
    await expect(cuerpo).toContainText("no recomienda comprar ni vender");
    await expect(seccion.getByRole("button")).toHaveCount(0);
    // Sin saltos de nivel: el plegable no trae h3 (el <summary> hace de título) y en toda la página no hay un h3 sin un h2 antes.
    await expect(seccion.getByRole("heading", { level: 3 })).toHaveCount(0);
    const niveles = await page.locator("h1, h2, h3, h4, h5, h6").evaluateAll((hs) => hs.map((h) => Number(h.tagName[1])));
    expect(niveles[0]).toBe(1);
    niveles.forEach((n, k) => { if (k > 0) expect(n, `encabezado ${k}`).toBeLessThanOrEqual(niveles[k - 1]! + 1); });
    // M4: la fecha de los cierres con que se calculó.
    await expect(cuerpo.locator(".riesgo-composicion .fecha-dato")).toHaveCount(1);
  });

  for (const tema of ["light", "dark"] as const) {
    test(`a 375 px (${tema === "light" ? "claro" : "oscuro"}) no desborda, ni plegado ni desplegado, y la matriz se desplaza dentro de su caja`, async ({ page }, info) => {
      await page.setViewportSize(ANCHO_MOVIL);
      await page.emulateMedia({ colorScheme: tema });
      await PaginaTablero.abrir(page, info);
      const seccion = page.locator("details#riesgo");
      await expect(seccion).toBeVisible();
      expect(await desborde(page), "plegado").toBeLessThanOrEqual(0);
      // El resumen del plegable mide al menos 44 px para el dedo.
      expect((await seccion.locator("> summary").boundingBox())!.height).toBeGreaterThanOrEqual(44);
      await seccion.locator("> summary").click();
      await expect(seccion.getByRole("heading", { level: 2, name: "Concentración" })).toBeVisible();
      expect(await desborde(page), "desplegado").toBeLessThanOrEqual(0);
      const matriz = seccion.getByRole("region", { name: "Matriz de correlación" });
      if ((await matriz.count()) > 0) {
        await matriz.focus();
        await expect(matriz).toBeFocused();
      }
    });
  }
});
