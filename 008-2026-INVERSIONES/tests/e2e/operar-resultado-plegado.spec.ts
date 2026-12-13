/**
 * E2E del resultado de la simulación del dueño, a 375 px, contra la base e2e sembrada (FICTA, tarifa ficticia de A&V): con todo cerrado, a la vista SOLO el
 * título, la cabecera de la simulación guardada de D-038 (número, fecha y línea de condiciones), las 4 líneas de la compra (D-039 fase 1: sin veredicto) y el resumen del único plegado;
 * lo demás (el detalle del cálculo) en un <details> nativo cerrado que se abre con el teclado. El foco queda en el h3 del resultado y axe da 0 con todo cerrado y abierto.
 */
import { expect, type Locator, type Page } from "@playwright/test";
import { describirViolaciones, violacionesAxe } from "./apoyo/axe";
import { cerrarBaseE2E } from "./cuentas";
import { iniciarSesion, test } from "./sesion";
import { sembrarTarifaTrii } from "./tarifa-trii";

const MOVIL = { width: 375, height: 812 };
const seccion = (page: Page) => page.locator("section.op-simulador");

test.afterAll(async () => { await cerrarBaseE2E(); });
test.beforeAll(async () => { await sembrarTarifaTrii(); });
test.use({ viewport: MOVIL });

async function simular(page: Page): Promise<Locator> {
  await page.goto("/operar");
  const s = seccion(page);
  const opcion = await s.getByLabel("Especie", { exact: true }).locator("option").filter({ hasText: /FICTA/ }).first().innerText();
  await s.getByLabel("Especie", { exact: true }).selectOption({ label: opcion });
  await s.getByLabel("Operación", { exact: true }).selectOption("COMPRAR");
  await s.getByLabel("Cantidad de acciones", { exact: true }).fill("1300");
  await s.getByLabel("Precio por acción ($)", { exact: true }).fill("1.000");
  await s.getByRole("button", { name: "Simular", exact: true }).click();
  const r = s.locator(".op-sim-resultado");
  await expect(r.getByRole("heading", { level: 3, name: "Resultado de la simulación" })).toBeVisible();
  await expect(r.locator("[data-decision] [data-cifra]").first()).toBeVisible();
  return r;
}

test.describe("el resultado, plegado por omisión", () => {
  test("a la vista, solo el título, la cabecera de la simulación (número, fecha y condiciones) y las 4 líneas (más el resumen del plegado); nada más", async ({ page }, info) => {
    await iniciarSesion(page, info, "dueno-resultado-plegado");
    const r = await simular(page);
    await expect(r.locator("[data-cifra]")).toHaveCount(4);
    const intrusos = await r.evaluate((raiz) => {
      const permitido = 'h3, [data-decision] > h4, [data-cifra], [data-cifra] *, summary, p[data-punta-ignorada], p[data-sin-dato-principal], [data-simulacion-guardada], [data-simulacion-guardada] *, [data-condiciones-simulacion]';
      const fuera: string[] = [];
      for (const el of raiz.querySelectorAll("*")) {
        const propio = [...el.childNodes].filter((n) => n.nodeType === 3 && (n.textContent ?? "").trim() !== "").map((n) => (n.textContent ?? "").trim()).join(" ");
        if (propio === "" || !(el as HTMLElement).checkVisibility({ checkVisibilityCSS: true })) continue;
        if (!el.matches(permitido)) fuera.push(`${el.tagName.toLowerCase()} «${propio.slice(0, 50)}»`);
      }
      return fuera;
    });
    expect(intrusos, "texto a la vista que no es el título, la cabecera de la simulación, las líneas de la zona ni un resumen").toEqual([]);
    const cabecera = r.locator("[data-simulacion-guardada]");
    await expect(cabecera, "la cabecera de la simulación guardada se ve").toBeVisible();
    await expect(cabecera.locator("[data-numero-simulacion]")).toHaveText(/^SIM-\d{6}$/);
    await expect(cabecera.locator("time")).toHaveText(/^\d{2}-[a-z]{3}-\d{4} \d{2}:\d{2} COT$/);
    await expect(r.locator("[data-condiciones-simulacion]"), "la línea de condiciones se ve").toBeVisible();
    for (const p of await r.locator("details").all()) expect(await p.evaluate((e) => (e as HTMLDetailsElement).open), "cerrado por omisión").toBe(false);
    // Un solo plegado: el detalle del cálculo (ya no hay motivo, tabla de ±2 % ni resumen y datos).
    await expect(r.locator("details")).toHaveCount(1);
    await expect(r.locator('details[data-plegado="calculo"]')).toHaveCount(1);
    for (const t of ["motivo", "tabla", "simulacion"]) await expect(r.locator(`details[data-plegado="${t}"]`)).toHaveCount(0);
  });

  test("el foco queda en el h3 del resultado; un plegado se abre con el teclado; axe en 0 cerrado y abierto", async ({ page }, info) => {
    await iniciarSesion(page, info, "dueno-resultado-plegado-a11y");
    const r = await simular(page);
    await expect(r.getByRole("heading", { level: 3, name: "Resultado de la simulación" })).toBeFocused();
    const cerrado = await violacionesAxe(page, { region: "section.op-simulador" });
    expect(cerrado, `axe, cerrado:\n${describirViolaciones(cerrado)}`).toEqual([]);
    await expect(r.locator("[data-opinion-ia]"), "sin opinión no hay tarjeta de la IA").toHaveCount(0);
    const calculo = r.locator("details[data-plegado='calculo']");
    await calculo.locator("summary").focus();
    await page.keyboard.press("Enter");
    await expect(calculo.locator("li").first()).toBeVisible();
    const cerrados = r.locator("details:not([open]) > summary:visible");
    for (let n = await cerrados.count(); n > 0; n = await cerrados.count()) await cerrados.first().click();
    const abierto = await violacionesAxe(page, { region: "section.op-simulador" });
    expect(abierto, `axe, abierto:\n${describirViolaciones(abierto)}`).toEqual([]);
  });
});
