/**
 * «Ahora» en un equipo lento. Es una simulación: Chromium con el procesador frenado 6 veces. No reemplaza probar en un
 * teléfono sencillo de verdad.
 */
import { expect, type Page, test } from "@playwright/test";

const FRENO = 6;
/** Tanto freno que ni un computador rápido sostiene los 3.000 puntos: así se ve la bajada con cuadros de verdad. */
const FRENO_EXTREMO = 40;
/** El tope de la esfera para seguir con todos los puntos (fluidez.ts). */
const CUADRO_FLUIDO_MS = 20;
const CUADROS_PARA_MEDIR = 120;
const PUNTOS_LIGERA = 1200;
const RECTANGULOS_DE_FONDO = 2;
/** Una pregunta y la pausa. */
const TOQUES = 2;
/** Lo que una persona siente como inmediato. */
const RESPUESTA_MAXIMA_MS = 200;

interface Medida {
  readonly dibujados: number;
  readonly cuadros: number;
  readonly desde: number;
  readonly hasta: number;
  readonly peorToque: number;
  readonly toques: number;
}

/** Cuenta lo dibujado en cada cuadro y cuánto tarda cada toque en verse. */
async function instrumentar(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const medida = { dibujados: 0, cuadros: 0, desde: 0, hasta: 0, peorToque: 0, toques: 0 };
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
        if (enEsteCuadro === 0) return;
        medida.dibujados = enEsteCuadro;
        medida.cuadros += 1;
        if (medida.cuadros === 1) medida.desde = ms;
        medida.hasta = ms;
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

async function frenar(page: Page, veces: number): Promise<void> {
  await instrumentar(page);
  const cdp = await page.context().newCDPSession(page);
  await page.goto("/vitrina?estado=alerta");
  await expect(page.locator("canvas")).toHaveAttribute("width", /\d+/);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: veces });
  // Se cuenta desde que está frenado.
  await page.evaluate(() => Object.assign((window as unknown as { medida: object }).medida, { cuadros: 0 }));
}

test(`frenado ${FRENO} veces, la esfera va fluida o se aligera sola, y los botones responden`, async ({ page }) => {
  await frenar(page, FRENO);
  await expect.poll(async () => (await leer(page)).cuadros, { timeout: 15_000 }).toBeGreaterThan(CUADROS_PARA_MEDIR);

  const { dibujados, cuadros, desde, hasta } = await leer(page);
  const porCuadro = (hasta - desde) / (cuadros - 1);
  if (porCuadro > CUADRO_FLUIDO_MS) expect(dibujados).toBe(PUNTOS_LIGERA + RECTANGULOS_DE_FONDO);

  await page.getByRole("button", { name: "¿A qué hora hablaron más?" }).click();
  await expect(page.locator("[data-respuesta]")).toBeVisible();
  await page.getByRole("button", { name: "Pausar animación" }).click();
  await expect.poll(async () => (await leer(page)).toques).toBeGreaterThanOrEqual(TOQUES);
  const { peorToque } = await leer(page);
  expect(peorToque).toBeLessThan(RESPUESTA_MAXIMA_MS);
});

test("con cuadros lentos de verdad baja a 1.200 puntos", async ({ page }) => {
  await frenar(page, FRENO_EXTREMO);

  await expect.poll(async () => (await leer(page)).dibujados, { timeout: 25_000 }).toBe(PUNTOS_LIGERA + RECTANGULOS_DE_FONDO);
});
