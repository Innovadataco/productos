/** Las páginas de error en la versión compilada, con la política de contenido puesta: se ven, y el botón funciona. */
import { expect, type Page } from "@playwright/test";
import { test } from "./apoyo/navegador";

// Como en un teléfono: sin la etiqueta de ancho, la página saldría diminuta.
const ANCHO = 375;
test.use({ viewport: { width: ANCHO, height: 667 }, isMobile: true, hasTouch: true });

const TITULO = "Algo falló de mi lado.";
const SECRETO = "detalle-que-no-debe-verse";

/** La primera carga se cae al dibujar la esfera; la siguiente, no. Con `armazon`, también se cae la página de error. */
async function romperUnaVez(page: Page, armazon: boolean): Promise<string[]> {
  const violaciones: string[] = [];
  await page.exposeFunction("__violacion", (v: string) => void violaciones.push(v));
  await page.addInitScript(
    ({ secreto, conArmazon }) => {
      const w = window as unknown as { __violacion(v: string): void };
      document.addEventListener("securitypolicyviolation", (e) => w.__violacion(`${e.effectiveDirective} ${e.blockedURI}`));
      // `window.name` sobrevive a la recarga.
      if (window.name === "ya-fallo") return;
      window.name = "ya-fallo";
      let seCayoLaEsfera = false;
      HTMLCanvasElement.prototype.getContext = () => {
        seCayoLaEsfera = true;
        throw new Error(secreto);
      };
      if (!conArmazon) return;
      // React reintenta la página de error de las pantallas: con cuatro fallas se rinde y sale la del armazón.
      let fallas = 4;
      const crear = document.createElement.bind(document) as (tipo: string, opciones?: ElementCreationOptions) => HTMLElement;
      document.createElement = ((tipo: string, opciones?: ElementCreationOptions) => {
        if (seCayoLaEsfera && tipo === "h1" && fallas > 0) {
          fallas -= 1;
          throw new Error(secreto);
        }
        return crear(tipo, opciones);
      }) as typeof document.createElement;
    },
    { secreto: SECRETO, conArmazon: armazon },
  );
  return violaciones;
}

for (const [nombre, armazon] of [["una pantalla", false], ["el armazón", true]] as const) {
  test(`si se cae ${nombre}, sale la página de error y su botón la recupera`, async ({ page }) => {
    const violaciones = await romperUnaVez(page, armazon);

    await page.goto("/");

    const titulo = page.getByRole("heading", { name: TITULO });
    await expect(titulo).toBeVisible();
    await expect(titulo).toBeFocused();
    // La del armazón reemplaza el documento: no lleva la envoltura de las pantallas.
    await expect(page.locator("body > main")).toHaveCount(armazon ? 1 : 0);
    await expect(page.getByRole("main")).toHaveCSS("background-color", "rgb(9, 9, 13)");
    await expect(page.locator("html")).toHaveAttribute("lang", "es-CO");
    await expect(page.locator('meta[name="viewport"]')).toHaveAttribute("content", /width=device-width/);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(ANCHO);
    expect(await page.content()).not.toContain(SECRETO);

    await page.getByRole("button", { name: "Intentar otra vez" }).click();

    await expect(titulo).toHaveCount(0);
    await expect(page.getByRole("main")).toBeVisible();
    expect(violaciones).toEqual([]);
  });
}
