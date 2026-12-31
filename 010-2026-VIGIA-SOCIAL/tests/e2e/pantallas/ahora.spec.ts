/**
 * La pantalla «Ahora» en un navegador, sobre la vitrina (datos inventados). Solo local:
 * VIGIA_VITRINA=1 VIGIA_PUERTO=5012 npx playwright test tests/e2e/pantallas/ahora.spec.ts
 */
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { NOMBRES_ESCENARIO, type NombreEscenario } from "../../../src/app/vitrina/ejemplos.ficticio";

const CELULAR = { width: 375, height: 812 };
const CELULAR_ANGOSTO = { width: 320, height: 640 };
const ESCRITORIO = { width: 1280, height: 800 };
/** Ventana baja: es lo que queda de 1280x800 al 200 %. */
const AL_200_DE_ESCRITORIO = { width: 640, height: 400 };
const HORIZONTAL = { width: 812, height: 375 };
const TOQUE_MINIMO = 44;
/** Márgenes de la columna: la esquina reservada para el botón de pausa empieza ahí. */
const MARGEN_LATERAL = 20;
const MARGEN_SUPERIOR = 12;
/** Cuántas cosas se tocan en cada estado: opciones, «Intentar otra vez» y «Enviar», más el campo. */
const CONTROLES: Readonly<Record<NombreEscenario, number>> = {
  calma: 4,
  alerta: 5,
  pensando: 5,
  cargando: 0,
  "sin-datos": 0,
  "error-carga": 1,
  "error-pregunta": 6,
  actualizando: 5,
  "error-actualizar": 6,
};
/** El aviso de desarrollo de Next tapa una esquina de la ventana y no es parte de la pantalla. */
const SIN_AVISO_DE_DESARROLLO = "nextjs-portal { display: none !important; }";
/** Centro (0,285 del alto) más radio (0,33 del ancho) de la esfera a 375x812: ver esfera/parametros.ts. */
const BASE_DE_LA_ESFERA = 0.285 * CELULAR.height + 0.33 * CELULAR.width;
const LETRA_AL_200 = "html { font-size: 32px; }";
/** El lienzo sin montar mide esto: cuando cambia, React ya conectó la pantalla y la esfera. */
const ANCHO_DE_UN_LIENZO_SIN_MONTAR = 300;

async function abrir(page: Page, estado: NombreEscenario) {
  const respuesta = await page.goto(`/vitrina?estado=${estado}`);
  expect(respuesta?.status(), "¿Falta VIGIA_VITRINA=1?").toBe(200);
  await page.waitForFunction(
    (sinMontar) => (document.querySelector("main canvas") as HTMLCanvasElement | null)?.width !== sinMontar,
    ANCHO_DE_UN_LIENZO_SIN_MONTAR,
  );
}

const vivo = (page: Page) => page.locator("main [data-dice]");
const boton = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const campo = (page: Page) => page.getByRole("textbox", { name: "Pregúntele lo que quiera" });

/** Tabula hasta el elemento siguiente, que debe ser ese y verse enfocado. */
async function tabular(page: Page, destino: ReturnType<Page["locator"]>) {
  await page.keyboard.press("Tab");
  await expect(destino).toBeFocused();
  await esperarFocoVisible(page);
}

async function esperarFocoVisible(page: Page) {
  const contorno = await page.evaluate(() => {
    const estilo = getComputedStyle(document.activeElement!);
    return { forma: estilo.outlineStyle, grosor: Number.parseFloat(estilo.outlineWidth) };
  });
  expect(contorno.forma).toBe("solid");
  expect(contorno.grosor).toBeGreaterThanOrEqual(3);
}

/** Lo que se sale a los lados o no le cabe su propio contenido. */
function cortados(page: Page) {
  return page.evaluate(() => {
    const ancho = document.documentElement.clientWidth;
    return [...document.querySelectorAll<HTMLElement>("main, main *:not(canvas, svg, svg *, input)")]
      .filter((e) => e.getBoundingClientRect().width > 1)
      .filter((e) => {
        const caja = e.getBoundingClientRect();
        const seSale = caja.left < -0.5 || caja.right > ancho + 0.5;
        const noCabe = e.clientWidth > 0 && e.scrollWidth > e.clientWidth + 1;
        return seSale || noCabe || (e.tagName === "BUTTON" && e.scrollHeight > e.clientHeight + 1);
      })
      .map((e) => `${e.tagName} ${e.textContent?.slice(0, 40)}`);
  });
}

/** Textos sin un fondo propio y opaco entre ellos y el lienzo: se leerían sobre los puntos. */
function sobreLosPuntos(page: Page) {
  return page.evaluate(() => {
    const main = document.querySelector("main")!;
    const tapa = (e: Element) => {
      const estilo = getComputedStyle(e);
      const canales = estilo.backgroundColor.match(/[\d.]+/g) ?? [];
      return (canales.length < 4 || Number(canales[3]) >= 0.9) && estilo.opacity === "1";
    };
    const cubierto = (e: Element) => {
      for (let a: Element | null = e; a && a !== main; a = a.parentElement) if (tapa(a)) return true;
      return false;
    };
    return [...main.querySelectorAll("*")]
      .filter((e) => [...e.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.textContent?.trim()))
      .filter((e) => e.getBoundingClientRect().width > 1 && !cubierto(e))
      .map((e) => `${e.tagName} ${e.textContent?.slice(0, 40)}`);
  });
}

/** Lo que pisa la esquina superior derecha de 44 px, reservada para el botón de pausa. */
function enLaEsquina(page: Page) {
  return page.evaluate(
    ({ lado, derecha, arriba }) => {
      const x1 = document.documentElement.clientWidth - derecha;
      const [x0, y0, y1] = [x1 - lado, arriba, arriba + lado];
      return [...document.querySelectorAll("main *:not(canvas, main > div)")]
        .map((e) => ({ e, c: e.getBoundingClientRect() }))
        .filter(({ c }) => c.width > 1 && c.right > x0 && c.left < x1 && c.bottom > y0 && c.top < y1)
        .map(({ e }) => `${e.tagName} ${e.textContent?.slice(0, 40)}`);
    },
    { lado: TOQUE_MINIMO, derecha: MARGEN_LATERAL, arriba: MARGEN_SUPERIOR },
  );
}

/** Que nada esté encima del elemento enfocado y que se vea entero. */
async function sinTapar(page: Page) {
  await expect(page.locator(":focus")).toBeInViewport({ ratio: 1 });
  const libre = await page.evaluate(() => {
    const enfocado = document.activeElement!;
    const c = enfocado.getBoundingClientRect();
    return enfocado.contains(document.elementFromPoint(c.x + c.width / 2, c.y + c.height / 2));
  });
  expect(libre).toBe(true);
}

for (const pantalla of [CELULAR_ANGOSTO, AL_200_DE_ESCRITORIO, HORIZONTAL]) {
  const medida = `${pantalla.width}x${pantalla.height}`;

  test(`a ${medida} el orden de Tab es el de la pantalla y nada tapa lo enfocado`, async ({ page }) => {
    await page.setViewportSize(pantalla);
    await abrir(page, "error-pregunta");
    await page.addStyleTag({ content: SIN_AVISO_DE_DESARROLLO });
    const orden = [
      boton(page, "Intentar otra vez"),
      boton(page, "¿Qué están pidiendo?"),
      boton(page, "¿Qué puedo decir?"),
      boton(page, "¿Desde cuándo pasa?"),
      campo(page),
      boton(page, "Enviar"),
    ];

    for (const destino of orden) {
      await tabular(page, destino);
      await sinTapar(page);
    }
  });

  for (const estado of NOMBRES_ESCENARIO) {
    test(`a ${medida}, ${estado}: sin desborde ni texto sobre los puntos`, async ({ page }) => {
      await page.setViewportSize(pantalla);
      await abrir(page, estado);

      expect(await cortados(page)).toEqual([]);
      expect(await sobreLosPuntos(page)).toEqual([]);
    });
  }
}

test.describe("solo con teclado", () => {
  test("elegir una opción, escribir y enviar", async ({ page }) => {
    await abrir(page, "alerta");

    await tabular(page, boton(page, "¿Qué están pidiendo?"));
    await page.keyboard.press("Enter");
    await expect(vivo(page)).toBeFocused();
    await esperarFocoVisible(page);
    await expect(vivo(page)).toContainText("Estoy revisando su pregunta.");
    await expect(vivo(page)).toContainText("Respuesta de muestra 1");

    await tabular(page, boton(page, "¿Qué están pidiendo?"));
    await tabular(page, boton(page, "¿Qué puedo decir?"));
    await tabular(page, boton(page, "¿Desde cuándo pasa?"));
    await tabular(page, campo(page));
    await page.keyboard.type("¿Qué falta por hacer?");
    await page.keyboard.press("Enter");
    await expect(vivo(page)).toContainText("«¿Qué falta por hacer?»");
    await expect(campo(page)).toBeFocused();
    await expect(campo(page)).toHaveValue("");
    await expect(vivo(page)).toContainText("Respuesta de muestra 2");

    await page.keyboard.type("Otra");
    await tabular(page, boton(page, "Enviar"));
    await page.keyboard.press("Space");
    await expect(vivo(page)).toContainText("«Otra»");
    await expect(vivo(page)).toContainText("Respuesta de muestra 3");
  });

  for (const estado of ["error-carga", "error-pregunta"] as const) {
    test(`reintentar en ${estado}`, async ({ page }) => {
      await abrir(page, estado);

      await tabular(page, boton(page, "Intentar otra vez"));
      await page.keyboard.press("Enter");

      await expect(vivo(page)).toBeFocused();
      await esperarFocoVisible(page);
      await expect(vivo(page)).toContainText("Respuesta de muestra 1");
    });
  }
});

for (const estado of NOMBRES_ESCENARIO) {
  test.describe(`estado ${estado}`, () => {
    for (const pantalla of [CELULAR, CELULAR_ANGOSTO]) {
      test(`a ${pantalla.width} px todo lo que se toca mide 44 y nada se desborda`, async ({ page }) => {
        await page.setViewportSize(pantalla);
        await abrir(page, estado);

        const controles = page.locator("main :is(button, input, a, [tabindex='0'])");
        await expect(controles).toHaveCount(CONTROLES[estado]);
        for (const control of await controles.all()) {
          const caja = (await control.boundingBox())!;
          expect.soft(Math.min(caja.width, caja.height), await control.evaluate((e) => e.outerHTML)).toBeGreaterThanOrEqual(TOQUE_MINIMO);
        }
        expect(await cortados(page)).toEqual([]);
      });

      test(`a ${pantalla.width} px con el texto al 200 % no se corta nada`, async ({ page }) => {
        await page.setViewportSize(pantalla);
        await abrir(page, estado);
        await page.addStyleTag({ content: LETRA_AL_200 });

        expect(await cortados(page)).toEqual([]);
        // Lo de arriba se alcanza desplazando hasta el inicio, y lo último, hasta el final.
        await page.locator("main").evaluate((e) => e.scrollTo(0, 0));
        await expect(page.getByRole("heading", { level: 1 })).toBeInViewport();
        if ((await campo(page).count()) === 0) return;
        const rotulo = page.locator("main label");
        expect((await rotulo.boundingBox())!.height).toBeGreaterThan(30);
        await expect(rotulo).toHaveCSS("clip-path", "none");
        await campo(page).scrollIntoViewIfNeeded();
        await expect(campo(page)).toBeInViewport({ ratio: 1 });
      });
    }

    test("a 375x812 ningún texto queda sobre los puntos", async ({ page }) => {
      await abrir(page, estado);

      expect(await sobreLosPuntos(page)).toEqual([]);
    });

    for (const pantalla of [CELULAR, CELULAR_ANGOSTO]) {
      test(`a ${pantalla.width} px queda libre la esquina de arriba a la derecha`, async ({ page }) => {
        await page.setViewportSize(pantalla);
        await abrir(page, estado);

        expect(await enLaEsquina(page)).toEqual([]);
      });
    }

    test("a 375x812 el texto empieza por debajo de la esfera", async ({ page }) => {
      await page.setViewportSize(CELULAR);
      await abrir(page, estado);

      const caja = (await vivo(page).boundingBox())!;

      expect(caja.y).toBeGreaterThanOrEqual(BASE_DE_LA_ESFERA);
    });

    test("no muestra barra, partes que no existen ni la hora", async ({ page }) => {
      await abrir(page, estado);

      await expect(page.locator("main nav")).toHaveCount(0);
      await expect(page.locator('main input[type="range"], main input[type="time"]')).toHaveCount(0);
      expect(await page.locator("main").innerText()).not.toMatch(/Responder|Memoria|Balance|Volver a ahora|\d{1,2}:\d{2}/);
    });

    for (const pantalla of [CELULAR, ESCRITORIO]) {
      test(`axe a ${pantalla.width} px sin faltas serias ni críticas`, async ({ page }) => {
        await page.setViewportSize(pantalla);
        await abrir(page, estado);
        // Con la frase a media entrada, axe mediría un contraste que no es el final.
        await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished)));

        const { violations } = await new AxeBuilder({ page }).include("main").analyze();

        const graves = violations.filter((f) => f.impact === "serious" || f.impact === "critical");
        expect(graves.map((f) => `${f.id}: ${f.nodes.map((n) => n.html).join(" | ")}`)).toEqual([]);
      });
    }
  });
}

test("la frase entra con suavidad, y con «reducir movimiento» no", async ({ page }) => {
  const frase = vivo(page).locator("p").nth(1);

  await abrir(page, "calma");
  expect(await frase.evaluate((e) => getComputedStyle(e).animationDuration)).toBe("0.5s");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(frase).toHaveCSS("animation-name", "none");
});

test.describe("con colores forzados y tema claro", () => {
  test.use({ colorScheme: "light", contextOptions: { forcedColors: "active" } });

  test("el lienzo se oculta, el foco se ve y «Enviar» conserva su borde", async ({ page }) => {
    await page.goto("/vitrina?estado=alerta");
    await expect(boton(page, "Enviar")).toBeEnabled();
    expect(await page.evaluate(() => matchMedia("(forced-colors: active)").matches)).toBe(true);

    await expect(page.locator("main canvas")).toBeHidden();
    await tabular(page, boton(page, "¿Qué están pidiendo?"));
    const borde = await boton(page, "Enviar").evaluate((e) => {
      const estilo = getComputedStyle(e);
      return { forma: estilo.borderTopStyle, grosor: Number.parseFloat(estilo.borderTopWidth), color: estilo.borderTopColor };
    });
    expect(borde.forma).toBe("solid");
    expect(borde.grosor).toBeGreaterThanOrEqual(1);
    expect(borde.color).not.toBe("rgba(0, 0, 0, 0)");
  });
});

test("sin JavaScript todavía, Enter no recarga la página ni borra lo escrito", async ({ browser, baseURL }) => {
  const contexto = await browser.newContext({ javaScriptEnabled: false, baseURL, viewport: CELULAR });
  const page = await contexto.newPage();
  await page.goto("/vitrina?estado=calma");
  await expect(boton(page, "Enviar")).toBeDisabled();

  await campo(page).fill("¿Qué pasó?");
  await campo(page).press("Enter");
  // Si el formulario se enviara, la navegación ocurriría enseguida.
  await page.waitForTimeout(1000);

  expect(new URL(page.url()).search).toBe("?estado=calma");
  await expect(campo(page)).toHaveValue("¿Qué pasó?");
  await contexto.close();
});

test("al montar no hay errores de hidratación ni de consola", async ({ page }) => {
  const errores: string[] = [];
  page.on("console", (mensaje) => mensaje.type() === "error" && errores.push(mensaje.text()));
  page.on("pageerror", (error) => errores.push(error.message));

  await abrir(page, "alerta");

  await expect(boton(page, "Enviar")).toBeEnabled();
  expect(errores).toEqual([]);
});

test("al pensar, el campo de solo lectura se ve distinto", async ({ page }) => {
  await abrir(page, "pensando");

  await expect(campo(page)).toHaveCSS("border-top-style", "dashed");
});

test("lo escrito antes de que conecte React se conserva y se puede enviar", async ({ page }) => {
  let soltar = () => undefined as void;
  const retenido = new Promise<void>((resolver) => (soltar = resolver));
  await page.route(/\.js(\?|$)/, async (ruta) => {
    await retenido;
    await ruta.continue();
  });
  await page.goto("/vitrina?estado=calma", { waitUntil: "commit" });
  await campo(page).fill("¿Qué pasó hoy?");
  await expect(boton(page, "Enviar")).toBeDisabled();

  soltar();

  await expect(boton(page, "Enviar")).toBeEnabled();
  await expect(campo(page)).toHaveValue("¿Qué pasó hoy?");
  await boton(page, "Enviar").click();
  await expect(campo(page)).toHaveValue("");
});

for (const [nombre, tamano] of [["375x812", CELULAR], ["320 al 200 %", CELULAR_ANGOSTO], ["812x375", HORIZONTAL]] as const) {
  test(`a ${nombre}, actualizar no cambia el tamaño de la frase`, async ({ page }) => {
    await page.setViewportSize(tamano);
    const ampliar = tamano === CELULAR_ANGOSTO;
    const letra = async (estado: NombreEscenario) => {
      await abrir(page, estado);
      if (ampliar) await page.addStyleTag({ content: LETRA_AL_200 });
      return vivo(page).locator("p").filter({ hasText: "Subieron las críticas" }).evaluate((e) => getComputedStyle(e).fontSize);
    };

    expect(await letra("actualizando")).toBe(await letra("alerta"));
  });
}
