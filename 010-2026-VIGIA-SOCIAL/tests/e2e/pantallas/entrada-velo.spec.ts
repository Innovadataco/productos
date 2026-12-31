/**
 * Detrás del título y del texto no puede haber puntos de la esfera (letra grande, ventana baja u horizontal). Se mide
 * en los píxeles: con la letra transparente, lo que queda detrás debe ser el fondo o, como mucho, el halo tenue.
 */
import { expect, type Page, test } from "@playwright/test";
import { VARIANTES } from "../../../src/app/vitrina/entrada/escenarios.ficticio";

/** Ningún canal pasa de aquí sin un punto encima: el punto más tenue ya supera 45. */
const CANAL_MAXIMO = 42;

const CASOS = [
  { nombre: "320 px con letra al 200 %", width: 320, height: 812, letra: "200%" },
  { nombre: "640x400", width: 640, height: 400, letra: "100%" },
  { nombre: "horizontal 812x375", width: 812, height: 375, letra: "100%" },
] as const;

async function abrir(page: Page, parametros: unknown) {
  await page.goto(`/vitrina/entrada?${new URLSearchParams(parametros as Record<string, string>)}`);
  await expect(page.locator("canvas")).toHaveAttribute("width", /\d+/);
}

/** El canal más alto que se ve detrás de la parte visible del título y del texto. */
async function brilloDetras(page: Page): Promise<number> {
  await page.addStyleTag({ content: "main h1, main p { color: transparent !important } nextjs-portal { display: none }" });
  await page.waitForTimeout(900);
  const zonas = await page.locator("main h1, main p").evaluateAll((els) =>
    els.map((el) => {
      const r = el.getBoundingClientRect();
      const arriba = Math.max(r.top, el.closest("[data-desplazable]")!.getBoundingClientRect().top);
      return { x: r.left, y: arriba, width: r.width, height: Math.min(r.bottom, window.innerHeight) - arriba };
    }),
  );
  let maximo = 0;
  for (const clip of zonas.filter((z) => z.height >= 1)) {
    const png = (await page.screenshot({ clip })).toString("base64");
    const canal = await page.evaluate(async (datos) => {
      const imagen = new Image();
      imagen.src = `data:image/png;base64,${datos}`;
      await imagen.decode();
      const lienzo = new OffscreenCanvas(imagen.width, imagen.height);
      const contexto = lienzo.getContext("2d")!;
      contexto.drawImage(imagen, 0, 0);
      const pixeles = contexto.getImageData(0, 0, imagen.width, imagen.height).data;
      return pixeles.reduce((alto, valor, i) => (i % 4 === 3 ? alto : Math.max(alto, valor)), 0);
    }, png);
    maximo = Math.max(maximo, canal);
  }
  return maximo;
}

for (const { nombre, width, height, letra } of CASOS) {
  test.describe(nombre, () => {
    test.use({ viewport: { width, height } });

    for (const variante of VARIANTES) {
      test(`${variante.nombre}: ningún punto detrás del texto`, async ({ page }) => {
        await abrir(page, variante.parametros);
        await page.evaluate((t) => (document.documentElement.style.fontSize = t), letra);

        expect(await brilloDetras(page)).toBeLessThanOrEqual(CANAL_MAXIMO);
      });
    }
  });
}

test("a 375x812 con letra normal no hay velo en ninguna variante", async ({ page }) => {
  for (const equipo of ["celular", "computador"]) {
    for (const { parametros } of VARIANTES) {
      await abrir(page, { ...parametros, equipo });
      await page.waitForTimeout(100);
      await expect(page.locator("main [data-velo]")).toHaveCount(0);
    }
  }
});
