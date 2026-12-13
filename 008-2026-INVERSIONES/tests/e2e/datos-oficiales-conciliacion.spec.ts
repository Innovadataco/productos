/**
 * E2E del panel de la conciliación con A&V en /datos-oficiales y de su línea en el tablero (BORRADO de /conciliacion) contra la
 * base e2e sembrada por tests/e2e/sembrar.ts y sembrar-conciliacion.ts. Datos inventados (ver la cabecera de sembrar-conciliacion.ts):
 *   22-nov-2024 · FICTA y FICTB cuadran; FICTC sin cierre del día (no se pudo verificar); FICTI solo en el
 *                 sistema; el efectivo con una partida sin fuente → «No cuadra».
 *   14-nov-2024 · FICTB con la venta del 13-nov por liquidar (T+2) y la de FICTI del 14-nov; sin cierres al
 *                 conciliar. Después de conciliar se siembra un cierre de FICTI de ese día: queda desactualizada.
 * La prueba no cambia la base.
 */
import { expect } from "@playwright/test";
import { MOTIVOS } from "../../src/app/datos-oficiales/conciliacion/motivos";
import { PanelConciliacion } from "./pagina-panel-conciliacion";
import { PaginaTablero } from "./pagina-tablero";
import { diaDeLaLinea, origenDelCierre, traido } from "./procedencia-e2e";
import { test } from "./sesion";

const ANCHO_MOVIL = { width: 375, height: 900 };

test.describe("conciliación con la certificación de A&V, dentro de /datos-oficiales", () => {
  test("el tablero dice el estado y su corte; la línea lleva al panel, plegado, con el resumen a la vista", async ({ page }, info) => {
    await PaginaTablero.abrir(page, info);
    // Estado «al día / desactualizada» con la fecha del corte, a la vista del tablero (lo que más importa conservar).
    const linea = page.getByRole("link", { name: "Conciliación con A&V al 22-nov-2024: no cuadra · al día", exact: true });
    await expect(linea).toBeVisible();
    // react-reviewer ALTO: el enlace lleva el color de la marca (el del sello), no el azul del navegador.
    const marca = await page.locator(".sello").evaluate((e) => getComputedStyle(e).color);
    await expect(linea).toHaveCSS("color", marca);
    await linea.click();
    await expect(page).toHaveURL(/\/datos-oficiales#conciliacion$/);

    const c = new PanelConciliacion(page);
    await expect(c.panel).toBeVisible();
    await expect(c.resumen).toHaveText("Conciliación con A&V · 22-nov-2024 · No cuadra · al día");
    await expect(c.panel).toHaveJSProperty("open", false);
    await expect(c.acciones).toBeHidden();
  });

  test("M3 · los encabezados de /datos-oficiales con el panel desplegado no saltan de nivel (h1 → h2 → h3) y el panel no trae h3", async ({ page }, info) => {
    const c = await PanelConciliacion.abrir(page, info);
    await c.desplegar();
    await expect(c.panel.getByRole("heading", { level: 3 })).toHaveCount(0);
    await expect(c.panel.getByRole("heading", { level: 2, name: "Acciones, una por una" })).toBeVisible();
    const niveles = await page.locator("h1, h2, h3, h4, h5, h6").evaluateAll((hs) => hs.map((h) => Number(h.tagName[1])));
    expect(niveles[0]).toBe(1);
    niveles.forEach((n, k) => { if (k > 0) expect(n, `encabezado ${k}`).toBeLessThanOrEqual(niveles[k - 1]! + 1); });
  });

  test("desplegado: la tabla de acciones con el «Valor sistema» y su procedencia, y el total", async ({ page }, info) => {
    const c = await PanelConciliacion.abrir(page, info);
    await c.desplegar();
    await expect(page.getByText("Está al día con los datos que hay hoy en el sistema.")).toBeVisible();
    const [a, b] = [await origenDelCierre("FICTA", "2024-11-22"), await origenDelCierre("FICTB", "2024-11-22")];
    expect(await c.celdas(c.fila(c.acciones, "FICTA"))).toEqual(["100", "100", "0", "$ 110.000", `$ 110.000 Cierre ${diaDeLaLinea("2024-11-22", a)} · ${traido(a, "2024-11-22")}`, "0,00 %", "Cuadra", ""]);
    expect(await c.celdas(c.fila(c.acciones, "FICTB"))).toEqual(["80", "80", "0", "$ 153.040", `$ 153.040 Cierre ${diaDeLaLinea("2024-11-22", b)} · ${traido(b, "2024-11-22")}`, "0,00 %", "Cuadra", ""]);
    expect(await c.celdas(c.fila(c.acciones, "FICTC"))).toEqual(["10", "10", "0", "$ 5.050", "—", "—", "No se pudo verificar", MOTIVOS.sin_precio_al_corte]);
    expect(await c.celdas(c.fila(c.acciones, "FICTI"))).toEqual(["0", "−10", "+10", "—", "—", "—", "No cuadra", MOTIVOS.no_certificada]);
    expect(await c.celdas(c.fila(c.acciones, "Total de acciones"))).toEqual(["", "", "", "$ 268.090", "—", "—", "No se pudo verificar", MOTIVOS.sin_precio_al_corte]);
  });

  test("el efectivo dice por qué no cuadra; sin fondo no hay fila de fondo; nunca el titular ni la cuenta", async ({ page }, info) => {
    const c = await PanelConciliacion.abrir(page, info);
    await c.desplegar();
    const efectivo = await c.celdas(c.fila(c.saldos, "Efectivo"));
    expect(efectivo[0]).toBe("$ 1.000");
    expect(efectivo.slice(4)).toEqual(["No cuadra", MOTIVOS.partida_sin_fuente]);
    await expect(c.saldos.getByRole("row")).toHaveCount(2);
    const todo = await page.locator("body").innerText();
    expect(todo).not.toContain("Titular Ficticio Uno");
    expect(todo).not.toMatch(/p\d+:f\d+/);
    expect(todo).not.toMatch(/npm|npx|tsx|--fecha/);
  });

  test("el historial de cortes lleva al 14-nov (se abre solo): lo que estaba por liquidar y el porqué de FICTB", async ({ page }, info) => {
    const c = await PanelConciliacion.abrir(page, info);
    await c.desplegar();
    await expect(c.corte("22-nov-2024 · No cuadra")).toHaveAttribute("aria-current", "page");
    await c.corte("14-nov-2024 · No cuadra").click();
    await expect(page).toHaveURL(/\/datos-oficiales\?corte=2024-11-14#conciliacion$/);
    await expect(c.panel).toHaveJSProperty("open", true);
    await expect(c.resumen).toHaveText("Conciliación con A&V · 14-nov-2024 · No cuadra · desactualizada");
    await expect(c.corte("14-nov-2024 · No cuadra")).toHaveAttribute("aria-current", "page");
    await expect(c.panel.getByRole("status")).toHaveText("Los datos del sistema cambiaron después de este cálculo: el resultado puede no estar al día. Hay que volver a conciliar este corte.");

    const fictb = await c.celdas(c.fila(c.acciones, "FICTB"));
    expect(fictb.slice(0, 3)).toEqual(["80", "100", "−20"]);
    expect(fictb[6]).toBe("No se pudo verificar");
    expect(fictb[7]).toContain(MOTIVOS.t_mas_2);
    await expect(page.getByText("según las órdenes que hay hoy en el sistema", { exact: false })).toBeVisible();
    expect(await c.celdas(c.fila(c.porLiquidar, "FICTB"))).toEqual(["Venta", "20", "13-nov-2024", "15-nov-2024"]);
    expect(await c.celdas(c.fila(c.porLiquidar, "FICTI"))).toEqual(["Venta", "20", "14-nov-2024", "18-nov-2024"]);
  });

  test("un corte que no está cargado o mal escrito da un aviso (nunca un error) y ofrece los cortes", async ({ page }, info) => {
    const c = await PanelConciliacion.abrir(page, info);
    for (const corte of ["2024-11-15", "basura", "2024-13-45", "2024-11-22&corte=2024-11-14"]) {
      const r = await page.goto(`/datos-oficiales?corte=${corte}`);
      expect(r?.status(), corte).toBe(200);
      await expect(c.resumen).toHaveText("Conciliación con A&V · no hay certificación con esa fecha de corte");
      await expect(c.cortes.getByRole("link")).toHaveCount(2);
      await expect(c.acciones).toHaveCount(0);
    }
  });

  for (const tema of ["light", "dark"] as const) {
    test(`a 375 px (${tema === "light" ? "claro" : "oscuro"}) la página no se desborda y las tablas se desplazan dentro de su caja`, async ({ page }, info) => {
      await page.setViewportSize(ANCHO_MOVIL);
      await page.emulateMedia({ colorScheme: tema });
      const c = await PanelConciliacion.abrir(page, info);
      expect(await c.desbordeHorizontal(), "plegado").toBe(0);
      await c.desplegar();
      await expect(c.acciones).toBeVisible();
      expect(await c.desbordeHorizontal(), "desplegado").toBe(0);
      const caja = c.panel.getByRole("region", { name: "Acciones, una por una", exact: true });
      expect(await caja.evaluate((e) => e.scrollWidth > e.clientWidth)).toBe(true);
      await caja.focus();
      await page.keyboard.press("ArrowRight");
      await expect.poll(() => caja.evaluate((e) => e.scrollLeft)).toBeGreaterThan(0);
      // El estado se dice con texto, no solo con color: el resumen y la fila de «No cuadra» lo traen escrito.
      await expect(c.resumen).toContainText("No cuadra");
      await expect(c.fila(c.acciones, "FICTI")).toContainText("No cuadra");
    });
  }

  test("sin sesión, /datos-oficiales lleva a ingresar (el panel no se ve sin entrar)", async ({ page }) => {
    await page.goto("/datos-oficiales");
    await expect(page).toHaveURL("/ingresar");
  });
});
