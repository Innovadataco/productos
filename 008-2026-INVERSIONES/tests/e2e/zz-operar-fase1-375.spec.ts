/**
 * E2E de la fase 1 de D-039 (el simulador de /operar para el dueño, recortado) a 375 × 667, en claro y en oscuro, con una COMPRA y una VENTA de FICTA
 * (datos inventados) y la tarifa ficticia de Trii (tests/e2e/tarifa-trii.ts; D6: el comisionista del dueño es fijo). Escribe una fila de simulacion_guardada por caso (el dueño es de cada prueba): «zz-».
 *  - SIN BAJAR: con el resultado llevado al borde de arriba (bajo las barras fijas), el número de la SIM, la cifra grande (Paga o Recibe), el «para no perder» de la
 *    compra y el escenario a 3 meses quedan dentro de la ventana: top >= 0 y bottom <= 667. Las mediciones van como anotaciones y a `mediciones.json`.
 *  - TEXTOS letra por letra (formato de `pesos()`), con el mismo $ en «para no perder» y escenario (compra) y en «Recibe» y escenario (venta).
 *  - AUSENCIAS: nada del veredicto, del plan, del modo, de la tabla de ±2 %, de «Resumen y datos», de «Para revisar», de «Explicar con IA» ni del saldo.
 *  - LENGUAJE: el texto visible del resultado no trae «compre», «venda», «conviene» ni «vale la pena».
 *  - Capturas de página completa en node_modules/.cache/playwright/fase1/ (fuera de git).
 * Pendiente de Fábrica: el rótulo del plegado se ubica por [data-plegado="calculo"]; «Ver detalle» es el rótulo decidido por Fábrica (F2).
 * El título «Cifras de la orden» queda solo para lectores de pantalla: no se exige ni se cuenta.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, type Locator, type Page } from "@playwright/test";
import { cerrarBaseE2E } from "./cuentas";
import { simularSiguiendoElAviso } from "./apoyo/aviso-precio";
import { llevarAlTope } from "./primera-pantalla";
import { iniciarSesion, test } from "./sesion";
import { sembrarTarifaTrii } from "./tarifa-trii";

const VENTANA = { width: 375, height: 667 };
const CARPETA = resolve(process.cwd(), "node_modules/.cache/playwright/fase1");
const MONTO = String.raw`\$ [\d.]+(,\d{1,2})?`;
const PCT_ESCENARIO = String.raw`(\d{1,2}|más de 99|menos de 1) %`;
// Los signos del código (src/app/operar/decision/formato.ts): el menos es «−» (U+2212); se admite también «-».
const TEXTO = {
  paga: new RegExp(`^Paga ${MONTO}$`),
  desglose: new RegExp(String.raw`^orden ${MONTO} \+ comisión ${MONTO} \(\d+,\d{2} %\)$`),
  noPerder: new RegExp(String.raw`^Para no perder: vender sobre ${MONTO} \([+−-]\d+,\d %\)$`),
  escenarioCompra: new RegExp(`^Con la historia: ${PCT_ESCENARIO} de estar sobre ${MONTO} en 3 meses$`),
  recibe: new RegExp(`^Recibe ${MONTO}$`),
  ganancia: new RegExp(`^(Ganancia|Pérdida) real ${MONTO} frente a su costo, ya con comisiones$|^Sin ganancia ni pérdida frente a su costo, ya con comisiones$`),
  escenarioVenta: new RegExp(`^Si espera 3 meses: ${PCT_ESCENARIO} de recibir más que hoy \\(${MONTO}\\)$`),
} as const;
const PROHIBIDAS = /compre|venda|conviene|vale la pena/i;

const seccion = (page: Page) => page.locator("section.op-simulador");
const resultado = (page: Page) => seccion(page).locator(".op-sim-resultado");
const monto = (texto: string): string => /\$ [\d.]+(,\d{1,2})?/.exec(texto.replace(/^Para no perder: vender sobre /, "").replace(/^Recibe /, "").replace(/^Paga /, ""))?.[0] ?? "";
const ultimoMonto = (texto: string): string => [...texto.matchAll(/\$ [\d.]+(,\d{1,2})?/g)].map((m) => m[0]).at(-1) ?? "";

test.afterAll(async () => { await cerrarBaseE2E(); });
test.beforeAll(async () => {
  await sembrarTarifaTrii();
  mkdirSync(CARPETA, { recursive: true });
});

async function simular(page: Page, lado: "COMPRAR" | "VENDER"): Promise<Locator> {
  await page.goto("/operar");
  const s = seccion(page);
  await expect(s.getByRole("heading", { level: 2, name: "¿Y si…?" })).toBeVisible();
  const especie = s.getByLabel("Especie", { exact: true });
  await especie.selectOption({ label: await especie.locator("option").filter({ hasText: /FICTA/ }).first().innerText() });
  await s.getByLabel("Operación", { exact: true }).selectOption(lado);
  await s.getByLabel("Cantidad de acciones", { exact: true }).fill("10");
  await s.getByLabel("Precio por acción ($)", { exact: true }).fill("1.000");
  await simularSiguiendoElAviso(s);
  const r = resultado(page);
  await expect(r.getByRole("heading", { level: 3, name: "Resultado de la simulación" })).toBeVisible();
  await expect(r.locator("[data-decision]")).toBeVisible();
  return r;
}

/** top y bottom de un elemento, relativos a la ventana. */
const caja = (l: Locator) => l.evaluate((el) => { const b = el.getBoundingClientRect(); return { top: Math.round(b.top * 100) / 100, bottom: Math.round(b.bottom * 100) / 100 }; });

for (const tema of ["light", "dark"] as const) {
  const nombre = tema === "light" ? "claro" : "oscuro";
  for (const lado of ["COMPRAR", "VENDER"] as const) {
    const caso = lado === "COMPRAR" ? "compra" : "venta";
    test.describe(`fase 1 a 375 × 667 · ${nombre} · ${caso}`, () => {
      test.use({ viewport: VENTANA, colorScheme: tema });

      test("sin bajar, textos letra por letra, sin lo que salió y sin lenguaje de consejo", async ({ page }, info) => {
        await iniciarSesion(page, info, `dueno-fase1-${caso}-${tema}`);
        const r = await simular(page, lado);
        const d = r.locator("[data-decision]");

        // ---- textos letra por letra
        const cifra = (c: string) => d.locator(`[data-cifra="${c}"]`);
        const texto = async (c: string) => ((await cifra(c).innerText()).trim());
        const medidas: Record<string, { top: number; bottom: number }> = {};
        let elementos: readonly [string, Locator][];
        if (lado === "COMPRAR") {
          const paga = await texto("paga");
          expect(paga).toMatch(TEXTO.paga);
          expect(await texto("desglose")).toMatch(TEXTO.desglose);
          const noPerder = await texto("no-perder");
          expect(noPerder).toMatch(TEXTO.noPerder);
          const escenario = await texto("escenario");
          expect(escenario).toMatch(TEXTO.escenarioCompra);
          expect(ultimoMonto(escenario), "el $ del escenario es el mismo del «para no perder»").toBe(monto(noPerder));
          await expect(d.locator('[data-cifra="recibe"]')).toHaveCount(0);
          elementos = [["sim", r.locator("[data-numero-simulacion]")], ["paga", cifra("paga")], ["no-perder", cifra("no-perder")], ["escenario", cifra("escenario")]];
        } else {
          const recibe = await texto("recibe");
          expect(recibe).toMatch(TEXTO.recibe);
          const ganancia = await texto("ganancia");
          expect(ganancia).toMatch(TEXTO.ganancia);
          info.annotations.push({ type: "borde-ganancia", description: ganancia });
          const escenario = await texto("escenario");
          expect(escenario).toMatch(TEXTO.escenarioVenta);
          expect(ultimoMonto(escenario), "el $ del escenario es el mismo de «Recibe»").toBe(monto(recibe));
          // En la venta el «para no perder» no está a la vista (queda en el detalle plegado).
          await expect(d.locator('[data-cifra="no-perder"]')).toHaveCount(0);
          await expect(d.locator('[data-cifra="paga"]')).toHaveCount(0);
          elementos = [["sim", r.locator("[data-numero-simulacion]")], ["recibe", cifra("recibe")], ["escenario", cifra("escenario")]];
        }
        await expect(r.locator("[data-numero-simulacion]")).toHaveText(/^SIM-\d{6,}$/);
        // El plegado del detalle: se ubica por su marca; «Ver detalle» (F2).
        const plegado = d.locator('details[data-plegado="calculo"]');
        await expect(plegado).toHaveCount(1);
        expect(await plegado.evaluate((e) => (e as HTMLDetailsElement).open), "el detalle nace cerrado").toBe(false);
        await expect(plegado.locator("summary"), "el rótulo del detalle es «Ver detalle»").toHaveText("Ver detalle");

        // ---- sin bajar: el resultado al borde de arriba (bajo las barras fijas) y todo dentro de 375 × 667
        const reservado = await llevarAlTope(page, r);
        const fallos: string[] = [];
        for (const [clave, el] of elementos) {
          await expect(el).toBeVisible();
          const c = await caja(el);
          medidas[clave] = c;
          if (!(c.top >= 0 && c.bottom <= VENTANA.height)) fallos.push(`${clave}: top ${c.top}, bottom ${c.bottom}`);
        }
        info.annotations.push({ type: "medicion-375x667", description: `${caso} ${nombre} (barras fijas: ${reservado} px): ${JSON.stringify(medidas)}` });
        writeFileSync(resolve(CARPETA, `mediciones-${caso}-${nombre}.json`), JSON.stringify({ viewport: VENTANA, barrasFijasPx: reservado, medidas }, null, 2));
        await page.screenshot({ path: resolve(CARPETA, `fase1-${caso}-${nombre}.png`), fullPage: true });
        expect(fallos, `deben verse sin bajar (top >= 0 y bottom <= ${VENTANA.height})`).toEqual([]);
        expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), "sin desborde horizontal").toBe(0);

        // ---- ausencias: ni a la vista ni en el DOM de la zona del resultado (todo el .op-sim-resultado) ni en el formulario
        const dom = (await r.textContent()) ?? "";
        for (const prohibido of ["Veredicto del sistema", "Su plan dice", "Resumen y datos", "Para revisar", "Explicar con IA", "Qué quiere ver", "La acción sola", "Con mi plan y portafolio", "A otros precios"]) {
          expect(dom, `«${prohibido}» no puede estar en el DOM del resultado`).not.toContain(prohibido);
        }
        expect(dom).not.toMatch(/\bSIN VEREDICTO\b|\bESPERAR\b/);
        const palabrasSueltas = await r.evaluate((raiz) => [...raiz.querySelectorAll("*")].filter((e) => e.children.length === 0 && /^(SÍ|SI|NO|ESPERAR)$/.test((e.textContent ?? "").trim())).map((e) => e.outerHTML.slice(0, 80)));
        expect(palabrasSueltas, "SÍ/NO/ESPERAR como veredicto").toEqual([]);
        await expect(r.locator("[data-veredicto], .op-decision-linea, .op-decision-corto, [data-espera]")).toHaveCount(0);
        await expect(r.getByRole("group", { name: "Qué quiere ver" })).toHaveCount(0);
        await expect(r.locator("table.op-sim-sensibilidad, details[data-plegado='tabla'], details[data-plegado='simulacion'], details[data-plegado='motivo'], details.op-sim-detalle, [data-opinion-ia]")).toHaveCount(0);
        await expect(r.getByRole("button", { name: /Explicar con IA/ })).toHaveCount(0);
        await expect(seccion(page).getByLabel(/saldo/i)).toHaveCount(0);
        expect(await seccion(page).locator("form").evaluate((f) => f.textContent ?? "")).not.toMatch(/saldo/i);
        expect(await seccion(page).locator("form #sim-saldo, form [name*='saldo' i]").count()).toBe(0);

        // ---- lenguaje: el texto visible, y también con el detalle abierto
        expect(await r.innerText()).not.toMatch(PROHIBIDAS);
        await plegado.locator("summary").click();
        expect(await r.innerText(), "con el detalle abierto").not.toMatch(PROHIBIDAS);
        expect((await r.textContent()) ?? "").not.toMatch(PROHIBIDAS);
        await page.screenshot({ path: resolve(CARPETA, `fase1-${caso}-${nombre}-detalle-abierto.png`), fullPage: true });
        expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), "sin desborde con el detalle abierto").toBe(0);
      });
    });
  }
}
