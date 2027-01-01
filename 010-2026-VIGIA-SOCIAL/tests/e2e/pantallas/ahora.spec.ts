/**
 * La pantalla «Ahora» en un navegador, sobre la vitrina (datos inventados). Solo local:
 * VIGIA_VITRINA=1 VIGIA_PUERTO=5012 npx playwright test tests/e2e/pantallas/ahora.spec.ts
 */
import AxeBuilder from "@axe-core/playwright";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { NOMBRES_VITRINA, type NombreVitrina, VITRINA } from "../../../src/app/vitrina/ejemplos.ficticio";

const CELULAR = { width: 375, height: 812 };
const CELULAR_ANGOSTO = { width: 320, height: 640 };
const ESCRITORIO = { width: 1280, height: 800 };
/** Ventana baja: es lo que queda de 1280x800 al 200 %. */
const AL_200_DE_ESCRITORIO = { width: 640, height: 400 };
const HORIZONTAL = { width: 812, height: 375 };
const TOQUE_MINIMO = 44;
/** Lo más que puede ocupar la cabecera: la franja del botón, con sus márgenes. */
const ALTO_DE_LA_CABECERA = 60;
/** Lo que se mira en cada tamaño: todos los estados como salen en esta entrega, y uno con el campo para escribir. */
const CASOS: readonly { readonly estado: NombreVitrina; readonly conCampo: boolean }[] = [
  ...NOMBRES_VITRINA.map((estado) => ({ estado, conCampo: false })),
  { estado: "alerta", conCampo: true },
];
/** Cuántas cosas se tocan: «Salir», la pausa, las opciones, «Intentar otra vez», y «Enviar» con su campo. */
function cuantosControles(nombre: NombreVitrina, conCampo: boolean): number {
  const estado = VITRINA[nombre];
  const opciones = "datos" in estado && estado.datos ? estado.datos.mensaje.opciones.length : 0;
  return 2 + opciones + (estado.tipo === "error" ? 1 : 0) + (conCampo ? 2 : 0);
}
/** El aviso de desarrollo de Next tapa una esquina de la ventana y no es parte de la pantalla. */
const SIN_AVISO_DE_DESARROLLO = "nextjs-portal { display: none !important; }";
/** A 375x812, lo que el texto nunca le quita a la esfera: 10rem, ver `.hueco` en ahora.module.css. */
const SITIO_MINIMO_DE_LA_ESFERA = 160;
const LETRA_AL_200 = "html { font-size: 32px; }";
/** El lienzo sin montar mide esto: cuando cambia, React ya conectó la pantalla y la esfera. */
const ANCHO_DE_UN_LIENZO_SIN_MONTAR = 300;

async function abrir(page: Page, estado: NombreVitrina, conCampo = false) {
  const respuesta = await page.goto(`/vitrina?estado=${estado}${conCampo ? "&campo=1" : ""}`);
  expect(respuesta?.status(), "¿Falta VIGIA_VITRINA=1?").toBe(200);
  await page.waitForFunction(
    (sinMontar) => (document.querySelector("main canvas") as HTMLCanvasElement | null)?.width !== sinMontar,
    ANCHO_DE_UN_LIENZO_SIN_MONTAR,
  );
}

const vivo = (page: Page) => page.locator("main [data-dice]");
const boton = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const salir = (page: Page) => boton(page, "Salir");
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

const pausa = (page: Page) => page.locator("button[data-pausa]");
const desplazable = (page: Page) => page.locator("[data-desplazable]");
const hueco = (page: Page) => page.locator("[data-hueco]");
const caja = async (objetivo: Locator) => (await objetivo.boundingBox())!;

/** Lo visible que queda debajo del botón de pausa, recortado al área que se desplaza. Debe salir vacío. */
function tapados(page: Page) {
  return page.evaluate(() => {
    const boton = document.querySelector("button[data-pausa]")!.getBoundingClientRect();
    return [...document.querySelectorAll("main :is(h1, p, button:not([data-pausa]), input, [data-dice])")]
      .filter((e) => {
        const c = e.getBoundingClientRect();
        const area = e.closest("[data-desplazable]")?.getBoundingClientRect();
        const arriba = Math.max(c.top, area?.top ?? c.top);
        const abajo = Math.min(c.bottom, area?.bottom ?? c.bottom);
        const enAltura = arriba < Math.min(abajo, boton.bottom) && abajo > boton.top;
        return c.width > 1 && enAltura && c.right > boton.left && c.left < boton.right;
      })
      .map((e) => `${e.tagName} ${e.textContent?.slice(0, 40)}`);
  });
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
    await abrir(page, "error-pregunta", true);
    await page.addStyleTag({ content: SIN_AVISO_DE_DESARROLLO });
    const orden = [
      salir(page),
      pausa(page),
      boton(page, "Intentar otra vez"),
      boton(page, "¿Qué tanto critican por el corte de agua?"),
      boton(page, "¿A qué hora hablaron más?"),
      boton(page, "¿Qué le falta por leer?"),
      campo(page),
      boton(page, "Enviar"),
    ];

    for (const destino of orden) {
      await tabular(page, destino);
      await sinTapar(page);
    }
  });

  for (const { estado, conCampo } of CASOS) {
    test(`a ${medida}, ${estado}${conCampo ? " con campo" : ""}: sin desborde ni texto sobre los puntos`, async ({ page }) => {
      await page.setViewportSize(pantalla);
      await abrir(page, estado, conCampo);

      expect(await cortados(page)).toEqual([]);
      expect(await sobreLosPuntos(page)).toEqual([]);
    });
  }
}

test.describe("solo con teclado", () => {
  test("elegir una opción, escribir y enviar", async ({ page }) => {
    await abrir(page, "alerta", true);

    await tabular(page, salir(page));
    await tabular(page, pausa(page));
    await tabular(page, boton(page, "¿Qué tanto critican por el corte de agua?"));
    await page.keyboard.press("Enter");
    await expect(vivo(page)).toBeFocused();
    await esperarFocoVisible(page);
    await expect(vivo(page)).toContainText("Estoy revisando su pregunta.");
    await expect(vivo(page)).toContainText("Hoy van 17 menciones en contra por ese tema.");

    await tabular(page, boton(page, "¿Qué tanto critican por el corte de agua?"));
    await tabular(page, boton(page, "¿A qué hora hablaron más?"));
    await tabular(page, boton(page, "¿Qué le falta por leer?"));
    await tabular(page, campo(page));
    await page.keyboard.type("¿Qué falta por hacer?");
    await page.keyboard.press("Enter");
    await expect(vivo(page)).toContainText("«¿Qué falta por hacer?»");
    await expect(campo(page)).toBeFocused();
    await expect(campo(page)).toHaveValue("");
    await expect(vivo(page)).toContainText("Respuesta de muestra.");

    await page.keyboard.type("Otra");
    await tabular(page, boton(page, "Enviar"));
    await page.keyboard.press("Space");
    await expect(vivo(page)).toContainText("«Otra»");
    await expect(vivo(page)).toContainText("Respuesta de muestra.");
  });

  for (const estado of ["error-carga", "error-pregunta"] as const) {
    test(`reintentar en ${estado}`, async ({ page }) => {
      await abrir(page, estado);

      await tabular(page, salir(page));
      await tabular(page, pausa(page));
      await tabular(page, boton(page, "Intentar otra vez"));
      await page.keyboard.press("Enter");

      await expect(vivo(page)).toBeFocused();
      await esperarFocoVisible(page);
      await expect(vivo(page)).toContainText(estado === "error-carga" ? "En calma" : "Respuesta de muestra.");
    });
  }
});

for (const { estado, conCampo } of CASOS) {
  test.describe(`estado ${estado}${conCampo ? " con campo" : ""}`, () => {
    for (const pantalla of [CELULAR, CELULAR_ANGOSTO]) {
      test(`a ${pantalla.width} px todo lo que se toca mide 44 y nada se desborda`, async ({ page }) => {
        await page.setViewportSize(pantalla);
        await abrir(page, estado, conCampo);

        const controles = page.locator("main :is(button, input, a, [tabindex='0'])");
        await expect(controles).toHaveCount(cuantosControles(estado, conCampo));
        for (const control of await controles.all()) {
          const caja = (await control.boundingBox())!;
          expect.soft(Math.min(caja.width, caja.height), await control.evaluate((e) => e.outerHTML)).toBeGreaterThanOrEqual(TOQUE_MINIMO);
        }
        expect(await cortados(page)).toEqual([]);
      });

      test(`a ${pantalla.width} px con el texto al 200 % no se corta nada`, async ({ page }) => {
        await page.setViewportSize(pantalla);
        await abrir(page, estado, conCampo);
        await page.addStyleTag({ content: LETRA_AL_200 });

        expect(await cortados(page)).toEqual([]);
        // Lo de arriba se alcanza desplazando hasta el inicio, y lo último, hasta el final.
        await desplazable(page).evaluate((e) => e.scrollTo(0, 0));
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
      await abrir(page, estado, conCampo);

      expect(await sobreLosPuntos(page)).toEqual([]);
    });

    for (const pantalla of [CELULAR, CELULAR_ANGOSTO, HORIZONTAL]) {
      test(`a ${pantalla.width}x${pantalla.height} nada pasa bajo el botón de pausa, también al 200 % y desplazado`, async ({ page }) => {
        await page.setViewportSize(pantalla);
        await abrir(page, estado, conCampo);
        const antes = await caja(pausa(page));
        expect(await tapados(page)).toEqual([]);

        await page.addStyleTag({ content: LETRA_AL_200 });

        for (const lugar of [0, 0.3, 0.6, 1]) {
          await desplazable(page).evaluate((e, f) => (e.scrollTop = (e.scrollHeight - e.clientHeight) * f), lugar);
          expect(await tapados(page)).toEqual([]);
          expect(await caja(pausa(page))).toEqual(antes);
        }
      });
    }

    test("a 375x812 todo cabe sin desplazar", async ({ page }) => {
      await page.setViewportSize(CELULAR);
      await abrir(page, estado, conCampo);

      expect(await desplazable(page).evaluate((e) => e.scrollHeight - e.clientHeight)).toBe(0);
    });

    test("a 375x812 el texto empieza por debajo del sitio de la esfera", async ({ page }) => {
      await page.setViewportSize(CELULAR);
      await abrir(page, estado, conCampo);

      const sitio = await caja(hueco(page));
      const texto = await caja(vivo(page));

      // Los puntos dibujados los mira ahora-esfera.spec.ts, en los casos que más aprietan.
      expect(sitio.height).toBeGreaterThanOrEqual(SITIO_MINIMO_DE_LA_ESFERA);
      expect(texto.y).toBeGreaterThanOrEqual(sitio.y + sitio.height);
    });

    test("no muestra barra, partes que no existen ni un control de la hora", async ({ page }) => {
      await abrir(page, estado, conCampo);

      await expect(page.locator("main nav")).toHaveCount(0);
      await expect(page.locator('main input[type="range"], main input[type="time"]')).toHaveCount(0);
      expect(await page.locator("main").innerText()).not.toMatch(/Responder|Memoria|Balance|Volver a ahora/);
    });

    for (const pantalla of [CELULAR, ESCRITORIO]) {
      test(`axe a ${pantalla.width} px sin faltas serias ni críticas`, async ({ page }) => {
        await page.setViewportSize(pantalla);
        await abrir(page, estado, conCampo);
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
    await page.goto("/vitrina?estado=alerta&campo=1");
    await expect(boton(page, "Enviar")).toBeEnabled();
    expect(await page.evaluate(() => matchMedia("(forced-colors: active)").matches)).toBe(true);

    await expect(page.locator("main canvas")).toBeHidden();
    await tabular(page, salir(page));
    await tabular(page, boton(page, "¿Qué tanto critican por el corte de agua?"));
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
  await page.goto("/vitrina?estado=calma&campo=1");
  await expect(boton(page, "Enviar")).toBeDisabled();

  await campo(page).fill("¿Qué pasó?");
  await campo(page).press("Enter");
  // Si el formulario se enviara, la navegación ocurriría enseguida.
  await page.waitForTimeout(1000);

  expect(new URL(page.url()).search).toBe("?estado=calma&campo=1");
  await expect(campo(page)).toHaveValue("¿Qué pasó?");
  await contexto.close();
});

test("al montar no hay errores de hidratación ni de consola", async ({ page }) => {
  const errores: string[] = [];
  page.on("console", (mensaje) => mensaje.type() === "error" && errores.push(mensaje.text()));
  page.on("pageerror", (error) => errores.push(error.message));

  await abrir(page, "alerta", true);

  await expect(boton(page, "Enviar")).toBeEnabled();
  expect(errores).toEqual([]);
});

test("al pensar, el campo de solo lectura se ve distinto", async ({ page }) => {
  await abrir(page, "pensando", true);

  await expect(campo(page)).toHaveCSS("border-top-style", "dashed");
});

test("lo escrito antes de que conecte React se conserva y se puede enviar", async ({ page }) => {
  let soltar = () => undefined as void;
  const retenido = new Promise<void>((resolver) => (soltar = resolver));
  await page.route(/\.js(\?|$)/, async (ruta) => {
    await retenido;
    await ruta.continue();
  });
  await page.goto("/vitrina?estado=calma&campo=1", { waitUntil: "commit" });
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
    const letra = async (estado: NombreVitrina) => {
      await abrir(page, estado);
      if (ampliar) await page.addStyleTag({ content: LETRA_AL_200 });
      return vivo(page).locator("p").filter({ hasText: "Subieron las críticas" }).evaluate((e) => getComputedStyle(e).fontSize);
    };

    expect(await letra("actualizando")).toBe(await letra("alerta"));
  });
}

for (const pantalla of [CELULAR, ESCRITORIO]) {
  test(`a ${pantalla.width}x${pantalla.height} el botón está donde en las pantallas de entrada y el título a su lado`, async ({ page }) => {
    await page.setViewportSize(pantalla);
    await page.goto("/vitrina/entrada?estado=entrar");
    const enEntrada = await caja(pausa(page));

    await abrir(page, "alerta");

    const boton = await caja(pausa(page));
    expect(boton).toEqual(enEntrada);
    const titulo = await caja(page.getByRole("heading", { level: 1 }));
    expect(titulo.y + titulo.height / 2).toBe(boton.y + boton.height / 2);
    expect(titulo.x + titulo.width).toBeLessThan(boton.x);
    expect((await caja(page.locator("main header"))).height).toBeLessThanOrEqual(ALTO_DE_LA_CABECERA);
  });
}

for (const [caso, medios] of [
  ["«reducir movimiento»", { reducedMotion: "reduce" }],
  ["colores forzados", { forcedColors: "active" }],
] as const) {
  test(`con ${caso} no hay botón y el título queda en su sitio`, async ({ page }) => {
    await page.emulateMedia(medios);
    await page.goto("/vitrina?estado=alerta&campo=1");
    await expect(boton(page, "Enviar")).toBeEnabled();

    await expect(pausa(page)).toBeHidden();
    const titulo = await caja(page.getByRole("heading", { level: 1 }));
    expect([titulo.x, titulo.y, titulo.height]).toEqual([20, 8, 44]);
    expect((await caja(page.locator("main header"))).height).toBe(ALTO_DE_LA_CABECERA);
  });
}

/** Lo que hay pintado. Con la esfera quieta no cambia entre lecturas. */
const pintado = (page: Page) => page.locator("main canvas").evaluate((e) => (e as HTMLCanvasElement).toDataURL());

/** Cuánto rojo y cuánto azul tiene lo pintado, en promedio. */
function tono(page: Page) {
  return page.locator("main canvas").evaluate((e) => {
    const lienzo = e as HTMLCanvasElement;
    const { data } = lienzo.getContext("2d")!.getImageData(0, 0, lienzo.width, lienzo.height);
    let [rojo, azul] = [0, 0];
    for (let i = 0; i < data.length; i += 4) {
      rojo += data[i]! * data[i + 3]!;
      azul += data[i + 2]! * data[i + 3]!;
    }
    return { rojo, azul };
  });
}

async function quietoDurante(page: Page, ms: number) {
  const antes = await pintado(page);
  await page.waitForTimeout(ms);
  expect(await pintado(page)).toBe(antes);
  return antes;
}

test("pausar detiene la esfera, reanudar la retoma y ni lo escrito ni el foco se pierden", async ({ page }) => {
  await abrir(page, "calma", true);
  await campo(page).fill("A medio escribir");
  await pausa(page).focus();

  await page.keyboard.press("Enter");

  await expect(pausa(page)).toHaveAccessibleName("Reanudar animación");
  await expect(pausa(page)).toBeFocused();
  await expect(campo(page)).toHaveValue("A medio escribir");
  const quieta = await quietoDurante(page, 700);
  await page.keyboard.press("Enter");
  await expect.poll(() => pintado(page)).not.toBe(quieta);
});

test("pausada, una alerta que llega cambia el color de la esfera, y la pausa sigue", async ({ page }) => {
  await abrir(page, "calma");
  await page.waitForTimeout(1000);
  await pausa(page).click();
  await quietoDurante(page, 300);
  const calma = await tono(page);
  expect(calma.azul).toBeGreaterThan(calma.rojo);

  await page.evaluate(() => window.dispatchEvent(new Event("vitrina:llega-alerta")));

  await expect(vivo(page)).toContainText("En alerta");
  await expect.poll(async () => (await tono(page)).rojo - (await tono(page)).azul).toBeGreaterThan(0);
  await quietoDurante(page, 700);
  await expect(pausa(page)).toHaveAccessibleName("Reanudar animación");
});

/** Con VIGIA_CAPTURAS (una carpeta) deja ahí la imagen de lo que se comprueba. */
const CAPTURAS = process.env.VIGIA_CAPTURAS;

test("pensando con datos en alerta, la esfera sale en color de alerta, también en pausa", async ({ page }) => {
  await page.setViewportSize(CELULAR);
  await abrir(page, "pensando");

  await expect(vivo(page)).toContainText("En alerta");
  await expect.poll(async () => (await tono(page)).rojo - (await tono(page)).azul).toBeGreaterThan(0);
  if (CAPTURAS) {
    // La esfera termina de armarse y el texto de entrar.
    await page.waitForTimeout(2500);
    await page.addStyleTag({ content: SIN_AVISO_DE_DESARROLLO });
    await page.screenshot({ path: `${CAPTURAS}/pensando-alerta-375x812.png` });
  }
  await pausa(page).click();
  const quieta = await tono(page);
  expect(quieta.rojo).toBeGreaterThan(quieta.azul);
});

/** Contraste, en los píxeles, entre el centro del ícono y el fondo del botón a su izquierda. */
async function contrasteDelIcono(page: Page) {
  const imagen = (await pausa(page).screenshot()).toString("base64");
  return page.evaluate(async (base64) => {
    const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
    const mapa = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
    const lienzo = new OffscreenCanvas(mapa.width, mapa.height).getContext("2d")!;
    lienzo.drawImage(mapa, 0, 0);
    const luz = (x: number) => {
      const [r, g, b] = [...lienzo.getImageData(x, 22, 1, 1).data].map((c) =>
        c / 255 <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4,
      );
      return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
    };
    const [claro, oscuro] = [luz(22), luz(8)].sort((a, b) => b - a);
    return (claro! + 0.05) / (oscuro! + 0.05);
  }, imagen);
}

test("el ícono de pausa se lee igual sobre el fondo liso y con puntos claros de la alerta detrás", async ({ page }) => {
  await abrir(page, "alerta");
  await page.addStyleTag({ content: SIN_AVISO_DE_DESARROLLO });
  await pausa(page).click();
  await page.mouse.move(0, 400);
  await page.locator("main canvas").evaluate((e) => ((e as HTMLElement).style.visibility = "hidden"));
  const liso = await contrasteDelIcono(page);
  // Lo peor que puede pasar detrás: todo del color del punto más claro. En pausa nada lo vuelve a pintar.
  await page.locator("main canvas").evaluate((e) => {
    const lienzo = e as HTMLCanvasElement;
    lienzo.style.visibility = "";
    const contexto = lienzo.getContext("2d")!;
    contexto.globalAlpha = 1;
    contexto.fillStyle = "#ffd696";
    contexto.fillRect(0, 0, lienzo.width, lienzo.height);
  });

  const conPuntos = await contrasteDelIcono(page);

  test.info().annotations.push({ type: "contraste", description: `liso ${liso.toFixed(2)}, puntos ${conPuntos.toFixed(2)}` });
  console.log(`Contraste del ícono de pausa: liso ${liso.toFixed(2)}:1, con puntos claros detrás ${conPuntos.toFixed(2)}:1`);
  expect(liso).toBeGreaterThanOrEqual(3);
  expect(conPuntos).toBeCloseTo(liso, 1);
});

test("el botón de pausa tiene fondo en «Ahora» y en la entrada sigue transparente", async ({ page }) => {
  await abrir(page, "alerta");
  await expect(pausa(page)).toHaveCSS("background-color", "rgb(9, 9, 13)");

  await page.goto("/vitrina/entrada?estado=entrar");
  await expect(pausa(page)).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
});

test("la pausa no se guarda en el navegador: al recargar, la esfera vuelve a moverse", async ({ page }) => {
  await abrir(page, "calma");
  await pausa(page).click();
  expect(await page.evaluate(() => [localStorage.length, sessionStorage.length, document.cookie])).toEqual([0, 0, ""]);

  await abrir(page, "calma");

  await expect(pausa(page)).toHaveAccessibleName("Pausar animación");
});
