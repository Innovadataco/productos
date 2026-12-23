/**
 * E2E (INV-SPEC-18 · F4, arreglos de pantalla): /dividendos con TODAS las secciones abiertas (Pagado, Yahoo, Decretos en USD, Proyección y Esperados) no gana scroll
 * horizontal de la PÁGINA (documentElement.scrollWidth − clientWidth === 0) a 320, 375, 480 y 481 px, en claro y en oscuro, con el nemotécnico NORMAL de la siembra.
 * Candado de la fuga de CSS: el @media ≤480 de las tarjetas de esperados (overflow:visible en la caja de la tabla) NO debe aplicarse a las demás tablas de la pantalla,
 * que siguen con su propio scroll horizontal dentro de .tabla. Escribe en la base e2e (prefijo «zz-»); datos inventados.
 */
import { expect, type Page } from "@playwright/test";
import { USD_TITULO } from "../../src/app/dividendos/textos-dividendos";
import { sembrarBaseEsperados, sembrarEsperados } from "./apoyo/sembrar-esperados";
import { cerrarBaseE2E, sufijo } from "./cuentas";
import { iniciarSesion, test } from "./sesion";

const ALTO = 812;
const ANCHOS = [320, 375, 480, 481] as const;
/** Los plegados con tabla de /dividendos: Pagado, Yahoo, Proyección y Esperados (los «Decretos en USD» van a la vista, sin plegar). */
const PLEGADOS_MINIMOS = 4;

test.afterAll(async () => {
  await cerrarBaseE2E();
});

const desborde = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

/** Abre todos los <details> de la pantalla y devuelve cuántos había. */
async function abrirTodos(page: Page): Promise<number> {
  const resumenes = page.locator("main details > summary");
  const n = await resumenes.count();
  for (let i = 0; i < n; i += 1) {
    const detalle = page.locator("main details").nth(i);
    if ((await detalle.getAttribute("open")) === null) await resumenes.nth(i).click();
    await expect(detalle).toHaveAttribute("open", "");
  }
  return n;
}

for (const esquema of ["light", "dark"] as const) {
  test.describe(`/dividendos con todo abierto · ${esquema === "light" ? "claro" : "oscuro"}`, () => {
    test.use({ colorScheme: esquema });

    test("la PÁGINA no tiene scroll horizontal a 320, 375, 480 y 481 px", async ({ page }, info) => {
      await iniciarSesion(page, info, `dueno-todo-abierto-${esquema}`);
      const base = await sembrarBaseEsperados(sufijo(info));
      await sembrarEsperados(base);
      await page.setViewportSize({ width: ANCHOS[0], height: ALTO });
      await page.goto("/dividendos?h=1a");
      await expect(page.getByRole("heading", { level: 3, name: USD_TITULO, exact: true }), "los decretos en USD deben estar a la vista").toBeVisible();
      const abiertos = await abrirTodos(page);
      expect(abiertos, "debían abrirse Pagado, Yahoo, Proyección y Esperados").toBeGreaterThanOrEqual(PLEGADOS_MINIMOS);

      const medidas: string[] = [];
      for (const ancho of ANCHOS) {
        await page.setViewportSize({ width: ancho, height: ALTO });
        const d = await desborde(page);
        if (d !== 0) medidas.push(`${ancho} px: la página desborda ${d} px`);
      }
      expect(medidas, `la página no debe ganar scroll horizontal; midió:\n${medidas.join("\n")}`).toEqual([]);
    });
  });
}
