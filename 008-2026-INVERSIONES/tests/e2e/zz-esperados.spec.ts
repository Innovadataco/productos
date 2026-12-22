/**
 * E2E de los MOVIMIENTOS ESPERADOS (INV-SPEC-18 · F4, fase ROJO), contra la base e2e sembrada (tests/e2e/apoyo/sembrar-esperados.ts, que ESCRIBE en ella: el prefijo «zz-» lo hace correr
 * al final). Datos inventados. No lo corre el tdd-guide: lo corre el e2e-runner con la app levantada.
 *  /dividendos (solo el dueño): la sección «Esperado · estimado · no es caja» con la fila coherente (retención por confirmar, «calculado el …»), la vencida y la de dólares sin TRM;
 *    la fila de un decreto AJENO no se ve y el aviso cuenta el descarte; «Total proyectado, bruto» y las tarjetas son idénticos antes y después de sembrar los esperados.
 *  Hoja de /operar (`?especie=…#hoja`): dentro del plegable «Dividendos» aparece «Esperado» con sus etiquetas (chips) junto a la «Estimado» bruta; a lo sumo 5 cifras destacadas.
 *  A 375 px, en claro y en oscuro, en las dos pantallas, con los plegados cerrados y abiertos: sin scroll horizontal, contraste AA de la sección y del chip (≥ 4,5), toques de 44 px en
 *    el resumen; en /dividendos la tabla se vuelve tarjetas y el «Valor esperado» de cada fila queda DENTRO de la ventana sin desplazar; el aviso «puede cambiar…» no es un chip redondeado.
 *  Teclado: el resumen se alcanza y abre/cierra con Enter. Ningún texto da consejo (prohibidasEn). La familia no ve nada de esto.
 * Capturas solo con CAPTURAS_ESPERADOS (carpeta absoluta fuera del repo).
 */
import { isAbsolute } from "node:path";
import { expect, type Locator, type Page, type TestInfo } from "@playwright/test";
import { PROYECCION_TITULO, PROYECCION_TOTAL } from "../../src/app/dividendos/textos-dividendos";
import { emitirAccesoFamiliar } from "../../src/auth/familia";
import { NOTA_USD_SIN_CONVERTIR } from "../../src/datos-oficiales/decretos/moneda";
import { PROVISIONAL_SIN_TRM, RETENCION_POR_CONFIRMAR, TITULO_SECCION } from "../../src/esperados/textos";
import { prohibidasEn } from "../unit/operar/informe/lenguaje";
import { ajenosVigentes, CANTIDAD_AJENA_TEXTO, columnasNuevas, funcionNueva, prefijoCalculado, sembrarBaseEsperados, sembrarEsperados, textoNuevo, type BaseEsperados } from "./apoyo/sembrar-esperados";
import { bajoAA } from "./contraste-aa";
import { cifrasDestacadas } from "./cifras-hoja";
import { baseE2E, cerrarBaseE2E, sufijo } from "./cuentas";
import { enrolarEnPagina, iniciarSesion, pasarClave, test } from "./sesion";

const MOVIL = { width: 375, height: 812 };
const CAPTURAS = process.env.CAPTURAS_ESPERADOS;
const TOQUE_MIN = 43.5;
const desborde = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const sinConsejo = async (page: Page) => expect(prohibidasEn(await page.locator("main").innerText())).toEqual([]);

test.afterAll(async () => {
  await cerrarBaseE2E();
});

async function capturar(page: Page, info: TestInfo, nombre: string): Promise<void> {
  if (!CAPTURAS || !isAbsolute(CAPTURAS)) return;
  await page.screenshot({ path: `${CAPTURAS}/${nombre}-${info.project.name}.png`, fullPage: true });
}

/** Contraste WCAG entre el texto de un elemento y el primer fondo opaco de él o de sus ancestros. */
const contraste = (el: Locator) =>
  el.first().evaluate((nodo) => {
    const rgba = (c: string) => (c.match(/[\d.]+/g) ?? []).map(Number);
    const lum = ([r, g, b]: number[]) => {
      const f = (v: number) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
      return 0.2126 * f(r!) + 0.7152 * f(g!) + 0.0722 * f(b!);
    };
    let fondo: Element | null = nodo;
    while (fondo && (rgba(getComputedStyle(fondo).backgroundColor)[3] ?? 1) === 0) fondo = fondo.parentElement;
    const bg = fondo ? getComputedStyle(fondo).backgroundColor : getComputedStyle(document.body).backgroundColor;
    const [l1, l2] = [lum(rgba(getComputedStyle(nodo).color)), lum(rgba(bg))].sort((x, y) => y - x);
    return (l1! + 0.05) / (l2! + 0.05);
  });

const escapar = (t: string): string => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** La sección de esperados de /dividendos: el <section> cuyo h3 es el título. */
const seccionEsperados = (page: Page) => page.locator("section").filter({ has: page.getByRole("heading", { level: 3, name: TITULO_SECCION, exact: true }) });
/** Las filas de una especie en la tabla de esperados (con el plegable abierto). */
const filasDe = (seccion: Locator, nemo: string) => seccion.locator("tbody tr").filter({ hasText: nemo });
const totalProyectado = (page: Page) => page.locator(".tarjeta.total").filter({ hasText: PROYECCION_TOTAL }).locator(".grande");

async function abrirDetalle(seccion: Locator): Promise<void> {
  const detalle = seccion.locator("details");
  if ((await detalle.getAttribute("open")) === null) await detalle.locator("summary").click();
  await expect(detalle).toHaveAttribute("open", "");
}

async function sembrarTodo(info: TestInfo): Promise<BaseEsperados> {
  const base = await sembrarBaseEsperados(sufijo(info));
  await sembrarEsperados(base);
  return base;
}

// ───────────────────────── /dividendos ─────────────────────────
test.describe("/dividendos · la sección de esperados", () => {
  test("solo los esperados unidos a su decreto; el ajeno no se ve y el aviso lo cuenta; el total y las tarjetas no cambian", async ({ page }, info) => {
    await iniciarSesion(page, info, "dueno-esperados");
    const base = await sembrarBaseEsperados(sufijo(info));
    await page.goto("/dividendos?h=1a");
    const totalAntes = await totalProyectado(page).innerText();
    const tarjetasAntes = await page.locator(".g-tarj").innerText();
    const proyeccionAntes = await page.locator("section[aria-labelledby=t-proyeccion] .tarjeta.total").innerText();

    await sembrarEsperados(base);
    await page.goto("/dividendos?h=1a");
    const seccion = seccionEsperados(page);
    await expect(seccion).toHaveCount(1);
    await expect(seccion.getByRole("heading", { level: 3 })).toHaveText(TITULO_SECCION);
    await expect(seccion).toContainText(textoNuevo("NOTA_NO_ES_CAJA"));
    await expect(seccion).toContainText(textoNuevo("NOTA_DOS_CIFRAS"));
    await expect(seccion).toContainText(funcionNueva<[number]>("avisoDescartados")(await ajenosVigentes()));

    // La sección va antes de «Proyección de pagos».
    const titulos = await page.locator("main h3").allInnerTexts();
    expect(titulos.indexOf(TITULO_SECCION), `h3: ${titulos.join(" | ")}`).toBeGreaterThanOrEqual(0);
    expect(titulos.indexOf(TITULO_SECCION)).toBeLessThan(titulos.indexOf(PROYECCION_TITULO));

    // Nace cerrada; abierta trae las tres filas visibles de la especie y ninguna del decreto ajeno.
    await expect(seccion.locator("details")).not.toHaveAttribute("open", /.*/);
    await abrirDetalle(seccion);
    const tabla = seccion.getByRole("table");
    await expect(tabla.locator("thead th")).toHaveText([...columnasNuevas()]);
    const filas = filasDe(seccion, base.nemo);
    await expect(filas).toHaveCount(3);
    expect(await seccion.innerText(), "el esperado del decreto ajeno no debe verse").not.toContain(CANTIDAD_AJENA_TEXTO);

    // La coherente: retención por confirmar, cuándo se calculó, y nunca «neto».
    const coherente = filas.filter({ hasText: textoNuevo("ACCIONES_PUEDEN_CAMBIAR") }).filter({ hasNotText: NOTA_USD_SIN_CONVERTIR });
    await expect(coherente).toHaveCount(1);
    await expect(coherente).toContainText(RETENCION_POR_CONFIRMAR);
    await expect(coherente).toContainText(prefijoCalculado());
    // La vencida lo dice.
    await expect(filas.filter({ hasText: textoNuevo("ETIQUETA_VENCIDO") })).toHaveCount(1);
    // Los dólares sin TRM: bruto en dólares con su nota, «provisional: sin TRM» y nunca «$ 0».
    const enUsd = filas.filter({ hasText: NOTA_USD_SIN_CONVERTIR });
    await expect(enUsd).toHaveCount(1);
    await expect(enUsd).toContainText(PROVISIONAL_SIN_TRM);
    await expect(enUsd).toContainText("US$");
    expect(await enUsd.innerText()).not.toMatch(/\$ 0(?![\d.,])/);
    // Con la retención por confirmar ninguna fila de la especie llama neto al valor.
    expect(await tabla.locator("tbody").innerText()).not.toMatch(/neto/i);
    // Ninguna promesa de frescura diaria ni nombre de comando.
    expect(await seccion.innerText()).not.toMatch(/cada d[ií]a|diari[oa]|se actualiza solo|en tiempo real|recalcular-esperados|\bCLI\b|launchd|cargar/i);

    // Un esperado NO es caja: el total proyectado, las tarjetas y la proyección son los mismos.
    expect(await totalProyectado(page).innerText()).toBe(totalAntes);
    expect(await page.locator(".g-tarj").innerText()).toBe(tarjetasAntes);
    expect(await page.locator("section[aria-labelledby=t-proyeccion] .tarjeta.total").innerText()).toBe(proyeccionAntes);
    await sinConsejo(page);
    await capturar(page, info, "esperados-dividendos-escritorio");
  });

  test("con el teclado: el resumen se alcanza y se abre y se cierra con Enter", async ({ page }, info) => {
    await iniciarSesion(page, info, "dueno-esperados-teclado");
    await sembrarTodo(info);
    await page.goto("/dividendos");
    const seccion = seccionEsperados(page);
    const resumen = seccion.locator("summary");
    await expect(resumen).toHaveText(textoNuevo("VER_DETALLE_ESPERADOS"));
    await resumen.focus();
    await expect(resumen).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(seccion.locator("details")).toHaveAttribute("open", "");
    await page.keyboard.press("Enter");
    await expect(seccion.locator("details")).not.toHaveAttribute("open", /.*/);
  });

  for (const esquema of ["light", "dark"] as const) {
    test.describe(`a 375 px · ${esquema === "light" ? "claro" : "oscuro"}`, () => {
      test.use({ viewport: MOVIL, colorScheme: esquema });

      test("sin scroll horizontal; cada «Valor esperado» queda dentro de la ventana sin desplazar; contraste AA; chip ≥ 4,5; toque de 44 px; el aviso «puede cambiar» no es un chip", async ({ page }, info) => {
        await iniciarSesion(page, info, `dueno-esperados-movil-${esquema}`);
        const base = await sembrarTodo(info);
        await page.goto("/dividendos?h=1a");
        const seccion = seccionEsperados(page);
        await expect(seccion).toHaveCount(1);

        // Cerrado.
        expect(await desborde(page), "sin scroll horizontal (cerrado)").toBe(0);
        const cerrado = await bajoAA(seccion);
        expect(cerrado.revisados).toBeGreaterThanOrEqual(3);
        expect(cerrado.fallos, "contraste AA, cerrado").toEqual([]);
        expect((await seccion.locator("summary").boundingBox())!.height, "toque de 44 px").toBeGreaterThanOrEqual(TOQUE_MIN);

        // Abierto: tarjetas, no tabla que se desplaza.
        await abrirDetalle(seccion);
        const columnaValor = columnasNuevas()[2]!;
        const filas = filasDe(seccion, base.nemo);
        await expect(filas).toHaveCount(3);
        for (const [i, fila] of (await filas.all()).entries()) {
          await expect(fila.locator("td").first()).toHaveAttribute("data-label", /.+/);
          const valor = fila.locator(`td[data-label="${columnaValor}"]`);
          await expect(valor, `fila ${i}: «${columnaValor}»`).toBeVisible();
          const caja = await valor.evaluate((e) => { const r = e.getBoundingClientRect(); return { left: r.left, right: r.right, ancho: window.innerWidth }; });
          expect(caja.left, `fila ${i}: el valor empieza dentro de la ventana`).toBeGreaterThanOrEqual(0);
          expect(caja.right, `fila ${i}: el valor termina dentro de la ventana`).toBeLessThanOrEqual(caja.ancho);
        }
        expect(await desborde(page), "sin scroll horizontal (abierto)").toBe(0);
        const abierto = await bajoAA(seccion);
        expect(abierto.revisados, "abierto se revisan más textos").toBeGreaterThan(cerrado.revisados);
        expect(abierto.fallos, "contraste AA, abierto").toEqual([]);
        const chip = seccion.locator(".chip").first();
        await expect(chip, "las etiquetas son chips").toBeVisible();
        expect(await contraste(chip), "contraste del chip").toBeGreaterThanOrEqual(4.5);
        // «puede cambiar hasta la fecha ex»: una línea de texto, no un chip redondeado.
        const aviso = seccion.getByText(textoNuevo("ACCIONES_PUEDEN_CAMBIAR")).first();
        await expect(aviso).toBeVisible();
        const radio = await aviso.evaluate((e) => parseFloat(getComputedStyle(e).borderTopLeftRadius));
        expect(radio, "sin el radio de 999 de un chip").toBeLessThan(20);
        expect(await aviso.evaluate((e) => /chip/i.test(e.className))).toBe(false);
        await capturar(page, info, `esperados-dividendos-375-${esquema}`);
      });
    });
  }
});

// ───────────────────────── La hoja de /operar ─────────────────────────
const hoja = (page: Page) => page.locator("section#hoja");
const plegableDividendos = (page: Page) => hoja(page).locator("details[data-plegable=dividendos]");
const rotuloEsperado = (bloque: Locator) => bloque.locator("dt").filter({ hasText: new RegExp(`^${escapar(textoNuevo("ETIQUETA_ESPERADO_HOJA"))}$`) });

async function abrirHoja(page: Page, base: BaseEsperados): Promise<void> {
  await page.goto(`/operar?especie=${base.idEspecie}#hoja`);
  await expect(hoja(page).locator("[data-hoja]")).toBeVisible();
}

/** Abre, de afuera hacia adentro, todos los plegados visibles de la hoja. */
const abrirTodo = async (h: Locator) => {
  const cerrados = h.locator("details:not([open]) > summary:visible");
  for (let n = await cerrados.count(); n > 0; n = await cerrados.count()) await cerrados.first().click();
};

test.describe("hoja de /operar · el esperado dentro del plegable «Dividendos»", () => {
  test("«Esperado» junto a «Estimado», con sus etiquetas como chips y sin pasar de 5 cifras destacadas", async ({ page }, info) => {
    await iniciarSesion(page, info, "dueno-esperados-hoja");
    const base = await sembrarTodo(info);
    await abrirHoja(page, base);
    const h = hoja(page);
    // A la vista, sin abrir nada: el plegable cerrado y a lo sumo 5 cifras destacadas (el esperado no es una cifra grande).
    await expect(plegableDividendos(page)).not.toHaveAttribute("open", /.*/);
    const cifras = await cifrasDestacadas(h);
    expect(cifras.length, `a lo sumo 5 cifras a la vista: ${cifras.join(" | ")}`).toBeLessThanOrEqual(5);

    await plegableDividendos(page).locator("> summary").click();
    // El próximo en pesos: «Esperado» y «Estimado» en el mismo desglose, el valor, las etiquetas como chips y cuándo se calculó.
    const pesos = plegableDividendos(page).locator(`[data-decreto="${base.decretoFuturo.id}"]`);
    await expect(rotuloEsperado(pesos)).toHaveCount(1);
    await expect(pesos.locator("dt", { hasText: /^Estimado$/ })).toHaveCount(1);
    await expect(rotuloEsperado(pesos).locator("xpath=following-sibling::dd")).toContainText("500");
    await expect(pesos.locator(".hoja-chip", { hasText: RETENCION_POR_CONFIRMAR })).toHaveCount(1);
    await expect(pesos).toContainText(prefijoCalculado());
    await expect(plegableDividendos(page)).toContainText(textoNuevo("NOTA_HOJA_DOS_CIFRAS"));
    expect(await pesos.innerText(), "con la retención por confirmar nada dice neto").not.toMatch(/neto/i);
    // El de dólares sin TRM: dólares, su nota y «provisional», nunca «$ 0».
    const usd = plegableDividendos(page).locator(`[data-decreto="${base.decretoUsd.id}"]`);
    await expect(usd.locator(".hoja-chip", { hasText: PROVISIONAL_SIN_TRM })).toHaveCount(1);
    await expect(usd).toContainText(NOTA_USD_SIN_CONVERTIR);
    expect(await usd.innerText()).not.toMatch(/\$ 0(?![\d.,])/);
    // El decreto ajeno no aparece y nada da consejo.
    expect(await plegableDividendos(page).innerText()).not.toContain(CANTIDAD_AJENA_TEXTO);
    // Abrir el plegable no suma cifras destacadas: viven dentro de él.
    expect((await cifrasDestacadas(h)).length).toBeLessThanOrEqual(5);
    // Acotado al plegable «Dividendos»: la hoja trae el plegable «Recomendaciones de la IA» (anterior a F4), cuyo título dice «recomendaciones».
    expect(prohibidasEn(await plegableDividendos(page).innerText())).toEqual([]);
    await capturar(page, info, "esperados-hoja-escritorio");
  });

  test("con el teclado: el resumen de «Dividendos» se alcanza, abre con Enter y muestra «Esperado»", async ({ page }, info) => {
    await iniciarSesion(page, info, "dueno-esperados-hoja-teclado");
    const base = await sembrarTodo(info);
    await abrirHoja(page, base);
    const resumen = plegableDividendos(page).locator("> summary");
    await resumen.focus();
    await expect(resumen).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(plegableDividendos(page)).toHaveAttribute("open", "");
    await expect(rotuloEsperado(plegableDividendos(page).locator(`[data-decreto="${base.decretoFuturo.id}"]`))).toBeVisible();
  });

  for (const esquema of ["light", "dark"] as const) {
    test.describe(`a 375 px · ${esquema === "light" ? "claro" : "oscuro"}`, () => {
      test.use({ viewport: MOVIL, colorScheme: esquema });

      test("sin scroll horizontal, contraste AA, chip ≥ 4,5 y toques de 44 px, con los plegados cerrados y abiertos; a lo sumo 5 cifras", async ({ page }, info) => {
        await iniciarSesion(page, info, `dueno-esperados-hoja-movil-${esquema}`);
        const base = await sembrarTodo(info);
        await abrirHoja(page, base);
        const h = hoja(page);
        expect((await cifrasDestacadas(h)).length, "a lo sumo 5 cifras a la vista").toBeLessThanOrEqual(5);
        expect(await desborde(page), "sin scroll horizontal (cerrado)").toBe(0);
        const cerrado = await bajoAA(h);
        expect(cerrado.fallos, "contraste AA, cerrado").toEqual([]);
        for (const resumen of await h.locator(".hoja-plegados > details > summary").all()) expect((await resumen.boundingBox())!.height, "toque de 44 px").toBeGreaterThanOrEqual(TOQUE_MIN);

        await abrirTodo(h);
        const pesos = plegableDividendos(page).locator(`[data-decreto="${base.decretoFuturo.id}"]`);
        await expect(rotuloEsperado(pesos)).toBeVisible();
        expect(await desborde(page), "sin scroll horizontal (abierto)").toBe(0);
        const abierto = await bajoAA(h);
        expect(abierto.revisados, "abierto se revisan más textos").toBeGreaterThan(cerrado.revisados);
        expect(abierto.fallos, "contraste AA, abierto").toEqual([]);
        expect(await contraste(pesos.locator(".hoja-chip", { hasText: RETENCION_POR_CONFIRMAR })), "contraste del chip").toBeGreaterThanOrEqual(4.5);
        await capturar(page, info, `esperados-hoja-375-${esquema}`);
      });
    });
  }
});

// ───────────────────────── La familia ─────────────────────────
test.describe("la familia no ve esperados", () => {
  test("en /operar no hay hoja ni nada de los esperados en el HTML", async ({ page }, info) => {
    const base = await sembrarTodo(info);
    const cuenta = { email: `familiar-esperados-${sufijo(info)}@ejemplo.invalid`, clave: "clave-ficticia-familiar-esperados-e2e" };
    const { token } = await emitirAccesoFamiliar(baseE2E(), { email: cuenta.email, ahora: new Date() });
    await page.goto("about:blank");
    await page.goto(`/definir-clave#t=${token}&u=${encodeURIComponent(cuenta.email)}`);
    await page.getByLabel("Contraseña nueva").fill(cuenta.clave);
    await page.getByLabel("Repita la contraseña").fill(cuenta.clave);
    await page.getByRole("button", { name: "Definir contraseña" }).click();
    await expect(page.getByRole("main").getByRole("status")).toContainText("Contraseña definida");
    await pasarClave(page, cuenta, "/totp/enrolar");
    await enrolarEnPagina(page, cuenta);
    await page.goto(`/operar?especie=${base.idEspecie}`);
    const html = await page.content();
    expect(html).not.toMatch(/data-hoja=|hoja-selector/);
    for (const prohibido of [TITULO_SECCION, textoNuevo("NOTA_NO_ES_CAJA"), textoNuevo("NOTA_HOJA_DOS_CIFRAS"), prefijoCalculado()]) expect(html, prohibido).not.toContain(prohibido);
    expect(html).not.toContain(CANTIDAD_AJENA_TEXTO);
  });
});
