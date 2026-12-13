/**
 * E2E del aviso del precio por acción en el simulador de /operar, contra la base e2e sembrada. Si lo escrito se aleja más del 20 % del último
 * precio que conoce el sistema (trii escrito, Yahoo o último cierre; NO lo que haya en «Precio actual»), el aviso sale ANTES de simular: la ruta no recibe nada hasta que se elige «Corregir» o «Seguir así».
 * El aviso se anuncia por el foco en «Corregir» (sin role=alert, para no anunciarlo dos veces), da el foco a su primer botón y no rompe axe. Datos inventados (FICTA).
 */
import { expect, type Page, type TestInfo } from "@playwright/test";
import { describirViolaciones, violacionesAxe } from "./apoyo/axe";
import { PaginaTablero } from "./pagina-tablero";
import { test } from "./sesion";

const MOVIL = { width: 375, height: 812 };
const seccion = (page: Page) => page.locator("section.op-simulador");
const PRECIO = "Precio por acción ($)";
const TOTAL = "¿Quiso decir $ 1.000 por acción? (precio de trii Pro). Escribió el total, no el precio por acción.";
const LEJOS = "El precio está a más del 20 % del precio de trii Pro ($ 1.000). ¿Es correcto?";

async function preparar(page: Page, info: TestInfo, precio: string) {
  const envios: string[] = [];
  page.on("request", (r) => { if (r.url().endsWith("/api/operar/simular")) envios.push(r.url()); });
  await PaginaTablero.abrir(page, info);
  await page.goto("/operar");
  const s = seccion(page);
  // El precio actual (opcional) puede estar en «Datos de trii (opcional)»: se abre el plegable solo si el campo no se ve.
  const actual = s.getByLabel("Precio actual en trii Pro ($, opcional)", { exact: true });
  if (!(await actual.isVisible())) await s.locator("summary", { hasText: "Datos de trii (opcional)" }).click();
  await actual.fill("1.000");
  await s.getByLabel("Cantidad de acciones", { exact: true }).fill("3");
  await s.getByLabel(PRECIO, { exact: true }).fill(precio);
  return { s, envios };
}

test.describe("aviso del precio por acción", () => {
  test.use({ viewport: MOVIL });

  test("el total escrito avisa antes de simular, con el foco en «Corregir», sin enviar nada y con axe en 0", async ({ page }, info) => {
    const { s, envios } = await preparar(page, info, "3.000");
    await s.getByRole("button", { name: "Simular", exact: true }).click();
    const aviso = s.locator("[data-aviso-precio]").filter({ hasText: TOTAL });
    await expect(aviso).not.toHaveAttribute("role", /.+/);
    await expect(aviso).toBeVisible();
    await expect(aviso.getByRole("button", { name: "Corregir", exact: true })).toBeFocused();
    await page.waitForTimeout(500);
    expect(envios, "la simulación no se envía hasta elegir").toHaveLength(0);
    await expect(s.locator(".op-sim-resultado")).toHaveCount(0);
    const axe = await violacionesAxe(page, { region: "section.op-simulador" });
    expect(axe, describirViolaciones(axe)).toEqual([]);
  });

  test("«Corregir» devuelve el foco al precio y no envía; «Seguir así» simula con lo escrito", async ({ page }, info) => {
    const { s, envios } = await preparar(page, info, "3.000");
    await s.getByRole("button", { name: "Simular", exact: true }).click();
    await s.getByRole("button", { name: "Corregir", exact: true }).click();
    await expect(s.getByLabel(PRECIO, { exact: true })).toBeFocused();
    await expect(s.getByRole("button", { name: "Seguir así", exact: true })).toHaveCount(0);
    expect(envios).toHaveLength(0);
    await s.getByRole("button", { name: "Simular", exact: true }).click();
    await s.getByRole("button", { name: "Seguir así", exact: true }).click();
    await expect(s.getByRole("heading", { level: 3, name: "Resultado de la simulación" })).toBeVisible();
    expect(envios).toHaveLength(1);
  });

  test("fuera del 20 % sin ser un total da el aviso general; dentro del 20 % simula directo", async ({ page }, info) => {
    const { s, envios } = await preparar(page, info, "5.000");
    await s.getByRole("button", { name: "Simular", exact: true }).click();
    await expect(s.locator("[data-aviso-precio]").filter({ hasText: LEJOS })).toBeVisible();
    expect(envios).toHaveLength(0);
    await s.getByLabel(PRECIO, { exact: true }).fill("1.100");
    await s.getByRole("button", { name: "Simular", exact: true }).click();
    await expect(s.getByRole("heading", { level: 3, name: "Resultado de la simulación" })).toBeVisible();
    await expect(s.locator("[data-aviso-precio]")).toHaveCount(0);
    expect(envios).toHaveLength(1);
  });

  // Defecto 14: «Precio actual» (plegado en «Datos de trii (opcional)») suele ir vacío; el aviso no debe depender de él.
  test("con «Precio actual» vacío y el último cierre conocido, un precio 10 veces mayor avisa citando la fuente, bloquea Simular y no envía; axe en 0", async ({ page }, info) => {
    const envios: string[] = [];
    page.on("request", (r) => { if (r.url().endsWith("/api/operar/simular")) envios.push(r.url()); });
    await PaginaTablero.abrir(page, info);
    await page.goto("/operar");
    const s = seccion(page);
    const opcion = await s.getByLabel("Especie", { exact: true }).locator("option").filter({ hasText: /FICTA/ }).first().innerText();
    await s.getByLabel("Especie", { exact: true }).selectOption({ label: opcion });
    const campo = s.getByLabel(PRECIO, { exact: true });
    await expect(campo).not.toHaveValue("");
    const ultimo = await campo.inputValue();
    const diezVeces = String(Number(ultimo.replace(/\./g, "").replace(",", ".")) * 10).replace(".", ",");
    await expect(s.locator("details.op-sim-mas-datos")).not.toHaveAttribute("open", /.*/);
    await s.getByLabel("Cantidad de acciones", { exact: true }).fill("3");
    await campo.fill(diezVeces);
    const simular = s.getByRole("button", { name: "Simular", exact: true });
    await simular.click();
    const aviso = s.locator("[data-aviso-precio]");
    await expect(aviso).toBeVisible();
    await expect(aviso).toContainText(/del (último cierre del \d{1,2}-[a-zñ]{3,4}-\d{4}|precio de Yahoo(?: \(dato viejo\))?) \(\$ /);
    await expect(simular).toHaveAttribute("aria-disabled", "true");
    await simular.click({ force: true });
    await campo.press("Enter");
    await page.waitForTimeout(500);
    expect(envios, "con el aviso a la vista no se envía nada").toHaveLength(0);
    await expect(s.locator(".op-sim-resultado")).toHaveCount(0);
    const axe = await violacionesAxe(page, { region: "section.op-simulador" });
    expect(axe, describirViolaciones(axe)).toEqual([]);
    await aviso.getByRole("button", { name: "Seguir así", exact: true }).click();
    await expect(s.getByRole("heading", { level: 3, name: "Resultado de la simulación" })).toBeVisible();
    expect(envios).toHaveLength(1);
  });
});
