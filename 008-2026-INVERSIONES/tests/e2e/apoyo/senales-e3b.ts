/**
 * Apoyo de los e2e de las ocho señales (E3b (a) · A5): el formulario del dueño, las cajas de 375 × 667 y la medida que se guarda en E2E_CAPTURAS_DIR. Lo comparten
 * zz-operar-senales-e3b.spec.ts y zzzzz-operar-senales-e3b-venta.spec.ts. Solo especies FICT; no es una prueba.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { expect, type Locator, type Page, type Request, type TestInfo } from "@playwright/test";
import { simularSiguiendoElAviso } from "./aviso-precio";

export const VENTANA = { width: 375, height: 667 };
export const PROHIBIDAS = /compre|venda|conviene|vale la pena/i;
export const CAMPO_PRECIO_ACTUAL = "Precio actual en trii Pro ($, opcional)";
export const ORDEN_V3 = ["dividendo", "comision", "no-perder", "ganancia-real", "historia", "tendencia", "puntas", "escenarios"] as const;

export const seccion = (page: Page) => page.locator("section.op-simulador");
export const resultado = (page: Page) => seccion(page).locator(".op-sim-resultado");
export const esPedido = (q: Request) => q.url().endsWith("/api/operar/simular") && q.method() === "POST";
export const esSimularRespuesta = (r: { url(): string; request(): { method(): string } }) => r.url().endsWith("/api/operar/simular") && r.request().method() === "POST";
export const texto = async (l: Locator): Promise<string> => (await l.innerText()).replace(/\s+/g, " ").trim();
export const caja = (l: Locator) => l.evaluate((el) => {
  const b = el.getBoundingClientRect();
  const r2 = (n: number) => Math.round(n * 100) / 100;
  return { top: r2(b.top), bottom: r2(b.bottom), left: r2(b.left), right: r2(b.right), alto: r2(b.height), ancho: r2(b.width) };
});
/**
 * Lo que se corta o se sale de su caja, en el elemento y en cada ancestro hasta `section` (tolerancia de 1 px): a lo ANCHO, todo contenido más ancho que su caja; a lo ALTO, solo si el elemento recorta (overflow distinto de «visible»):
 * con «visible», un texto de línea alta que asoma unos píxeles no se corta (queda dicho el overflow vertical de cada uno para distinguirlo).
 */
export const cortes = (l: Locator) => l.evaluate((el) => {
  const malos: string[] = [];
  for (let n: Element | null = el; n !== null && n.tagName !== "BODY"; n = n.parentElement) {
    const h = n as HTMLElement;
    const e = getComputedStyle(h);
    const nombre = `${n.tagName.toLowerCase()}${h.className ? `.${String(h.className).split(" ")[0]}` : ""}`;
    if (h.scrollWidth > h.clientWidth + 1) malos.push(`${nombre}: ancho del contenido ${h.scrollWidth} > caja ${h.clientWidth} (overflow-x ${e.overflowX})`);
    if (h.scrollHeight > h.clientHeight + 1 && e.overflowY !== "visible") malos.push(`${nombre}: alto del contenido ${h.scrollHeight} > caja ${h.clientHeight} (overflow-y ${e.overflowY})`);
    if (n.tagName === "SECTION") break;
  }
  return malos;
});
export const desborde = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

export interface Orden {
  readonly especie: RegExp;
  /** Por omisión, COMPRAR. */
  readonly lado?: "COMPRAR" | "VENDER";
  readonly cantidad?: string;
  readonly precio: string;
  /** El precio actual de trii Pro que el DUEÑO escribe; sin él, el campo no se toca. */
  readonly precioActual?: string;
  readonly punta?: { readonly compra: string; readonly venta: string; readonly hora?: string };
}

/** Llena el formulario del dueño, simula (siguiendo el aviso del ±20 %) y devuelve el resultado, el cuerpo del POST y la respuesta. */
export async function simular(page: Page, o: Orden): Promise<{ r: Locator; pedido: Record<string, unknown>; respuesta: Record<string, unknown> }> {
  await page.goto("/operar");
  const s = seccion(page);
  await expect(s.getByRole("heading", { level: 2, name: "¿Y si…?" })).toBeVisible();
  const especie = s.getByLabel("Especie", { exact: true });
  await especie.selectOption({ label: await especie.locator("option").filter({ hasText: o.especie }).first().innerText() });
  await s.getByLabel("Operación", { exact: true }).selectOption(o.lado ?? "COMPRAR");
  await s.getByLabel("Cantidad de acciones", { exact: true }).fill(o.cantidad ?? "10");
  await s.getByLabel("Precio por acción ($)", { exact: true }).fill(o.precio);
  if (o.punta !== undefined || o.precioActual !== undefined) await s.locator("details.op-sim-mas-datos > summary").click();
  if (o.precioActual !== undefined) await s.getByLabel(CAMPO_PRECIO_ACTUAL, { exact: true }).fill(o.precioActual);
  if (o.punta !== undefined) {
    await s.getByLabel("Punta de compra en trii ($, opcional)", { exact: true }).fill(o.punta.compra);
    await s.getByLabel("Punta de venta en trii ($, opcional)", { exact: true }).fill(o.punta.venta);
    await s.getByLabel("Hora de la punta (opcional, como 10:35)", { exact: true }).fill(o.punta.hora ?? "10:35");
  }
  const enviado = page.waitForRequest(esPedido);
  const recibida = page.waitForResponse(esSimularRespuesta);
  await simularSiguiendoElAviso(s);
  const pedido = JSON.parse((await enviado).postData() ?? "{}") as Record<string, unknown>;
  const respuesta = await recibida;
  expect(respuesta.status()).toBe(200);
  const r = resultado(page);
  await expect(r.getByRole("heading", { level: 3, name: "Resultado de la simulación" })).toBeVisible();
  return { r, pedido, respuesta: (await respuesta.json()) as Record<string, unknown> };
}

export const detalleDe = (r: Locator) => r.locator('[data-decision] details[data-plegado="calculo"]');
export const abrirDetalle = async (r: Locator): Promise<Locator> => {
  const d = detalleDe(r);
  await expect(d).toHaveCount(1);
  if (!(await d.evaluate((e) => (e as HTMLDetailsElement).open))) await d.locator(":scope > summary").click();
  return d;
};
export const linea = (d: Locator, clave: string) => d.locator(`li[data-senal="${clave}"]`);
export const aviso = (r: Locator, clave: string) => r.locator(`[data-decision] [data-avisos] [data-aviso="${clave}"]`);
export const principal = (r: Locator) => r.locator("[data-decision] [data-sin-dato-principal], [data-decision] [data-sin-avisos]");

export const CAPTURAS = process.env["E2E_CAPTURAS_DIR"];
/** Imprime la medida («MEDIDA-375x667 …»), la anota en la prueba y, con E2E_CAPTURAS_DIR, la escribe en esa carpeta. */
export const guardarMedida = (info: TestInfo, nombre: string, medida: unknown): void => {
  const l = `MEDIDA-375x667 ${nombre} ${JSON.stringify(medida)}`;
  console.log(l);
  info.annotations.push({ type: "medicion-375x667", description: l });
  if (CAPTURAS === undefined) return;
  mkdirSync(CAPTURAS, { recursive: true });
  writeFileSync(path.join(CAPTURAS, `${nombre}.json`), `${JSON.stringify(medida, null, 2)}\n`);
};
export const rutaCaptura = (info: TestInfo, nombre: string): string => (CAPTURAS === undefined ? info.outputPath(`${nombre}.png`) : path.join(CAPTURAS, `${nombre}.png`));
