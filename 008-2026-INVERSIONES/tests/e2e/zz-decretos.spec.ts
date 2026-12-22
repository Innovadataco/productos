/**
 * E2E del formulario de decretos de dividendo (D1, /edicion/decretos), contra la base e2e sembrada (tests/e2e/sembrar.ts):
 *  - el dueño guarda un decreto ficticio de 2 cuotas: aparece en el historial como Vigente, con «Por» y su referencia; la base
 *    guarda al dueño como autor de cada versión;
 *  - cambia el valor de la cuota 1 (con «Editar»): aparece la v2 Vigente, la v1 queda «Reemplazada el …» y la cuota 2 no se toca;
 *  - anula la cuota 2: el botón «Anular» no se activa sin nota; con nota aparece la versión «Anulada» con su nota;
 *  - la familia: /edicion/decretos y el índice /edicion le dan 404 y POST /api/decretos, 403, sin cambiar la base;
 *  - a 375 px, en claro y en oscuro: sin desborde y los botones y los chips se leen (AA);
 *  - el tablero ya no muestra «Dividendos que vienen»; ningún texto pasa el detector de lenguaje de consejo (prohibidasEn).
 * Este archivo ESCRIBE en la base e2e (decretos, cargas y filas crudas): el prefijo «zz-» lo hace correr al final. Cada prueba crea
 * su propia especie ficticia. El anuncio es de hace unos días (un anuncio de mañana se rechaza); las fechas ex y de pago, de 2027.
 * Datos inventados. NO lo corre el tdd-guide: lo corre el e2e-runner con la app y la base e2e arriba.
 */
import { expect, type Locator, type Page, type TestInfo } from "@playwright/test";
import { emitirAccesoFamiliar } from "../../src/auth/familia";
import { MENSAJE_SOLO_LECTURA } from "../../src/auth/respuestas";
import { prohibidasEn } from "../unit/operar/informe/lenguaje";
import { hoyEnBogotaIso } from "./base";
import { baseE2E, cerrarBaseE2E, sufijo } from "./cuentas";
import { enrolarEnPagina, iniciarSesion, pasarClave, test } from "./sesion";

const MOVIL = { width: 375, height: 812 };
const hace = (dias: number): string => hoyEnBogotaIso(new Date(Date.now() - dias * 86_400_000));
const desborde = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const historial = (page: Page) => page.getByRole("region", { name: "Historial de versiones" });
const fila = (page: Page, etiqueta: string) => historial(page).locator("tbody tr").filter({ hasText: etiqueta });

test.afterAll(async () => {
  await cerrarBaseE2E();
});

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

/** Una especie ficticia propia de la prueba; devuelve su nemotécnico (mayúsculas y números, como lo exige el decreto). */
async function crearEspecie(info: TestInfo): Promise<string> {
  const nemo = `ZD${sufijo(info).replace(/[^a-z0-9]/g, "").slice(-8).toUpperCase()}`;
  await baseE2E().instrumento.create({ data: { tipo: "ACCION", nemotecnico: nemo, nombre: "Especie ficticia de decretos" } });
  return nemo;
}

/** Escribe en el formulario un decreto de 2 cuotas y lo guarda; vuelve con «Guardada». */
async function registrarDosCuotas(page: Page, nemo: string, referencia: string): Promise<void> {
  await page.goto("/edicion/decretos");
  await page.getByLabel("Especie", { exact: true }).selectOption(nemo);
  await page.getByLabel("Fecha de anuncio", { exact: true }).fill(hace(3));
  await page.getByLabel("Referencia oficial", { exact: true }).fill(referencia);
  await page.getByLabel("Valor por acción, cuota 1", { exact: true }).fill("$ 44");
  await page.getByLabel("Fecha ex, cuota 1", { exact: true }).fill("2027-03-15");
  await page.getByLabel("Fecha de pago, cuota 1", { exact: true }).fill("2027-03-29");
  await page.getByRole("button", { name: "Agregar cuota", exact: true }).click();
  await page.getByLabel("Valor por acción, cuota 2", { exact: true }).fill("48,5");
  await page.getByLabel("Fecha ex, cuota 2", { exact: true }).fill("2027-12-14");
  await page.getByLabel("Fecha de pago, cuota 2", { exact: true }).fill("2027-12-28");
  await page.getByRole("button", { name: "Guardar como versión nueva", exact: true }).click();
  await expect(page).toHaveURL(/\/edicion\/decretos\?guardada=1$/);
  await expect(page.getByRole("status").filter({ hasText: /^(Guardada|Sin cambios)/ })).toHaveText("Guardada");
}

/** El autor de una versión es un dueño y el mismo que cargó su fila cruda (cada prueba entra con su propia cuenta). */
async function autorDueno(registradoPorId: string | null, filaFuenteId: string): Promise<[string, string | null]> {
  const db = baseE2E();
  const autor = registradoPorId === null ? null : await db.usuario.findUnique({ where: { id: registradoPorId }, select: { rol: true } });
  const fila = await db.filaFuente.findUniqueOrThrow({ where: { id: filaFuenteId }, select: { primeraCarga: { select: { cargadoPorId: true } } } });
  return [autor?.rol ?? "NADIE", registradoPorId === fila.primeraCarga.cargadoPorId ? registradoPorId : null];
}

test.describe("el dueño registra, corrige y anula decretos", () => {
  test("guarda un decreto de 2 cuotas: queda Vigente en el historial, con «Por» y el autor en la base", async ({ page }, info) => {
    await iniciarSesion(page, info, "dueno-decretos");
    const nemo = await crearEspecie(info);
    await registrarDosCuotas(page, nemo, `sfc:ficticio-e2e-${sufijo(info).replace(/[^a-z0-9]/g, "").slice(-8)}`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Decretos de dividendos");
    for (const [cuota, valor, ex] of [[1, "$ 44", "15-mar-2027"], [2, "$ 48,5", "14-dic-2027"]] as const) {
      const f = fila(page, `${nemo} ord. ${cuota} · v1`);
      await expect(f).toHaveCount(1);
      await expect(f.locator(".chip")).toHaveText("Vigente");
      await expect(f.locator("td").nth(1)).toHaveText(valor);
      await expect(f.locator("td").nth(2)).toHaveText(ex);
      await expect(f.locator("td").nth(4)).toHaveText("Dueño");
    }
    const filas = await baseE2E().dividendoDecretado.findMany({ where: { instrumento: { nemotecnico: nemo } }, orderBy: { cuota: "asc" } });
    expect(filas.map((f) => [f.cuota, f.version, f.reemplazadoEn])).toEqual([[1, 1, null], [2, 1, null]]);
    for (const f of filas) expect((await autorDueno(f.registradoPorId, f.filaFuenteId))[0]).toBe("DUENO");
    for (const f of filas) expect((await autorDueno(f.registradoPorId, f.filaFuenteId))[1]).toBe(f.registradoPorId);
    const principal = await page.locator("main").innerText();
    expect(principal).not.toContain("no existe hoy");
    expect(prohibidasEn(principal)).toEqual([]);
  });

  test("DIV-USD · un decreto en USD (ficticio): el selector de moneda, hasta 6 decimales, se ve «US$ 0,20» sin convertir en el historial y en /datos-oficiales; la base lo guarda USD", async ({ page }, info) => {
    await iniciarSesion(page, info, "dueno-decretos-usd");
    const nemo = await crearEspecie(info);
    await page.goto("/edicion/decretos");
    await expect(page.getByLabel("Moneda", { exact: true })).toHaveValue("COP");
    await expect(page.getByLabel("Moneda", { exact: true }).locator("option")).toHaveText(["COP", "USD"]);
    await expect(page.locator("#decreto-moneda-ayuda")).toHaveCount(0);
    await page.getByLabel("Especie", { exact: true }).selectOption(nemo);
    await page.getByLabel("Fecha de anuncio", { exact: true }).fill(hace(3));
    await page.getByLabel("Moneda", { exact: true }).selectOption("USD");
    await expect(page.locator("#decreto-moneda-ayuda")).toContainText("en USD, no se convierte");
    await page.getByLabel("Referencia oficial", { exact: true }).fill(`sfc:ficticio-usd-${sufijo(info).replace(/[^a-z0-9]/g, "").slice(-8)}`);
    await page.getByLabel("Valor por acción, cuota 1", { exact: true }).fill("0,2");
    await page.getByLabel("Fecha ex, cuota 1", { exact: true }).fill("2027-03-15");
    await page.getByLabel("Fecha de pago, cuota 1", { exact: true }).fill("2027-03-29");
    await page.getByRole("button", { name: "Agregar cuota", exact: true }).click();
    await page.getByLabel("Valor por acción, cuota 2", { exact: true }).fill("0,123456");
    await page.getByLabel("Fecha ex, cuota 2", { exact: true }).fill("2027-12-14");
    await page.getByLabel("Fecha de pago, cuota 2", { exact: true }).fill("2027-12-28");
    await page.getByRole("button", { name: "Guardar como versión nueva", exact: true }).click();
    await expect(page).toHaveURL(/\/edicion\/decretos\?guardada=1$/);
    await expect(fila(page, `${nemo} ord. 1 · v1`).locator("td").nth(1)).toHaveText("US$ 0,20");
    await expect(fila(page, `${nemo} ord. 2 · v1`).locator("td").nth(1)).toHaveText("US$ 0,123456");
    const filas = await baseE2E().dividendoDecretado.findMany({ where: { instrumento: { nemotecnico: nemo } }, orderBy: { cuota: "asc" } });
    expect(filas.map((f) => [f.cuota, f.moneda, f.valorPorAccion.toFixed(6)])).toEqual([[1, "USD", "0.200000"], [2, "USD", "0.123456"]]);
    // Editar lo abre en USD; anular una cuota la deja anulada y en USD (no la cambia a COP).
    await fila(page, `${nemo} ord. 1 · v1`).getByRole("link", { name: "Editar", exact: true }).click();
    await expect(page.getByLabel("Moneda", { exact: true })).toHaveValue("USD");
    await expect(page.getByLabel("Valor por acción, cuota 2", { exact: true })).toHaveValue("0,123456");
    await page.goto("/edicion/decretos");
    await page.getByLabel("Cuota vigente a anular", { exact: true }).selectOption({ label: `${nemo} ord. 2 · v1` });
    await page.getByLabel("Nota de anulación (obligatoria)", { exact: true }).fill("duplicado de la prueba");
    await page.getByRole("button", { name: "Anular", exact: true }).click();
    await expect(page).toHaveURL(/guardada=1$/);
    const anulada = await baseE2E().dividendoDecretado.findFirstOrThrow({ where: { instrumento: { nemotecnico: nemo }, cuota: 2, version: 2 } });
    expect([anulada.moneda, anulada.anulada]).toEqual(["USD", true]);
    // /datos-oficiales: aparte, con su unidad y sin convertir.
    await page.goto("/datos-oficiales");
    const usd = page.locator('section[aria-labelledby="t-decretos"]');
    await expect(usd.getByRole("heading", { name: "Próximos ex-dividendos en USD" })).toBeVisible();
    const f = usd.locator('table[aria-labelledby="t-proximos-usd"] tbody tr').filter({ hasText: nemo });
    await expect(f).toHaveCount(1);
    await expect(f).toContainText("US$ 0,20");
    await expect(usd).toContainText("en USD, no se convierte");
    const principal = await page.locator("main").innerText();
    expect(prohibidasEn(principal)).toEqual([]);
  });

  test("cambia el valor de la cuota 1: la v2 queda Vigente, la v1 «Reemplazada el …» y la cuota 2 no se toca; reenviar lo mismo no escribe", async ({ page }, info) => {
    await iniciarSesion(page, info, "dueno-decretos-v2");
    const nemo = await crearEspecie(info);
    await registrarDosCuotas(page, nemo, "sfc:ficticio-e2e-v2");
    await fila(page, `${nemo} ord. 1 · v1`).getByRole("link", { name: "Editar", exact: true }).click();
    await expect(page).toHaveURL(/\/edicion\/decretos\?cargar=/);
    await expect(page.getByLabel("Especie", { exact: true })).toBeDisabled();
    await expect(page.getByLabel("Valor por acción, cuota 2", { exact: true })).toHaveValue("48,5");
    await expect(page.getByRole("button", { name: /^Quitar cuota/ }).first()).toBeDisabled();
    // Sin cambios: guardar no escribe nada.
    const antes = await baseE2E().dividendoDecretado.count();
    await page.getByRole("button", { name: "Guardar como versión nueva", exact: true }).click();
    await expect(page).toHaveURL(/guardada=sin-cambios$/);
    await expect(page.getByRole("status").filter({ hasText: /^(Guardada|Sin cambios)/ })).toHaveText("Sin cambios: lo escrito ya estaba registrado.");
    expect(await baseE2E().dividendoDecretado.count()).toBe(antes);
    // Un cambio: la versión siguiente.
    await fila(page, `${nemo} ord. 1 · v1`).getByRole("link", { name: "Editar", exact: true }).click();
    await page.getByLabel("Valor por acción, cuota 1", { exact: true }).fill("45");
    await page.getByRole("button", { name: "Guardar como versión nueva", exact: true }).click();
    await expect(page).toHaveURL(/guardada=1$/);
    await expect(fila(page, `${nemo} ord. 1 · v2`).locator(".chip")).toHaveText("Vigente");
    await expect(fila(page, `${nemo} ord. 1 · v2`).locator("td").nth(1)).toHaveText("$ 45");
    await expect(fila(page, `${nemo} ord. 1 · v1`).locator(".chip")).toHaveText(/^Reemplazada el \d{1,2}-[a-z]{3}-\d{4}$/);
    await expect(fila(page, `${nemo} ord. 2 · v1`).locator(".chip")).toHaveText("Vigente");
    await expect(fila(page, `${nemo} ord. 2 · v2`)).toHaveCount(0);
    const filas = await baseE2E().dividendoDecretado.findMany({ where: { instrumento: { nemotecnico: nemo } }, orderBy: [{ cuota: "asc" }, { version: "asc" }] });
    expect(filas.map((f) => [f.cuota, f.version, f.reemplazadoEn !== null])).toEqual([[1, 1, true], [1, 2, false], [2, 1, false]]);
    expect(prohibidasEn(await page.locator("main").innerText())).toEqual([]);
  });

  test("anula la cuota 2: sin nota no se puede; con nota queda la versión «Anulada» con su nota", async ({ page }, info) => {
    await iniciarSesion(page, info, "dueno-decretos-anular");
    const nemo = await crearEspecie(info);
    await registrarDosCuotas(page, nemo, "sfc:ficticio-e2e-anular");
    await page.getByLabel("Cuota vigente a anular", { exact: true }).selectOption({ label: `${nemo} ord. 2 · v1` });
    const anular = page.getByRole("button", { name: "Anular", exact: true });
    await expect(anular).toBeDisabled();
    const antes = await baseE2E().dividendoDecretado.count();
    await page.getByLabel("Nota de anulación (obligatoria)", { exact: true }).fill("   ");
    await expect(anular).toBeDisabled();
    expect(await baseE2E().dividendoDecretado.count()).toBe(antes);
    await page.getByLabel("Nota de anulación (obligatoria)", { exact: true }).fill("registrada con la cuota equivocada");
    await expect(anular).toBeEnabled();
    await anular.click();
    await expect(page).toHaveURL(/guardada=1$/);
    const anulada = fila(page, `${nemo} ord. 2 · v2`);
    await expect(anulada.locator(".chip")).toHaveText("Anulada");
    await expect(anulada).toContainText("registrada con la cuota equivocada");
    await expect(fila(page, `${nemo} ord. 2 · v1`).locator(".chip")).toHaveText(/^Reemplazada el /);
    await expect(fila(page, `${nemo} ord. 1 · v1`).locator(".chip")).toHaveText("Vigente");
    const v2 = await baseE2E().dividendoDecretado.findFirstOrThrow({ where: { instrumento: { nemotecnico: nemo }, cuota: 2, version: 2 } });
    expect([v2.anulada, v2.nota]).toEqual([true, "registrada con la cuota equivocada"]);
    expect(await autorDueno(v2.registradoPorId, v2.filaFuenteId)).toEqual(["DUENO", v2.registradoPorId]);
    // Una cuota anulada ya no se ofrece para anular.
    await expect(page.getByLabel("Cuota vigente a anular", { exact: true }).locator("option", { hasText: `${nemo} ord. 2` })).toHaveCount(0);
  });

  // El 422 del servidor se registra en la consola del navegador: es lo que se prueba.
  test.describe("con un dato inválido", () => {
    test.use({ erroresEsperados: [/\/api\/decretos$/] });

    test("una referencia que no es oficial se marca en su campo y no guarda", async ({ page }, info) => {
      await iniciarSesion(page, info, "dueno-decretos-invalido");
      const nemo = await crearEspecie(info);
      await page.goto("/edicion/decretos");
      const antes = await baseE2E().dividendoDecretado.count();
      await page.getByLabel("Especie", { exact: true }).selectOption(nemo);
      await page.getByLabel("Fecha de anuncio", { exact: true }).fill(hace(3));
      await page.getByLabel("Referencia oficial", { exact: true }).fill("http://ejemplo.invalid/x");
      await page.getByLabel("Valor por acción, cuota 1", { exact: true }).fill("44");
      await page.getByLabel("Fecha ex, cuota 1", { exact: true }).fill("2027-03-15");
      await page.getByLabel("Fecha de pago, cuota 1", { exact: true }).fill("2027-03-29");
      await page.getByRole("button", { name: "Guardar como versión nueva", exact: true }).click();
      await expect(page.locator('form[aria-label="Formulario de decreto"] .edicion-resumen')).toContainText("Referencia oficial: Use una página (https) de la SFC, de la BVC o del emisor de la especie");
      await expect(page.getByLabel("Referencia oficial", { exact: true })).toHaveAttribute("aria-invalid", "true");
      expect(await baseE2E().dividendoDecretado.count()).toBe(antes);
    });
  });
});

/** El alta por el camino del comando de Jelk (como tests/e2e/zz-alertas.spec.ts). */
async function altaDeFamiliar(page: Page, info: TestInfo): Promise<void> {
  const cuenta = { email: `familiar-decretos-${sufijo(info)}@ejemplo.invalid`, clave: "clave-ficticia-familiar-decretos-e2e" };
  const { token } = await emitirAccesoFamiliar(baseE2E(), { email: cuenta.email, ahora: new Date() });
  await page.goto("about:blank");
  await page.goto(`/definir-clave#t=${token}&u=${encodeURIComponent(cuenta.email)}`);
  await page.getByLabel("Contraseña nueva").fill(cuenta.clave);
  await page.getByLabel("Repita la contraseña").fill(cuenta.clave);
  await page.getByRole("button", { name: "Definir contraseña" }).click();
  await expect(page.getByRole("main").getByRole("status")).toContainText("Contraseña definida");
  await pasarClave(page, cuenta, "/totp/enrolar");
  await enrolarEnPagina(page, cuenta);
}

test.describe("la familia no registra decretos", () => {
  // /edicion y /edicion/decretos le responden 404 y la ruta 403 (el navegador lo registra en la consola): es lo que se prueba.
  test.use({ erroresEsperados: [/\/edicion(\/decretos)?$|\/api\/decretos$/] });

  test("/edicion/decretos y el índice le dan 404, y su POST a /api/decretos, 403, sin cambiar la base", async ({ page }, info) => {
    await altaDeFamiliar(page, info);
    expect((await page.goto("/edicion/decretos"))?.status()).toBe(404);
    expect((await page.goto("/edicion"))?.status()).toBe(404);
    await page.goto("/");
    await expect(page.locator('a[href="/edicion/decretos"]')).toHaveCount(0);
    const antes = { decretos: await baseE2E().dividendoDecretado.count(), cargas: await baseE2E().cargaArchivo.count(), filas: await baseE2E().filaFuente.count() };
    const r = await page.evaluate(async () => {
      const res = await fetch("/api/decretos", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          especie: "FICTICIAA", tipo: "ORDINARIO", fechaAnuncio: "2026-01-12", moneda: "COP", referencia: "sfc:ficticio-familia", nota: null,
          cuotas: [{ cuota: 1, valorPorAccion: "44", fechaEx: "2027-03-15", fechaPago: "2027-03-29", versionBase: 0, anulada: false, nota: null }],
        }),
      });
      return { estado: res.status, cuerpo: (await res.json()) as unknown };
    });
    expect(r).toEqual({ estado: 403, cuerpo: { error: MENSAJE_SOLO_LECTURA } });
    expect({ decretos: await baseE2E().dividendoDecretado.count(), cargas: await baseE2E().cargaArchivo.count(), filas: await baseE2E().filaFuente.count() }).toEqual(antes);
  });
});

test.describe("pantalla y tablero", () => {
  test("a 375 px no desborda y, en claro y en oscuro, los botones y los chips se leen (AA)", async ({ page }, info) => {
    await iniciarSesion(page, info, "dueno-decretos-movil");
    const nemo = await crearEspecie(info);
    await registrarDosCuotas(page, nemo, "sfc:ficticio-e2e-movil");
    await page.setViewportSize(MOVIL);
    for (const esquema of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme: esquema });
      await page.goto("/edicion/decretos");
      await expect(page.getByRole("button", { name: "Guardar como versión nueva", exact: true })).toBeVisible();
      expect(await desborde(page), `/edicion/decretos ${esquema}`).toBe(0);
      expect(await contraste(page.getByRole("button", { name: "Guardar como versión nueva", exact: true })), `Guardar ${esquema}`).toBeGreaterThanOrEqual(4.5);
      expect(await contraste(page.getByRole("button", { name: "Agregar cuota", exact: true })), `Agregar ${esquema}`).toBeGreaterThanOrEqual(4.5);
      expect(await contraste(historial(page).locator(".chip.ok")), `Vigente ${esquema}`).toBeGreaterThanOrEqual(4.5);
      expect(await contraste(page.locator("main label").first()), `etiqueta ${esquema}`).toBeGreaterThanOrEqual(4.5);
      expect(await contraste(page.locator(".decretos .nota")), `nota ${esquema}`).toBeGreaterThanOrEqual(4.5);
      expect(await contraste(page.locator(".decretos .cuadro p")), `cuadro ${esquema}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  test("el tablero ya no muestra «Dividendos que vienen» y sigue con lo que falta", async ({ page }, info) => {
    await iniciarSesion(page, info, "dueno-decretos-tablero");
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Lo que todavía no está" })).toBeVisible();
    await expect(page.locator("ul.falta")).not.toContainText("Dividendos que vienen");
    await expect(page.locator("ul.falta li")).toHaveCount(2);
    await expect(page.locator("ul.falta")).toContainText("Fondo inmobiliario");
  });

  test("/edicion enlaza «Decretos de dividendos»", async ({ page }, info) => {
    await iniciarSesion(page, info, "dueno-decretos-indice");
    await page.goto("/edicion");
    await page.getByRole("link", { name: "Decretos de dividendos", exact: true }).click();
    await expect(page).toHaveURL(/\/edicion\/decretos$/);
    await expect(page.getByRole("heading", { level: 2, name: "Registrar un decreto de dividendo" })).toBeVisible();
  });
});
