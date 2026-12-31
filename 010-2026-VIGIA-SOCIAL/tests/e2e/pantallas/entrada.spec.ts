/**
 * E10: las pantallas de entrada en un navegador de verdad, sobre la vitrina (VIGIA_VITRINA=1). Teclado, tamaño de lo
 * que se toca, desborde, texto al 200 %, foco a la vista y «reducir movimiento».
 */
import { expect, type Locator, type Page, test } from "@playwright/test";
import { type Parametros, VARIANTES } from "../../../src/app/vitrina/entrada/escenarios.ficticio";

const ALTO_DE_BOTON = 52;
const LADO_MINIMO = 44;
const GROSOR_DE_FOCO = 3;
/** La que se ve con el título ya en su sitio. */
const DISTANCIA_TITULO_BOTONES = 20;
const ANCHOS = [375, 320] as const;
const ALTO = 812;

async function abrir(page: Page, parametros: Parametros) {
  await page.goto(`/vitrina/entrada?${new URLSearchParams(parametros as Record<string, string>)}`);
  // La esfera le pone medida al lienzo en un efecto: con eso, la página ya responde.
  await expect(page.locator("canvas")).toHaveAttribute("width", /\d+/);
}

/** Los botones de la pantalla, sin el de pausa (tiene sus pruebas en entrada-pausa.spec.ts). */
const ACCIONES = "main button:not([data-pausa])";
const titulo = (page: Page) => page.getByRole("heading", { level: 1 });
const boton = (page: Page, nombre: string) => page.getByRole("button", { name: nombre, exact: true });

async function conFocoVisible(destino: Locator) {
  await expect(destino).toBeFocused();
  const contorno = await destino.evaluate((el) => {
    const { outlineStyle, outlineWidth } = getComputedStyle(el);
    return { estilo: outlineStyle, grosor: Number.parseFloat(outlineWidth) };
  });
  expect(contorno).toEqual({ estilo: "solid", grosor: GROSOR_DE_FOCO });
}

/** Tabula hasta el botón y lo oprime, comprobando que se vea dónde está el foco. */
async function oprimir(page: Page, nombre: string, tabulaciones = 1) {
  for (let i = 0; i < tabulaciones; i += 1) await page.keyboard.press("Tab");
  await conFocoVisible(boton(page, nombre));
  await page.keyboard.press("Enter");
}

async function llegarA(page: Page, texto: string) {
  await expect(titulo(page)).toHaveText(texto);
  await conFocoVisible(titulo(page));
}

test.describe("solo con teclado", () => {
  test("de la primera vez hasta adentro", async ({ page }) => {
    await abrir(page, { estado: "primera" });
    await expect(page.locator("body")).toBeFocused();

    await oprimir(page, "¿Qué guarda Vigía?", 3);
    await llegarA(page, "Su cara y su huella no salen de su celular.");
    await oprimir(page, "Registrar este celular");
    await expect(boton(page, "Registrar este celular")).toHaveAttribute("aria-disabled", "true");
    await expect(boton(page, "Registrar este celular")).toBeFocused();
    await llegarA(page, "Listo. Este celular ya abre Vigía.");
    await oprimir(page, "Entrar");
    await llegarA(page, "Es usted. Un momento.");
    await expect(page.locator(ACCIONES)).toHaveCount(0);
  });

  test("falla dos veces, pide ayuda y vuelve", async ({ page }) => {
    await abrir(page, { estado: "entrar", resultado: "falla" });

    await oprimir(page, "Entrar con mi cara o huella", 2);
    await llegarA(page, "No pude confirmar que es usted.");
    await oprimir(page, "Intentar de nuevo");
    await expect(boton(page, "Intentar de nuevo")).toHaveAttribute("aria-disabled", "true");
    await llegarA(page, "No pude confirmar que es usted.");
    await oprimir(page, "Perdí o cambié de celular", 2);
    await llegarA(page, "Llame a IDC. Lo resolvemos con usted.");
    await oprimir(page, "Volver");
    await llegarA(page, "Soy Vigía. Cuido lo que dicen de usted.");
  });

  test("sin cliente solo se puede salir", async ({ page }) => {
    await abrir(page, { estado: "sin_cliente" });

    await oprimir(page, "Salir", 2);
    await llegarA(page, "Soy Vigía. Cuido lo que dicen de usted.");
  });
});

test("la espera se anuncia solo mientras el equipo pide la cara, sin verse", async ({ page }) => {
  await abrir(page, { estado: "entrar" });
  const region = page.getByRole("status");
  await expect(region).toHaveText("");

  await boton(page, "Entrar con mi cara o huella").click();

  await expect(region).toHaveText("Esperando a su equipo.");
  const caja = (await region.boundingBox())!;
  expect([caja.width, caja.height]).toEqual([1, 1]);
  await expect(region).toHaveText("");
});

test("sin código deja ir a entrar y no dice que el enlace no sirve", async ({ page }) => {
  await abrir(page, { estado: "enlace_sin_codigo" });

  await expect(titulo(page)).toHaveText("Abra otra vez el enlace que le envió IDC.");
  await expect(page.locator(ACCIONES)).toHaveText(["Ya tengo este celular registrado"]);
  expect(await page.locator("main").innerText()).not.toMatch(/no sirve/i);
});

// El aviso oculto va entre el título y los botones: no puede acercarlos.
for (const estado of ["entrar", "dentro", "enlace_sin_codigo"]) {
  test(`${estado}: sin párrafo, el título guarda su distancia de los botones`, async ({ page }) => {
    await abrir(page, { estado });

    const distancia = await page.getByRole("heading", { level: 1 }).evaluate(async (titulo) => {
      // El título entra moviéndose: a medio camino la distancia es otra.
      await Promise.all(titulo.getAnimations().map((animacion) => animacion.finished));
      const botones = titulo.parentElement?.lastElementChild;
      return Math.round((botones?.getBoundingClientRect().top ?? 0) - titulo.getBoundingClientRect().bottom);
    });

    expect(distancia).toBe(DISTANCIA_TITULO_BOTONES);
  });
}

test("mientras prepara solo se bloquea el botón del equipo, y lo que se dice se ve", async ({ page }) => {
  await abrir(page, { estado: "entrar", preparacion: "lenta" });

  await expect(boton(page, "Entrar con mi cara o huella")).toHaveAttribute("aria-disabled", "true");
  await expect(boton(page, "Perdí mi celular")).not.toHaveAttribute("aria-disabled", "true");
  const region = page.getByRole("status");
  await expect(region).toHaveText("Un momento, estoy preparando la entrada.");
  await expect(region).toBeInViewport();
  expect((await region.boundingBox())!.height).toBeGreaterThan(1);
});

/**
 * Textos que se salen de su caja o de la ventana. Debe salir vacío. Se mide dónde quedan las letras, no
 * `scrollHeight`: con la línea apretada de un título, los rasgos bajos sobresalen unos píxeles sin que se corte nada.
 */
function cortes(page: Page) {
  return page.evaluate(() => {
    const raiz = document.documentElement;
    const area = document.querySelector("main [data-desplazable]")!;
    const malos = [...area.querySelectorAll("h1, p, button")]
      .filter((el) => {
        const caja = el.getBoundingClientRect();
        const rango = document.createRange();
        rango.selectNodeContents(el);
        const letras = rango.getBoundingClientRect();
        const rasgos = Number.parseFloat(getComputedStyle(el).fontSize) * 0.15;
        const fueraDeSuCaja =
          letras.left < caja.left - 1 || letras.right > caja.right + 1 ||
          letras.top < caja.top - rasgos || letras.bottom > caja.bottom + rasgos;
        return fueraDeSuCaja || caja.left < 0 || caja.right > raiz.clientWidth || caja.top + area.scrollTop < 0;
      })
      .map((el) => `${el.tagName}: ${el.textContent}`);
    // Una palabra repartida en dos renglones también es un corte.
    for (const el of area.querySelectorAll("h1, p, button")) {
      const nodo = el.firstChild as Text;
      for (const palabra of nodo.data.matchAll(/\S+/g)) {
        const rango = document.createRange();
        rango.setStart(nodo, palabra.index);
        rango.setEnd(nodo, palabra.index + palabra[0].length);
        if (new Set([...rango.getClientRects()].map((r) => Math.round(r.top))).size > 1) malos.push(`partida: ${palabra[0]}`);
      }
    }
    const horizontal = Math.max(raiz.scrollWidth - raiz.clientWidth, area.scrollWidth - area.clientWidth);
    return { horizontal, malos };
  });
}

async function botonesGrandes(page: Page) {
  for (const uno of await page.locator(ACCIONES).all()) {
    await uno.evaluate((el) => el.scrollIntoView({ block: "center" }));
    const caja = (await uno.boundingBox())!;
    expect(caja.height).toBeGreaterThanOrEqual(ALTO_DE_BOTON);
    expect(caja.width).toBeGreaterThanOrEqual(LADO_MINIMO);
    await expect(uno).toBeInViewport({ ratio: 1 });
  }
}

const conEspera = VARIANTES.map((v) => ({ nombre: `${v.nombre} esperando`, parametros: { ...v.parametros, espera: "1" } }));
const enComputador = VARIANTES.map((v) => ({
  nombre: `${v.nombre} computador`,
  parametros: { ...v.parametros, equipo: "computador" },
}));
const TODAS = [...VARIANTES, ...enComputador];

for (const ancho of ANCHOS) {
  test.describe(`a ${ancho} px`, () => {
    test.use({ viewport: { width: ancho, height: ALTO } });

    for (const { nombre, parametros } of TODAS) {
      test(`${nombre}: botones grandes, sin desborde, también con el texto al 200 %`, async ({ page }) => {
        await abrir(page, parametros);
        await botonesGrandes(page);
        expect(await cortes(page)).toEqual({ horizontal: 0, malos: [] });
        const antes = await titulo(page).evaluate((el) => Number.parseFloat(getComputedStyle(el).fontSize));

        await page.evaluate(() => (document.documentElement.style.fontSize = "200%"));

        const despues = await titulo(page).evaluate((el) => Number.parseFloat(getComputedStyle(el).fontSize));
        expect(despues).toBeGreaterThan(antes * 1.5);
        expect(await cortes(page)).toEqual({ horizontal: 0, malos: [] });
        await botonesGrandes(page);
      });
    }
  });
}

test("fuera del lienzo de la esfera no hay atributos style", async ({ page }) => {
  for (const { parametros } of [...VARIANTES, ...conEspera]) {
    await abrir(page, parametros);
    await expect(page.locator("main [style]:not(canvas)")).toHaveCount(0);
  }
});

const lienzo = (page: Page) => page.locator("canvas").evaluate((el) => (el as HTMLCanvasElement).toDataURL());
const movimiento = (page: Page) =>
  page.evaluate(() => ({
    titulo: getComputedStyle(document.querySelector("h1")!).animationName === "none",
    boton: getComputedStyle(document.querySelector("main button:not([data-pausa])")!).transitionDuration === "0s",
  }));

test("con «reducir movimiento» nada se mueve", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await abrir(page, { estado: "primera" });

  expect(await movimiento(page)).toEqual({ titulo: true, boton: true });
  const antes = await lienzo(page);
  await page.waitForTimeout(500);
  expect(await lienzo(page)).toBe(antes);
});

test("sin pedirlo, el título entra y la esfera se mueve", async ({ page }) => {
  await abrir(page, { estado: "primera" });

  expect(await movimiento(page)).toEqual({ titulo: false, boton: false });
  const antes = await lienzo(page);
  await page.waitForTimeout(500);
  expect(await lienzo(page)).not.toBe(antes);
});

test("un motivo inventado en la dirección no se pinta", async ({ page }) => {
  await abrir(page, { estado: "sesion_cerrada", motivo: "revocada" });

  expect(await page.locator("main").innerText()).not.toContain("revocada");
  await expect(page.locator("main p")).toHaveText("Entre otra vez para seguir.");
});
