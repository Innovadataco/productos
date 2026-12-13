// E2E de accesibilidad de /operar y la hoja (frente «a11y-operar-hoja», orch-fix-defect), medido en el navegador con datos inventados (.ficticio.):
//  A11Y-1 (1.4.11)  el borde de los campos del simulador y de la hoja contrasta al menos 3 : 1 con su fondo, en claro y en oscuro.
//  A11Y-2 (1.4.10, 2.4.11)  a 320 × 256 px (400 % de zoom sobre 1280 × 1024) las barras pegadas no se comen la pantalla: queda libre al menos la mitad.
//  A11Y-4 (2.4.11)  un enlace de ancla (#simulador) deja el destino justo bajo las barras pegadas, no 240 px más abajo (scroll-margin + scroll-padding sumados).
import { expect, type Page } from "@playwright/test";
import { DUENO_E2E } from "./base";
import { baseE2E, cerrarBaseE2E } from "./cuentas";
import { sembrarHoja } from "./sembrar-hoja";
import { iniciarSesion, test } from "./sesion";

const idDe = async (nemo: string) => (await baseE2E().instrumento.findFirstOrThrow({ where: { nemotecnico: nemo }, select: { id: true } })).id;

test.beforeAll(async () => {
  const dueno = await baseE2E().usuario.findUniqueOrThrow({ where: { email: DUENO_E2E.email }, select: { id: true } });
  await sembrarHoja(baseE2E(), dueno.id);
});
test.afterAll(async () => {
  await cerrarBaseE2E();
});

/** Espera a que el desplazamiento del ancla se asiente (el navegador lo hace después de pintar). */
async function asentado(page: Page): Promise<void> {
  await expect.poll(async () => {
    const antes = await page.evaluate(() => window.scrollY);
    await page.waitForTimeout(250);
    return (await page.evaluate(() => window.scrollY)) === antes;
  }).toBe(true);
}

/** Hasta dónde llegan, desde arriba de la ventana, las barras que quedan pegadas (sticky o fixed) a la vista. */
const alturaDePegadas = (page: Page) =>
  page.evaluate(() => {
    let abajo = 0;
    for (const el of document.querySelectorAll("header.top, .reloj-bolsa")) {
      const p = getComputedStyle(el).position;
      if (p !== "sticky" && p !== "fixed") continue;
      abajo = Math.max(abajo, el.getBoundingClientRect().bottom);
    }
    return abajo;
  });

test.describe("A11Y-2 · a 400 % de zoom las barras no tapan la pantalla", () => {
  test.use({ viewport: { width: 320, height: 256 } });

  test("a 320 × 256, desplazada la página, las barras pegadas ocupan como mucho la mitad del alto", async ({ page }, info) => {
    await iniciarSesion(page, info, "dueno-a11y-zoom");
    await page.goto(`/operar?especie=${await idDe("FICTA")}`);
    await expect(page.locator("[data-hoja]")).toBeVisible();
    await page.evaluate(() => window.scrollTo(0, 900));
    const ocupado = await alturaDePegadas(page);
    const alto = await page.evaluate(() => window.innerHeight);
    expect(alto).toBe(256);
    expect(ocupado, `las barras pegadas llegan a ${ocupado} px de ${alto}`).toBeLessThanOrEqual(alto / 2);
  });
});

test.describe("A11Y-4 · un solo desplazamiento al saltar a un ancla", () => {
  for (const ancho of [375, 320]) {
    test.describe(`a ${ancho} px de ancho`, () => {
      test.use({ viewport: { width: ancho, height: 812 } });

      test("#simulador queda bajo las barras pegadas (nunca tapado) y a no más de 64 px de ellas", async ({ page }, info) => {
        await iniciarSesion(page, info, `dueno-a11y-ancla-${ancho}`);
        await page.goto(`/operar?especie=${await idDe("FICTA")}#simulador`);
        await expect(page.locator("#simulador")).toBeVisible();
        await asentado(page);
        const barras = await alturaDePegadas(page);
        const arriba = await page.locator("#simulador").evaluate((e) => e.getBoundingClientRect().top);
        expect(arriba, `el destino (${arriba}) queda tapado por las barras (${barras})`).toBeGreaterThanOrEqual(barras - 0.5); // medio píxel: el reloj mide 64 y el destino cae en 63,9
        expect(arriba - barras, `el destino queda ${arriba - barras} px más abajo de las barras`).toBeLessThanOrEqual(64);
      });
    });
  }
});

/** El contraste (WCAG) entre el borde de un campo y el fondo que lo rodea, medido en el navegador. */
const contrasteDelBorde = (page: Page, selector: string) =>
  page.locator(selector).evaluate((campo) => {
    const rgb = (c: string) => (c.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number);
    const lum = (c: number[]) => {
      const [r, g, b] = c.map((v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; }) as [number, number, number];
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const e = getComputedStyle(campo);
    const [a, b] = [lum(rgb(e.borderTopColor)), lum(rgb(e.backgroundColor))].sort((x, y) => y - x) as [number, number];
    return { ratio: (a + 0.05) / (b + 0.05), ancho: e.borderTopWidth };
  });

for (const tema of ["light", "dark"] as const) {
  test.describe(`A11Y-1 · el borde de los campos · ${tema === "light" ? "claro" : "oscuro"}`, () => {
    test.use({ viewport: { width: 375, height: 812 }, colorScheme: tema });

    test("el input y el select del simulador y el select de la hoja contrastan al menos 3 : 1 con su fondo", async ({ page }, info) => {
      await iniciarSesion(page, info, `dueno-a11y-borde-${tema}`);
      await page.goto(`/operar?especie=${await idDe("FICTA")}`);
      await expect(page.locator("[data-hoja]")).toBeVisible();
      for (const selector of ["#sim-cantidad", "#sim-especie", "#hoja-especie"]) {
        const { ratio } = await contrasteDelBorde(page, selector);
        expect(ratio, `${selector} · ${tema}: ${ratio.toFixed(2)} : 1`).toBeGreaterThanOrEqual(3);
      }
    });
  });
}
