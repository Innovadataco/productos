/**
 * Humo de la configuración de Playwright (E1-PR0): la pantalla base abre a 375 px, sin desborde horizontal y sin faltas
 * serias de accesibilidad. Las pantallas de verdad traen sus propias pruebas (líneas 2 y 1).
 */
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

test("la pantalla base abre a 375 px sin desborde ni faltas serias de accesibilidad", async ({ page }) => {
  await page.goto("/");
  // Sin cookie: la entrada, sin tocar la base.
  await expect(page.getByRole("heading", { level: 1, name: "Soy Vigía. Cuido lo que dicen de usted." })).toBeVisible();

  const desborde = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(desborde).toBe(0);

  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations.filter((falta) => falta.impact === "serious" || falta.impact === "critical")).toEqual([]);
});
