/**
 * E2E del precio por acción prellenado en el simulador de /operar, contra la base e2e sembrada (FICTA tiene cierres guardados): el campo trae el último precio conocido
 * (trii escrito, Yahoo del día o último cierre; aquí, el que haya en la base), su única línea de ayuda dice la fuente, lo que el usuario escribe no se pisa y axe da 0.
 * Datos inventados.
 */
import { expect, type Page } from "@playwright/test";
import { describirViolaciones, violacionesAxe } from "./apoyo/axe";
import { PaginaTablero } from "./pagina-tablero";
import { test } from "./sesion";

const seccion = (page: Page) => page.locator("section.op-simulador");
const LINEA = /^Último precio: (Yahoo, \d{2}:\d{2}( \(dato viejo\))?|cierre del \d{1,2}-[a-z]{3}-\d{4}|último cierre)$/;

test.describe("precio por acción prellenado", () => {
  test.use({ viewport: { width: 375, height: 812 } });

  test("FICTA trae su último precio con la línea de la fuente; el de trii escrito lo reemplaza; lo que el usuario escribe no se pisa; axe en 0", async ({ page }, info) => {
    await PaginaTablero.abrir(page, info);
    await page.goto("/operar");
    const s = seccion(page);
    const opcion = await s.getByLabel("Especie", { exact: true }).locator("option").filter({ hasText: /FICTA/ }).first().innerText();
    await s.getByLabel("Especie", { exact: true }).selectOption({ label: opcion });
    const campo = s.getByLabel("Precio por acción ($)", { exact: true });
    await expect(campo).not.toHaveValue("");
    const linea = s.locator("#sim-ayuda-precio");
    await expect(linea).toHaveText(LINEA);
    await expect(campo).toHaveAttribute("aria-describedby", /sim-ayuda-precio/);

    await s.locator("details.op-sim-mas-datos > summary").click();
    const actual = s.getByLabel("Precio actual en trii Pro ($, opcional)", { exact: true });
    const antes = await campo.inputValue();
    await actual.fill("1.777");
    await expect(campo, "mientras se escribe el precio actual, el precio no salta").toHaveValue(antes);
    await actual.blur();
    await expect(campo).toHaveValue("1.777");
    await expect(linea).toHaveText("Último precio: trii Pro");

    await campo.fill("1.800");
    await actual.fill("1.700");
    await expect(campo, "lo escrito por el usuario no se pisa").toHaveValue("1.800");
    await expect(linea).toHaveText("Lo que pide por cada acción, no el total.");
    const axe = await violacionesAxe(page, { region: "section.op-simulador" });
    expect(axe, describirViolaciones(axe)).toEqual([]);
  });
});
