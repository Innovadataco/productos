/**
 * «Ahora» en un equipo lento. Es una simulación: Chromium con el procesador frenado 6 veces. No reemplaza probar en un
 * teléfono sencillo de verdad.
 */
import { expect, type Page, test } from "@playwright/test";

const FRENO = 6;
const PUNTOS_LIGERA = 1200;
const RECTANGULOS_DE_FONDO = 2;
/** Lo que una persona siente como inmediato. */
const RESPUESTA_MAXIMA_MS = 200;

interface Medida {
  readonly dibujados: number;
  readonly peorToque: number;
  readonly toques: number;
}

/** Cuenta lo dibujado en cada cuadro y cuánto tarda cada toque en verse. */
async function instrumentar(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const medida = { dibujados: 0, peorToque: 0, toques: 0 };
    Object.assign(window, { medida });
    let enEsteCuadro = 0;
    const rellenar = CanvasRenderingContext2D.prototype.fillRect;
    CanvasRenderingContext2D.prototype.fillRect = function (...args) {
      enEsteCuadro += 1;
      rellenar.apply(this, args);
    };
    const pedir = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (fn) =>
      pedir((ms) => {
        enEsteCuadro = 0;
        fn(ms);
        if (enEsteCuadro > 0) medida.dibujados = enEsteCuadro;
      });
    new PerformanceObserver((lista) => {
      for (const entrada of lista.getEntries()) {
        if (entrada.name !== "click") continue;
        medida.toques += 1;
        medida.peorToque = Math.max(medida.peorToque, entrada.duration);
      }
    }).observe({ type: "event", durationThreshold: 16, buffered: true } as PerformanceObserverInit);
  });
}

const leer = (page: Page) => page.evaluate(() => ({ ...(window as unknown as { medida: Medida }).medida }));

test("con el procesador frenado 6 veces la esfera se aligera sola y los botones responden", async ({ page }) => {
  await instrumentar(page);
  const cdp = await page.context().newCDPSession(page);
  await page.goto("/vitrina?estado=alerta");
  await expect(page.getByRole("main")).toBeVisible();
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: FRENO });

  await expect.poll(async () => (await leer(page)).dibujados, { timeout: 15_000 }).toBe(PUNTOS_LIGERA + RECTANGULOS_DE_FONDO);

  await page.getByRole("button", { name: "¿A qué hora hablaron más?" }).click();
  await expect(page.locator("[data-respuesta]")).toBeVisible();
  await page.getByRole("button", { name: /Pausar/ }).click();
  await expect.poll(async () => (await leer(page)).toques).toBeGreaterThanOrEqual(1);

  expect((await leer(page)).peorToque).toBeLessThan(RESPUESTA_MAXIMA_MS);
});
