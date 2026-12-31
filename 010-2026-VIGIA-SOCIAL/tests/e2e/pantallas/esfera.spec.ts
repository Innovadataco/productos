/**
 * La esfera en un navegador real, sobre la vitrina (E1-PR7a). Se corre en local:
 *   VIGIA_VITRINA=1 VIGIA_PUERTO=5012 npx playwright test tests/e2e/pantallas/esfera.spec.ts
 * El código no trae ganchos de prueba: un `addInitScript` cuenta `fillRect` y fija la hora de cada cuadro.
 */
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";

const RUTA = "/vitrina/esfera";
const ESTADOS = [
  ["calma", "En calma"],
  ["alerta", "En alerta"],
  ["pensando", "Pensando"],
] as const;
const ANCHOS = [
  [375, 812],
  [1280, 800],
] as const;
/** Fondo y halo: los dos `fillRect` de cada cuadro que no son partículas. */
const RECTANGULOS_DE_FONDO = 2;
/** Dos tandas lentas de 30 cuadros, y margen. */
const CUADROS_PARA_DECIDIR = 75;
const LADO_MINIMO = 44;

interface Medida {
  cuadros: number;
  ultimo: number;
  total: number;
  visibilidad: string;
}

/** Cuenta los `fillRect` y entrega a cada cuadro una hora separada `pasoMs` de la anterior. */
async function instrumentar(page: Page, pasoMs: number): Promise<void> {
  await page.addInitScript((paso) => {
    const medida = { cuadros: 0, ultimo: 0, total: 0, visibilidad: "visible" };
    Object.assign(window, { medida });
    const rellenar = CanvasRenderingContext2D.prototype.fillRect;
    CanvasRenderingContext2D.prototype.fillRect = function (...args) {
      medida.total += 1;
      rellenar.apply(this, args);
    };
    const pedir = window.requestAnimationFrame.bind(window);
    let real = -1;
    let fingida = 0;
    window.requestAnimationFrame = (fn) =>
      pedir((ms) => {
        if (ms !== real) fingida += paso;
        real = ms;
        const antes = medida.total;
        fn(fingida);
        if (medida.total === antes) return;
        medida.ultimo = medida.total - antes;
        medida.cuadros += 1;
      });
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => medida.visibilidad });
  }, pasoMs);
}

const leer = (page: Page) => page.evaluate(() => ({ ...(window as unknown as { medida: Medida }).medida }));

async function abrir(page: Page, estado: string, pasoMs = 16): Promise<void> {
  await instrumentar(page, pasoMs);
  await page.goto(`${RUTA}?estado=${estado}`);
  await expect.poll(async () => (await leer(page)).total).toBeGreaterThan(0);
}

async function puntosTrasDecidir(page: Page): Promise<number> {
  await expect.poll(async () => (await leer(page)).cuadros).toBeGreaterThan(CUADROS_PARA_DECIDIR);
  return (await leer(page)).ultimo - RECTANGULOS_DE_FONDO;
}

async function cambiarVisibilidad(page: Page, visibilidad: string): Promise<void> {
  await page.evaluate((valor) => {
    (window as unknown as { medida: Medida }).medida.visibilidad = valor;
    document.dispatchEvent(new Event("visibilitychange"));
  }, visibilidad);
}

test.describe("fluidez", () => {
  test("con cuadros de 16 ms se quedan los 3.000 puntos", async ({ page }) => {
    await abrir(page, "calma", 16);
    expect(await puntosTrasDecidir(page)).toBe(3000);
  });

  test("con cuadros de 25 ms baja a 1.200", async ({ page }) => {
    await abrir(page, "calma", 25);
    expect(await puntosTrasDecidir(page)).toBe(1200);
  });
});

test("con la página oculta deja de dibujar y al volver sigue", async ({ page }) => {
  await abrir(page, "calma");
  await expect.poll(async () => (await leer(page)).cuadros).toBeGreaterThan(5);

  await cambiarVisibilidad(page, "hidden");
  const alOcultar = (await leer(page)).total;
  await page.waitForTimeout(600);
  expect((await leer(page)).total).toBe(alOcultar);

  await cambiarVisibilidad(page, "visible");
  await expect.poll(async () => (await leer(page)).total).toBeGreaterThan(alOcultar);
});

test("con «reducir movimiento» el dibujo no crece, y cambiar de estado dibuja un solo cuadro", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await abrir(page, "calma");
  await page.waitForTimeout(800);
  const quieto = (await leer(page)).total;
  await page.waitForTimeout(800);
  expect((await leer(page)).total).toBe(quieto);

  await page.getByRole("link", { name: "Alerta" }).click();
  await expect(page.getByRole("status")).toHaveText("En alerta");
  await expect.poll(async () => (await leer(page)).total).toBeGreaterThan(quieto);
  await page.waitForTimeout(800);
  const enAlerta = await leer(page);
  expect(enAlerta.total - quieto).toBe(3000 + RECTANGULOS_DE_FONDO);
  expect(enAlerta.cuadros).toBe(0);
});

test("cambia de estado sin recargar ni volver a crear el lienzo, con la letra Geist", async ({ page }) => {
  await abrir(page, "calma");
  await page.locator("canvas").evaluate((lienzo) => lienzo.setAttribute("data-marca", "mismo"));
  await page.getByRole("status").evaluate((nodo) => nodo.setAttribute("data-marca", "mismo"));
  await page.evaluate(() => Object.assign(window, { sinRecargar: true }));

  for (const [nombre, texto] of [["Alerta", "En alerta"], ["Pensar", "Pensando"], ["Calma", "En calma"]] as const) {
    await page.getByRole("link", { name: nombre }).click();
    await expect(page.getByRole("status")).toHaveText(texto);
    await expect(page.getByRole("link", { name: nombre })).toHaveAttribute("aria-current", "true");
  }

  await expect(page.locator("canvas")).toHaveAttribute("data-marca", "mismo");
  // La región viva tiene que ser el mismo nodo, o el lector de pantalla no anuncia el cambio.
  await expect(page.getByRole("status")).toHaveAttribute("data-marca", "mismo");
  expect(await page.evaluate(() => (window as unknown as { sinRecargar?: boolean }).sinRecargar)).toBe(true);
  const letra = await page.getByRole("heading", { level: 1 }).evaluate((titulo) => getComputedStyle(titulo).fontFamily);
  expect(letra).toContain("GeistSans");
});

/** Suma del rojo y del azul de lo que hay pintado: en calma manda el azul y en alerta el rojo. */
const rojoYAzul = (page: Page) =>
  page.locator("canvas").evaluate((lienzo: HTMLCanvasElement) => {
    const { data } = lienzo.getContext("2d")!.getImageData(0, 0, lienzo.width, lienzo.height);
    let rojo = 0;
    let azul = 0;
    for (let i = 0; i < data.length; i += 4) {
      rojo += data[i];
      azul += data[i + 2];
    }
    return { rojo, azul };
  });

test("con el teclado: Tab, Enter y foco visible", async ({ page }) => {
  await abrir(page, "calma");
  const enfocado = page.locator(":focus");

  await page.keyboard.press("Tab");
  await expect(enfocado).toHaveText("Calma");
  await page.keyboard.press("Tab");
  await expect(enfocado).toHaveText("Alerta");
  await expect(enfocado).toHaveCSS("outline-style", "solid");
  await expect(enfocado).toHaveCSS("outline-width", "3px");
  await expect(enfocado).toHaveCSS("outline-offset", "3px");
  await expect(enfocado).toHaveCSS("outline-color", "rgb(255, 255, 255)");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("status")).toHaveText("En alerta");

  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await expect(enfocado).toHaveText("Pausar animación");
  await expect(enfocado).toHaveCSS("outline-width", "3px");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("link", { name: "Seguir animación" })).toBeVisible();
});

test("pausar detiene el dibujo y seguir lo reanuda, sin crear otro lienzo", async ({ page }) => {
  await abrir(page, "calma");
  await page.locator("canvas").evaluate((lienzo) => lienzo.setAttribute("data-marca", "mismo"));
  await page.getByRole("link", { name: "Pausar animación" }).click();
  await expect(page.getByRole("link", { name: "Seguir animación" })).toBeVisible();
  await expect(page.getByRole("status")).toHaveText("En calma");
  await page.waitForTimeout(300);
  const pausada = await leer(page);
  await page.waitForTimeout(600);
  expect((await leer(page)).total).toBe(pausada.total);

  await page.getByRole("link", { name: "Seguir animación" }).click();
  await expect.poll(async () => (await leer(page)).cuadros).toBeGreaterThan(pausada.cuadros + 5);
  await expect(page.locator("canvas")).toHaveAttribute("data-marca", "mismo");
});

test("pausada no es apagada: al llegar alerta dibuja un cuadro fijo con sus colores", async ({ page }) => {
  await instrumentar(page, 16);
  await page.goto(`${RUTA}?estado=calma&quieta=1`);
  await expect.poll(async () => (await leer(page)).total).toBeGreaterThan(0);
  await page.waitForTimeout(600);
  const antes = await leer(page);
  const calma = await rojoYAzul(page);
  expect(antes.cuadros).toBe(0);
  expect(calma.azul).toBeGreaterThan(calma.rojo);

  await page.getByRole("link", { name: "Alerta" }).click();
  await expect(page.getByRole("status")).toHaveText("En alerta");
  await expect.poll(async () => (await rojoYAzul(page)).rojo - (await rojoYAzul(page)).azul).toBeGreaterThan(0);
  await page.waitForTimeout(600);
  const despues = await leer(page);
  expect(despues.total - antes.total).toBe(3000 + RECTANGULOS_DE_FONDO);
  expect(despues.cuadros).toBe(0);
  await expect(page.getByRole("link", { name: "Seguir animación" })).toBeVisible();
});

test("a 320 px los enlaces se parten sin desborde y todos miden 44 px", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await abrir(page, "calma");

  const desborde = await page.evaluate(() =>
    [document.documentElement, document.querySelector("main")!.parentElement!].map((e) => e.scrollWidth - e.clientWidth),
  );
  expect(desborde).toEqual([0, 0]);
  const controles = await page.getByRole("link").all();
  expect(controles).toHaveLength(4);
  // Los tres estados no caben en una fila: se parten en dos en lugar de salirse de su sitio.
  const estados = await page.getByRole("navigation").getByRole("link").all();
  const filas = await Promise.all(estados.map(async (enlace) => (await enlace.boundingBox())!.y));
  expect(new Set(filas).size).toBe(2);
  for (const control of controles) {
    const caja = (await control.boundingBox())!;
    expect(caja.width).toBeGreaterThanOrEqual(LADO_MINIMO);
    expect(caja.height).toBeGreaterThanOrEqual(LADO_MINIMO);
    expect(caja.x).toBeGreaterThanOrEqual(0);
    expect(caja.x + caja.width).toBeLessThanOrEqual(320);
  }
});

test("con colores forzados el estado elegido conserva una marca propia", async ({ page }) => {
  await page.emulateMedia({ forcedColors: "active" });
  await abrir(page, "alerta");
  const elegido = page.getByRole("link", { name: "Alerta" });
  const otro = page.getByRole("link", { name: "Calma" });

  await expect(elegido).toHaveCSS("border-top-width", "4px");
  await expect(elegido).toHaveCSS("text-decoration-line", "underline");
  await expect(otro).toHaveCSS("border-top-width", "1px");
  await expect(otro).toHaveCSS("text-decoration-line", "none");
});

test("el HTML del servidor no trae atributos style y el lienzo conserva su lugar", async ({ page, request }) => {
  const html = await (await request.get(`${RUTA}?estado=calma`)).text();
  expect(html).toContain("<canvas");
  expect(html).not.toMatch(/\sstyle=/);

  await page.goto(`${RUTA}?estado=calma`);
  const lienzo = page.locator("canvas");
  await expect(lienzo).toHaveCSS("position", "fixed");
  await expect(lienzo).toHaveCSS("z-index", "-1");
  await expect(lienzo).toHaveCSS("pointer-events", "none");
  expect(await lienzo.boundingBox()).toEqual({ x: 0, y: 0, width: 375, height: 812 });
});

test("un estado desconocido o repetido cae en calma", async ({ page }) => {
  for (const consulta of ["?estado=panico", "?estado=alerta&estado=alerta", ""]) {
    await page.goto(`${RUTA}${consulta}`);
    await expect(page.getByRole("status")).toHaveText("En calma");
  }
});

for (const [estado, texto] of ESTADOS) {
  test(`${estado}: a 375 px no hay desborde y los botones miden 44 px`, async ({ page }) => {
    await abrir(page, estado);
    await expect(page.getByRole("status")).toHaveText(texto);

    const desborde = await page.evaluate(() =>
      [document.documentElement, document.querySelector("main")!.parentElement!].map((e) => e.scrollWidth - e.clientWidth),
    );
    expect(desborde).toEqual([0, 0]);
    const botones = await page.getByRole("navigation").getByRole("link").all();
    expect(botones).toHaveLength(3);
    const filas = await Promise.all(botones.map(async (boton) => (await boton.boundingBox())!.y));
    expect(new Set(filas).size).toBe(1);
    for (const boton of botones) {
      const caja = (await boton.boundingBox())!;
      expect(caja.width).toBeGreaterThanOrEqual(LADO_MINIMO);
      expect(caja.height).toBeGreaterThanOrEqual(LADO_MINIMO);
      expect(caja.x).toBeGreaterThanOrEqual(0);
      expect(caja.x + caja.width).toBeLessThanOrEqual(375);
    }
  });

  for (const [width, height] of ANCHOS) {
    test(`${estado}: axe sin faltas serias ni críticas a ${width} px`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await abrir(page, estado);
      await expect(page.getByRole("status")).toHaveText(texto);

      const { violations } = await new AxeBuilder({ page }).analyze();

      expect(violations.filter((f) => f.impact === "serious" || f.impact === "critical")).toEqual([]);
    });
  }
}
