/**
 * E2E del DESBORDE de la sección de esperados de /dividendos (INV-SPEC-18 · F4, arreglos de pantalla, fase ROJO). Escribe en la base e2e (prefijo «zz-»); datos inventados.
 *  1) La PÁGINA no gana scroll horizontal (documentElement.scrollWidth − clientWidth === 0) con una fila de dólares sin TRM y la sección abierta, a 280, 320, 375, 480, 481, 520,
 *     600 y 649 px, en claro y en oscuro:
 *       a) con un nemotécnico normal (el de la BVC): hoy falla SOLO a 280 px (td.texto{min-width:250px} no se anula a ≤480: react-review MEDIO-5);
 *       b) con un nemotécnico larguísimo y sin espacios (la condición con la que el react-review reprodujo el ALTO): hoy falla además entre 481 y ~649 px, porque el
 *          <span class="sr"> «en USD, no se convierte» es position:absolute sin ancestro posicionado y su posición estática queda fuera de la ventana.
 *     Lo arregla `.dividendos details > .tabla { position: relative; }` (y, a 280 px, `td.texto{min-width:0}` en el @media ≤480).
 *  2) A 320 px, un valor largo («$ 123.456.789,55») queda en UNA sola línea y dentro de la tarjeta (BAJO-9 del code-review).
 * Las medidas se recogen todas y se afirman al final: el fallo lista cada ancho con lo que midió. Capturas solo con CAPTURAS_ESPERADOS (carpeta absoluta fuera del repo).
 */
import { isAbsolute } from "node:path";
import { expect, type Locator, type Page, type TestInfo } from "@playwright/test";
import { NOTA_USD_SIN_CONVERTIR } from "../../src/datos-oficiales/decretos/moneda";
import { TITULO_SECCION } from "../../src/esperados/textos";
import { sembrarBaseEsperados, sembrarEsperados, type BaseEsperados } from "./apoyo/sembrar-esperados";
import { nemotecnicoLargo, restaurarNemotecnico, sembrarEsperadoLargo } from "./apoyo/sembrar-esperado-largo";
import { cerrarBaseE2E, sufijo } from "./cuentas";
import { iniciarSesion, test } from "./sesion";

const CAPTURAS = process.env.CAPTURAS_ESPERADOS;
const ALTO = 812;
/** Los anchos del encargo: los tres móviles, el borde de la tarjeta (480/481) y la franja donde la página ganaba scroll (hasta 649). */
const ANCHOS = [280, 320, 375, 480, 481, 520, 600, 649] as const;
/** Los anchos donde la tabla es tabla (más de 480 px): ahí cae el <span class="sr"> fuera de la ventana cuando la columna «Especie» es muy ancha. */
const ANCHOS_DE_TABLA = [481, 520, 600, 649] as const;
const COLUMNA_VALOR = "Valor esperado";

test.afterAll(async () => {
  await cerrarBaseE2E();
});

const desborde = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const seccionEsperados = (page: Page) => page.locator("section").filter({ has: page.getByRole("heading", { level: 3, name: TITULO_SECCION, exact: true }) });

async function abrirDetalle(seccion: Locator): Promise<void> {
  const detalle = seccion.locator("details");
  if ((await detalle.getAttribute("open")) === null) await detalle.locator("summary").click();
  await expect(detalle).toHaveAttribute("open", "");
}

async function capturar(page: Page, info: TestInfo, nombre: string): Promise<void> {
  if (!CAPTURAS || !isAbsolute(CAPTURAS)) return;
  await page.screenshot({ path: `${CAPTURAS}/${nombre}-${info.project.name}.png`, fullPage: true });
}

async function sembrarConUsdSinTrm(info: TestInfo): Promise<BaseEsperados> {
  const base = await sembrarBaseEsperados(sufijo(info));
  await sembrarEsperados(base);
  return base;
}

/** Abre la sección en /dividendos con la fila de dólares sin TRM de la especie y comprueba que el escenario es el que se dice (la nota para el lector está en la celda de valor). */
async function prepararPagina(page: Page, nemo: string): Promise<Locator> {
  await page.setViewportSize({ width: ANCHOS[0], height: ALTO });
  await page.goto("/dividendos?h=1a");
  const seccion = seccionEsperados(page);
  await expect(seccion).toHaveCount(1);
  await abrirDetalle(seccion);
  const usd = seccion.locator("tbody tr").filter({ hasText: nemo }).filter({ hasText: NOTA_USD_SIN_CONVERTIR });
  await expect(usd, "debía haber una fila de dólares sin TRM").toHaveCount(1);
  await expect(usd.locator("td .sr", { hasText: NOTA_USD_SIN_CONVERTIR }), "la nota para el lector (span .sr) debe estar en la celda de valor").toHaveCount(1);
  return usd;
}

/** El desborde de la PÁGINA a cada ancho; devuelve una línea por cada ancho que desborda (vacío = ninguno), con dónde cae el span .sr. */
async function desbordes(page: Page, usd: Locator, info: TestInfo, etiqueta: string, anchos: readonly number[] = ANCHOS): Promise<string[]> {
  const fallos: string[] = [];
  for (const ancho of anchos) {
    await page.setViewportSize({ width: ancho, height: ALTO });
    const d = await desborde(page);
    if (d !== 0) {
      const m = await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, clientWidth: document.documentElement.clientWidth }));
      const x = await usd.locator("td .sr").first().evaluate((e) => Math.round(e.getBoundingClientRect().left));
      fallos.push(`${ancho} px: scrollWidth ${m.scrollWidth} > clientWidth ${m.clientWidth} (desborde ${d} px; el span .sr está en x=${x})`);
    }
    if (ancho === 600) await capturar(page, info, `${etiqueta}-600`);
  }
  return fallos;
}

for (const esquema of ["light", "dark"] as const) {
  test.describe(`desborde de /dividendos · ${esquema === "light" ? "claro" : "oscuro"}`, () => {
    test.use({ colorScheme: esquema });

    test("nemotécnico normal: la PÁGINA no tiene scroll horizontal con una fila de dólares sin TRM y la sección abierta, de 280 a 649 px", async ({ page }, info) => {
      await iniciarSesion(page, info, `dueno-desborde-${esquema}`);
      const base = await sembrarConUsdSinTrm(info);
      const usd = await prepararPagina(page, base.nemo);
      const fallos = await desbordes(page, usd, info, `esperados-desborde-normal-${esquema}`);
      expect(fallos, `la página no debe ganar scroll horizontal; midió:\n${fallos.join("\n")}`).toEqual([]);
    });

    test("nemotécnico larguísimo y sin espacios (la condición del ALTO del react-review): la PÁGINA no tiene scroll horizontal de 481 a 649 px", async ({ page }, info) => {
      await iniciarSesion(page, info, `dueno-desborde-largo-${esquema}`);
      const base = await sembrarConUsdSinTrm(info);
      const largo = await nemotecnicoLargo(base);
      try {
        const usd = await prepararPagina(page, largo);
        const fallos = await desbordes(page, usd, info, `esperados-desborde-nombre-largo-${esquema}`, ANCHOS_DE_TABLA);
        expect(fallos, `la página no debe ganar scroll horizontal; midió:\n${fallos.join("\n")}`).toEqual([]);
      } finally {
        // La pantalla lista los esperados de TODAS las especies de la base: se devuelve el nombre normal para no ensanchar la tabla de las demás pruebas.
        await restaurarNemotecnico(base);
      }
    });

    test("a 320 px un valor largo («$ 123.456.789,55») queda en UNA línea y dentro de la tarjeta, sin desbordar la página", async ({ page }, info) => {
      await iniciarSesion(page, info, `dueno-valor-largo-${esquema}`);
      const base = await sembrarConUsdSinTrm(info);
      const { valorTexto } = await sembrarEsperadoLargo(base);
      await page.setViewportSize({ width: 320, height: ALTO });
      await page.goto("/dividendos?h=1a");
      const seccion = seccionEsperados(page);
      await expect(seccion).toHaveCount(1);
      await abrirDetalle(seccion);

      const fila = seccion.locator("tbody tr").filter({ hasText: base.nemo }).filter({ hasText: valorTexto });
      await expect(fila, `una fila de ${base.nemo} debía mostrar ${valorTexto}`).toHaveCount(1);
      const valor = fila.locator(`td[data-label="${COLUMNA_VALOR}"]`);
      await expect(valor).toBeVisible();
      await expect(valor).toContainText(valorTexto);

      const m = await valor.evaluate((td) => {
        const r = document.createRange();
        r.selectNodeContents(td);
        // Las cajas de línea del texto del valor (el ::before de la etiqueta no es parte del DOM, no entra al rango): una sola línea = un solo `top`.
        const lineas = new Set([...r.getClientRects()].filter((c) => c.width > 0).map((c) => Math.round(c.top)));
        const tr = td.closest("tr")!.getBoundingClientRect();
        const caja = td.getBoundingClientRect();
        return { lineas: lineas.size, derechaTd: caja.right, derechaTarjeta: tr.right, scrollW: td.scrollWidth, clientW: td.clientWidth, ventana: window.innerWidth, fuente: getComputedStyle(td).fontSize };
      });
      expect(m.lineas, `«${valorTexto}» debía ir en una sola línea (fuente ${m.fuente}, celda de ${m.clientW} px); midió ${m.lineas} líneas`).toBe(1);
      expect(m.scrollW, `el valor no debe desbordar su celda (scrollWidth ${m.scrollW} · clientWidth ${m.clientW})`).toBeLessThanOrEqual(m.clientW);
      expect(m.derechaTd, "el valor termina dentro de la tarjeta").toBeLessThanOrEqual(m.derechaTarjeta);
      expect(m.derechaTarjeta, "la tarjeta termina dentro de la ventana").toBeLessThanOrEqual(m.ventana);
      expect(await desborde(page), "sin scroll horizontal de la página").toBe(0);
      await capturar(page, info, `esperados-valor-largo-320-${esquema}`);
    });
  });
}
