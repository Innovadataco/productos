/**
 * La esfera de «Ahora» con lo que de verdad deja libre un iPhone con la barra del navegador. Solo local:
 * VIGIA_VITRINA=1 VIGIA_PUERTO=5012 npx playwright test tests/e2e/pantallas/ahora-esfera.spec.ts
 */
import { expect, type Page, test } from "@playwright/test";

const TAMANOS = [
  { width: 320, height: 454 },
  { width: 390, height: 664 },
  { width: 430, height: 739 },
] as const;
/** Lo que tarda la esfera en tomar su forma, su color y su sitio. */
const ASENTADA_MS = 1800;
/** La vitrina contesta al segundo y medio. */
const RESPUESTA_MS = 5000;

/** Como un iPhone: con menos densidad, los puntos de una esfera pequeña salen apagados. */
test.use({ deviceScaleFactor: 2 });

async function abrir(page: Page, nivel: string, larga: boolean) {
  await page.goto(`/vitrina?estado=${nivel}${larga ? "&larga=1" : ""}`);
  await page.waitForFunction(() => (document.querySelector("main canvas") as HTMLCanvasElement | null)?.width !== 300);
  if (larga) {
    await page.locator("main li button").first().click();
    await expect(page.locator("[data-respuesta]")).toBeVisible({ timeout: RESPUESTA_MS });
  }
  await page.waitForTimeout(ASENTADA_MS);
}

/** Qué parte de los puntos brillantes queda dentro del sitio libre, y cuánto mide la esfera de alto. */
function esfera(page: Page) {
  return page.evaluate(() => {
    const lienzo = document.querySelector("main canvas") as HTMLCanvasElement;
    const hueco = document.querySelector("[data-hueco]")!.getBoundingClientRect();
    const texto = document.querySelector("[data-desplazable]")!.getBoundingClientRect();
    const escala = lienzo.height / lienzo.clientHeight;
    const { data, width } = lienzo.getContext("2d")!.getImageData(0, 0, lienzo.width, lienzo.height);
    const filas: number[] = [];
    for (let i = 0; i < data.length; i += 4) {
      if (Math.max(data[i]!, data[i + 1]!, data[i + 2]!) > 140) filas.push(Math.floor(i / 4 / width) / escala);
    }
    const dentro = filas.filter((y) => y >= hueco.top && y <= hueco.bottom).length / filas.length;
    const alto = filas[Math.floor(filas.length * 0.98)]! - filas[Math.floor(filas.length * 0.02)]!;
    return { dentro, alto, cuantos: filas.length, piso: hueco.bottom, texto: texto.top, fondo: getComputedStyle(document.querySelector("[data-desplazable]")!).backgroundColor };
  });
}

/** El canal más claro de la última franja antes del texto: si la esfera llegara ahí, se vería el corte. */
async function bordeMasClaro(page: Page, y: number) {
  const { width } = page.viewportSize()!;
  const foto = (await page.screenshot({ clip: { x: 0, y: Math.floor(y) - 2, width, height: 2 } })).toString("base64");
  return page.evaluate(async (datos) => {
    const imagen = new Image();
    imagen.src = `data:image/png;base64,${datos}`;
    await imagen.decode();
    const lienzo = new OffscreenCanvas(imagen.width, imagen.height);
    const contexto = lienzo.getContext("2d")!;
    contexto.drawImage(imagen, 0, 0);
    return contexto.getImageData(0, 0, imagen.width, imagen.height).data.reduce((mayor, v, i) => (i % 4 === 3 ? mayor : Math.max(mayor, v)), 0);
  }, foto);
}

/** La esfera se ve, cabe en su sitio, y el texto empieza donde ese sitio termina. */
async function esperarEsferaEntera(page: Page) {
  const vista = await esfera(page);
  expect(vista.cuantos).toBeGreaterThan(200);
  expect(vista.dentro).toBeGreaterThan(0.9);
  expect(vista.alto).toBeGreaterThan(40);
  expect(vista.texto).toBeGreaterThanOrEqual(vista.piso - 0.5);
  expect(vista.fondo).toBe("rgb(9, 9, 13)");
  expect(await bordeMasClaro(page, vista.piso)).toBeLessThan(40);
}

for (const tamano of TAMANOS) {
  for (const nivel of ["calma", "alerta"]) {
    for (const larga of [false, true]) {
      for (const reducido of [false, true]) {
        const caso = `${nivel}, ${larga ? "con cinco párrafos" : "sin respuesta"}${reducido ? ", sin movimiento" : ""}`;
        test(`a ${tamano.width}x${tamano.height}, ${caso}: la esfera se ve entera y nunca bajo el texto`, async ({ page }) => {
          await page.emulateMedia({ reducedMotion: reducido ? "reduce" : "no-preference" });
          await page.setViewportSize(tamano);
          await abrir(page, nivel, larga);

          await esperarEsferaEntera(page);
        });
      }
    }
  }
}

/** Uno de los ejemplos que menos sitio le dejan a la esfera en un celular de este tamaño. */
for (const reducido of [false, true]) {
  test(`a 375x812 con cifras grandes${reducido ? ", sin movimiento" : ""}: la esfera se ve entera y nunca bajo el texto`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: reducido ? "reduce" : "no-preference" });
    await page.setViewportSize({ width: 375, height: 812 });
    await abrir(page, "cifras-grandes", false);

    await esperarEsferaEntera(page);
  });
}

test("a 320x454 en alerta, la primera pregunta se ve entera sin desplazar", async ({ page }) => {
  await page.setViewportSize(TAMANOS[0]);
  await abrir(page, "alerta", false);

  await expect(page.locator("main li button").first()).toBeInViewport({ ratio: 1 });
});

test("con cinco párrafos se llega hasta el final, y la esfera sigue en su sitio", async ({ page }) => {
  await page.setViewportSize(TAMANOS[1]);
  await abrir(page, "alerta", true);
  const antes = await page.locator("[data-hueco]").boundingBox();

  await page.locator("main li button").last().scrollIntoViewIfNeeded();

  await expect(page.locator("main li button").last()).toBeInViewport({ ratio: 1 });
  expect(await page.locator("[data-hueco]").boundingBox()).toEqual(antes);
  expect((await esfera(page)).dentro).toBeGreaterThan(0.9);
});

test("acostado, el texto manda y nada queda sobre los puntos", async ({ page }) => {
  await page.setViewportSize({ width: 664, height: 320 });
  await abrir(page, "alerta", true);

  expect((await page.locator("[data-desplazable]").boundingBox())!.height).toBeGreaterThan(240);
  await page.locator("main li button").last().scrollIntoViewIfNeeded();
  await expect(page.locator("main li button").last()).toBeInViewport({ ratio: 1 });
});
