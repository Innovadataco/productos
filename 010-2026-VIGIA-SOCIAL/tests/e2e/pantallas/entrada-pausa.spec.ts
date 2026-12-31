/** Botón de pausa en un navegador de verdad: tamaño, esquina, que no tape nada y «reducir movimiento». */
import { expect, type Page, test } from "@playwright/test";

const LADO = 44;
const boton = (page: Page) => page.locator("button[data-pausa]");

async function abrir(page: Page, consulta: string) {
  await page.goto(`/vitrina/entrada?${consulta}`);
  await expect(page.locator("canvas")).toHaveAttribute("width", /\d+/);
}

/** Lo visible del contenido que queda debajo del botón: recortado a su área de desplazamiento. Debe salir vacío. */
function tapados(page: Page) {
  return page.evaluate(() => {
    const pausa = document.querySelector("button[data-pausa]")!.getBoundingClientRect();
    return [...document.querySelectorAll("main h1, main p, main button:not([data-pausa])")]
      .filter((el) => {
        const caja = el.getBoundingClientRect();
        const area = el.closest("[data-desplazable]")!.getBoundingClientRect();
        const arriba = Math.max(caja.top, area.top);
        const abajo = Math.min(caja.bottom, area.bottom);
        return arriba < Math.min(abajo, pausa.bottom) && abajo > pausa.top && caja.right > pausa.left && caja.left < pausa.right;
      })
      .map((el) => el.textContent);
  });
}

for (const ancho of [375, 320]) {
  test(`a ${ancho} px: 44 px, arriba a la derecha y sin tapar nada, también con texto al 200 % y desplazado`, async ({ page }) => {
    await page.setViewportSize({ width: ancho, height: 812 });
    await abrir(page, "estado=celular_perdido");
    const antes = (await boton(page).boundingBox())!;
    expect([antes.width, antes.height]).toEqual([LADO, LADO]);
    expect(ancho - (antes.x + antes.width)).toBeLessThanOrEqual(12);
    expect(antes.y).toBeLessThanOrEqual(12);
    expect(await tapados(page)).toEqual([]);

    await page.evaluate(() => (document.documentElement.style.fontSize = "200%"));

    for (const lugar of [0, 0.3, 0.6, 1]) {
      await page.locator("[data-desplazable]").evaluate((el, f) => (el.scrollTop = (el.scrollHeight - el.clientHeight) * f), lugar);
      expect(await tapados(page)).toEqual([]);
      expect(await boton(page).boundingBox()).toEqual(antes);
    }
  });
}

test("con teclado: foco visible, cambia de nombre y la elección sigue al pasar de paso", async ({ page }) => {
  await abrir(page, "estado=entrar");
  await page.keyboard.press("Tab");
  await expect(boton(page)).toBeFocused();
  await expect(boton(page)).toHaveCSS("outline-style", "solid");

  await page.keyboard.press("Enter");
  await expect(boton(page)).toHaveAccessibleName("Reanudar animación");
  await page.getByRole("button", { name: "Perdí mi celular" }).click();

  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Llame a IDC. Lo resolvemos con usted.");
  await expect(boton(page)).toHaveAccessibleName("Reanudar animación");
  const guardado = await page.evaluate(() => [localStorage.length, sessionStorage.length, document.cookie]);
  expect(guardado).toEqual([0, 0, ""]);
});

test("con «reducir movimiento» no aparece, ni con la página abierta, y la hidratación queda limpia", async ({ page }) => {
  const errores: string[] = [];
  page.on("console", (m) => void (m.type() === "error" && errores.push(m.text())));
  page.on("pageerror", (e) => void errores.push(e.message));
  await page.emulateMedia({ reducedMotion: "reduce" });
  await abrir(page, "estado=primera");
  await expect(boton(page)).toBeHidden();
  await expect(page.getByRole("button", { name: "Pausar animación" })).toHaveCount(0);

  await page.emulateMedia({ reducedMotion: "no-preference" });
  await expect(boton(page)).toBeVisible();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(boton(page)).toBeHidden();

  expect(errores).toEqual([]);
});

/** Lo que hay pintado. Con la esfera quieta no cambia entre lecturas. */
const pintado = (page: Page) => page.locator("canvas").evaluate((el) => (el as HTMLCanvasElement).toDataURL());
/** Lo que tarda la esfera en asentarse. */
const ASENTARSE_MS = 4000;

async function quietoDurante(page: Page, ms: number) {
  const antes = await pintado(page);
  await page.waitForTimeout(ms);
  expect(await pintado(page)).toBe(antes);
  return antes;
}

test("pausar detiene la esfera donde está, sin salto, y reanudar la retoma", async ({ page }) => {
  await abrir(page, "estado=entrar");
  await page.waitForTimeout(ASENTARSE_MS);

  // Todo en una sola tarea del navegador: entre la lectura y el toque no cabe ningún cuadro.
  const antes = await page.evaluate(() => {
    const imagen = document.querySelector("canvas")!.toDataURL();
    document.querySelector<HTMLButtonElement>("button[data-pausa]")!.click();
    return imagen;
  });
  await expect(boton(page)).toHaveAccessibleName("Reanudar animación");
  expect(await quietoDurante(page, 700)).toBe(antes);

  await boton(page).click();
  await expect.poll(() => pintado(page)).not.toBe(antes);
});

test("pausada no es apagada: esperar y tropezar sí cambian la esfera", async ({ page }) => {
  await abrir(page, "estado=entrar&resultado=falla");
  await boton(page).click();
  const calma = await quietoDurante(page, 300);

  await page.getByRole("button", { name: "Entrar con mi cara o huella" }).click();
  const esperando = await quietoDurante(page, 300);
  expect(esperando).not.toBe(calma);

  await expect(page.getByRole("heading", { level: 1 })).toHaveText("No pude confirmar que es usted.");
  const tropiezo = await quietoDurante(page, 700);
  expect(tropiezo).not.toBe(esperando);
});
