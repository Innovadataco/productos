/** E10: axe sin faltas serias en todas las variantes y en espera, en celular y en escritorio. */
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { VARIANTES } from "../../../src/app/vitrina/entrada/escenarios.ficticio";

const TAMANOS = [
  { equipo: "celular", width: 375, height: 812 },
  { equipo: "computador", width: 1280, height: 800 },
] as const;

for (const { equipo, width, height } of TAMANOS) {
  test.describe(`axe en ${equipo}`, () => {
    test.use({ viewport: { width, height } });

    for (const { nombre, parametros } of VARIANTES) {
      test(nombre, async ({ page }) => {
        for (const espera of ["0", "1"]) {
          const consulta = new URLSearchParams({ ...(parametros as Record<string, string>), equipo, espera });
          await page.goto(`/vitrina/entrada?${consulta}`);
          await expect(page.locator("canvas")).toHaveAttribute("width", /\d+/);
          // El contraste se mide con la entrada del título ya terminada.
          await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished)));

          const { violations } = await new AxeBuilder({ page }).analyze();

          expect(violations.filter((v) => v.impact === "serious" || v.impact === "critical")).toEqual([]);
        }
      });
    }
  });
}
