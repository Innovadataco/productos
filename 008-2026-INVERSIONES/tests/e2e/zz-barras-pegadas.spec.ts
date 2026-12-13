// E2E de las barras pegadas (frente «a11y-operar-hoja», segunda tanda, orch-fix-defect), medido en el navegador con datos inventados (.ficticio.):
//  K  en pantallas angostas (< 768 px) solo queda pegado el reloj del mercado; el encabezado sube con la página. Desde 768 px el encabezado sigue pegado.
//  D  el scroll-padding efectivo de /operar coincide con el alto REAL de las barras pegadas (reloj más encabezado): si el CSS y las barras se separan, falla.
//  C  con alto <= 480 px (400 % de zoom) los destinos de ancla de /dividendos y /plan quedan dentro de la ventana (nada de 192 a 304 px de margen).
//  E  rótulos de nivel de la gráfica de la hoja que ocupan 2 líneas: ¿se pisan?
import { expect, type Page } from "@playwright/test";
import { DUENO_E2E } from "./base";
import { sembrarDividendos } from "./apoyo/sembrar-dividendos";
import { baseE2E, cerrarBaseE2E, sufijo } from "./cuentas";
import { sembrarHoja } from "./sembrar-hoja";
import { iniciarSesion, test } from "./sesion";

const idDe = async (nemo: string) => (await baseE2E().instrumento.findFirstOrThrow({ where: { nemotecnico: nemo }, select: { id: true } })).id;

test.beforeAll(async () => {
  const dueno = await baseE2E().usuario.findUniqueOrThrow({ where: { email: DUENO_E2E.email }, select: { id: true } });
  await sembrarHoja(baseE2E(), dueno.id);
});
test.afterAll(async () => {
  await cerrarBaseE2E();
});

/** Hasta dónde llegan, desde arriba de la ventana, las barras que quedan pegadas (sticky o fixed). */
const alturaDePegadas = (page: Page) =>
  page.evaluate(() => {
    let abajo = 0;
    for (const el of document.querySelectorAll("header.top, .reloj-bolsa")) {
      const p = getComputedStyle(el).position;
      if (p !== "sticky" && p !== "fixed") continue;
      abajo = Math.max(abajo, el.getBoundingClientRect().bottom);
    }
    return abajo;
  });

const posicion = (page: Page, selector: string) => page.locator(selector).first().evaluate((e) => getComputedStyle(e).position);
const alto = (page: Page) => page.evaluate(() => window.innerHeight);
const paddingEfectivo = (page: Page) => page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0);

/** Espera a que el desplazamiento se asiente. */
async function asentado(page: Page): Promise<void> {
  await expect.poll(async () => {
    const antes = await page.evaluate(() => window.scrollY);
    await page.waitForTimeout(250);
    return (await page.evaluate(() => window.scrollY)) === antes;
  }).toBe(true);
}

test.describe("K · en el móvil solo el reloj queda pegado", () => {
  test.describe("375 × 667", () => {
    test.use({ viewport: { width: 375, height: 667 } });

    test("el alto pegado total (reloj más encabezado) es como mucho el 15 % de la ventana, en el tablero y en /operar", async ({ page }, info) => {
      await iniciarSesion(page, info, "dueno-barras-375");
      for (const ruta of ["/", `/operar?especie=${await idDe("FICTA")}`]) {
        await page.goto(ruta);
        await expect(page.locator("header.top")).toBeVisible();
        for (const y of [0, 900]) {
          await page.evaluate((v) => window.scrollTo(0, v), y);
          const pegado = await alturaDePegadas(page);
          const ventana = await alto(page);
          expect(pegado, `${ruta} · scroll ${y}: pegado ${pegado} px de ${ventana} (${((100 * pegado) / ventana).toFixed(1)} %)`).toBeLessThanOrEqual(0.15 * ventana);
          expect(await posicion(page, ".reloj-bolsa"), "el reloj sigue pegado").toBe("sticky");
          expect(["static", "relative"], "el encabezado no queda pegado").toContain(await posicion(page, "header.top"));
        }
      }
    });

    test("#simulador y el foco con Tab quedan visibles bajo el reloj, sin taparse", async ({ page }, info) => {
      await iniciarSesion(page, info, "dueno-barras-ancla");
      await page.goto(`/operar?especie=${await idDe("FICTA")}#simulador`);
      await expect(page.locator("#simulador")).toBeVisible();
      await asentado(page);
      const reloj = (await page.locator(".reloj-bolsa").boundingBox())!;
      const arriba = await page.locator("#simulador").evaluate((e) => e.getBoundingClientRect().top);
      expect(arriba, `el ancla (${arriba}) queda tapada por el reloj (${reloj.height})`).toBeGreaterThanOrEqual(reloj.height - 0.5);
      expect(arriba - reloj.height, "el ancla queda pegada al reloj, no más abajo").toBeLessThanOrEqual(64);
      // El foco: con el campo por ENCIMA de la ventana, el navegador lo sube justo bajo las barras.
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      await page.locator("#sim-especie").focus();
      await page.keyboard.press("Tab");
      await asentado(page);
      await expect(page.locator("#sim-lado")).toBeFocused();
      const campo = await page.locator("#sim-lado").evaluate((e) => e.getBoundingClientRect().top);
      expect(campo, `el campo enfocado (${campo}) queda tapado por el reloj (${reloj.height})`).toBeGreaterThanOrEqual(reloj.height - 0.5);
    });
  });

  test.describe("1440 × 900", () => {
    test.use({ viewport: { width: 1440, height: 900 } });

    test("el encabezado sigue pegado bajo el reloj, como hoy", async ({ page }, info) => {
      await iniciarSesion(page, info, "dueno-barras-1440");
      await page.goto("/");
      await expect(page.locator("header.top")).toBeVisible();
      await page.evaluate(() => window.scrollTo(0, 900));
      expect(await posicion(page, "header.top")).toBe("sticky");
      const [reloj, cab] = await Promise.all([page.locator(".reloj-bolsa").boundingBox(), page.locator("header.top").boundingBox()]);
      expect(cab!.y, "el encabezado queda justo debajo del reloj").toBeCloseTo(reloj!.height, 0);
    });
  });
});

test.describe("D · el scroll-padding de /operar coincide con el alto real de las barras pegadas", () => {
  for (const ancho of [375, 320, 1440]) {
    test(`a ${ancho} px de ancho`, async ({ page }, info) => {
      await page.setViewportSize({ width: ancho, height: 812 });
      await iniciarSesion(page, info, `dueno-barras-d-${ancho}`);
      await page.goto(`/operar?especie=${await idDe("FICTA")}`);
      await expect(page.locator("header.top")).toBeVisible();
      await page.evaluate(() => window.scrollTo(0, 1200));
      const barras = await alturaDePegadas(page);
      const padding = await paddingEfectivo(page);
      expect(padding, `scroll-padding ${padding} px < barras pegadas ${barras} px: el foco quedaría tapado`).toBeGreaterThanOrEqual(barras);
      // En el móvil las barras son solo el reloj: el padding las iguala (con 1 px de tolerancia). En el escritorio se acepta el margen holgado.
      if (ancho < 768) expect(padding - barras, `scroll-padding ${padding} px frente a barras ${barras} px`).toBeLessThanOrEqual(1);
    });
  }
});

test.describe("C · con alto <= 480 px los destinos de ancla quedan dentro de la ventana", () => {
  test.use({ viewport: { width: 320, height: 256 } });

  /** Abre `ruta`, elige el último elemento con id visible y bien abajo, y salta a su ancla. Devuelve dónde cae. */
  async function saltar(page: Page, ruta: string): Promise<{ id: string; top: number; alto: number }> {
    await page.goto(ruta);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    const id = await page.evaluate(() => {
      const c = [...document.querySelectorAll<HTMLElement>("main [id]")].filter((e) => e.getBoundingClientRect().top + window.scrollY > 300);
      const hondo = c.find((e) => e.getBoundingClientRect().top + window.scrollY > 600);
      return (hondo ?? c[0])?.id ?? "";
    });
    expect(id, "hay un destino de ancla bien abajo").not.toBe("");
    await page.goto(`${ruta}#${id}`);
    await asentado(page);
    const top = await page.locator(`[id="${id}"]`).evaluate((e) => e.getBoundingClientRect().top);
    return { id, top, alto: await alto(page) };
  }

  test("/dividendos", async ({ page }, info) => {
    await iniciarSesion(page, info, "dueno-barras-div");
    await sembrarDividendos(sufijo(info));
    const r = await saltar(page, "/dividendos");
    expect(r.top, `#${r.id} cae en ${r.top} de ${r.alto}`).toBeGreaterThanOrEqual(-1); // un encabezado «sr» mide 1 px: la décima de píxel no cuenta
    expect(r.top, `#${r.id} cae en ${r.top} de ${r.alto}`).toBeLessThan(r.alto / 2);
  });

  test("/plan", async ({ page }, info) => {
    await iniciarSesion(page, info, "dueno-barras-plan");
    const r = await saltar(page, "/plan");
    expect(r.top, `#${r.id} cae en ${r.top} de ${r.alto}`).toBeGreaterThanOrEqual(-1); // un encabezado «sr» mide 1 px: la décima de píxel no cuenta
    expect(r.top, `#${r.id} cae en ${r.top} de ${r.alto}`).toBeLessThan(r.alto / 2);
  });
});

test.describe("E · rótulos de nivel de 2 líneas", () => {
  test.use({ viewport: { width: 320, height: 812 } });

  const cajas = (page: Page, selector: string) =>
    page.locator(selector).evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; }));
  const pisan = (c: { x: number; y: number; w: number; h: number }[]) => {
    const malos: string[] = [];
    for (let i = 0; i < c.length; i += 1) for (let j = i + 1; j < c.length; j += 1) {
      const [a, b] = [c[i]!, c[j]!];
      if (a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h) malos.push(`${i}-${j}`);
    }
    return malos;
  };
  const LARGO = "Nivel ficticio de la regla del plan con un texto largo para partirse";

  test("los rótulos reales de la gráfica de la hoja, alargados a 2 líneas, no se pisan", async ({ page }, info) => {
    await iniciarSesion(page, info, "dueno-barras-e1");
    await page.goto(`/operar?especie=${await idDe("FICTA")}`);
    const rotulos = page.locator(".g-hoja .g-nivel-texto");
    await expect(rotulos.first()).toBeVisible();
    await rotulos.evaluateAll((els, t) => els.forEach((e) => { e.textContent = t; }), LARGO);
    const c = await cajas(page, ".g-hoja .g-nivel-texto");
    expect(c.length).toBeGreaterThanOrEqual(2);
    expect(c.every((x) => x.h > 20), `ocupan 2 líneas o más: ${JSON.stringify(c.map((x) => x.h))}`).toBe(true);
    expect(pisan(c), `cajas ${JSON.stringify(c)}`).toEqual([]);
  });

  test("dos rótulos apilados en el BORDE (fuera de la ventana), de 2 líneas o más, no se pisan", async ({ page }, info) => {
    await iniciarSesion(page, info, "dueno-barras-e2");
    await page.goto(`/operar?especie=${await idDe("FICTA")}`);
    const base = page.locator(".g-hoja .g-nivel-texto").first();
    await expect(base).toBeVisible();
    // El DOM que Rotulos genera para dos niveles fuera de la ventana (sitio «arriba»), con el estilo real: si ya hay un grupo de borde (.g-niveles-borde) se suman dos
    // rótulos a él; si no (apilado a mano con `top`), se agregan dos con `top` = k × 16 px, el paso que hoy usa el componente.
    await base.evaluate((e, t) => {
      const plot = e.parentElement!;
      const grupo = plot.querySelector<HTMLElement>(".g-niveles-borde");
      for (const k of [0, 1]) {
        const c = e.cloneNode(true) as HTMLElement;
        c.removeAttribute("style");
        c.removeAttribute("data-lado");
        c.setAttribute("data-fuera", "arriba");
        c.setAttribute("data-prueba", "borde");
        c.textContent = `↑ ${t}`;
        if (grupo) { grupo.setAttribute("data-fuera-grupo", "arriba"); grupo.style.cssText = ""; grupo.appendChild(c); }
        else { c.style.top = `${k * 16}px`; plot.appendChild(c); }
      }
    }, LARGO);
    const c = await cajas(page, '[data-prueba="borde"]');
    expect(c.every((x) => x.h > 20), `ocupan 2 líneas o más: ${JSON.stringify(c.map((x) => x.h))}`).toBe(true);
    expect(pisan(c), `cajas ${JSON.stringify(c)}`).toEqual([]);
  });
});
