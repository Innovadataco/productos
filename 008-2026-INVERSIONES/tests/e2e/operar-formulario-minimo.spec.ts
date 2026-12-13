/**
 * E2E del formulario mínimo del simulador de /operar (regla de Jelk: solo lo necesario), contra la base e2e sembrada, a 375 px:
 *  - cada campo con como máximo UNA línea de ayuda visible; el resto, en un «?» plegado por campo (botón con aria-expanded);
 *  - el ejemplo «Como en la ficha…» no se ve por defecto y sí al abrir el «?»;
 *  - los opcionales (precio actual y punta) dentro de «Datos de trii (opcional)»; el saldo salió del formulario (D-039 fase 1);
 *  - axe en 0 con todo cerrado y con «Datos de trii (opcional)» y todos los «?» abiertos.
 * Datos inventados.
 */
import { expect, type Page } from "@playwright/test";
import { describirViolaciones, violacionesAxe } from "./apoyo/axe";
import { PaginaTablero } from "./pagina-tablero";
import { test } from "./sesion";

const MOVIL = { width: 375, height: 812 };
const seccion = (page: Page) => page.locator("section.op-simulador");
const EJEMPLO = "Como en la ficha: 3.172 o 4.613,27.";
const CAMPOS = ["cantidad", "precio", "precio-actual", "punta"];

test.describe("formulario mínimo del simulador", () => {
  test.use({ viewport: MOVIL });

  test("cada campo tiene como máximo una línea de ayuda visible y corta; el ejemplo vive en el «?»", async ({ page }, info) => {
    await PaginaTablero.abrir(page, info);
    await page.goto("/operar");
    const s = seccion(page);
    await s.locator("details.op-sim-mas-datos > summary").click();
    const lineas = await s.locator("form input, form select").evaluateAll((campos) =>
      campos.map((c) => {
        const visibles = (c.getAttribute("aria-describedby") ?? "").split(" ").filter((x) => x !== "")
          .map((id) => document.getElementById(id)).filter((e): e is HTMLElement => e !== null && e.checkVisibility());
        return { id: c.id, n: visibles.length, largo: Math.max(0, ...visibles.map((e) => (e.textContent ?? "").length)) };
      }),
    );
    // D6 (E2'): el dueño ya no ve el selector de comisionista (su comisionista es fijo, Trii), así que sus campos son 8 y no 9; el selector de la familia lo cubre §6.4 de zz-operar-senales-e2.spec.ts.
    expect(lineas.length).toBeGreaterThanOrEqual(8);
    await expect(s.locator("#sim-comisionista"), "D6: el dueño no tiene selector de comisionista").toHaveCount(0);
    for (const l of lineas) {
      expect(l.n, l.id).toBeLessThanOrEqual(1);
      expect(l.largo, l.id).toBeLessThanOrEqual(80);
    }
    await expect(s.locator("#sim-mas-cantidad")).toBeHidden();
    await expect(s.locator("#sim-mas-precio")).toBeHidden();
    const boton = s.locator('button[data-mas-boton="cantidad"]');
    await expect(boton).toHaveAttribute("aria-expanded", "false");
    await boton.click();
    await expect(boton).toHaveAttribute("aria-expanded", "true");
    await expect(s.locator("#sim-mas-cantidad")).toHaveText(EJEMPLO);
    await expect(s.locator("#sim-mas-cantidad")).toBeVisible();
    await expect(s.getByLabel("Cantidad de acciones", { exact: true })).toHaveAttribute("aria-describedby", /sim-mas-cantidad/);
  });

  test("precio actual y punta están dentro de «Datos de trii (opcional)», cerrado por omisión, y el saldo ya no existe", async ({ page }, info) => {
    await PaginaTablero.abrir(page, info);
    await page.goto("/operar");
    const s = seccion(page);
    const mas = s.locator("details.op-sim-mas-datos");
    expect(await mas.evaluate((e) => (e as HTMLDetailsElement).open)).toBe(false);
    // D-039 fase 1: ni el campo del saldo ni su «?» ni su ayuda, abierto o cerrado «Datos de trii (opcional)».
    await expect(s.getByLabel(/saldo/i)).toHaveCount(0);
    await expect(s.locator('button[data-mas-boton="saldo"], #sim-saldo, #sim-ayuda-saldo, #sim-mas-saldo')).toHaveCount(0);
    expect(await s.locator("form").evaluate((f) => f.textContent ?? "")).not.toMatch(/saldo/i);
    for (const etiqueta of ["Precio actual en trii Pro ($, opcional)", "Punta de compra en trii ($, opcional)"]) {
      expect(await mas.getByLabel(etiqueta, { exact: true }).count(), etiqueta).toBe(1);
    }
    for (const etiqueta of ["Cantidad de acciones", "Precio por acción ($)", "Comisionista"]) expect(await mas.getByLabel(etiqueta, { exact: true }).count(), etiqueta).toBe(0);
  });

  test("axe en 0 con todo cerrado y con «Datos de trii (opcional)» y todos los «?» abiertos", async ({ page }, info) => {
    await PaginaTablero.abrir(page, info);
    await page.goto("/operar");
    const s = seccion(page);
    const cerrado = await violacionesAxe(page, { region: "section.op-simulador" });
    expect(cerrado, `axe, cerrado:\n${describirViolaciones(cerrado)}`).toEqual([]);
    await s.locator("details.op-sim-mas-datos > summary").click();
    for (const campo of CAMPOS) await s.locator(`button[data-mas-boton="${campo}"]`).click();
    for (const campo of CAMPOS) await expect(s.locator(`#sim-mas-${campo}`)).toBeVisible();
    const abierto = await violacionesAxe(page, { region: "section.op-simulador" });
    expect(abierto, `axe, abierto:\n${describirViolaciones(abierto)}`).toEqual([]);
  });
});
