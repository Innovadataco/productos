/**
 * E2E de la HOJA DE VIDA de la acción en /operar (H10), contra la base e2e sembrada (tests/e2e/sembrar.ts y, desde su `beforeAll`, tests/e2e/sembrar-hoja.ts). Datos inventados.
 * Un estado por prueba: con datos (FICTA), sin posición (FICTH, en cero), datos insuficientes (FICTI sin cierres y FICTC con historia corta) y error de carga
 * (la tabla de los dividendos de Yahoo, que solo la hoja lee, se renombra un momento). Además:
 *  - el dueño la ve y la familia no (ni el selector, ni los datos, ni un 404: /operar sigue);
 *  - a 375 px, en claro y en oscuro: sin scroll horizontal, contraste AA con los plegados cerrados y abiertos, toques de 44 px, a lo sumo 5 cifras;
 *  - los casos de la gráfica de pendientes-hoja.md (react-reviewer HOJA-G) que se pueden medir con estos datos: marcas ≥ 24 × 24 en «Todo» y en «1M», tocar la
 *    marca (alternar, tocar fuera, Escape, teclado), la escisión junto al borde derecho en 1M y 3M sin scroll horizontal, los rótulos de costo y regla dentro de
 *    la gráfica y sin pisarse, una orden puesta en sábado que opera el lunes, contraste y colores forzados, «reducir movimiento», el cambio de acción con
 *    «1A» hacia una de historia corta, los estados (sin cierres, sin posición, sin regla, error con salida) y el selector que no mueve el del simulador;
 *  - las gráficas de otras pantallas conservan su CSS (el del origen/main) y no heredan nada de la hoja.
 * Las capturas a 375 px van a E2E_CAPTURAS si está definida (fuera del repo) o al directorio de resultados de Playwright.
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { expect, type Locator, type Page, type TestInfo } from "@playwright/test";
import { emitirAccesoFamiliar } from "../../src/auth/familia";
import { baseE2E, cerrarBaseE2E, sufijo } from "./cuentas";
import { DUENO_E2E } from "./base";
import { describirViolaciones, violacionesAxe } from "./apoyo/axe";
import { bajoAA } from "./contraste-aa";
import { cifrasDestacadas, UMBRAL_CIFRA_PX } from "./cifras-hoja";
import { sembrarHoja } from "./sembrar-hoja";
import { enrolarEnPagina, iniciarSesion, ipDePrueba, pasarClave, test } from "./sesion";

const MOVIL = { width: 375, height: 812 };
const NO_ENCONTRADA = "Especie no encontrada";
const hoja = (page: Page) => page.locator("section#hoja");
const desborde = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const idDe = async (nemo: string) => (await baseE2E().instrumento.findFirstOrThrow({ where: { nemotecnico: nemo }, select: { id: true } })).id;
const captura = (info: TestInfo, nombre: string) => (process.env["E2E_CAPTURAS"] ? `${process.env["E2E_CAPTURAS"]}/${nombre}` : info.outputPath(nombre));

/** Abre la hoja de una especie por la URL (`?especie=`) y espera a que esté pintada. */
async function abrir(page: Page, nemo: string): Promise<Locator> {
  await page.goto(`/operar?especie=${await idDe(nemo)}`);
  const h = hoja(page);
  await expect(h.locator("[data-hoja]")).toBeVisible();
  return h;
}

/** Abre, de afuera hacia adentro, todos los plegados visibles de la hoja. */
const abrirTodo = async (h: Locator) => {
  const cerrados = h.locator("details:not([open]) > summary:visible");
  for (let n = await cerrados.count(); n > 0; n = await cerrados.count()) await cerrados.first().click();
};

/** El texto visible. Los rótulos pequeños (RESULTADO TOTAL, COSTO PROMEDIO) los pone en mayúsculas el CSS: se comparan sin distinguir mayúsculas. */
const texto = async (l: Locator) => ((await l.innerText()) ?? "").replace(/\s+/g, " ").trim();

// La siembra de la hoja (FICTH y FICTJ, en cero) se hace aquí y no en sembrar.ts: sus órdenes las cuentan otras pantallas (plan.spec).
test.beforeAll(async () => {
  const dueno = await baseE2E().usuario.findUniqueOrThrow({ where: { email: DUENO_E2E.email }, select: { id: true } });
  await sembrarHoja(baseE2E(), dueno.id);
});

test.afterAll(async () => {
  await cerrarBaseE2E();
});

test.describe("con datos (FICTA)", () => {
  test("a la vista: la línea, dos cifras, la gráfica, tres renglones y el botón; seis plegados cerrados y en su orden; cada uno dice lo suyo", async ({ page }, info) => {
    await iniciarSesion(page, info, "dueno-hoja-datos");
    const h = await abrir(page, "FICTA");

    // A la vista, sin abrir nada.
    await expect(h.locator("[data-linea]")).toContainText("FICTA");
    expect(await texto(h.locator("[data-linea]"))).toMatch(/\$ [\d.]+,?\d* .*cierre del \d{1,2}-[a-z]{3}-\d{4}/);
    const resultado = h.locator("[data-cifra=resultado]");
    expect(await texto(resultado)).toMatch(/^resultado total [+−]?\$ [\d.]+/i);
    expect(await texto(resultado), "a la vista solo va el monto: ningún porcentaje del total").not.toMatch(/%/);
    expect(await texto(h.locator("[data-cifra=costo]"))).toMatch(/^costo promedio \$ 1\.000 sin comisiones · \$ 1\.00\d(?:,\d+)? con comisiones por acción · 100 acciones$/i);
    // H10-REV B2: una cifra es un dato destacado (un texto con dígitos en letra grande, fuera de los plegables), medido sobre lo pintado y no contando `data-cifra`.
    const cifras = await cifrasDestacadas(h);
    expect(cifras.length, `la medida no es vacía: ${cifras.join(" | ")}`).toBeGreaterThanOrEqual(3);
    expect(cifras.length, `a lo sumo 5 cifras a la vista: ${cifras.join(" | ")}`).toBeLessThanOrEqual(5);
    await expect(h.locator(".g-hoja .g-plot")).toBeVisible();
    // H10-REV B7: la variación lleva un texto oculto («sube», «baja» o «sin cambio»), fuera de la vista pero en el árbol (no display:none).
    const oculto = h.locator("[data-variacion] .sr");
    expect(await h.locator("[data-variacion]").count(), "FICTA tiene variación del día").toBe(1);
    expect(await oculto.count(), "y su texto oculto").toBe(1);
    expect(await oculto.textContent()).toMatch(/^(sube|baja|sin cambio)$/);
    expect(await oculto.evaluate((e) => ({ posicion: getComputedStyle(e).position, ancho: getComputedStyle(e).width, enElArbol: getComputedStyle(e).display !== "none" }))).toEqual({ posicion: "absolute", ancho: "1px", enElArbol: true });
    expect(await texto(h.locator("[data-renglon=dividendo]"))).toBe("Próximo dividendo: Sin decretos publicados");
    expect(await texto(h.locator("[data-renglon=plan]"))).toBe("Su plan: vender 50 acciones si el cierre queda por encima de $ 1.200");
    expect(await texto(h.locator("[data-renglon=proyeccion]"))).toMatch(/^Proyección 12 m: \$ [\d.]+ \(rango p5–p95: \$ [\d.]+ a \$ [\d.]+\)$/);
    await expect(h.getByRole("link", { name: "Simular operación" })).toBeVisible();

    // Seis plegados, cerrados y en su orden.
    const plegados = h.locator("details[data-plegable]");
    expect(await plegados.evaluateAll((l) => l.map((d) => d.getAttribute("data-plegable")))).toEqual(["historial", "dividendos", "comportamiento", "plan", "proyeccion", "recomendaciones"]);
    expect(await plegados.evaluateAll((l) => l.map((d) => (d as HTMLDetailsElement).open))).toEqual([false, false, false, false, false, false]);
    await expect(h.locator("details[data-plegable=historial] table")).toBeHidden();

    // Historial: la compra y el desglose del resultado total.
    await h.locator("details[data-plegable=historial] > summary").click();
    const historial = h.locator("details[data-plegable=historial]");
    await expect(historial.locator("tbody tr", { hasText: "Compra" })).toHaveCount(1);
    for (const r of ["Realizado", "No realizado", "Dividendos recibidos", "Comisiones", "Resultado total"]) await expect(historial.locator("dt").filter({ hasText: new RegExp(`^${r}$`) })).toBeVisible();
    // Dividendos: lo cobrado en 2024.
    await h.locator("details[data-plegable=dividendos] > summary").click();
    expect(await texto(h.locator("details[data-plegable=dividendos]"))).toMatch(/Pagado por año.*2024.*1 pago/);
    // Comportamiento y riesgo: los cinco rangos y la fila de riesgo.
    await h.locator("details[data-plegable=comportamiento] > summary").click();
    const comportamiento = h.locator("details[data-plegable=comportamiento]");
    await expect(comportamiento.locator("table").first().locator("tbody tr")).toHaveCount(5);
    await expect(comportamiento.locator("table").nth(1).locator("tbody tr")).toHaveCount(1);
    // Su plan: la regla vigente y la decisión de la excepción.
    await h.locator("details[data-plegable=plan] > summary").click();
    const plan = h.locator("details[data-plegable=plan]");
    expect(await texto(plan)).toContain("vender 50 acciones si el cierre queda por encima de $ 1.200");
    expect(await texto(plan)).toMatch(/No actuar \(excepción a la regla\) 43 acciones/);
    // Proyección y recomendaciones de la IA.
    await h.locator("details[data-plegable=proyeccion] > summary").click();
    expect(await texto(h.locator("details[data-plegable=proyeccion]"))).toMatch(/Según la historia, no es una predicción/);
    await expect(h.locator("details[data-plegable=proyeccion] .g-plot")).toBeVisible();
    await h.locator("details[data-plegable=recomendaciones] > summary").click();
    await expect(h.locator("details[data-plegable=recomendaciones] [data-vacio]")).toHaveText("Sin recomendaciones todavía");
  });

  test("H10-REV ALTO-1 · cada plegado conserva su marcador nativo (el triángulo): el resumen es un list-item con su viñeta y no un flex", async ({ page }, info) => {
    await iniciarSesion(page, info, "dueno-hoja-marcador");
    const h = await abrir(page, "FICTA");
    const resumenes = h.locator(".hoja-plegados > details > summary");
    expect(await resumenes.count()).toBe(6);
    const estilos = await resumenes.evaluateAll((l) => l.map((s) => ({ display: getComputedStyle(s).display, viñeta: getComputedStyle(s).listStyleType, marcador: getComputedStyle(s, "::marker").content })));
    for (const e of estilos) {
      expect(e.display, "el resumen es un list-item").toBe("list-item");
      expect(e.viñeta, "con su viñeta").not.toBe("none");
      expect(e.marcador, "y su marcador existe").not.toBe("none");
    }
  });

  test("H10-REV MEDIO-6 · accesibilidad sin axe (no está en el proyecto y no se instala): ningún span, div ni p sin role lleva aria-label o aria-labelledby, ni los rótulos de la gráfica llevan title; el deslizador, las marcas, el selector y «Ver» tienen nombre", async ({ page }, info) => {
    await iniciarSesion(page, info, "dueno-hoja-aria");
    const h = await abrir(page, "FICTA");
    const malos = (l: Locator) => l.evaluateAll((e) => e.map((x) => x.outerHTML.slice(0, 90)));
    expect(await malos(h.locator("span:not([role])[aria-label], div:not([role])[aria-label], p:not([role])[aria-label], span:not([role])[aria-labelledby]")), "aria-label en un elemento genérico").toEqual([]);
    expect(await h.locator(".g-hoja .g-nivel-texto").count(), "hay rótulos que revisar").toBeGreaterThanOrEqual(2);
    expect(await malos(h.locator(".g-hoja .g-nivel-texto[title]")), "title en un rótulo").toEqual([]);
    // Lo que sí debe tener nombre accesible: el deslizador, las marcas, el selector y el botón de «Ver».
    for (const l of [h.locator(".g-hoja [role=slider]"), h.locator(".g-hoja button.g-marca"), h.locator("select[name=especie]"), h.getByRole("button", { name: "Ver" })]) {
      for (const e of await l.all()) expect(await e.evaluate((x) => (x.getAttribute("aria-label") ?? x.getAttribute("aria-labelledby") ?? (x as HTMLElement).innerText ?? (x as HTMLInputElement).labels?.[0]?.textContent ?? "").trim()), "nombre accesible").not.toBe("");
    }
  });

  test("el selector de la hoja NO mueve el del simulador; «Simular operación» sí lo precarga", async ({ page }, info) => {
    await iniciarSesion(page, info, "dueno-hoja-simular");
    await page.goto("/operar");
    const sim = page.locator("#sim-especie");
    const porOmision = await sim.inputValue();
    // La especie de la hoja es otra que la primera del simulador (la que el simulador trae por omisión).
    const idB = (await idDe("FICTB")) === porOmision ? await idDe("FICTA") : await idDe("FICTB");
    const nemoB = idB === (await idDe("FICTB")) ? "FICTB" : "FICTA";
    // Elegir otra en la hoja (formulario GET: se envía sin JavaScript) deja el simulador donde estaba.
    await hoja(page).locator("select[name=especie]").selectOption(idB);
    await hoja(page).getByRole("button", { name: "Ver" }).click();
    await expect(page).toHaveURL(new RegExp(`\\?especie=${idB}#hoja$`));
    await expect(hoja(page).locator("[data-linea]")).toContainText(nemoB);
    expect(await page.locator("#sim-especie").inputValue()).toBe(porOmision);
    // El botón sí: lleva al simulador con FICTB.
    await hoja(page).getByRole("link", { name: "Simular operación" }).click();
    await expect(page).toHaveURL(new RegExp(`simular=${idB}#simulador$`));
    expect(await page.locator("#sim-especie").inputValue()).toBe(idB);
    await expect(page.locator("section#simulador")).toBeInViewport();
  });

  test("H10-REV MEDIO-1 · el selector dice la verdad: una especie fuera de la lista sale elegida (FICTD, sin cierres); sin hoja empieza en «Elija una acción» y «Ver» no envía vacío", async ({ page }, info) => {
    await iniciarSesion(page, info, "dueno-hoja-selector");
    const idD = await idDe("FICTD");
    const h = await abrir(page, "FICTD");
    const select = h.locator("select[name=especie]");
    const ofrecidas = await select.locator("option").evaluateAll((l) => l.map((o) => (o as HTMLOptionElement).value));
    expect(ofrecidas, "FICTD está en el selector").toContain(idD);
    expect(await select.inputValue(), "el selector muestra FICTD y no la primera de la lista").toBe(idD);
    expect(await select.locator("option:checked").textContent()).toBe("FICTD");
    // Sin hoja: la guía, «Elija una acción» elegida y deshabilitada, el campo requerido y «Ver» no navega.
    await page.goto("/operar");
    const vacio = hoja(page).locator("select[name=especie]");
    expect(await vacio.inputValue()).toBe("");
    expect(await vacio.locator("option").first().textContent()).toBe("Elija una acción");
    await expect(vacio.locator("option").first()).toBeDisabled();
    await expect(vacio).toHaveAttribute("required", "");
    await hoja(page).getByRole("button", { name: "Ver" }).click();
    await expect(page, "con el selector vacío el formulario no se envía").toHaveURL(/\/operar$/);
    expect(await vacio.evaluate((e) => (e as HTMLSelectElement).validity.valueMissing)).toBe(true);
  });

  test("sin JavaScript: el formulario GET y los plegados nativos funcionan, y la hoja va antes del simulador", async ({ page, browser }, info) => {
    await iniciarSesion(page, info, "dueno-hoja-sinjs");
    const sesion = await page.context().storageState();
    const ctx = await browser.newContext({ javaScriptEnabled: false, storageState: sesion, extraHTTPHeaders: { "cf-connecting-ip": ipDePrueba(info) } });
    try {
      const p = await ctx.newPage();
      await p.goto(`/operar?especie=${await idDe("FICTA")}`);
      const h = hoja(p);
      await expect(h.locator("[data-linea]")).toContainText("FICTA");
      const [yHoja, ySim] = [(await h.boundingBox())!.y, (await p.locator("section#simulador").boundingBox())!.y];
      expect(yHoja, "la hoja va antes del simulador").toBeLessThan(ySim);
      await h.locator("details[data-plegable=historial] > summary").click();
      await expect(h.locator("details[data-plegable=historial] table")).toBeVisible();
      await h.locator("select[name=especie]").selectOption(await idDe("FICTB"));
      await h.getByRole("button", { name: "Ver" }).click();
      await expect(p).toHaveURL(/\?especie=/);
      await expect(hoja(p).locator("[data-linea]")).toContainText("FICTB");
    } finally {
      await ctx.close();
    }
  });
});

test.describe("sin posición (FICTH, en cero) y los casos raros de la gráfica", () => {
  test("sin posición: el aviso, sin costo promedio, sin regla ni decretos, y lo realizado sigue en el resultado", async ({ page }, info) => {
    await iniciarSesion(page, info, "dueno-hoja-cerrada");
    const h = await abrir(page, "FICTH");
    expect(await texto(h.locator("[data-estado=sin-posicion]"))).toBe("Sin posición: ya no tiene acciones de FICTH.");
    expect(await texto(h.locator("[data-cifra=costo]"))).toMatch(/^costo promedio —$/i); // H10-REV B1: el aviso ya dice «Sin posición»; la cifra no lo repite
    expect(await texto(h.locator("[data-cifra=resultado]"))).toMatch(/^resultado total \$ 0/i);
    expect(await texto(h.locator("[data-renglon=plan]"))).toBe("Su plan: Sin regla para esta acción");
    expect(await texto(h.locator("[data-renglon=dividendo]"))).toBe("Próximo dividendo: Sin decretos publicados");
    await expect(h.locator("details[data-plegable]")).toHaveCount(6);
    await h.locator("details[data-plegable=historial] > summary").click();
    // 9 órdenes y la escisión dentro de la tabla.
    await expect(h.locator("details[data-plegable=historial] tbody tr")).toHaveCount(10);
    await expect(h.locator("details[data-plegable=historial] tbody tr", { hasText: "Escisión" })).toHaveCount(1);
    await expect(h.locator("details[data-plegable=comportamiento]")).toContainText("la especie ya no está en el portafolio");
  });

  test.describe("a 375 px con el dedo", () => {
    test.use({ viewport: MOVIL, hasTouch: true });

    test("las marcas miden al menos 24 × 24 en «Todo» y en «1M»; una escisión junto al borde derecho no ensancha la página en 1M ni en 3M; la orden puesta en sábado opera el lunes", async ({ page }, info) => {
      await iniciarSesion(page, info, "dueno-hoja-marcas");
      const h = await abrir(page, "FICTH");
      const rango = (k: string) => h.getByRole("button", { name: k, exact: true });
      const marcas = h.locator(".g-hoja .g-plot button.g-marca");
      for (const k of ["Todo", "1M", "3M", "6M", "1A"]) {
        await rango(k).click();
        await expect(rango(k)).toHaveAttribute("aria-pressed", "true");
        for (const m of await marcas.all()) {
          const caja = (await m.boundingBox())!;
          expect(caja.width, `marca en ${k}`).toBeGreaterThanOrEqual(23.5);
          expect(caja.height, `marca en ${k}`).toBeGreaterThanOrEqual(23.5);
        }
        expect(await desborde(page), `sin scroll horizontal en ${k}`).toBe(0);
      }
      // 1M y 3M tienen marcas y la escisión con su palabra, dentro de la gráfica.
      for (const k of ["1M", "3M"]) {
        await rango(k).click();
        expect(await marcas.count(), `hay marcas en ${k}`).toBeGreaterThan(0);
        const palabra = h.locator(".g-vertical-texto", { hasText: "escisión" });
        await expect(palabra).toBeVisible();
        const [p, g] = [(await palabra.boundingBox())!, (await h.locator(".g-hoja .g-plot").boundingBox())!];
        expect(p.x, `la palabra «escisión» empieza dentro de la gráfica (${k})`).toBeGreaterThanOrEqual(g.x - 1);
        expect(p.x + p.width, `y termina dentro (${k})`).toBeLessThanOrEqual(g.x + g.width + 1);
      }
      // La orden puesta el sábado 15-jun-2024 opera en la rueda del lunes 17-jun (la fecha de operación se deriva de la hora de la orden puesta): la tabla trae el lunes y ningún sábado.
      await rango("Todo").click();
      await h.locator(".g-hoja details.g-datos > summary").click();
      await expect(h.locator(".g-hoja details.g-datos table"), "la tabla de datos trae la fecha de operación: el lunes").toContainText("17-jun-2024");
      await expect(h.locator(".g-hoja details.g-datos table"), "ninguna operación queda en sábado").not.toContainText("15-jun-2024");
      await expect(h.locator(".g-plot button.g-marca[aria-label*='17-jun-2024']").first()).toBeAttached();
    });

    test("tocar una marca muestra su detalle; tocar la misma la alterna; tocar fuera la cierra; Escape también; un grupo dice cuántos hechos junta", async ({ page }, info) => {
      await iniciarSesion(page, info, "dueno-hoja-tocar");
      const h = await abrir(page, "FICTA");
      const marca = h.locator(".g-hoja .g-plot button.g-marca[data-tipo=compra]").first();
      const detalle = h.locator(".g-hoja .g-tip-marca");
      await marca.tap();
      await expect(detalle).toBeVisible();
      await expect(detalle).toContainText("Compra");
      await expect(detalle).toContainText("Cantidad");
      await marca.tap();
      await expect(detalle, "tocar la misma la alterna").toBeHidden();
      await marca.tap();
      await expect(detalle).toBeVisible();
      await page.locator("h2#t-hoja").tap();
      await expect(detalle, "tocar fuera la cierra").toBeHidden();
      await marca.tap();
      await expect(detalle).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(detalle, "Escape la cierra").toBeHidden();
      // Una rueda con varios hechos (FICTH: compra, compra y venta el mismo lunes) es UN grupo que dice cuántos son.
      const h2 = await abrir(page, "FICTH");
      const grupo = h2.locator(".g-hoja .g-plot button.g-marca[data-tipo=grupo]").first();
      await grupo.tap();
      await expect(h2.locator(".g-hoja .g-tip-marca")).toContainText("hechos");
      expect(await grupo.getAttribute("aria-label")).toMatch(/^\d+ hechos: /);
    });
  });

  test("teclado: Tab llega a las marcas con el foco visible y el detalle se abre con el foco; Escape lo cierra; cada marca nombra su tipo; el orden de Tab es el de la lectura", async ({ page }, info) => {
    await iniciarSesion(page, info, "dueno-hoja-teclado");
    const h = await abrir(page, "FICTH");
    const marca = h.locator(".g-hoja .g-plot button.g-marca").first();
    expect(await marca.getAttribute("aria-label")).toMatch(/compra|venta|hechos/i);
    // Con Tab desde el selector de rango, hasta caer en una marca (el foco con teclado sí es «visible»).
    await h.getByRole("button", { name: "Todo", exact: true }).focus();
    let enMarca = false;
    for (let i = 0; i < 12 && !enMarca; i += 1) {
      await page.keyboard.press("Tab");
      enMarca = await page.evaluate(() => document.activeElement?.classList.contains("g-marca") ?? false);
    }
    expect(enMarca, "Tab llega a una marca").toBe(true);
    expect(await page.evaluate(() => document.activeElement!.matches(":focus-visible"))).toBe(true);
    expect(await page.evaluate(() => getComputedStyle(document.activeElement!).outlineStyle)).not.toBe("none");
    await expect(h.locator(".g-hoja .g-tip-marca")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(h.locator(".g-hoja .g-tip-marca")).toBeHidden();
    // El orden de Tab: el selector de rango antes que las marcas, y estas antes que los datos de la gráfica.
    const orden = await h.evaluate((raiz) => {
      const n = (s: string) => [...raiz.querySelectorAll(s)];
      const todos = [...raiz.querySelectorAll("button, a[href], summary, select, [tabindex='0']")];
      return { rango: todos.indexOf(n(".g-hoja .g-selector .g-opcion")[0]!), marca: todos.indexOf(n(".g-hoja .g-plot button.g-marca")[0]!), datos: todos.indexOf(n(".g-hoja details.g-datos > summary")[0]!) };
    });
    expect(orden.rango).toBeLessThan(orden.marca);
    expect(orden.marca).toBeLessThan(orden.datos);
  });

  test("«reducir movimiento» y colores forzados: la gráfica se pinta sin animaciones y las marcas se ven", async ({ browser }, info) => {
    const contexto = await browser.newContext({ reducedMotion: "reduce", forcedColors: "active", viewport: MOVIL, extraHTTPHeaders: { "cf-connecting-ip": ipDePrueba(info) } });
    const page = await contexto.newPage();
    try {
      await iniciarSesion(page, info, "dueno-hoja-forzado");
      const h = await abrir(page, "FICTH");
      expect(await page.evaluate(() => matchMedia("(prefers-reduced-motion: reduce)").matches)).toBe(true);
      expect(await page.evaluate(() => matchMedia("(forced-colors: active)").matches)).toBe(true);
      await expect(h.locator(".g-hoja path.g-linea[data-serie]")).toBeVisible();
      expect(await page.evaluate(() => document.getAnimations().filter((a) => a.playState === "running").length), "ninguna animación corriendo").toBe(0);
      const marcas = h.locator(".g-hoja .g-plot button.g-marca");
      expect(await marcas.count()).toBeGreaterThan(0);
      expect(await marcas.first().evaluate((e) => getComputedStyle(e).color), "con colores forzados la marca usa un color del sistema, visible").not.toBe("rgba(0, 0, 0, 0)");
      expect(await desborde(page)).toBe(0);
    } finally {
      await contexto.close();
    }
  });
});

test.describe("datos insuficientes", () => {
  test("sin cierres (FICTD): el aviso y ninguna cifra inventada; la gráfica y la proyección lo dicen; el decreto próximo sí sale", async ({ page }, info) => {
    await iniciarSesion(page, info, "dueno-hoja-sincierres");
    const h = await abrir(page, "FICTD");
    expect(await texto(h.locator("[data-estado=datos-insuficientes]"))).toBe("Datos insuficientes: la acción no tiene cierres todavía.");
    expect(await texto(h.locator("[data-linea]"))).toBe("FICTD");
    expect(await texto(h.locator("[data-renglon=proyeccion]"))).toBe("Proyección 12 m: Datos insuficientes: faltan cierres de Yahoo para proyectar");
    await expect(h.locator(".g-hoja .g-plot")).toHaveCount(0);
    await expect(h.getByText("Sin cierres todavía para FICTD")).toBeVisible();
    expect(await texto(h.locator("[data-cifra=resultado]"))).not.toMatch(/\$ \d/);
    expect(await texto(h.locator("[data-renglon=dividendo]"))).toMatch(/^Próximo dividendo: \$ 37,91 por acción · ex \d{1,2}-[a-z]{3}-\d{4}$/);
    await expect(h.locator("details[data-plegable]")).toHaveCount(6);
    await h.locator("details[data-plegable=dividendos] > summary").click();
    expect(await texto(h.locator("details[data-plegable=dividendos]"))).toMatch(/Fuente: BVC/);
  });

  test("especie incompleta (FICTI): tiene precio, pero faltan movimientos por cargar y no se inventa el resultado", async ({ page }, info) => {
    await iniciarSesion(page, info, "dueno-hoja-incompleta");
    const h = await abrir(page, "FICTI");
    expect(await texto(h.locator("[data-estado=datos-insuficientes]"))).toBe("Datos insuficientes: faltan movimientos por cargar de la acción.");
    expect(await texto(h.locator("[data-cifra=resultado]"))).not.toMatch(/\$ \d/);
    expect(await texto(h.locator("[data-cifra=costo]"))).not.toMatch(/\$ \d/);
  });

  test("historia corta (FICTJ): hay precio, la proyección dice historia corta y los rangos que no alcanza quedan desactivados; elegir «1A» y cambiar de acción no rompe", async ({ page }, info) => {
    await iniciarSesion(page, info, "dueno-hoja-corta");
    let h = await abrir(page, "FICTA");
    await h.getByRole("button", { name: "1A", exact: true }).click();
    await expect(h.getByRole("button", { name: "1A", exact: true })).toHaveAttribute("aria-pressed", "true");
    // Cambiar de acción con el formulario de la hoja hacia una de historia corta.
    await h.locator("select[name=especie]").selectOption(await idDe("FICTJ"));
    await h.getByRole("button", { name: "Ver" }).click();
    h = hoja(page);
    await expect(h.locator("[data-linea]")).toContainText("FICTJ");
    expect(await texto(h.locator("[data-renglon=proyeccion]"))).toBe("Proyección 12 m: Datos insuficientes: la historia de precios es corta");
    await expect(h.getByRole("button", { name: "Todo", exact: true })).toHaveAttribute("aria-pressed", "true");
    for (const k of ["3M", "6M", "1A"]) await expect(h.getByRole("button", { name: k, exact: true })).toHaveAttribute("aria-disabled", "true");
    await expect(h.locator(".g-hoja .g-plot")).toBeVisible();
    await h.locator("details[data-plegable=comportamiento] > summary").click();
    await expect(h.locator("details[data-plegable=comportamiento]")).toContainText("ya no está en el portafolio");
  });
});

test.describe("estados de error", () => {
  test("una especie inválida o ajena: «Especie no encontrada», el selector sigue y /operar entero sigue", async ({ page }, info) => {
    await iniciarSesion(page, info, "dueno-hoja-nofound");
    for (const valor of ["no-es-un-id", "zzzzzzzzzzzzzzzzzzzzzzzzz", "a".repeat(400), "%3Cscript%3E", "cm0000000000000000000id01"]) {
      await page.goto(`/operar?especie=${valor}`);
      await expect(hoja(page).locator("[data-estado=no-encontrada]")).toContainText(NO_ENCONTRADA);
      await expect(hoja(page).locator("select[name=especie]")).toBeVisible();
      await expect(page.getByRole("heading", { level: 1, name: "Informe para operar" })).toBeVisible();
      await expect(page.locator("section#simulador")).toBeVisible();
    }
    await page.goto(`/operar?especie=${await idDe("FICTA")}&especie=${await idDe("FICTB")}`);
    await expect(hoja(page).locator("[data-estado=no-encontrada]")).toBeVisible();
  });

  test.describe("error de carga", () => {
    test.use({ erroresEsperados: [/operar-hoja|no se pudo leer la base|500/] });

    test("H10-REV MEDIO-2 · si la lectura de la hoja falla: el texto con su salida, sin el mensaje del sistema, y /operar sigue; «Reintentar» la carga cuando la base vuelve", async ({ page }, info) => {
      await iniciarSesion(page, info, "dueno-hoja-error");
      const id = await idDe("FICTA");
      const db = baseE2E();
      await db.$executeRawUnsafe('ALTER TABLE "dividendo_yahoo" RENAME TO "dividendo_yahoo_fuera"');
      try {
        await page.goto(`/operar?especie=${id}`);
        const e = hoja(page).locator("[data-estado=error]");
        await expect(e).toBeVisible();
        await expect(e).toHaveAttribute("role", "alert");
        await expect(e).toContainText("No se pudo cargar la hoja de vida");
        expect(await texto(e)).not.toMatch(/prisma|dividendo_yahoo|P20\d\d|postgres/i);
        await expect(page.getByRole("heading", { level: 1, name: "Informe para operar" })).toBeVisible();
        await expect(page.locator("section#simulador")).toBeVisible();
        await expect(e.getByRole("link", { name: "Volver al informe" })).toHaveAttribute("href", "/operar");
      } finally {
        await db.$executeRawUnsafe('ALTER TABLE "dividendo_yahoo_fuera" RENAME TO "dividendo_yahoo"');
      }
      await expect(hoja(page).getByRole("link", { name: "Reintentar" })).toHaveAttribute("href", `/operar?especie=${id}&reintento=1#hoja`);
      await hoja(page).getByRole("link", { name: "Reintentar" }).click();
      await expect(hoja(page).locator("[data-hoja]"), "la hoja carga cuando la base vuelve").toBeVisible({ timeout: 20_000 });
      await expect(hoja(page).locator("[data-estado=error]")).toHaveCount(0);
      // H10-REV MEDIO-2: el reintento recarga y se queda en la hoja (no vuelve arriba del informe).
      await expect(page).toHaveURL(new RegExp(`\\?especie=${id}&reintento=1#hoja$`));
      await expect(hoja(page), "la hoja queda a la vista tras reintentar").toBeInViewport();
      await expect(hoja(page).locator("h2#t-hoja")).toBeInViewport();
    });
  });
});

test.describe("el dueño la ve y la familia no", () => {
  test("la familia no recibe la hoja ni el selector, aunque pida `?especie=`; /operar le sigue saliendo en solo lectura", async ({ page }, info) => {
    const correo = `familiar-hoja-${sufijo(info)}@ejemplo.invalid`;
    const cuenta = { email: correo, clave: "clave-ficticia-familiar-e2e" };
    const { token } = await emitirAccesoFamiliar(baseE2E(), { email: cuenta.email, ahora: new Date() });
    await page.goto("about:blank");
    await page.goto(`/definir-clave#t=${token}&u=${encodeURIComponent(cuenta.email)}`);
    await page.getByLabel("Contraseña nueva").fill(cuenta.clave);
    await page.getByLabel("Repita la contraseña").fill(cuenta.clave);
    await page.getByRole("button", { name: "Definir contraseña" }).click();
    await expect(page.getByRole("main").getByRole("status")).toContainText("Contraseña definida");
    await pasarClave(page, cuenta, "/totp/enrolar");
    await enrolarEnPagina(page, cuenta);
    const id = await idDe("FICTA");
    const respuesta = await page.goto(`/operar?especie=${id}`);
    expect(respuesta?.status()).toBe(200);
    await expect(page.getByRole("heading", { level: 1, name: "Informe para operar" })).toBeVisible();
    await expect(page.locator(".solo-lectura")).toHaveText("Solo lectura");
    await expect(page.locator("section#hoja, [data-selector-hoja], [data-hoja]")).toHaveCount(0);
    const html = await page.content();
    expect(html, "ni un dato de la hoja viaja a la familia").not.toMatch(/Hoja de vida|data-hoja=|hoja-selector|Simular operación/);
    expect(html).not.toContain(`simular=${id}`);
    await expect(page.locator("form[method]")).toHaveCount(0);
  });
});

for (const tema of ["light", "dark"] as const) {
  test.describe(`a 375 px · ${tema === "light" ? "claro" : "oscuro"}`, () => {
    test.use({ viewport: MOVIL, colorScheme: tema });

    test("sin scroll horizontal, contraste AA y toques de 44 px, con los plegados cerrados y abiertos; las rótulos de costo y regla dentro de la gráfica y sin pisarse", async ({ page }, info) => {
      await iniciarSesion(page, info, `dueno-hoja-movil-${tema}`);
      const h = await abrir(page, "FICTA");
      // A la vista: al llegar a la hoja POR SU ANCLA (el formulario y los enlaces llevan a #hoja), la línea, las dos cifras y la gráfica caben en la primera pantalla y el
      // título no queda bajo las barras fijas. H10-REV B3: no se pisa el desplazamiento del ancla con un scrollTo propio; se espera a que el navegador lo asiente y se mide donde cayó.
      await page.goto(`/operar?especie=${await idDe("FICTA")}#hoja`);
      await expect.poll(() => page.evaluate(() => window.scrollY), { message: "el ancla #hoja desplaza la página" }).toBeGreaterThan(0);
      await expect.poll(async () => {
        const antes = await page.evaluate(() => window.scrollY);
        await page.waitForTimeout(250);
        return (await page.evaluate(() => window.scrollY)) === antes;
      }, { message: "el desplazamiento del ancla se asienta" }).toBe(true);
      // Lo que tapan las barras que se quedan pegadas arriba: el reloj de la bolsa (pegado, 56 a 64 px). Con menos de 768 px el encabezado ya no se queda pegado (K: solo el reloj), así que a 375 px lo reservado es el reloj.
      const reservado = await page.evaluate(() => Math.max(0, ...[...document.querySelectorAll("body *")]
        .filter((e) => ["fixed", "sticky"].includes(getComputedStyle(e).position) && e.getBoundingClientRect().top >= 0 && e.getBoundingClientRect().top <= 100 && e.getBoundingClientRect().width > 100)
        .map((e) => e.getBoundingClientRect().bottom)));
      expect(reservado, "hay una barra pegada que medir (el reloj, sin el encabezado)").toBeGreaterThanOrEqual(56);
      expect(reservado, "a 375 px el encabezado no queda pegado: solo el reloj").toBeLessThanOrEqual(64.5);
      const seccion = (await h.boundingBox())!;
      expect(seccion.y, `la hoja no queda bajo las barras pegadas (que miden ${reservado} px)`).toBeGreaterThanOrEqual(reservado - 12);
      expect(seccion.y, "ni con un hueco enorme sobre su título: el ancla la deja justo bajo las barras").toBeLessThanOrEqual(reservado + 64);
      const alto = MOVIL.height;
      for (const l of [h.locator("[data-linea]"), h.locator("[data-cifra=resultado]"), h.locator("[data-cifra=costo]"), h.locator(".g-hoja .g-selector")]) {
        const caja = (await l.boundingBox())!;
        expect(caja.y, "empieza dentro de la ventana, no bajo las barras").toBeGreaterThanOrEqual(reservado - 1);
        expect(caja.y + caja.height, "va en la primera pantalla de la hoja").toBeLessThanOrEqual(alto);
      }
      const cifras = await cifrasDestacadas(h);
      expect(cifras.length, `a lo sumo 5 cifras a la vista (un dato destacado = un número en letra de ${UMBRAL_CIFRA_PX} px o más): ${cifras.join(" | ")}`).toBeLessThanOrEqual(5);
      // Capturas: la primera pantalla tal como cae el ancla y los seis plegados cerrados (con su triángulo).
      await page.screenshot({ path: captura(info, `hoja-375-${tema}-ancla-primera-pantalla.png`) });
      await h.locator(".hoja-plegados").screenshot({ path: captura(info, `hoja-375-${tema}-plegados.png`) });
      await page.screenshot({ path: captura(info, `hoja-375-${tema}-cerrado.png`), fullPage: true });
      expect(await desborde(page), "sin scroll horizontal (cerrado)").toBe(0);
      const cerrado = await bajoAA(h);
      expect(cerrado.revisados).toBeGreaterThanOrEqual(15);
      expect(cerrado.fallos, "contraste AA, cerrado").toEqual([]);
      // Toques: el botón del simulador, el «Ver» y cada resumen de plegado, de al menos 44 px.
      for (const l of [h.getByRole("link", { name: "Simular operación" }), h.getByRole("button", { name: "Ver" }), ...(await h.locator(".hoja-plegados > details > summary").all())]) {
        expect((await l.boundingBox())!.height, "toque de 44 px").toBeGreaterThanOrEqual(43.5);
      }
      // Los rótulos de costo y de regla: dentro de la gráfica y uno sin pisar al otro.
      const plot = (await h.locator(".g-hoja .g-plot").boundingBox())!;
      const rotulos = await h.locator(".g-hoja .g-nivel-texto").all();
      expect(rotulos.length).toBeGreaterThanOrEqual(2);
      const cajas = await Promise.all(rotulos.map(async (r) => (await r.boundingBox())!));
      for (const c of cajas) {
        expect(c.x).toBeGreaterThanOrEqual(plot.x - 1);
        expect(c.x + c.width).toBeLessThanOrEqual(plot.x + plot.width + 1);
      }
      for (let i = 0; i < cajas.length; i += 1) for (let j = i + 1; j < cajas.length; j += 1) {
        const [a, b] = [cajas[i]!, cajas[j]!];
        const seTocan = a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
        expect(seTocan, `los rótulos ${i} y ${j} no se pisan`).toBe(false);
      }
      // Todo abierto: tampoco hay scroll horizontal y el contraste sigue.
      await abrirTodo(h);
      expect(await desborde(page), "sin scroll horizontal (abierto)").toBe(0);
      const abierto = await bajoAA(h);
      expect(abierto.revisados, "abierto se revisan más textos").toBeGreaterThan(cerrado.revisados + 30);
      expect(abierto.fallos, "contraste AA, abierto").toEqual([]);
      await page.screenshot({ path: captura(info, `hoja-375-${tema}-abierto.png`), fullPage: true });
    });
  });
}

test.describe("H10-REV MEDIO-5 · las cifras grandes", () => {
  test.use({ viewport: MOVIL });
  for (const ancho of [320, 375]) {
    test(`a ${ancho} px, un monto ficticio de 9 dígitos en cada cifra: el número cabe en su caja, las cajas no se tocan y la página no se ensancha`, async ({ page }, info) => {
      await iniciarSesion(page, info, `dueno-hoja-cifras-${ancho}`);
      await page.setViewportSize({ width: ancho, height: MOVIL.height });
      const h = await abrir(page, "FICTA");
      // Montos INVENTADOS de 9 dígitos puestos en las dos cifras (lo que se mide es el CSS, no el dato).
      await h.locator("[data-cifra=resultado] .hoja-cifra").evaluate((e) => { e.textContent = "+$ 123.456.789"; });
      await h.locator("[data-cifra=costo] .hoja-cifra").evaluate((e) => { e.textContent = "$ 987.654.321"; });
      const m = await h.evaluate((raiz) => {
        const medir = (id: string) => {
          const caja = raiz.querySelector(`[data-cifra=${id}]`)!;
          const numero = caja.querySelector(".hoja-cifra")!;
          const rango = document.createRange();
          rango.selectNodeContents(numero);
          const r = (x: DOMRect) => ({ left: x.left, right: x.right, top: x.top, bottom: x.bottom });
          return { caja: r(caja.getBoundingClientRect()), texto: r(rango.getBoundingClientRect()) };
        };
        return { resultado: medir("resultado"), costo: medir("costo") };
      });
      const seTocan = (a: { left: number; right: number; top: number; bottom: number }, b: typeof a) => a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5;
      for (const [nombre, c] of Object.entries(m)) {
        expect(c.texto.left, `${nombre}: el número empieza dentro de su caja`).toBeGreaterThanOrEqual(c.caja.left - 0.5);
        expect(c.texto.right, `${nombre}: el número termina dentro de su caja`).toBeLessThanOrEqual(c.caja.right + 0.5);
      }
      expect(seTocan(m.resultado.caja, m.costo.caja), "las cajas de las dos cifras no se tocan").toBe(false);
      expect(seTocan(m.resultado.texto, m.costo.texto), "los números no se pisan").toBe(false);
      expect(await desborde(page), "sin scroll horizontal").toBe(0);
      await h.locator(".hoja-cifras").screenshot({ path: captura(info, `hoja-${ancho}-cifras-9-digitos.png`) });
    });
  }
});

test.describe("el costo promedio con las dos cifras en una línea (frente simulador-costo)", () => {
  test.use({ viewport: MOVIL });
  for (const ancho of [320, 375]) {
    test(`a ${ancho} px la línea no desborda, cada cifra va con su rótulo y, si parte, lo hace en el «·»`, async ({ page }, info) => {
      await iniciarSesion(page, info, `dueno-hoja-costo-dos-${ancho}`);
      await page.setViewportSize({ width: ancho, height: MOVIL.height });
      const h = await abrir(page, "FICTA");
      const linea = h.locator("[data-cifra=costo] .hoja-cifra");
      const sin = linea.locator("[data-costo=sin]");
      const con = linea.locator("[data-costo=con]");
      // Las dos cifras con su rótulo en el texto (el lector de pantalla las lee con él, no como dos números sueltos).
      expect(await texto(sin)).toMatch(/^\$ 1\.000 sin comisiones ·$/);
      expect(await texto(con)).toMatch(/^\$ 1\.00\d(?:,\d+)? con comisiones$/);
      // Cada bloque cabe en la pantalla y en UNA línea (no se parte por dentro); la página no se ensancha.
      const medidas = await linea.evaluate((el, ancho) => {
        const rects = (e: Element) => [...e.getClientRects()].map((r) => ({ left: r.left, right: r.right, top: r.top }));
        const [a, b] = [el.querySelector("[data-costo=sin]")!, el.querySelector("[data-costo=con]")!];
        return { sin: rects(a), con: rects(b), ancho, caja: el.getBoundingClientRect().right };
      }, ancho);
      for (const [nombre, r] of [["sin", medidas.sin], ["con", medidas.con]] as const) {
        expect(r.length, `${nombre}: una sola línea`).toBe(1);
        expect(r[0]!.left, `${nombre}: dentro de la pantalla (izquierda)`).toBeGreaterThanOrEqual(-0.5);
        expect(r[0]!.right, `${nombre}: dentro de la pantalla (derecha)`).toBeLessThanOrEqual(ancho + 0.5);
      }
      expect(await desborde(page), "sin scroll horizontal").toBe(0);
      // Si la segunda baja, queda debajo de la primera (el corte es el «·» que cierra la primera); si no, van en la misma línea.
      const baja = medidas.con[0]!.top > medidas.sin[0]!.top + 1;
      expect(baja ? medidas.con[0]!.left <= medidas.sin[0]!.left + 1 : medidas.con[0]!.left >= medidas.sin[0]!.right - 1).toBe(true);
      await h.locator(".hoja-cifras").screenshot({ path: captura(info, `hoja-${ancho}-costo-dos-cifras.png`) });
    });
  }
});

test.describe("las gráficas de otras pantallas no cambian", () => {
  const RUTA_CSS = "008-2026-INVERSIONES/src/app/_graficas/graficas.css";
  /** Las declaraciones de una regla de un CSS (lo mismo que lee tests/unit/operar/hoja/apoyo-css.ts). */
  const reglas = (css: string, selector: string): string => {
    const limpio = css.replace(/\/\*[\s\S]*?\*\//g, "");
    return [...limpio.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => m[1]!.split(",").some((s) => s.trim() === selector)).map((m) => m[2]!.replace(/\s+/g, " ").trim()).join(" | ");
  };

  test("el CSS base de la gráfica de tiempo es el de main (la hoja solo agrega `.g-fino` y lo suyo) y el tablero, las proyecciones y los datos oficiales no traen nada de la hoja", async ({ page }, info) => {
    const actual = readFileSync("src/app/_graficas/graficas.css", "utf8");
    let origen: string | null = null;
    try {
      origen = execFileSync("git", ["show", `origin/main:${RUTA_CSS}`], { encoding: "utf8", cwd: process.cwd(), stdio: ["ignore", "pipe", "ignore"] });
    } catch {
      origen = null;
    }
    expect(origen, "origin/main debe estar disponible para comparar el CSS").not.toBeNull();
    for (const s of [".g-figura", ".g-marco", ".g-plot", ".g-linea", ".g-svg", ".g-grid", ".g-tick-y", ".g-eje-x", ".g-tip", ".g-leyenda", ".g-selector", ".g-opcion", ".g-banda", ".g-datos"]) {
      expect(reglas(actual, s), `la regla ${s} es la de main`).toBe(reglas(origen!, s));
    }
    await iniciarSesion(page, info, "dueno-hoja-otras");
    for (const ruta of ["/", "/proyecciones", "/datos-oficiales"]) {
      await page.goto(ruta);
      const figura = page.locator("figure.g-figura").first();
      await expect(figura, `${ruta} pinta su gráfica`).toBeVisible();
      await expect(page.locator("figure.g-figura.g-fino, .g-hoja, section#hoja"), `${ruta} no hereda la hoja`).toHaveCount(0);
      const trazo = await page.locator("path.g-linea").first().evaluate((e) => getComputedStyle(e).strokeWidth).catch(() => "");
      if (trazo !== "") expect(parseFloat(trazo), `${ruta}: la línea conserva su grosor`).toBeGreaterThanOrEqual(1.5);
    }
    // La hoja sí usa la línea delgada.
    const h = await abrir(page, "FICTA");
    const fino = parseFloat(await h.locator("path.g-linea").first().evaluate((e) => getComputedStyle(e).strokeWidth));
    await page.goto("/");
    const normal = parseFloat(await page.locator("path.g-linea").first().evaluate((e) => getComputedStyle(e).strokeWidth));
    expect(fino).toBeLessThan(normal);
  });
});

test.describe("accesibilidad con axe-core · a 375 px", () => {
  test.use({ viewport: MOVIL });

  test("la hoja de la acción, con los plegados cerrados y abiertos, no tiene violaciones serious ni critical", async ({ page }, info) => {
    await iniciarSesion(page, info, "dueno-hoja-axe");
    const h = await abrir(page, "FICTA");
    const cerrados = await violacionesAxe(page);
    expect(cerrados, `axe, plegados cerrados:\n${describirViolaciones(cerrados)}`).toEqual([]);
    await abrirTodo(h);
    const abiertos = await violacionesAxe(page);
    expect(abiertos, `axe, plegados abiertos:\n${describirViolaciones(abiertos)}`).toEqual([]);
  });
});
