/**
 * E2E de la zona de decisión del dueño en el simulador de /operar (D-035, recortada en D-039 fase 1), contra la base e2e sembrada (tests/e2e/sembrar.ts). Datos inventados (FICTA, FICTB).
 * A la vista, las líneas del boceto v2 (COMPRA: «Paga», su desglose, «Para no perder» y la línea a 3 meses; VENTA: «Recibe», la ganancia real y la línea a 3 meses); lo demás, en un
 * <details data-plegado="calculo"> cerrado que el e2e abre antes de mirarlo: las señales, la probabilidad y, solo con un «por cobrar», el dividendo (D5 de E2': salen «equilibrio» y el dividendo próximo).
 *  - el dueño simula una compra y una venta con la tarifa de Trii sembrada aquí (D6: el comisionista del dueño es fijo, sin selector);
 *  - NO hay veredicto, ni «Su plan dice», ni plazo mínimo, ni ESPERAR, ni sección del plan: ni a la vista ni en el DOM de la zona;
 *  - la familia no ve la zona y su respuesta no trae la clave `decision`;
 *  - a 375 px, claro y oscuro: sin desborde, el texto con contraste AA, la zona anunciada con su encabezado (solo para lectores de pantalla) y ningún consejo.
 * La medición de 375 × 667 de la fase 1 vive en zz-operar-fase1-375.spec.ts.
 */
import { expect, type Locator, type Page } from "@playwright/test";
import { emitirAccesoFamiliar } from "../../src/auth/familia";
import { prohibidasEnZonaDecision as prohibidasEn } from "../unit/operar/decision/apoyo/lenguaje-zona";
import { prohibidasEn as prohibidasGlobal } from "../unit/operar/informe/lenguaje";
import { textoSinDecision } from "./sin-decision";
import { baseE2E, cerrarBaseE2E, sufijo } from "./cuentas";
import { llevarAlTope } from "./primera-pantalla";
import { sembrarTarifaAV } from "./tarifa-av";
import { sembrarTarifaTrii } from "./tarifa-trii";
import { simularSiguiendoElAviso } from "./apoyo/aviso-precio";
import { enrolarEnPagina, iniciarSesion, pasarClave, test } from "./sesion";

const MOVIL = { width: 375, height: 812 };
const seccion = (page: Page) => page.locator("section.op-simulador");
const decision = (page: Page) => page.locator("[data-decision]");
const desborde = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test.afterAll(async () => {
  await cerrarBaseE2E();
});

/** Contraste WCAG del texto contra el primer fondo opaco de sus ancestros. */
const contraste = (l: Locator) =>
  l.evaluate((el) => {
    const rgba = (c: string) => (c.match(/[\d.]+/g) ?? []).map(Number);
    const lum = ([r, g, b]: number[]) => {
      const f = (v: number) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
      return 0.2126 * f(r!) + 0.7152 * f(g!) + 0.0722 * f(b!);
    };
    let fondo: Element | null = el;
    while (fondo && (rgba(getComputedStyle(fondo).backgroundColor)[3] ?? 1) === 0) fondo = fondo.parentElement;
    const bg = fondo ? getComputedStyle(fondo).backgroundColor : getComputedStyle(document.body).backgroundColor;
    const [l1, l2] = [lum(rgba(getComputedStyle(el).color)), lum(rgba(bg))].sort((x, y) => y - x);
    return (l1! + 0.05) / (l2! + 0.05);
  });

async function simular(page: Page, p: { lado: "COMPRAR" | "VENDER"; especie: RegExp; cantidad: string; precio: string; comisionista?: "AV" }): Promise<Locator> {
  await page.goto("/operar");
  const s = seccion(page);
  await expect(s.getByRole("heading", { level: 2, name: "¿Y si…?" })).toBeVisible();
  await s.getByLabel("Especie", { exact: true }).selectOption({ label: await s.getByLabel("Especie", { exact: true }).locator("option").filter({ hasText: p.especie }).first().innerText() });
  await s.getByLabel("Operación", { exact: true }).selectOption(p.lado);
  await s.getByLabel("Cantidad de acciones", { exact: true }).fill(p.cantidad);
  await s.getByLabel("Precio por acción ($)", { exact: true }).fill(p.precio);
  // D6: el dueño no tiene selector (su comisionista es TRII). Solo la familia elige: la prueba de la familia pasa «AV».
  if (p.comisionista !== undefined) await s.getByLabel("Comisionista", { exact: true }).selectOption(p.comisionista);
  await simularSiguiendoElAviso(s);
  await expect(s.getByRole("heading", { level: 3, name: "Resultado de la simulación" })).toBeVisible();
  return decision(page);
}

/**
 * Abre los plegados VISIBLES (cerrados por omisión) para leer lo que guardan. Solo los visibles: en el modo «La acción sola» el
 * «Ver detalle» va escondido (`hidden`) y no se puede abrir, y uno anidado se abre cuando su padre ya está abierto.
 */
const abrirPlegados = async (d: Locator) => {
  const resumenes = d.locator("details:not([open]) > summary:visible");
  for (let n = await resumenes.count(); n > 0; n = await resumenes.count()) await resumenes.first().click();
};

const ordenDeSecciones = (d: Locator) => d.locator("section[data-seccion]").evaluateAll((l) => l.map((x) => x.getAttribute("data-seccion")));
/** D5: «equilibrio» nunca está; la probabilidad va primero; «dividendo» solo con filas de «por cobrar» (si está, todas sus filas lo son). */
const exigirSeccionesD5 = async (d: Locator, conPorCobrar: boolean) => {
  const claves = await ordenDeSecciones(d);
  expect(claves, "sin «equilibrio»").not.toContain("equilibrio");
  expect(claves[0]).toBe("probabilidad");
  expect(claves.filter((c) => c !== "probabilidad" && c !== "dividendo")).toEqual([]);
  if (!conPorCobrar) expect(claves, "sin «por cobrar» la sección «dividendo» no sale").toEqual(["probabilidad"]);
  else if (claves.includes("dividendo")) expect(await d.locator('[data-seccion="dividendo"]').innerText()).toMatch(/por cobrar|por verificar/);
};

const MONTO = String.raw`\$ [\d.]+(,\d{1,2})?`;
/** Lo que el dueño ya no ve en ninguna parte de la zona (ni a la vista ni en el DOM). */
const SALIO = ["Veredicto del sistema", "Su plan dice", "Su plan", "Plazo mínimo", "plazo mínimo", "umbral", "ESPERAR", "SIN VEREDICTO", "no venda antes de", "MONTO_ORDEN_BAJO", "Mínimo por orden"];
const sinLoQueSalio = async (d: Locator) => {
  const dom = (await d.textContent()) ?? "";
  for (const x of SALIO) expect(dom, `«${x}» no está en la zona del dueño`).not.toContain(x);
  await expect(d.locator("[data-veredicto], [data-espera], [data-seccion='plan'], [data-cifra='plazo'], .op-decision-linea, .op-decision-corto, [data-plegado='motivo']")).toHaveCount(0);
};

test.describe("el dueño ve lo que calcula el sistema", () => {
  test.beforeAll(async () => { await sembrarTarifaTrii(); });

  test("compra con tarifa: a la vista Paga, su desglose, Para no perder y la línea a 3 meses; el detalle plegado trae las 3 secciones en orden; sin veredicto ni plan ni consejo", async ({ page }, info) => {
    await iniciarSesion(page, info, "dueno-decision-compra");
    const d = await simular(page, { lado: "COMPRAR", especie: /FICTA/, cantidad: "10", precio: "1.000" });
    // La zona se anuncia con un encabezado (visible solo para lectores de pantalla desde F3: existe en el DOM, no se exige que se vea).
    await expect(d.getByRole("heading", { level: 4, name: "Cifras de la orden", includeHidden: true })).toHaveCount(1);
    const cifras = d.locator("[data-cifra]");
    expect(await cifras.evaluateAll((l) => l.map((x) => x.getAttribute("data-cifra")))).toEqual(["paga", "desglose", "no-perder", "escenario"]);
    for (const c of await cifras.all()) await expect(c).toBeVisible();
    await expect(d.locator('[data-cifra="paga"]')).toHaveText(new RegExp(`^Paga ${MONTO}$`));
    await expect(d.locator('[data-cifra="desglose"]')).toHaveText(new RegExp(`^orden ${MONTO} \\+ comisión ${MONTO} \\(\\d+,\\d{2} %\\)$`));
    await expect(d.locator('[data-cifra="no-perder"]')).toHaveText(new RegExp(`^Para no perder: vender sobre ${MONTO} \\([+−-]\\d+,\\d %\\)$`));
    await expect(d.locator('[data-cifra="escenario"]')).toHaveText(new RegExp(`^Con la historia: (\\d{1,2}|más de 99|menos de 1) % de estar sobre ${MONTO} en 3 meses$`));
    await expect(d.locator("[data-cifras]")).toHaveAttribute("data-n", "4");
    // Ajuste (opinión de la IA): sin opinión no hay tarjeta, ni siquiera plegada.
    await expect(d.locator("[data-opinion-ia]")).toHaveCount(0);
    await expect(d.locator('[data-seccion="equilibrio"]')).toHaveCount(0);
    // Todo lo demás, plegado y cerrado: solo el detalle del cálculo (no hay tabla de ±2 %, ni resumen, ni motivo).
    const plegados = seccion(page).locator(".op-sim-resultado details");
    for (const det of await plegados.all()) expect(await det.evaluate((e) => (e as HTMLDetailsElement).open)).toBe(false);
    await expect(seccion(page).locator(".op-sim-resultado details[data-plegado='calculo']")).toHaveCount(1);
    await expect(seccion(page).locator(".op-sim-titular, table.op-sim-sensibilidad")).toHaveCount(0);
    await abrirPlegados(seccion(page).locator(".op-sim-resultado"));
    await exigirSeccionesD5(d, false); // una compra nunca tiene «por cobrar»
    await expect(d.locator("section[data-seccion] h5")).toHaveText(["Probabilidad"]);
    const probabilidad = d.locator('[data-seccion="probabilidad"]');
    for (const plazo of ["1 mes", "3 meses", "6 meses", "12 meses"]) await expect(probabilidad).toContainText(`${plazo}:`);
    await expect(probabilidad).toContainText(/\d{1,3} %; ganancia neta mediana/);
    await expect(d.locator('[data-seccion="dividendo"]'), "sin «por cobrar» la sección «dividendo» no sale").toHaveCount(0);
    // M2: el rótulo del salto de precio, una sola vez en toda la pantalla.
    expect(((await seccion(page).innerText()).match(/inferida de la historia \(2025-2026\), sin fuente oficial/g) ?? []).length).toBe(1);
    const texto = await d.innerText();
    expect(prohibidasEn(texto)).toEqual([]);
    expect(texto).not.toMatch(/POR_VERIFICAR|MENOR_QUE_MINIMO|EN_REGLA|SIN_REGLA|DATOS_INSUFICIENTES/);
    await sinLoQueSalio(d);
    expect(prohibidasEn(await d.innerText())).toEqual([]);
    expect(prohibidasGlobal(await textoSinDecision(seccion(page)))).toEqual([]);
    expect(await seccion(page).locator("[aria-live], [role=status]:not([data-sim-estado])").count()).toBe(0);
  });

  test("venta con tarifa: Recibe, la ganancia real y la línea a 3 meses a la vista; en el detalle, primero el neto frente al costo de los lotes y luego la recompra", async ({ page }, info) => {
    await iniciarSesion(page, info, "dueno-decision-venta");
    const d = await simular(page, { lado: "VENDER", especie: /FICTA/, cantidad: "10", precio: "1.000" });
    expect(await d.locator("[data-cifra]").evaluateAll((l) => l.map((x) => x.getAttribute("data-cifra")))).toEqual(["recibe", "ganancia", "escenario"]);
    await expect(d.locator("[data-cifras]")).toHaveAttribute("data-n", "3");
    await expect(d.locator('[data-cifra="recibe"]')).toHaveText(new RegExp(`^Recibe ${MONTO}$`));
    await expect(d.locator('[data-cifra="ganancia"]')).toHaveText(new RegExp(`^(Ganancia|Pérdida) real ${MONTO} frente a su costo, ya con comisiones$|^Sin ganancia ni pérdida frente a su costo, ya con comisiones$`));
    await expect(d.locator('[data-cifra="escenario"]')).toHaveText(new RegExp(`^Si espera 3 meses: (\\d{1,2}|más de 99|menos de 1) % de recibir más que hoy \\(${MONTO}\\)$`));
    await expect(d.locator('[data-cifra="no-perder"]')).toBeHidden();
    await abrirPlegados(d);
    await exigirSeccionesD5(d, true); // la venta puede traer «por cobrar»; FICTA no necesariamente
    // La nota dice contra qué se compara y con qué tarifa.
    await expect(d.locator('[data-seccion="probabilidad"]')).not.toContainText("supere su costo");
    await expect(d.locator('[data-seccion="probabilidad"]')).toContainText("La comisión futura se calcula con la tarifa de hoy.");
    await expect(d.locator('[data-seccion="probabilidad"] li').filter({ hasText: /^3 meses/ })).toContainText(/(menos de 1|más de 99|\d{1,2}) %; diferencia mediana .* frente a recibir hoy/);
    await sinLoQueSalio(d);
    expect(prohibidasEn(await d.innerText())).toEqual([]);
  });

  for (const tema of ["light", "dark"] as const) {
    test(`a 375 px, ${tema === "light" ? "claro" : "oscuro"}: sin desborde, contraste AA, la zona anunciada con su encabezado y las cifras en la primera pantalla`, async ({ page }, info) => {
      await page.setViewportSize(MOVIL);
      await page.emulateMedia({ colorScheme: tema });
      await iniciarSesion(page, info, `dueno-decision-movil-${tema}`);
      for (const lado of ["COMPRAR", "VENDER"] as const) {
        const d = await simular(page, { lado, especie: /FICTA/, cantidad: "10", precio: "1.000" });
        // El título «Cifras de la orden» queda solo para lectores de pantalla: está en el DOM y la zona lo nombra (aria-labelledby).
        await expect(d.getByRole("heading", { level: 4, name: "Cifras de la orden", includeHidden: true })).toHaveCount(1);
        expect(await d.getAttribute("aria-labelledby")).toBeTruthy();
        expect(await desborde(page), `${lado} ${tema}`).toBe(0);
        expect(await d.locator("[data-cifra]").count(), `${lado} ${tema}`).toBeLessThanOrEqual(4);
        const reservado = await llevarAlTope(page, seccion(page).locator(".op-sim-resultado"));
        const caja = (await d.locator("[data-cifras]").boundingBox())!;
        expect(caja.y, `${lado} ${tema}: bajo las barras fijas (${reservado} px)`).toBeGreaterThanOrEqual(reservado - 1);
        expect(caja.y + caja.height, `${lado} ${tema}: las cifras terminan antes de los ${MOVIL.height} px`).toBeLessThanOrEqual(MOVIL.height);
        for (const l of [d.locator('[data-cifra]').first(), d.locator("[data-cifra]").last()]) {
          expect(await contraste(l), `${lado} ${tema}`).toBeGreaterThanOrEqual(4.5);
        }
        await page.screenshot({ path: info.outputPath(`operar-decision-375-${tema}-${lado.toLowerCase()}-cerrado.png`), fullPage: true });
        // Abiertos los plegados tampoco hay desborde y el contraste sigue.
        await abrirPlegados(seccion(page).locator(".op-sim-resultado"));
        expect(await desborde(page), `${lado} ${tema} abierto`).toBe(0);
        for (const l of [d.locator("h5").first(), d.locator("li[data-senal]").last(), d.locator("[data-tick] p").first()]) {
          expect(await contraste(l), `${lado} ${tema} abierto`).toBeGreaterThanOrEqual(4.5);
        }
        await page.screenshot({ path: info.outputPath(`operar-decision-375-${tema}-${lado.toLowerCase()}-abierto.png`), fullPage: true });
      }
    });
  }
});

test.describe("la familia no ve lo que calcula el sistema", () => {
  test("no hay sección en pantalla y la respuesta del servidor no trae la clave `decision`", async ({ page }, info) => {
    await sembrarTarifaAV();
    const cuenta = { email: `familiar-decision-${sufijo(info)}@ejemplo.invalid`, clave: "clave-ficticia-familiar-decision-e2e" };
    const { token } = await emitirAccesoFamiliar(baseE2E(), { email: cuenta.email, ahora: new Date() });
    await page.goto("about:blank");
    await page.goto(`/definir-clave#t=${token}&u=${encodeURIComponent(cuenta.email)}`);
    await page.getByLabel("Contraseña nueva").fill(cuenta.clave);
    await page.getByLabel("Repita la contraseña").fill(cuenta.clave);
    await page.getByRole("button", { name: "Definir contraseña" }).click();
    await expect(page.getByRole("main").getByRole("status")).toContainText("Contraseña definida");
    await pasarClave(page, cuenta, "/totp/enrolar");
    await enrolarEnPagina(page, cuenta);

    const respuesta = page.waitForResponse((r) => r.url().endsWith("/api/operar/simular") && r.request().method() === "POST");
    await simular(page, { lado: "COMPRAR", especie: /FICTA/, cantidad: "10", precio: "1.000", comisionista: "AV" });
    const cuerpo = (await (await respuesta).json()) as { ok: boolean; vista: Record<string, unknown> };
    expect(cuerpo.ok).toBe(true);
    expect("decision" in cuerpo.vista).toBe(false);
    expect(JSON.stringify(cuerpo)).not.toMatch(/"decision"|precioEquilibrio|veredicto/);
    await expect(decision(page)).toHaveCount(0);
    await expect(seccion(page)).not.toContainText("Lo que calcula el sistema");
    await expect(seccion(page)).toContainText("Valor de la orden");
  });
});
