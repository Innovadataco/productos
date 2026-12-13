/**
 * E2E de /dividendos (frente dividendos-panel), contra la base e2e sembrada (tests/e2e/sembrar.ts y, por prueba, apoyo/sembrar-dividendos.ts):
 *  - sin sesión, /dividendos redirige a /ingresar; un familiar recibe 404 y no ve «Dividendos» en el menú;
 *  - el dueño ve los diales (portafolio y especies) con su texto accesible, las tarjetas de Yahoo con «Fuente no oficial» y «por verificar», el selector
 *    6 meses / 1 año / 2 años (enlaces) que cambia la gráfica de barras, y el detalle plegado por defecto;
 *  - a 375 px, en claro y en oscuro: sin desborde y los textos se leen (AA); el selector y el detalle se manejan con el teclado;
 *  - todos los textos pasan el detector de lenguaje de consejo (prohibidasEn).
 * Este archivo ESCRIBE en la base e2e (una especie con su compra, su dividendo, sus decretos y sus eventos de Yahoo por prueba): el prefijo «zz-» lo
 * hace correr al final. Capturas solo con CAPTURAS_DIVIDENDOS (carpeta absoluta fuera del repo). Datos inventados. No lo corre el tdd-guide: lo corre
 * el e2e-runner con la app levantada.
 */
import { isAbsolute } from "node:path";
import { expect, type Locator, type Page, type TestInfo } from "@playwright/test";
import { emitirAccesoFamiliar } from "../../src/auth/familia";
import { prohibidasEn } from "../unit/operar/informe/lenguaje";
import { sembrarDividendos } from "./apoyo/sembrar-dividendos";
import { baseE2E, cerrarBaseE2E, sufijo } from "./cuentas";
import { enrolarEnPagina, iniciarSesion, pasarClave, test } from "./sesion";

const MOVIL = { width: 375, height: 812 };
const CAPTURAS = process.env.CAPTURAS_DIVIDENDOS;
const desborde = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const enlaceMenu = (page: Page) => page.locator('header nav[aria-label="Secciones"]').getByRole("link", { name: "Dividendos", exact: true });

test.afterAll(async () => {
  await cerrarBaseE2E();
});

/** Contraste WCAG entre el texto de un elemento y el primer fondo opaco de él o de sus ancestros. */
const contraste = (el: Locator) =>
  el.first().evaluate((nodo) => {
    const rgba = (c: string) => (c.match(/[\d.]+/g) ?? []).map(Number);
    const lum = ([r, g, b]: number[]) => {
      const f = (v: number) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
      return 0.2126 * f(r!) + 0.7152 * f(g!) + 0.0722 * f(b!);
    };
    let fondo: Element | null = nodo;
    while (fondo && (rgba(getComputedStyle(fondo).backgroundColor)[3] ?? 1) === 0) fondo = fondo.parentElement;
    const bg = fondo ? getComputedStyle(fondo).backgroundColor : getComputedStyle(document.body).backgroundColor;
    const [l1, l2] = [lum(rgba(getComputedStyle(nodo).color)), lum(rgba(bg))].sort((x, y) => y - x);
    return (l1! + 0.05) / (l2! + 0.05);
  });

async function capturar(page: Page, info: TestInfo, nombre: string): Promise<void> {
  if (!CAPTURAS || !isAbsolute(CAPTURAS)) return;
  await page.screenshot({ path: `${CAPTURAS}/${nombre}-${info.project.name}.png`, fullPage: true });
}

/** El alta por el camino del comando de Jelk (como zz-alertas.spec.ts). */
async function altaDeFamiliar(page: Page, info: TestInfo): Promise<void> {
  const cuenta = { email: `familiar-dividendos-${sufijo(info)}@ejemplo.invalid`, clave: "clave-ficticia-familiar-dividendos-e2e" };
  const { token } = await emitirAccesoFamiliar(baseE2E(), { email: cuenta.email, ahora: new Date() });
  await page.goto("about:blank");
  await page.goto(`/definir-clave#t=${token}&u=${encodeURIComponent(cuenta.email)}`);
  await page.getByLabel("Contraseña nueva").fill(cuenta.clave);
  await page.getByLabel("Repita la contraseña").fill(cuenta.clave);
  await page.getByRole("button", { name: "Definir contraseña" }).click();
  await expect(page.getByRole("main").getByRole("status")).toContainText("Contraseña definida");
  await pasarClave(page, cuenta, "/totp/enrolar");
  await enrolarEnPagina(page, cuenta);
}

test.describe("quién ve /dividendos", () => {
  test("sin sesión, /dividendos lleva a /ingresar", async ({ page }) => {
    await page.goto("/dividendos");
    await expect(page).toHaveURL(/\/ingresar/);
  });

  // El 404 de la familia lo registra el navegador en la consola: es lo que se prueba.
  test.describe("la familia", () => {
    test.use({ erroresEsperados: [/\/dividendos/] });

    test("recibe 404 en /dividendos y no ve «Dividendos» en el menú", async ({ page }, info) => {
      await altaDeFamiliar(page, info);
      await page.goto("/operar");
      await expect(enlaceMenu(page)).toHaveCount(0);
      const r = await page.goto("/dividendos");
      expect(r?.status()).toBe(404);
      await expect(page.getByRole("heading", { level: 1, name: "Panel de dividendos" })).toHaveCount(0);
    });
  });
});

test.describe("el dueño ve el panel", () => {
  test("diales, tarjetas de Yahoo con «Fuente no oficial» y «por verificar», selector de horizonte y detalle plegado", async ({ page }, info) => {
    await iniciarSesion(page, info, "dueno-dividendos");
    const siembra = await sembrarDividendos(sufijo(info));
    await page.goto("/dividendos");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Panel de dividendos");
    await expect(enlaceMenu(page)).toHaveAttribute("aria-current", "page");

    // Los diales: el del portafolio y el de la especie, informativos y con su texto accesible.
    const dialDeLaEspecie = page.getByTestId("dial").filter({ hasText: siembra.nemo });
    await expect(dialDeLaEspecie).toHaveCount(1);
    await expect(dialDeLaEspecie.getByRole("img")).toHaveAccessibleName(new RegExp(`^Rentabilidad por dividendo de ${siembra.nemo}: 0,45 por ciento, escala de 0 a \\d+(,5)? por ciento; informativo, sin umbral$`));
    await expect(page.getByTestId("dial").first().locator("svg line")).toHaveCount(1); // la marca del promedio, solo en el portafolio
    await expect(page.getByTestId("dial").first().getByText("Informativo · sin umbral")).toBeVisible();

    // Yahoo: fuente no oficial, la fecha del evento, lo que cuadra y lo que hay que verificar.
    const tarjetas = page.getByTestId("tarjeta-yahoo").filter({ hasText: siembra.nemo });
    await expect(tarjetas.first()).toContainText("Fuente no oficial");
    const cuadra = tarjetas.filter({ hasText: siembra.fechaEvento });
    await expect(cuadra).toContainText("✓ Cuadra con el decreto");
    await expect(cuadra).toContainText("✓ Cuadra con lo cobrado");
    await expect(tarjetas.filter({ hasText: "Posible duplicado" })).toHaveCount(2);
    await expect(page.getByTestId("historial-yahoo")).toContainText("por verificar");
    await expect(page.getByText("Yahoo no es fuente oficial; los controles no descartan nada solos: marcan para revisar.")).toBeVisible();

    // El detalle nace plegado y se abre.
    const detalles = page.getByRole("group").filter({ has: page.locator("summary") });
    expect(await detalles.count()).toBeGreaterThanOrEqual(3);
    for (let i = 0; i < (await detalles.count()); i += 1) await expect(detalles.nth(i)).not.toHaveAttribute("open", /.*/);
    await detalles.first().getByText(/^Ver el detalle/).click();
    await expect(detalles.first().getByRole("table")).toBeVisible();

    // El selector son enlaces: cada horizonte cambia la gráfica y marca el actual.
    const selector = page.getByRole("navigation", { name: "Periodo de la proyección" });
    await expect(selector.getByRole("link", { name: "1 año" })).toHaveAttribute("aria-current", "true");
    await selector.getByRole("link", { name: "2 años" }).click();
    await expect(page).toHaveURL(/[?&]h=2a/);
    await expect(selector.getByRole("link", { name: "2 años" })).toHaveAttribute("aria-current", "true");
    await expect(page.getByRole("img", { name: /^Proyección a 2 años, total \$ [\d.]+: decretado/ })).toBeVisible();
    await expect(page.getByTestId("leyenda")).toContainText("Decretado (lleno)");
    await expect(page.getByTestId("leyenda")).toContainText("Supuesto (rayado)");
    await expect(page.getByTestId("rayas")).toHaveCount(1);
    await selector.getByRole("link", { name: "6 meses" }).click();
    await expect(page).toHaveURL(/[?&]h=6m/);
    await expect(page.getByRole("img", { name: /^Proyección a 6 meses/ })).toBeVisible();
    await expect(page.locator("main")).toContainText(siembra.mesDecretado);

    expect(prohibidasEn(await page.locator("main").innerText())).toEqual([]);
    await capturar(page, info, "dividendos-escritorio");
  });

  test("a 375 px, en claro y en oscuro: sin desborde y se lee (AA)", async ({ page }, info) => {
    await iniciarSesion(page, info, "dueno-dividendos-movil");
    const siembra = await sembrarDividendos(sufijo(info));
    await page.setViewportSize(MOVIL);
    for (const esquema of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme: esquema });
      await page.goto("/dividendos?h=2a");
      await expect(page.getByRole("heading", { level: 1 })).toHaveText("Panel de dividendos");
      expect(await desborde(page), `/dividendos ${esquema}`).toBe(0);
      const tarjeta = page.getByTestId("tarjeta-yahoo").filter({ hasText: siembra.nemo }).filter({ hasText: siembra.fechaEvento });
      expect(await contraste(tarjeta.getByTestId("chip-ok").first()), `chip ok ${esquema}`).toBeGreaterThanOrEqual(4.5);
      expect(await contraste(page.getByTestId("chip-verificar").first()), `chip por verificar ${esquema}`).toBeGreaterThanOrEqual(4.5);
      expect(await contraste(page.getByTestId("dial").first().getByText("Portafolio", { exact: true })), `dial ${esquema}`).toBeGreaterThanOrEqual(4.5);
      expect(await contraste(page.getByTestId("leyenda")), `leyenda ${esquema}`).toBeGreaterThanOrEqual(4.5);
      await capturar(page, info, `dividendos-375-${esquema}`);
    }
  });

  test("con el teclado: el selector y el detalle se alcanzan y se activan", async ({ page }, info) => {
    await iniciarSesion(page, info, "dueno-dividendos-teclado");
    await sembrarDividendos(sufijo(info));
    await page.goto("/dividendos");
    const enlace = page.getByRole("navigation", { name: "Periodo de la proyección" }).getByRole("link", { name: "6 meses" });
    await enlace.focus();
    await expect(enlace).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/[?&]h=6m/);
    const resumen = page.locator("summary").first();
    await resumen.focus();
    await expect(resumen).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.locator("details").first()).toHaveAttribute("open", "");
    await page.keyboard.press("Enter");
    await expect(page.locator("details").first()).not.toHaveAttribute("open", /.*/);
  });
});
