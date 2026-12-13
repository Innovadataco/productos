/**
 * E2E de las pantallas retiradas (orden de Jelk, BORRADO de /conciliacion y /analisis) contra la base e2e sembrada
 * (tests/e2e/sembrar.ts y sembrar-conciliacion.ts). Los favoritos del dueño no dan 404: las dos direcciones redirigen de forma
 * permanente (308), /analisis al tablero y /conciliacion al detalle en /datos-oficiales (con su `?corte=` si lo traía).
 * Sin sesión, el redireccionamiento va primero y el login después: no se filtra nada. Datos inventados.
 */
import { expect } from "@playwright/test";
import { PaginaTablero } from "./pagina-tablero";
import { test } from "./sesion";

test.describe("las pantallas retiradas redirigen (308), nunca 404", () => {
  test("/analisis responde 308 al tablero y /conciliacion, 308 al detalle en /datos-oficiales", async ({ request }) => {
    const analisis = await request.get("/analisis", { maxRedirects: 0 });
    expect(analisis.status()).toBe(308);
    expect(new URL(analisis.headers().location!, "http://127.0.0.1").pathname).toBe("/");
    const conciliacion = await request.get("/conciliacion", { maxRedirects: 0 });
    expect(conciliacion.status()).toBe(308);
    const destino = new URL(conciliacion.headers().location!, "http://127.0.0.1");
    expect([destino.pathname, destino.hash]).toEqual(["/datos-oficiales", "#conciliacion"]);
  });

  test("/conciliacion?corte=… conserva el corte elegido en el destino", async ({ request }) => {
    const r = await request.get("/conciliacion?corte=2024-11-14", { maxRedirects: 0 });
    expect(r.status()).toBe(308);
    const destino = new URL(r.headers().location!, "http://127.0.0.1");
    expect([destino.pathname, destino.searchParams.get("corte"), destino.hash]).toEqual(["/datos-oficiales", "2024-11-14", "#conciliacion"]);
  });

  test("sin sesión, los dos favoritos terminan en /ingresar (el redireccionamiento no filtra nada)", async ({ page }) => {
    for (const ruta of ["/analisis", "/conciliacion"]) {
      await page.goto(ruta);
      // El navegador conserva el «#conciliacion» del destino a lo largo de los redireccionamientos: lo que importa es la ruta.
      await expect.poll(() => new URL(page.url()).pathname, ruta).toBe("/ingresar");
    }
  });

  test("con sesión, /analisis lleva al tablero (con «Riesgo y puntos para revisar») y /conciliacion, al panel del detalle", async ({ page }, info) => {
    await PaginaTablero.abrir(page, info);
    await page.goto("/analisis");
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole("heading", { level: 1 })).toContainText("¿Gano?");
    await expect(page.locator("details#riesgo")).toBeVisible();

    await page.goto("/conciliacion");
    await expect(page).toHaveURL(/\/datos-oficiales#conciliacion$/);
    await expect(page.locator("details#conciliacion")).toBeVisible();

    await page.goto("/conciliacion?corte=2024-11-14");
    await expect(page).toHaveURL(/\/datos-oficiales\?corte=2024-11-14#conciliacion$/);
    await expect(page.locator("details#conciliacion")).toHaveJSProperty("open", true);
  });

  test("el menú ya no ofrece «Conciliación» ni «Análisis»", async ({ page }, info) => {
    await PaginaTablero.abrir(page, info);
    const menu = page.getByRole("navigation", { name: "Secciones" });
    await expect(menu.getByRole("link", { name: "Conciliación", exact: true })).toHaveCount(0);
    await expect(menu.getByRole("link", { name: "Análisis", exact: true })).toHaveCount(0);
    await expect(menu.getByRole("link", { name: "Datos oficiales", exact: true })).toHaveCount(1);
  });
});
