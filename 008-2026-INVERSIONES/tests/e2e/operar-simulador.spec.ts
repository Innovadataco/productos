/**
 * E2E del simulador «¿Y si…?» de /operar (correcciones del 23-nov y precio actual de trii Pro), contra la base e2e
 * sembrada (tests/e2e/sembrar.ts). No escribe nada: la simulación de la familia no guarda nada.
 * D-039 fase 1: la pantalla práctica de siempre (titular, resumen, «Su plan dice», dónde mirar, tabla de ±2 %, modo y detalle) es la de la FAMILIA, que sigue EXACTAMENTE igual; estos casos
 * entran con un familiar (tests/e2e/apoyo/familia.ts). El dueño ya no ve estas pantallas (ver zz-operar-fase1-375.spec.ts). El saldo ya no se escribe: la caja es la certificación de A&V o 0.
 *  - Con el precio actual de trii Pro, la especie se
 *    valora con él y el informe lo dice («Valorado con el precio escrito: … no con el cierre del …»).
 *  - Los pesos salen con dos decimales y ningún monto en pesos con tres o más.
 *  - A 375 px, en claro y en oscuro: sin desborde, los textos del formulario y del resultado con contraste AA, ningún consejo.
 * Datos inventados.
 */
import { expect, type Locator, type Page, type TestInfo } from "@playwright/test";
import { prohibidasEn } from "../unit/operar/informe/lenguaje";
import { modoPortafolio } from "./modo-resultado";
import { iniciarSesionFamiliar } from "./apoyo/familia";
import { textoSinDecision } from "./sin-decision";
import { test } from "./sesion";

const MOVIL = { width: 375, height: 812 };
const seccion = (page: Page) => page.locator("section.op-simulador");
/** Ajuste (formulario mínimo): el precio actual y la punta son opcionales y van bajo «Datos de trii (opcional)», cerrado por omisión; los casos que los llenan lo abren antes. */
const abrirMasDatos = async (s: Locator) => {
  const d = s.locator("details.op-sim-mas-datos");
  if (!(await d.evaluate((e) => (e as HTMLDetailsElement).open))) await d.locator(":scope > summary").click();
};
const desborde = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

/**
 * S5a-MIN: con la decisión del dueño, la tabla de ±2 % y el resumen con los datos (y el selector de modo) iban en dos plegados CERRADOS. Desde D-039 fase 1 el dueño ya no los tiene y
 * estos casos son de la familia (sin plegados): la función no hace nada y se conserva por si un plegado vuelve.
 */
const abrirLosPlegadosDelResultado = async (r: Locator) => {
  for (const clave of ["tabla", "simulacion"]) {
    const d = r.locator(`details[data-plegado="${clave}"]`);
    if ((await d.count()) > 0 && !(await d.evaluate((e) => (e as HTMLDetailsElement).open))) await d.locator(":scope > summary").click();
  }
};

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

/** Contraste WCAG del borde del elemento contra el primer fondo opaco de sus ancestros (el borde se pinta sobre ese fondo). */
const contrasteBorde = (l: Locator) =>
  l.evaluate((el) => {
    const rgba = (c: string) => (c.match(/[\d.]+/g) ?? []).map(Number);
    const lum = ([r, g, b]: number[]) => {
      const f = (v: number) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
      return 0.2126 * f(r!) + 0.7152 * f(g!) + 0.0722 * f(b!);
    };
    let fondo: Element | null = el.parentElement;
    while (fondo && (rgba(getComputedStyle(fondo).backgroundColor)[3] ?? 1) === 0) fondo = fondo.parentElement;
    const bg = fondo ? getComputedStyle(fondo).backgroundColor : getComputedStyle(document.body).backgroundColor;
    const [l1, l2] = [lum(rgba(getComputedStyle(el).borderTopColor)), lum(rgba(bg))].sort((x, y) => y - x);
    return (l1! + 0.05) / (l2! + 0.05);
  });

for (const tema of ["light", "dark"] as const) {
  test.describe(`simulador a 375 px · ${tema === "light" ? "claro" : "oscuro"}`, () => {
    test.use({ viewport: MOVIL, colorScheme: tema });
    // Estos casos miran todo el resultado: el modo «con mi plan y portafolio». El de omisión se prueba abajo.
    test.beforeEach(async ({ page }) => { await modoPortafolio(page); });

    test("la caja es la certificación (no hay saldo que escribir), el precio de trii Pro valora la especie y se dice; pesos con dos decimales y montos sin decimales de más", async ({ page }, info) => {
      await iniciarSesionFamiliar(page, info, "familiar-simulador");
      await page.goto("/operar");
      const s = seccion(page);
      await expect(s.getByRole("heading", { level: 2, name: "¿Y si…?" })).toBeVisible();

      // El formulario dice de dónde sale la caja y qué hace el precio actual: la línea corta a la vista y la ayuda completa en el «?» (ajuste del formulario mínimo).
      await abrirMasDatos(s);
      await s.locator('button[data-mas-boton="precio-actual"]').click();
      await expect(s.getByLabel(/saldo/i)).toHaveCount(0);
      await expect(s.getByLabel("Precio actual en trii Pro ($, opcional)", { exact: true })).toBeVisible();
      await expect(s).not.toContainText("Escriba el saldo que ve en Trii");
      await expect(s).toContainText("la especie se valora a ese precio y no al último cierre");
      for (const ayuda of [s.locator("#sim-ayuda-precio-actual"), s.locator("#sim-mas-precio-actual")]) expect(await contraste(ayuda)).toBeGreaterThanOrEqual(4.5);

      await s.getByLabel("Operación", { exact: true }).selectOption("COMPRAR");
      await s.getByLabel("Cantidad de acciones", { exact: true }).fill("3");
      await s.getByLabel("Precio por acción ($)", { exact: true }).fill("1.100,1234");
      await s.getByLabel("Comisionista", { exact: true }).selectOption("TRII");
      await s.getByLabel("Precio actual en trii Pro ($, opcional)", { exact: true }).fill("1.234,5");
      await s.getByRole("button", { name: "Simular", exact: true }).click();
      const resultado = s.locator(".op-sim-resultado");
      await expect(resultado.getByRole("heading", { level: 3, name: "Resultado de la simulación" })).toBeVisible();

      await expect(resultado).toContainText(/Caja: (certificada al .+|sin certificación, se toma 0)/);
      await expect(resultado).not.toContainText("saldo que usted escribió");
      await expect(resultado).toContainText(/Valorado con el precio escrito: \$ 1\.234,5 \(trii Pro\), no con el cierre del \d{1,2}-[a-z]{3}-\d{4}\./);
      await expect(resultado).toContainText("las demás se valoran a su último cierre");
      const texto = (await resultado.textContent()) ?? "";
      expect(texto).not.toMatch(/\$ [\d.]+,\d{3,}/);
      // Los pesos de la tabla (en el detalle, aunque esté cerrado): siempre dos decimales. Ningún monto del resultado, tampoco el del detalle, trae tres decimales.
      const pesos = await resultado.locator("table:has(caption#sim-pesos) tbody tr").evaluateAll((filas) => filas.flatMap((f) => [...f.querySelectorAll("td")].slice(2).map((c) => (c.textContent ?? "").trim())));
      expect(pesos.length).toBeGreaterThan(0);
      for (const p of pesos) expect(p, p).toMatch(/^\d{1,3},\d{2} %$|^sin cierre$|^—$/);
      expect(prohibidasEn(await textoSinDecision(s))).toEqual([]);

      expect(await desborde(page)).toBe(0);
      for (const l of [resultado.locator(".nota").first(), resultado.getByRole("heading", { level: 3 })]) expect(await contraste(l)).toBeGreaterThanOrEqual(4.5);
      await page.screenshot({ path: info.outputPath(`operar-simulador-375-${tema}.png`), fullPage: true });
    });

    test("«Dónde mirar»: una venta que saca una especie de su rango deja primero un punto de importancia alta, en texto; el detalle trae la lista completa", async ({ page }, info) => {
      await iniciarSesionFamiliar(page, info, "familiar-simulador");
      await page.goto("/operar");
      const s = seccion(page);
      await s.getByLabel("Operación", { exact: true }).selectOption("VENDER");
      await s.getByLabel("Cantidad de acciones", { exact: true }).fill("80");
      await s.getByLabel("Precio por acción ($)", { exact: true }).fill("1.913");
      await s.getByRole("button", { name: "Simular", exact: true }).click();
      const resultado = s.locator(".op-sim-resultado");
      const h3 = resultado.getByRole("heading", { level: 3, name: "Resultado de la simulación" });
      await expect(h3).toBeVisible();
      await abrirLosPlegadosDelResultado(resultado);
      const h4 = resultado.getByRole("heading", { level: 4, name: "Dónde mirar", exact: true });
      await expect(h4).toBeVisible();
      const lista = resultado.locator("ol.op-sim-revisar");
      await expect(lista).toBeVisible();
      expect(await lista.locator("li").count()).toBeLessThanOrEqual(3);
      const primero = lista.locator("li").first();
      await expect(primero).toContainText("Importancia alta");
      await expect(primero).toContainText(/FICTB/);
      await expect(primero).toContainText(/quedaría en 25 % o menos de sus acciones \(hoy [\d,]+ %\)/);
      expect(await s.locator("[aria-live], [role=status]:not([data-sim-estado])").count()).toBe(0);
      // La lista completa, con sus cifras, está en el detalle (cerrado hasta que se abre).
      const detalle = resultado.locator("details.op-sim-detalle");
      await detalle.locator("summary").click();
      await expect(detalle.locator("ol.op-sim-revisar-todos li").first().locator(".nota")).toContainText(/Antes .* · después .* · umbral /);
      // A 375 px: sin desborde, contraste AA y sin lenguaje de consejo.
      expect(await desborde(page)).toBe(0);
      for (const l of [primero.locator(".op-sim-importancia"), h4]) expect(await contraste(l)).toBeGreaterThanOrEqual(4.5);
      expect(prohibidasEn(await lista.innerText())).toEqual([]);
      await page.screenshot({ path: info.outputPath(`operar-donde-mirar-375-${tema}.png`), fullPage: true });
    });

    test("el resultado práctico: titular, Recibe, caja, dónde mirar, datos al día, la tabla de cinco precios, la historia, la proyección y el detalle que se abre con clic y con Enter", async ({ page }, info) => {
      await iniciarSesionFamiliar(page, info, "familiar-simulador");
      await page.goto("/operar");
      const s = seccion(page);
      await s.getByLabel("Operación", { exact: true }).selectOption("VENDER");
      await s.getByLabel("Cantidad de acciones", { exact: true }).fill("80");
      await s.getByLabel("Precio por acción ($)", { exact: true }).fill("1.913");
      await s.getByRole("button", { name: "Simular", exact: true }).click();
      const r = s.locator(".op-sim-resultado");
      const h3 = r.getByRole("heading", { level: 3, name: "Resultado de la simulación" });
      await expect(h3).toBeVisible();
      await expect(h3).toBeFocused();
      await abrirLosPlegadosDelResultado(r);

      // El foco: el titular, el resumen con «Recibe» y la caja (a la vista, pegado al titular) y los datos al día en UNA línea.
      const titular = r.locator(".op-sim-titular");
      await expect(titular).toHaveText(/^Vender 80 FICTB a \$ 1\.913$/);
      const resumen = r.locator("section").filter({ has: page.getByRole("heading", { level: 4, name: "Resumen", exact: true }) });
      await expect(resumen).toContainText(/Recibe \$ [\d.,]+/);
      await expect(resumen).toContainText(/Caja \$ [\d.,]+ → \$ [\d.,]+/);
      const recibe = resumen.locator("li").first();
      const [yTitular, yRecibe] = [(await titular.boundingBox())!.y, (await recibe.boundingBox())!.y];
      expect(yRecibe - yTitular, "«Recibe» debe quedar a 200 px o menos bajo el titular").toBeLessThanOrEqual(200);
      expect(yRecibe).toBeGreaterThan(yTitular);
      const linea = r.locator(".op-sim-datos-linea");
      await expect(linea).toHaveText(/^Precios al cierre del \d{1,2}-[a-z]{3}-\d{4} \(hace \d+ días? hábiles?\) · Caja: (certificada al .+|sin certificación, se toma 0)$/);
      expect((await linea.boundingBox())!.y).toBeGreaterThan(yRecibe);
      await expect(r.getByRole("heading", { level: 4, name: "Su plan dice", exact: true })).toBeVisible();
      expect(await r.locator("ol.op-sim-revisar li").count()).toBeLessThanOrEqual(3);

      // «Fuentes de los datos»: un detalle chico, cerrado, con la fuente, la hora, la tarifa y el plan; los dos detalles muestran la señal de que se abren.
      const fuentes = r.locator("details.op-sim-fuentes");
      await expect(fuentes).not.toHaveAttribute("open", "");
      await expect(fuentes.locator("summary")).toHaveText("Fuentes de los datos");
      await fuentes.locator("summary").click();
      await expect(fuentes).toContainText(/Fuente [a-z0-9:_.-]+ · traído el \d{1,2}-[a-z]{3}-\d{4} a las \d{2}:\d{2}/);
      await expect(fuentes).toContainText(/Tarifa de Trii para venta|Comisión estimada|Sin tarifa ni historia/);
      await expect(fuentes).toContainText(/Plan vigente desde|Sin plan vigente/);
      for (const sumario of [fuentes.locator("summary"), r.locator("details.op-sim-detalle > summary")]) {
        const estilo = await sumario.evaluate((el) => ({ d: getComputedStyle(el).display, l: getComputedStyle(el).listStyleType }));
        expect(estilo.d, "el resumen conserva su triángulo (display: list-item)").toBe("list-item");
        expect(estilo.l).not.toBe("none");
      }

      // La tabla de otros precios: caption, cabeceras, cinco filas, el límite igual al resultado principal; a 375 px no se corta sin aviso.
      const tabla = r.locator("table.op-sim-sensibilidad");
      await expect(tabla.locator("caption")).toHaveText("A otros precios, con su comisión real");
      await expect(tabla.locator("thead th")).toHaveText(["Límite", "Precio", "Comisión", "Recibe"]);
      await expect(tabla.locator("tbody tr")).toHaveCount(5);
      // S5a-MIN (B4): el rótulo de cada fila es el % REAL del precio al que cae el salto de precio (p. ej. «−1,99 %»), no el nominal de ±1 y ±2 %.
      const [baja, sube] = [/^−\d{1,2},\d{2} %$/, /^\+\d{1,2},\d{2} %$/];
      await expect(tabla.locator("tbody th")).toHaveText([baja, baja, "Su límite", sube, sube]);
      const recibeTexto = (await recibe.innerText()).replace("Recibe ", "");
      expect((await tabla.locator("tbody tr").nth(2).locator("td").nth(2).innerText()).trim()).toBe(recibeTexto.trim());
      const region = tabla.locator("xpath=ancestor::div[@role='region']");
      await expect(region).toHaveAttribute("tabindex", "0");
      const medida = await region.evaluate((el) => ({ ancho: el.scrollWidth, visible: el.clientWidth, fondo: getComputedStyle(el).backgroundImage }));
      expect(medida.ancho <= medida.visible + 1 || medida.fondo.includes("gradient"), `la tabla se corta (${medida.ancho} > ${medida.visible}) sin pista de desplazamiento`).toBe(true);

      // La historia y la proyección, con sus líneas completas.
      const historia = r.locator("section").filter({ has: page.getByRole("heading", { level: 4, name: /^FICTB en su historia \(precio/ }) });
      const lineasHistoria = (await historia.locator("li").allInnerTexts()).map((t) => t.trim());
      expect(lineasHistoria.length).toBeGreaterThan(0);
      const conHistoria = lineasHistoria.some((l) => /^1 mes: /.test(l));
      if (conHistoria) {
        expect(lineasHistoria[0]).toMatch(/^1 mes: ([−+]\d+,\d{2} % \(desde el \d{1,2}-[a-z]{3}-\d{4}\)|la historia no alcanza)$/);
        expect(lineasHistoria.some((l) => /^Qué tanto se mueve el precio: /.test(l))).toBe(true);
        expect(lineasHistoria.some((l) => /^Costo promedio \(con comisión de compra\): /.test(l))).toBe(true);
      } else {
        expect(lineasHistoria).toEqual([expect.stringMatching(/^(Historia corta: \d+ días con cierre; hacen falta 250 para calcular cambios, mínimo, máximo y movimiento del precio\.|La especie no tiene cierres guardados\.)$/)]);
      }
      const proyeccion = r.locator("section").filter({ has: page.getByRole("heading", { level: 4, name: "Proyección de FICTB (no es una predicción)", exact: true }) });
      const lineasProy = (await proyeccion.locator("li").allInnerTexts()).map((t) => t.trim());
      if (lineasProy.length === 3) {
        expect(lineasProy[0]).toMatch(/^A 3 meses: en 9 de cada 10 escenarios simulados el precio queda entre \$ [\d.,]+ y \$ [\d.,]+; la mitad queda por debajo de \$ [\d.,]+$/);
        expect(lineasProy[1]).toMatch(/^A 12 meses: en 9 de cada 10 escenarios simulados el precio queda entre \$ [\d.,]+ y \$ [\d.,]+; la mitad queda por debajo de \$ [\d.,]+$/);
        expect(lineasProy[2]).toMatch(/^Escenarios simulados con la historia de precios de la acción, desde \$ [\d.,]+ \(su último cierre\)\. No es una predicción; no cuentan los dividendos\.$/);
      } else {
        expect(lineasProy).toEqual([expect.stringMatching(/^(No se calcula: hacen falta 250 días con cierre y hay \d+\.|No se calcula: la especie no tiene cierres guardados\.|No se pudo calcular en esta simulación\.)$/)]);
      }

      // Lo que falló no vuelve (se mira el texto completo, también el del detalle cerrado), y los glifos van ocultos al lector.
      const todo = (await s.textContent()) ?? "";
      expect(todo).not.toContain("la IA lo redactará");
      expect(todo).not.toContain("no cambian");
      expect(prohibidasEn(await textoSinDecision(s))).toEqual([]);
      // Palabras simples: nada de jerga en lo que se ve (el detalle, técnico, queda aparte).
      const visibleSinDetalle = await r.evaluate((el) => { const c = el.cloneNode(true) as HTMLElement; c.querySelectorAll("details.op-sim-detalle").forEach((d) => d.remove()); return c.textContent ?? ""; });
      expect(visibleSinDetalle).not.toMatch(/HHI|umbral|volatilidad|percentil|contribución|trayectoria|\bp5\b|\bp50\b|\bp95\b|cambia de rango|desproporci|aportado/i);
      for (const g of await r.locator("[aria-hidden='true']").all()) expect(((await g.textContent()) ?? "").trim()).toBe("⚠");
      expect(await s.locator("[aria-live], [role=status]:not([data-sim-estado])").count()).toBe(0);

      // El detalle nace cerrado; se abre con el clic y con Enter, y una simulación nueva lo cierra.
      const detalle = r.locator("details.op-sim-detalle");
      await expect(detalle).not.toHaveAttribute("open", "");
      await expect(detalle.locator("summary")).toHaveText("Ver detalle");
      await detalle.locator("summary").click();
      await expect(detalle).toHaveAttribute("open", "");
      await expect(detalle.getByText("Pesos en el portafolio")).toBeVisible();
      // Una nota del detalle abierto también cumple el contraste AA (en claro y en oscuro).
      expect(await contraste(detalle.locator(".nota").first())).toBeGreaterThanOrEqual(4.5);
      await detalle.locator("summary").click();
      await expect(detalle).not.toHaveAttribute("open", "");
      await detalle.locator("summary").focus();
      await page.keyboard.press("Enter");
      await expect(detalle).toHaveAttribute("open", "");
      await s.getByRole("button", { name: "Simular", exact: true }).click();
      await expect(h3).toBeFocused();
      await expect(r.locator("details.op-sim-detalle")).not.toHaveAttribute("open", "");
      await expect(r.locator("details.op-sim-fuentes")).not.toHaveAttribute("open", "");

      // A 375 px: sin desborde y contraste AA.
      expect(await desborde(page)).toBe(0);
      for (const l of [r.locator(".op-sim-titular"), r.locator(".op-sim-lineas li").first(), tabla.locator("tbody td").first(), tabla.locator("tbody th").first(), r.locator("summary").first(), fuentes.locator("summary")]) expect(await contraste(l)).toBeGreaterThanOrEqual(4.5);
      await page.screenshot({ path: info.outputPath(`operar-practico-375-${tema}.png`), fullPage: true });
    });
  });

  test.describe(`modo del resultado a 375 px · ${tema === "light" ? "claro" : "oscuro"}`, () => {
    test.use({ viewport: MOVIL, colorScheme: tema });

    async function simular(page: Page, info: TestInfo): Promise<Locator> {
      await iniciarSesionFamiliar(page, info, "familiar-simulador");
      await page.goto("/operar");
      const s = seccion(page);
      await s.getByLabel("Operación", { exact: true }).selectOption("VENDER");
      await s.getByLabel("Cantidad de acciones", { exact: true }).fill("80");
      await s.getByLabel("Precio por acción ($)", { exact: true }).fill("1.913");
      await s.getByRole("button", { name: "Simular", exact: true }).click();
      await expect(s.getByRole("heading", { level: 3, name: "Resultado de la simulación" })).toBeVisible();
      const r = s.locator(".op-sim-resultado");
      // El selector de modo va dentro del plegado «Resumen y datos de la simulación» (S5a-MIN).
      await abrirLosPlegadosDelResultado(r);
      return r;
    }

    test("por omisión es «La acción sola»: sin plan, sin dónde mirar, sin riesgo del portafolio y sin detalle; botones de 44 px, sin desborde y con contraste", async ({ page }, info) => {
      const r = await simular(page, info);
      const grupo = r.getByRole("group", { name: "Qué quiere ver" });
      await expect(grupo).toBeVisible();
      await expect(grupo.getByRole("button", { name: "La acción sola" })).toHaveAttribute("aria-pressed", "true");
      await expect(grupo.getByRole("button", { name: "Con mi plan y portafolio" })).toHaveAttribute("aria-pressed", "false");
      // Lo que sí: titular, Recibe, datos, límite, tabla, historia y proyección.
      await expect(r.locator(".op-sim-titular")).toHaveText(/^Vender 80 FICTB a \$ 1\.913$/);
      await expect(r).toContainText(/Recibe \$ [\d.,]+/);
      await expect(r.locator(".op-sim-datos-linea")).not.toContainText("Caja");
      await expect(r.locator("table.op-sim-sensibilidad tbody tr")).toHaveCount(5);
      await expect(r.getByRole("heading", { level: 4, name: /^FICTB en su historia/ })).toBeVisible();
      await expect(r.getByRole("heading", { level: 4, name: "Proyección de FICTB (no es una predicción)", exact: true })).toBeVisible();
      // Lo que no: el plan y sus reglas, dónde mirar, el riesgo del portafolio, el detalle y la caja.
      for (const h of ["Su plan dice", "Dónde mirar", "Qué tanto se mueve su portafolio"]) await expect(r.getByRole("heading", { level: 4, name: h, exact: true })).toHaveCount(0);
      // Escondidos (`hidden`), no desmontados: cambiar de modo no pierde el detalle ni la explicación de la IA.
      await expect(r.locator("details.op-sim-detalle")).toBeHidden();
      await expect(r.locator("ol.op-sim-revisar")).toBeHidden();
      const completo = await r.innerText();
      expect(completo).not.toContain("(al día)");
      for (const x of ["Su regla de", "Plan vigente", "Caja $", "pesa ", "pasa la caja"]) expect(completo, x).not.toContain(x);
      expect(prohibidasEn(await textoSinDecision(r))).toEqual([]);
      // A 375 px.
      expect(await desborde(page)).toBe(0);
      for (const b of await grupo.getByRole("button").all()) {
        expect((await b.boundingBox())!.height, "botón de 44 px como mínimo").toBeGreaterThanOrEqual(44);
        expect(await contraste(b)).toBeGreaterThanOrEqual(4.5);
      }
      // El borde del botón inactivo se distingue del fondo (3:1 como mínimo).
      expect(await contrasteBorde(grupo.getByRole("button", { name: "Con mi plan y portafolio", exact: true })), "borde del botón inactivo").toBeGreaterThanOrEqual(3);
      // La marca «✓» no entra al nombre accesible: el nombre es exactamente el texto.
      await expect(grupo.getByRole("button", { name: "La acción sola", exact: true })).toBeVisible();
      const marca = await grupo.getByRole("button", { name: "La acción sola" }).evaluate((el) => getComputedStyle(el, "::before").content);
      expect(marca, "el activo se distingue por algo más que el color").toContain("✓");
      expect(await r.locator("[aria-live], [role=status]:not([data-sim-estado])").count()).toBe(0);
      await page.screenshot({ path: info.outputPath(`operar-modo-accion-375-${tema}.png`), fullPage: true });
    });

    test("cambiar de modo no vuelve a llamar a /simular y «Con mi plan y portafolio» muestra lo de hoy", async ({ page }, info) => {
      let llamadas = 0;
      page.on("request", (rq) => { if (rq.url().includes("/api/operar/simular")) llamadas += 1; });
      const r = await simular(page, info);
      expect(llamadas).toBe(1);
      await r.getByRole("button", { name: "Con mi plan y portafolio" }).click();
      await expect(r.getByRole("button", { name: "Con mi plan y portafolio" })).toBeFocused();
      await expect(r.getByRole("button", { name: "Con mi plan y portafolio" })).toHaveAttribute("aria-pressed", "true");
      for (const h of ["Su plan dice", "Dónde mirar", "Qué tanto se mueve su portafolio"]) await expect(r.getByRole("heading", { level: 4, name: h, exact: true })).toBeVisible();
      await expect(r.locator("details.op-sim-detalle")).toHaveCount(1);
      await expect(r.locator(".op-sim-datos-linea")).toContainText("Caja:");
      expect(await desborde(page)).toBe(0);
      await r.getByRole("button", { name: "La acción sola" }).click();
      await expect(r.getByRole("button", { name: "La acción sola" })).toBeFocused();
      await expect(r.getByRole("heading", { level: 4, name: "Su plan dice", exact: true })).toHaveCount(0);
      expect(llamadas, "cambiar de modo no pide nada").toBe(1);
    });

    test("el modo se mantiene al recargar la página", async ({ page }, info) => {
      const r = await simular(page, info);
      await r.getByRole("button", { name: "Con mi plan y portafolio" }).click();
      await page.reload();
      const s = seccion(page);
      await s.getByLabel("Operación", { exact: true }).selectOption("VENDER");
      await s.getByLabel("Cantidad de acciones", { exact: true }).fill("80");
      await s.getByLabel("Precio por acción ($)", { exact: true }).fill("1.913");
      await s.getByRole("button", { name: "Simular", exact: true }).click();
      const otra = s.locator(".op-sim-resultado");
      await expect(otra.getByRole("heading", { level: 3, name: "Resultado de la simulación" })).toBeVisible();
      await abrirLosPlegadosDelResultado(otra);
      await expect(otra.getByRole("button", { name: "Con mi plan y portafolio" })).toHaveAttribute("aria-pressed", "true");
      await expect(otra.getByRole("heading", { level: 4, name: "Su plan dice", exact: true })).toBeVisible();
    });
  });
}
