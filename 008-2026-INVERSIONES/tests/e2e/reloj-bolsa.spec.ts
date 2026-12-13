/**
 * E2E del reloj de la bolsa (barra en el layout raíz). Se corre con la app levantada (`npm run test:e2e`) contra la base e2e
 * sembrada por tests/e2e/sembrar.ts. No dice nada del estado exacto de la bolsa (depende de la hora en que corra la
 * prueba): comprueba la forma del texto, que esté en todas las páginas, que no tape el encabezado, que coincida con la hora
 * del servidor y que no cambie si el reloj del navegador se corre. Solo datos inventados.
 */
import { expect, type Page } from "@playwright/test";
import { iniciarSesion, test } from "./sesion";

const MOVIL = { width: 375, height: 800 };
const MIN = 60_000;
const NOMBRE = "Hora de Colombia y estado de la bolsa";
const FORMA_FECHA = /^(Lunes|Martes|Miércoles|Jueves|Viernes|Sábado|Domingo) \d{1,2} de [a-zé]+ de \d{4} · \d{1,2}:\d{2} COT$/;
const FORMA_ESTADO = /^(Cierre de la bolsa en .+|Subasta de cierre · termina hacia las \d{1,2}:\d{2}|Preparación de apertura · abre a las \d{1,2}:\d{2}|Bolsa cerrada( \(festivo\))?( · abre .+)?)/;
const PAGINAS = ["/", "/plan", "/operar", "/proyecciones", "/datos-oficiales", "/decisiones"];

const barra = (page: Page) => page.getByRole("region", { name: NOMBRE });
const desborde = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
/** «15:42» de «… · 15:42 COT» en minutos desde la medianoche. */
const minutosDelTexto = (texto: string): number => {
  const [h, m] = /(\d{1,2}):(\d{2}) COT$/.exec(texto)!.slice(1).map(Number);
  return h! * 60 + m!;
};

test.describe("reloj de la bolsa", () => {
  test("está en /ingresar, antes de entrar, con la hora y el estado", async ({ page }) => {
    await page.goto("/ingresar");
    await expect(barra(page)).toBeVisible();
    await expect(barra(page).locator("time")).toHaveText(FORMA_FECHA);
    await expect(barra(page).locator(".reloj-estado")).toHaveText(FORMA_ESTADO);
    await expect(page.getByRole("status").filter({ hasText: "COT" })).toHaveCount(1);
  });

  test("está en todas las páginas con sesión, arriba de la página y sin tapar el encabezado fijo", async ({ page }, info) => {
    await iniciarSesion(page, info, "reloj");
    for (const ruta of PAGINAS) {
      await page.goto(ruta);
      await expect(barra(page), ruta).toBeVisible();
      await expect(barra(page).locator("time"), ruta).toHaveText(FORMA_FECHA);
      const cajaBarra = (await barra(page).boundingBox())!;
      expect(cajaBarra.y, ruta).toBe(0);
      const encabezado = page.locator("header.top");
      if ((await encabezado.count()) > 0) {
        // Escritorio: ancho >= 768 y alto > 480 (tablero.css despega el encabezado por debajo de esos límites).
        const ventana = await page.evaluate(() => ({ ancho: window.innerWidth, alto: window.innerHeight }));
        expect(ventana.ancho, `${ruta}: ventana de escritorio`).toBeGreaterThanOrEqual(768);
        expect(ventana.alto, `${ruta}: ventana de escritorio`).toBeGreaterThan(480);
        expect(await encabezado.first().evaluate((e) => getComputedStyle(e).position), `${ruta}: el encabezado va pegado`).toBe("sticky");
        await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
        const cajaEncabezado = (await encabezado.first().boundingBox())!;
        expect(cajaEncabezado.y, `${ruta}: el encabezado fijo queda debajo de la barra`).toBeGreaterThanOrEqual(cajaBarra.height - 1);
      }
    }
  });

  test("a 375 px no desborda y no tapa el encabezado en el tablero ni en /ingresar", async ({ page }, info) => {
    await page.setViewportSize(MOVIL);
    await page.goto("/ingresar");
    expect(await desborde(page)).toBeLessThanOrEqual(0);
    const alturaIngreso = (await barra(page).boundingBox())!.height;
    await iniciarSesion(page, info, "relojm");
    await page.goto("/");
    expect(await desborde(page)).toBeLessThanOrEqual(0);
    const caja = (await barra(page).boundingBox())!;
    expect(caja.height).toBe(alturaIngreso);
    const alturaPublicada = await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--alto-reloj")));
    expect(caja.height).toBe(alturaPublicada);
    // K (tablero.css): por debajo de 768 px solo queda pegado el reloj; el encabezado va estático y sube con la página.
    const encabezado = page.locator("header.top").first();
    expect((await encabezado.boundingBox())!.y, "antes de desplazar, el encabezado no queda tapado por el reloj").toBeGreaterThanOrEqual(caja.height - 1);
    expect(await encabezado.evaluate((e) => getComputedStyle(e).position), "a 375 px el encabezado no va pegado").toBe("static");
    await page.evaluate(() => window.scrollTo(0, 600));
    expect((await barra(page).boundingBox())!.y, "después de desplazar, el reloj sigue pegado arriba").toBe(0);
  });

  test("coincide con la hora del servidor con un minuto de margen", async ({ page, request }) => {
    await page.goto("/ingresar");
    const { ahoraMs } = (await (await request.get("/api/bolsa/ahora")).json()) as { ahoraMs: number };
    const enTexto = minutosDelTexto((await barra(page).locator("time").textContent())!);
    const servidor = new Date(ahoraMs - 5 * 60 * MIN);
    const enServidor = servidor.getUTCHours() * 60 + servidor.getUTCMinutes();
    const dif = Math.abs(enTexto - enServidor);
    expect(Math.min(dif, 1440 - dif)).toBeLessThanOrEqual(1);
  });

  test("/api/bolsa/ahora responde sin sesión, sin caché y solo con la hora", async ({ request }) => {
    const r = await request.get("/api/bolsa/ahora");
    expect(r.status()).toBe(200);
    expect(r.headers()["cache-control"]).toBe("no-store");
    expect(Object.keys(await r.json())).toEqual(["ahoraMs"]);
    expect((await request.post("/api/bolsa/ahora")).status()).not.toBe(200);
  });

  test("con el reloj del navegador corrido tres horas, lo mostrado no cambia", async ({ page }) => {
    await page.clock.install({ time: new Date(Date.now() + 3 * 60 * MIN) });
    await page.goto("/ingresar");
    const t = barra(page).locator("time");
    await expect(t).toHaveText(FORMA_FECHA);
    const antes = minutosDelTexto((await t.textContent())!);
    const { ahoraMs } = (await (await page.request.get("/api/bolsa/ahora")).json()) as { ahoraMs: number };
    const servidor = new Date(ahoraMs - 5 * 60 * MIN);
    const dif = Math.abs(antes - (servidor.getUTCHours() * 60 + servidor.getUTCMinutes()));
    expect(Math.min(dif, 1440 - dif)).toBeLessThanOrEqual(1);
    await page.clock.fastForward(5 * MIN);
    await expect(t).toHaveText(FORMA_FECHA);
  });

  test("la región de estado es una sola, cortés y oculta a la vista", async ({ page }) => {
    await page.goto("/ingresar");
    const region = barra(page).getByRole("status");
    await expect(region).toHaveAttribute("aria-live", "polite");
    const caja = (await region.boundingBox())!;
    expect(caja.width).toBeLessThanOrEqual(1);
    expect(caja.height).toBeLessThanOrEqual(1);
  });
});
