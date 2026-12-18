/**
 * E2E de los campos opcionales del simulador de /operar (defecto: en una simulación guardada real llegaron vacíos). Datos inventados (FICTA).
 *  D-039 fase 1: el formulario ya no tiene el campo del saldo; el cliente manda siempre `saldoComisionista: ""` (la ruta de explicar exige las 7 claves) y la fila guarda `saldo` null.
 *  1. Llenos y válidos: el POST lleva los cuatro textos y la fila guarda lo recibido y lo normalizado (precio actual y punta OK; saldo siempre vacío).
 *  2. Punta ignorada (hora «10.35»): el POST la lleva, la pantalla avisa y la fila guarda IGNORADA sin las claves crudas de la punta.
 *  3. Vacíos: el POST lleva saldo (siempre) y precio actual vacíos y ninguna clave de punta; la fila queda con nulos (la forma de la simulación reportada).
 *  4. Formato de trii (copiado de la pantalla: «$», espacio, punto de miles y coma decimal): debe llegar, leerse y guardarse como en la prueba 1.
 *  5. Formato de trii a 18.900: el límite se prellena con el precio de trii tal cual, y todo llega y se guarda sin perder ceros (no 18,9 ni 189000).
 * Lee la fila de la base e2e en solo lectura. ESCRIBE filas de simulacion_guardada (solo inserción): el prefijo «zz-» lo hace correr al final.
 */
import { expect, type Page, type Request } from "@playwright/test";
import { baseE2E, cerrarBaseE2E } from "./cuentas";
import { simularSiguiendoElAviso } from "./apoyo/aviso-precio";
import { iniciarSesion, test } from "./sesion";
import { sembrarTarifaTrii } from "./tarifa-trii";

const seccion = (page: Page) => page.locator("section.op-simulador");
const esSimular = (r: Request) => r.url().endsWith("/api/operar/simular") && r.method() === "POST";
const CAMPO_PRECIO_ACTUAL = "Precio actual en trii Pro ($, opcional)";

test.beforeAll(async () => {
  await sembrarTarifaTrii();
});
test.afterAll(async () => {
  await cerrarBaseE2E();
});

/** Compra de FICTA a 1.000 (el comisionista del dueño es fijo, TRII: D6); deja «Datos de trii (opcional)» abierto. */
async function prepararBasico(page: Page): Promise<void> {
  const s = seccion(page);
  await expect(s.getByRole("heading", { level: 2, name: "¿Y si…?" })).toBeVisible();
  const especie = s.getByLabel("Especie", { exact: true });
  await especie.selectOption({ label: await especie.locator("option").filter({ hasText: /FICTA/ }).first().innerText() });
  await s.getByLabel("Operación", { exact: true }).selectOption("COMPRAR");
  await s.getByLabel("Cantidad de acciones", { exact: true }).fill("10");
  await s.getByLabel("Precio por acción ($)", { exact: true }).fill("1.000");
  await s.locator("details.op-sim-mas-datos > summary").click();
}

async function llenarOpcionales(page: Page, hora: string, v = { actual: "1.010", compra: "995", venta: "1.005" }): Promise<void> {
  const s = seccion(page);
  await expect(s.getByLabel(/saldo/i)).toHaveCount(0);
  await s.getByLabel(CAMPO_PRECIO_ACTUAL, { exact: true }).fill(v.actual);
  await s.getByLabel("Punta de compra en trii ($, opcional)", { exact: true }).fill(v.compra);
  await s.getByLabel("Punta de venta en trii ($, opcional)", { exact: true }).fill(v.venta);
  await s.getByLabel("Hora de la punta (opcional, como 10:35)", { exact: true }).fill(hora);
}

/** Pulsa Simular y devuelve el cuerpo JSON del POST y la respuesta. */
async function simular(page: Page) {
  const pedido = page.waitForRequest(esSimular);
  const respuesta = page.waitForResponse((r) => esSimular(r.request()));
  await simularSiguiendoElAviso(seccion(page));
  const cuerpo = JSON.parse((await pedido).postData() ?? "{}") as Record<string, unknown>;
  return { cuerpo, respuesta: await respuesta };
}

/** La única fila del usuario (solo lectura): sus `entradas`. */
async function entradasDe(email: string) {
  const db = baseE2E();
  const u = await db.usuario.findUniqueOrThrow({ where: { email }, select: { id: true } });
  const filas = await db.simulacionGuardada.findMany({ where: { usuarioId: u.id }, select: { entradas: true } });
  expect(filas).toHaveLength(1);
  return filas[0]!.entradas as { precioLimite: string; saldo: string | null; precioActual: string | null; punta: unknown; recibidas: Record<string, string> };
}

const titulo = (page: Page) => seccion(page).getByRole("heading", { level: 3, name: "Resultado de la simulación" });
// E3b (a) · A3 · la última es la marca «precio de trii escrito por Jelk»: con el campo vacío no viaja ni se guarda.
const CLAVES_PUNTA = ["puntaCompra", "puntaVenta", "puntaHora", "instanteYahoo", "precioActualEscritoPorDueno"];

test.describe("los campos opcionales del simulador del dueño", () => {
  test("llenos y válidos: llegan al servidor y se guardan", async ({ page }, info) => {
    const cuenta = await iniciarSesion(page, info, "dueno-opcionales-llenos");
    await page.goto("/operar");
    await prepararBasico(page);
    await llenarOpcionales(page, "10:35");
    const { cuerpo, respuesta } = await simular(page);

    // E3b (a) · A3 · el dueño ESCRIBIÓ el precio de trii («1.010»): viaja la marca y no el puntero de Yahoo.
    expect(cuerpo).toMatchObject({ saldoComisionista: "", precioActual: "1.010", puntaCompra: "995", puntaVenta: "1.005", puntaHora: "10:35", precioActualEscritoPorDueno: "SI" });
    expect(cuerpo).not.toHaveProperty("instanteYahoo");
    expect(respuesta.status()).toBe(200);
    await expect(titulo(page)).toBeVisible();
    await expect(seccion(page).locator("[data-numero-simulacion]")).toHaveText(/^SIM-\d{6,}$/);
    await expect(seccion(page).locator("[data-punta-ignorada]")).toHaveCount(0);

    const e = await entradasDe(cuenta.email);
    expect(e.recibidas).toMatchObject({ saldoComisionista: "", precioActual: "1.010", puntaCompra: "995", puntaVenta: "1.005", puntaHora: "10:35", precioActualEscritoPorDueno: "SI" });
    expect(e.saldo).toBeNull();
    expect(e.precioActual).toBe("1010");
    expect(e.punta).toEqual({ estado: "OK", compra: "995", venta: "1005", hora: "10:35" });
  });

  test("punta ignorada (hora no válida): el POST la lleva, la pantalla avisa y la fila guarda el motivo en `punta` y lo escrito en `recibidas`", async ({ page }, info) => {
    const cuenta = await iniciarSesion(page, info, "dueno-opcionales-ignorada");
    await page.goto("/operar");
    await prepararBasico(page);
    await llenarOpcionales(page, "10.35");
    const { cuerpo, respuesta } = await simular(page);

    expect(cuerpo).toMatchObject({ saldoComisionista: "", precioActual: "1.010", puntaCompra: "995", puntaVenta: "1.005", puntaHora: "10.35" });
    expect(respuesta.status()).toBe(200);
    await expect(titulo(page)).toBeVisible();
    await expect(seccion(page).locator("[data-punta-ignorada]")).toBeVisible();

    const e = await entradasDe(cuenta.email);
    expect(e.punta).toEqual({ estado: "IGNORADA", motivo: "HORA_NO_VALIDA" });
    // D-039 fase 2: lo que escribió en la punta ignorada se guarda en `recibidas` (tal cual, sin recorte: son cortos); en `punta` solo va el motivo.
    expect(e.recibidas).toMatchObject({ saldoComisionista: "", precioActual: "1.010", puntaCompra: "995", puntaVenta: "1.005", puntaHora: "10.35" });
    expect(e).not.toHaveProperty("recortadas");
    expect(e.saldo).toBeNull();
    expect(e.precioActual).toBe("1010");
  });

  test("vacíos: el POST lleva saldo y precio actual vacíos, sin punta, y la fila queda con nulos", async ({ page }, info) => {
    const cuenta = await iniciarSesion(page, info, "dueno-opcionales-vacios");
    await page.goto("/operar");
    await prepararBasico(page);
    // El precio actual pudo prellenarse con Yahoo: se borra a propósito.
    await seccion(page).getByLabel(CAMPO_PRECIO_ACTUAL, { exact: true }).fill("");
    const { cuerpo, respuesta } = await simular(page);

    expect(cuerpo).toMatchObject({ saldoComisionista: "", precioActual: "" });
    for (const k of CLAVES_PUNTA) expect(cuerpo).not.toHaveProperty(k);
    expect(respuesta.status()).toBe(200);
    await expect(titulo(page)).toBeVisible();

    const e = await entradasDe(cuenta.email);
    expect(e.recibidas).toMatchObject({ saldoComisionista: "", precioActual: "" });
    for (const k of CLAVES_PUNTA) expect(e.recibidas).not.toHaveProperty(k);
    expect(e.saldo).toBeNull();
    expect(e.precioActual).toBeNull();
    expect(e.punta).toBeNull();
  });

  test("formato de trii (con «$», espacio, punto de miles y coma): llega, se lee y se guarda", async ({ page }, info) => {
    const cuenta = await iniciarSesion(page, info, "dueno-opcionales-trii");
    await page.goto("/operar");
    await prepararBasico(page);
    const textos = { actual: "$ 1.010,0", compra: "$ 995,0", venta: "$ 1.005,0" };
    await llenarOpcionales(page, "10:35", textos);
    const { cuerpo, respuesta } = await simular(page);

    expect(cuerpo).toMatchObject({ saldoComisionista: "", precioActual: textos.actual, puntaCompra: textos.compra, puntaVenta: textos.venta, puntaHora: "10:35" });
    expect(respuesta.status(), `cuerpo de la respuesta: ${await respuesta.text()}`).toBe(200);
    const e = await entradasDe(cuenta.email);
    expect({ saldo: e.saldo, precioActual: e.precioActual, punta: e.punta, recibidas: e.recibidas }).toEqual({
      saldo: null,
      precioActual: "1010",
      punta: { estado: "OK", compra: "995", venta: "1005", hora: "10:35" },
      recibidas: expect.objectContaining({ saldoComisionista: "", precioActual: textos.actual, puntaCompra: textos.compra, puntaVenta: textos.venta, puntaHora: "10:35" }),
    });
    await expect(titulo(page)).toBeVisible();
    await expect(seccion(page).locator("[data-numero-simulacion]")).toHaveText(/^SIM-\d{6,}$/);
    await expect(seccion(page).locator("[data-punta-ignorada]")).toHaveCount(0);
  });

  test("formato de trii a 18.900: el límite se prellena tal cual y todo se guarda sin cambiar la cifra", async ({ page }, info) => {
    const cuenta = await iniciarSesion(page, info, "dueno-opcionales-18900");
    await page.goto("/operar");
    const s = seccion(page);
    await expect(s.getByRole("heading", { level: 2, name: "¿Y si…?" })).toBeVisible();
    const especie = s.getByLabel("Especie", { exact: true });
    await especie.selectOption({ label: await especie.locator("option").filter({ hasText: /FICTA/ }).first().innerText() });
    await s.getByLabel("Operación", { exact: true }).selectOption("COMPRAR");
    await s.getByLabel("Cantidad de acciones", { exact: true }).fill("10");
    await s.locator("details.op-sim-mas-datos > summary").click();
    const trii = "$ 18.900,0";
    const actual = s.getByLabel(CAMPO_PRECIO_ACTUAL, { exact: true });
    await actual.fill(trii);
    await actual.press("Tab");

    // El límite SIN tocar se prellena con el precio de trii, tal cual, y su ayuda dice de dónde sale.
    const limite = s.getByLabel("Precio por acción ($)", { exact: true });
    await expect(limite).toHaveValue(trii);
    await expect(s.locator("#sim-ayuda-precio")).toContainText("Último precio: trii Pro");

    await s.getByLabel("Punta de compra en trii ($, opcional)", { exact: true }).fill(trii);
    await s.getByLabel("Punta de venta en trii ($, opcional)", { exact: true }).fill(trii);
    await s.getByLabel("Hora de la punta (opcional, como 10:35)", { exact: true }).fill("10:35");
    await limite.fill(trii);
    const { cuerpo, respuesta } = await simular(page);

    expect(cuerpo).toMatchObject({ precioLimite: trii, precioActual: trii, puntaCompra: trii, puntaVenta: trii });
    expect(respuesta.status(), `cuerpo de la respuesta: ${await respuesta.text()}`).toBe(200);
    const e = await entradasDe(cuenta.email);
    test.info().annotations.push({ type: "fila-guardada", description: JSON.stringify({ precioLimite: e.precioLimite, precioActual: e.precioActual, saldo: e.saldo, punta: e.punta, recibidas: e.recibidas }) });
    expect({ precioLimite: e.precioLimite, precioActual: e.precioActual, saldo: e.saldo, punta: e.punta, recibidas: e.recibidas }).toEqual({
      precioLimite: "18900",
      precioActual: "18900",
      saldo: null,
      punta: { estado: "OK", compra: "18900", venta: "18900", hora: "10:35" },
      recibidas: expect.objectContaining({ precioLimite: trii, precioActual: trii, saldoComisionista: "", puntaCompra: trii, puntaVenta: trii, puntaHora: "10:35" }),
    });
    // Ni 18,9 ni 189000: la cifra no se corre de lugar.
    expect(e.precioLimite).not.toBe("18.9");
    expect(e.precioLimite).not.toBe("189000");
    expect(e.punta).not.toMatchObject({ compra: "18.9" });
    expect(e.punta).not.toMatchObject({ compra: "189000" });
    await expect(titulo(page)).toBeVisible();
    await expect(s.locator("[data-numero-simulacion]")).toHaveText(/^SIM-\d{6,}$/);
    await expect(s.locator("[data-punta-ignorada]")).toHaveCount(0);
  });
});
