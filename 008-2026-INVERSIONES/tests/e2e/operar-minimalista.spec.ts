/**
 * E2E del diseño MINIMALISTA del simulador de /operar (orden de Jelk, 28-11; diseno-hoja-de-vida-lider.md v1.1 «Simulador, a la vista»), recortado en D-039 fase 1, contra la
 * base e2e sembrada (tests/e2e/sembrar.ts). Datos inventados (FICTA). No escribe nada salvo la tarifa ficticia de Trii (tests/e2e/tarifa-trii.ts).
 *  - A 375 px, en claro y en oscuro: con todo cerrado, las 4 líneas de la compra (Paga, su desglose, Para no perder y la línea a 3 meses) caben en la primera pantalla (375 × 812) sin hacer
 *    scroll; no hay veredicto, ni tarjeta de la IA, ni selector de modo; lo demás está en el único `<details>` cerrado; no hay scroll horizontal; y TODO texto visible tiene contraste AA
 *    con los plegados cerrados y abiertos.
 *  - La línea grande (Paga o Recibe) es la de mayor tamaño de la zona; una compra deja 4 líneas y una venta 3, una por renglón y sin desborde a 375 px.
 *  - La punta (D5 y aviso único de E2'): el campo de la hora deja escribir «:» (sin `inputmode` numérico); una punta bien escrita la dice la señal 7 (ya no hay bloque `[data-punta]`);
 *    una mal escrita muestra su aviso y la simulación sigue.
 *  - El tick: el rótulo del salto de precio y el aviso del borde salen UNA sola vez en toda la pantalla.
 */
import { expect, type Locator, type Page } from "@playwright/test";
import { PUNTA_IGNORADA } from "../../src/app/operar/textos-simulador";
import { AVISO_TICK_EN_BORDE, ETIQUETA_TICK } from "../../src/app/operar/texto-tick";
import { cerrarBaseE2E } from "./cuentas";
import { llevarAlTope } from "./primera-pantalla";
import { simularSiguiendoElAviso } from "./apoyo/aviso-precio";
import { iniciarSesion, test } from "./sesion";
import { sembrarTarifaTrii } from "./tarifa-trii";

const MOVIL = { width: 375, height: 812 };
const AA_TEXTO = 4.5;
const AA_TEXTO_GRANDE = 3;
const seccion = (page: Page) => page.locator("section.op-simulador");
const resultado = (page: Page) => seccion(page).locator(".op-sim-resultado");
const desborde = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test.afterAll(async () => {
  await cerrarBaseE2E();
});

interface Orden { readonly lado?: "COMPRAR" | "VENDER"; readonly cantidad?: string; readonly precio?: string; readonly punta?: { readonly compra?: string; readonly venta?: string; readonly hora?: string } }

/** Simula una orden de FICTA con la tarifa de Trii (D6: el comisionista del dueño es fijo, sin selector). Por omisión, una compra sobre el mínimo por orden del plan sembrado (1.234.000), que no da un NO por regla dura. */
async function simular(page: Page, o: Orden = {}): Promise<Locator> {
  await page.goto("/operar");
  const s = seccion(page);
  await expect(s.getByRole("heading", { level: 2, name: "¿Y si…?" })).toBeVisible();
  const opcion = await s.getByLabel("Especie", { exact: true }).locator("option").filter({ hasText: /FICTA/ }).first().innerText();
  await s.getByLabel("Especie", { exact: true }).selectOption({ label: opcion });
  await s.getByLabel("Operación", { exact: true }).selectOption(o.lado ?? "COMPRAR");
  await s.getByLabel("Cantidad de acciones", { exact: true }).fill(o.cantidad ?? "1300");
  await s.getByLabel("Precio por acción ($)", { exact: true }).fill(o.precio ?? "1.000");
  if (o.punta !== undefined) {
    await s.locator("details.op-sim-mas-datos > summary").click();
    if (o.punta.compra !== undefined) await s.getByLabel("Punta de compra en trii ($, opcional)", { exact: true }).fill(o.punta.compra);
    if (o.punta.venta !== undefined) await s.getByLabel("Punta de venta en trii ($, opcional)", { exact: true }).fill(o.punta.venta);
    if (o.punta.hora !== undefined) await s.getByLabel("Hora de la punta (opcional, como 10:35)", { exact: true }).fill(o.punta.hora);
  }
  await simularSiguiendoElAviso(s);
  const r = resultado(page);
  await expect(r.getByRole("heading", { level: 3, name: "Resultado de la simulación" })).toBeVisible();
  await expect(r.locator("[data-decision] [data-cifra]").first()).toBeVisible();
  return r;
}

/** Abre, de afuera hacia adentro, todos los plegados visibles del resultado (los escondidos con `hidden` no se pueden abrir). */
const abrirTodo = async (r: Locator) => {
  const cerrados = r.locator("details:not([open]) > summary:visible");
  for (let n = await cerrados.count(); n > 0; n = await cerrados.count()) await cerrados.first().click();
};

/**
 * Los textos visibles del resultado cuyo contraste contra su fondo opaco queda bajo AA: 4,5 : 1, o 3 : 1 si el texto es grande (24 px o más, o 18,66 px
 * o más en negrita). Devuelve cuántos revisó y una descripción de cada uno que no cumple (vacío si todos cumplen). Mira cada elemento con texto propio y a la vista:
 * sin `display: none` ni `visibility: hidden` y fuera de un `<details>` cerrado (salvo su `summary`).
 */
const bajoAA = (r: Locator) =>
  r.evaluate((raiz, [normal, grande]) => {
    const rgba = (c: string) => (c.match(/[\d.]+/g) ?? []).map(Number);
    const lum = ([rr, g, b]: number[]) => {
      const f = (v: number) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
      return 0.2126 * f(rr!) + 0.7152 * f(g!) + 0.0722 * f(b!);
    };
    const visible = (el: Element) => {
      const caja = el.getBoundingClientRect();
      if (caja.width === 0 || caja.height === 0) return false;
      for (let n: Element | null = el; n; n = n.parentElement) {
        const e = getComputedStyle(n);
        if (e.display === "none" || e.visibility === "hidden") return false;
        if (n instanceof HTMLDetailsElement && !n.open && n.querySelector(":scope > summary")?.contains(el) !== true) return false;
      }
      return true;
    };
    const fallos: string[] = [];
    let revisados = 0;
    for (const el of [raiz, ...raiz.querySelectorAll("*")]) {
      const propio = [...el.childNodes].filter((n) => n.nodeType === Node.TEXT_NODE && (n.textContent ?? "").trim() !== "").map((n) => (n.textContent ?? "").trim()).join(" ");
      if (propio === "" || !visible(el)) continue;
      revisados += 1;
      const e = getComputedStyle(el);
      let fondo: Element | null = el;
      while (fondo && (rgba(getComputedStyle(fondo).backgroundColor)[3] ?? 1) === 0) fondo = fondo.parentElement;
      const bg = fondo ? getComputedStyle(fondo).backgroundColor : getComputedStyle(document.body).backgroundColor;
      const [l1, l2] = [lum(rgba(e.color)), lum(rgba(bg))].sort((x, y) => y - x);
      const razon = (l1! + 0.05) / (l2! + 0.05);
      const px = parseFloat(e.fontSize);
      const esGrande = px >= 24 || (px >= 18.66 && Number(e.fontWeight) >= 700);
      if (razon < (esGrande ? grande : normal)) fallos.push(`${el.tagName.toLowerCase()}.${String(el.className)} «${propio.slice(0, 40)}» ${razon.toFixed(2)}:1 (${px}px)`);
    }
    return { revisados, fallos };
  }, [AA_TEXTO, AA_TEXTO_GRANDE] as const);

for (const tema of ["light", "dark"] as const) {
  const nombre = tema === "light" ? "claro" : "oscuro";
  test.describe(`diseño minimalista a 375 px · ${nombre}`, () => {
    test.use({ viewport: MOVIL, colorScheme: tema });
    test.beforeAll(async () => { await sembrarTarifaTrii(); });

    test("a la vista, las 4 líneas de la compra en la primera pantalla; sin veredicto, IA ni selector de modo; lo demás plegado; sin scroll horizontal y contraste AA cerrado y abierto", async ({ page }, info) => {
      await iniciarSesion(page, info, `dueno-minimalista-${tema}`);
      const r = await simular(page);
      const d = r.locator("[data-decision]");

      // La primera pantalla: se lleva el título del resultado (a donde el foco lo lleva) al borde de arriba de la ventana de 375 × 812.
      // Lo que tapan las barras fijas o pegadas de arriba (el reloj de la bolsa y el menú) no cuenta como pantalla: se reserva y se mide debajo de ellas.
      const reservado = await llevarAlTope(page, r);
      const alto = MOVIL.height;
      const dentro = async (l: Locator, que: string) => {
        const caja = (await l.boundingBox())!;
        expect(caja.y, `${que} empieza bajo las barras fijas (${reservado} px)`).toBeGreaterThanOrEqual(reservado - 1);
        expect(caja.y + caja.height, `${que} termina antes de los ${alto} px (barras fijas: ${reservado} px)`).toBeLessThanOrEqual(alto);
      };

      // Las 4 líneas de la compra (Paga, su desglose, Para no perder y el escenario a 3 meses), cada una con su texto.
      const cifras = d.locator("[data-cifra]");
      await expect(cifras).toHaveCount(4);
      for (const c of await cifras.all()) await expect(c).not.toBeEmpty();
      await dentro(d.locator("[data-cifras]"), "las 4 líneas");
      await dentro(r.locator("[data-numero-simulacion]"), "el número de la SIM");

      // Lo que salió no está: ni veredicto, ni tarjeta de la IA, ni selector de modo.
      await expect(r.locator("[data-veredicto], .op-decision-linea, [data-opinion-ia]")).toHaveCount(0);
      await expect(r.getByRole("group", { name: "Qué quiere ver" })).toHaveCount(0);

      // Lo demás, plegado y cerrado: solo el detalle del cálculo.
      const plegados = r.locator("details");
      await expect(plegados).toHaveCount(1);
      expect(await plegados.first().evaluate((e) => (e as HTMLDetailsElement).open), "cerrado por omisión").toBe(false);
      await expect(r.locator('details[data-plegado="calculo"]')).toHaveCount(1);
      await expect(r.locator('[data-seccion="equilibrio"]')).toBeHidden();

      // Sin scroll horizontal y contraste AA con todo cerrado.
      expect(await desborde(page), "sin scroll horizontal (cerrado)").toBe(0);
      const cerrado = await bajoAA(r);
      expect(cerrado.revisados, "se revisaron los textos de la pantalla").toBeGreaterThanOrEqual(12);
      expect(cerrado.fallos, "contraste AA con los plegados cerrados").toEqual([]);
      await page.screenshot({ path: info.outputPath(`operar-minimalista-375-${tema}-cerrado.png`), fullPage: true });

      // Abierto todo: tampoco hay scroll horizontal y el contraste sigue.
      await abrirTodo(r);
      expect(await r.locator('details[data-plegado="calculo"]').evaluate((e) => (e as HTMLDetailsElement).open)).toBe(true);
      expect(await desborde(page), "sin scroll horizontal (abierto)").toBe(0);
      const abierto = await bajoAA(r);
      // El piso de «abierto menos cerrado» (E2', VB de Fábrica 12:08) sale de la especificación: los textos que el detalle abierto suma a la compra de FICTA sin punta (solo cuentan los visibles
      // con texto propio; el resumen «Ver detalle» ya cuenta cerrado; el «?» plegado y su texto de ayuda `hidden` no suman):
      //   · la probabilidad (h5 y sus filas) y el rótulo del salto de precio: 20 (eran los 27 de antes menos los 7 de «equilibrio» y del dividendo próximo, que D5 saca: h5 + 2 filas con rótulo = 5, y h5 + 1 fila = 2);
      //   · las señales: el título «Señales de la orden» (1), el «?» (su `?` y su rótulo para lectores de pantalla: 2), 7 líneas `li[data-senal]` (7: la 5 «historia» es nueva), la palabra «Informativa» de las dos con valor
      //     sin umbral de una compra de FICTA (no-perder y ganancia-real «no aplica»: 2; la tendencia de FICTA es SIN_DATO y no la lleva) y la línea del final «Sin dato: …» (1) = 13.
      //   · B5 (la 8 «escenarios» es la octava línea): MEDIDO, el detalle abierto suma 2 textos más que sin la pantalla de la 8 (la corrida con HEAD sin B5 dio 35 de diferencia y con B5, 37).
      // Total: 37 (medido; los 33 de la cuenta de arriba ya eran 35 antes de B5, así que la lista de arriba no cubre todo). Si la corrida da otro número es un hallazgo: se reporta, no se ajusta.
      expect(abierto.revisados, "abierto se revisan más textos que cerrado").toBeGreaterThanOrEqual(cerrado.revisados + 37);
      expect(abierto.fallos, "contraste AA con los plegados abiertos").toEqual([]);
      await page.screenshot({ path: info.outputPath(`operar-minimalista-375-${tema}-abierto.png`), fullPage: true });
    });
  });
}

test.describe("las líneas de la zona, una por renglón y la grande primero", () => {
  test.beforeAll(async () => { await sembrarTarifaTrii(); });

  const VENTA = { lado: "VENDER", cantidad: "10", precio: "1.000" } as const;
  const ancho = (l: Locator) => l.evaluate((e) => parseFloat(getComputedStyle(e).fontSize));

  for (const [nombre, orden, claves, grande] of [
    ["compra", {}, ["paga", "desglose", "no-perder", "escenario"], "paga"],
    ["venta", VENTA, ["recibe", "ganancia", "escenario"], "recibe"],
  ] as const) {
    test(`ancho: la ${nombre} deja ${claves.length} líneas, una por renglón, y la grande (${grande}) es la de mayor tamaño`, async ({ page }, info) => {
      await page.setViewportSize({ width: 1280, height: 900 });
      await iniciarSesion(page, info, `dueno-lineas-${nombre}-ancho`);
      const r = await simular(page, { ...orden, cantidad: orden.cantidad ?? "10" });
      const d = r.locator("[data-decision]");
      const cifras = d.locator("[data-cifra]");
      expect(await cifras.evaluateAll((l) => l.map((x) => x.getAttribute("data-cifra")))).toEqual(claves);
      await expect(d.locator("[data-cifras]")).toHaveAttribute("data-n", String(claves.length));
      const cajas = await Promise.all((await cifras.all()).map(async (x) => (await x.boundingBox())!));
      for (let i = 1; i < cajas.length; i++) expect(cajas[i]!.y, `la línea ${i + 1} va bajo la ${i}`).toBeGreaterThanOrEqual(cajas[i - 1]!.y + cajas[i - 1]!.height - 1);
      const tamano = await ancho(d.locator(`[data-cifra="${grande}"]`));
      for (const otra of claves.filter((c) => c !== grande)) expect(tamano, `${grande} es más grande que ${otra}`).toBeGreaterThan(await ancho(d.locator(`[data-cifra="${otra}"]`)));
      expect(await desborde(page)).toBe(0);
    });

    test(`a 375 px: la ${nombre} sin desborde, con cada línea dentro de la pantalla a lo ancho`, async ({ page }, info) => {
      await page.setViewportSize(MOVIL);
      await iniciarSesion(page, info, `dueno-lineas-${nombre}-movil`);
      const r = await simular(page, { ...orden, cantidad: orden.cantidad ?? "10" });
      const cifras = await r.locator("[data-decision] [data-cifra]").all();
      expect(cifras).toHaveLength(claves.length);
      for (const c of cifras) {
        const x = (await c.boundingBox())!;
        expect(x.x).toBeGreaterThanOrEqual(0);
        expect(x.x + x.width).toBeLessThanOrEqual(MOVIL.width + 0.5);
      }
      expect(await desborde(page)).toBe(0);
    });
  }
});

test.describe("la punta del simulador", () => {
  test.beforeAll(async () => { await sembrarTarifaTrii(); });

  test("el campo de la hora deja escribir «:» (sin teclado numérico) y los de la punta, el punto y la coma", async ({ page }, info) => {
    await iniciarSesion(page, info, "dueno-punta-hora");
    await page.goto("/operar");
    const s = seccion(page);
    await s.locator("details.op-sim-mas-datos > summary").click();
    const hora = s.getByLabel("Hora de la punta (opcional, como 10:35)", { exact: true });
    await expect(hora).toBeVisible();
    // Sin `inputmode` (o uno que no sea numérico): un teclado numérico no tiene «:».
    const modo = await hora.getAttribute("inputmode");
    expect(modo === null || !/^(numeric|decimal|tel)$/.test(modo), `inputmode de la hora: ${String(modo)}`).toBe(true);
    expect(await hora.getAttribute("type")).toBe("text");
    // T6 prellena la hora con la de Bogotá: el campo nace con una HH:MM válida y el dueño la vacía con el teclado antes de escribir.
    await expect(hora).toHaveValue(/^([01]\d|2[0-3]):[0-5]\d$/);
    // Se escribe tecla por tecla, como el dueño: el «:» entra.
    await hora.click();
    await hora.press("ControlOrMeta+a");
    await hora.press("Backspace");
    await expect(hora).toHaveValue("");
    await hora.pressSequentially("10:35");
    await expect(hora).toHaveValue("10:35");
    // Las puntas en pesos sí piden el teclado decimal (llevan «,» o «.»).
    for (const etiqueta of ["Punta de compra en trii ($, opcional)", "Punta de venta en trii ($, opcional)"]) await expect(s.getByLabel(etiqueta, { exact: true })).toHaveAttribute("inputmode", "decimal");
  });

  test("una punta bien escrita la dice la señal 7 con su valor; el bloque de la punta (D5) ya no está", async ({ page }, info) => {
    await iniciarSesion(page, info, "dueno-punta-buena");
    const r = await simular(page, { punta: { compra: "995", venta: "1.005", hora: "10:35" } });
    await expect(r.locator("[data-punta-ignorada]")).toHaveCount(0);
    await expect(r.locator("[data-punta]"), "D5: sale el bloque S-PUNTA del detalle del dueño").toHaveCount(0);
    await abrirTodo(r);
    const puntas = r.locator('li[data-senal="puntas"]');
    // cambio por spec (D-039, E3'): la señal 7 tiene umbral; con la fila v1 (2 %) y la diferencia de 1,00 % sale SIN_AVISO (medida: informes/corridas/E3-T6-medida-e2e.txt).
    await expect(puntas).toHaveAttribute("data-estado", "SIN_AVISO");
    // Derivación desde la especificación (ESPECIFICACION-SENALES-SIMULADOR-D039.md, línea 259: «Puntas: compra $ A, venta $ B, diferencia $ C (Z %)»; línea 270: el % es sobre el punto
    // medio, con la cuenta de `costoDePunta`, a dos decimales): puntas 995 y 1.005 → punto medio (995 + 1.005) / 2 = 1.000 → diferencia 1.005 − 995 = 10 → 10 / 1.000 = 1,00 %.
    await expect(puntas).toContainText("Puntas: compra $ 995, venta $ 1.005, diferencia $ 10 (1,00 %)");
    expect(await desborde(page)).toBe(0);
  });

  const MALAS: readonly { readonly caso: string; readonly punta: { compra?: string; venta?: string; hora?: string }; readonly aviso: string }[] = [
    { caso: "una punta que no es número", punta: { compra: "abc", venta: "1.005" }, aviso: PUNTA_IGNORADA.NO_VALIDA },
    { caso: "solo la compra", punta: { compra: "995" }, aviso: PUNTA_IGNORADA.FALTA_UNA },
    { caso: "la compra mayor que la venta", punta: { compra: "1.010", venta: "1.005" }, aviso: PUNTA_IGNORADA.COMPRA_MAYOR_QUE_VENTA },
    { caso: "una hora que no es hora", punta: { compra: "995", venta: "1.005", hora: "25:99" }, aviso: PUNTA_IGNORADA.HORA_NO_VALIDA },
  ];
  for (const m of MALAS) {
    test(`una punta mal escrita (${m.caso}) muestra su aviso y la simulación sigue sin ella`, async ({ page }, info) => {
      await iniciarSesion(page, info, `dueno-punta-mala-${m.caso.replace(/[^a-z]/gi, "").toLowerCase()}`);
      const r = await simular(page, { punta: m.punta });
      // El aviso, a la vista (fuera de los plegados) y con su texto; no es una región viva ni un error.
      const aviso = r.locator("[data-punta-ignorada]");
      await expect(aviso).toBeVisible();
      await expect(aviso).toHaveText(m.aviso);
      // Una sola línea corta: su alto no pasa de 1,5 veces el interlineado (a 375 px no se parte en dos).
      const { alto, linea } = await aviso.evaluate((e) => ({ alto: e.getBoundingClientRect().height, linea: parseFloat(getComputedStyle(e).lineHeight) }));
      expect(alto, `«${m.aviso}» ocupa una sola línea`).toBeLessThanOrEqual(linea * 1.5);
      await expect(seccion(page).locator("[aria-live], [role=status]:not([data-sim-estado]), [role=alert]")).toHaveCount(0);
      // La simulación siguió: 4 líneas de la compra; sin el plegado de la punta.
      await expect(r.locator("[data-cifra]")).toHaveCount(4);
      await expect(r.locator("[data-punta]")).toHaveCount(0);
    });
  }
});

test.describe("el salto de precio (tick) sale una sola vez", () => {
  test.beforeAll(async () => { await sembrarTarifaTrii(); });

  const cuantas = async (page: Page, texto: string): Promise<number> => {
    const todo = (await seccion(page).textContent()) ?? "";
    return todo.split(texto).length - 1;
  };

  test("con un precio en un borde: el rótulo y el aviso del borde, uno cada uno, en toda la pantalla", async ({ page }, info) => {
    await iniciarSesion(page, info, "dueno-tick-borde");
    const r = await simular(page, { precio: "5.000" });
    await expect(r.locator("[data-tick]")).toHaveCount(1);
    await expect(r.locator("[data-tick-borde]")).toHaveCount(1);
    expect(await cuantas(page, ETIQUETA_TICK), "el rótulo del salto de precio").toBe(1);
    expect(await cuantas(page, AVISO_TICK_EN_BORDE), "el aviso del borde").toBe(1);
    // Con todo abierto (el detalle del cálculo) sigue siendo uno: ningún plegado lo repite.
    await abrirTodo(r);
    await expect(r.locator("[data-tick]")).toHaveCount(1);
    expect(await cuantas(page, ETIQUETA_TICK)).toBe(1);
    expect(await cuantas(page, AVISO_TICK_EN_BORDE)).toBe(1);
    // El dueño ya no tiene selector de modo (D-039 fase 1): no hay otra vista que lo duplique.
    await expect(r.getByRole("button", { name: "Con mi plan y portafolio" })).toHaveCount(0);
  });

  test("sin borde: el rótulo una vez y ningún aviso del borde", async ({ page }, info) => {
    await iniciarSesion(page, info, "dueno-tick-sin-borde");
    const r = await simular(page);
    await abrirTodo(r);
    await expect(r.locator("[data-tick]")).toHaveCount(1);
    await expect(r.locator("[data-tick-borde]")).toHaveCount(0);
    expect(await cuantas(page, ETIQUETA_TICK)).toBe(1);
    expect(await cuantas(page, AVISO_TICK_EN_BORDE)).toBe(0);
  });
});
