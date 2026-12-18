/**
 * E2E de las señales del dueño en /operar (D-039 fase 2, E2'), a 375 × 667, en claro y en oscuro, sobre la base de zz-operar-fase1-375 (`caja()` con getBoundingClientRect, PROHIBIDAS y
 * `llevarAlTope`). Solo especies FICT y archivos `.ficticio.`; la siembra va con Prisma (tests/e2e/sembrar-senales-e2.ts y tarifa-trii.ts), nunca con SQL. Escribe filas de simulacion_guardada
 * (el dueño es de cada prueba): «zz-». Fuente: E2-planner-vuelta1.md §6, E2-GATE1.md y las decisiones posteriores (D3, D5, D6, la familia y la comisión con centavos).
 *  1. COMPRA de FICTS (sin posición; 260 cierres con 3 VERIFICADO; decreto con la ex a 8 días): se ven las señales 1, 2, 3, 4 («no aplica»), 6 y 7 en `li[data-senal]`, cada una dentro de 375,
 *     con `data-estado` AVISO, SIN_AVISO o INFORMATIVA (cambio por spec (D-039, E3'): las 1, 2 y 7 tienen umbral). La 1 en aviso (rojo, `data-aviso`); la 2 y la 7, «avisa sobre …» y sin color; ninguna lleva `[data-color]`.
 *  2. VENTA de FICTA (con posición): la señal 4 con su valor y «Recibe» desde la señal 2.
 *  3. La línea NO_VERIFICADO dentro de la tendencia, con N y M exactos (247 de los 250), y no en «Con la historia, a 3 meses». El «?» de las señales.
 *  4. La FAMILIA sin cambios (sin señales, con selector y con su aviso de punta) y, como control positivo, el dueño con señales y sin selector (D6).
 *  5. D3: una sola línea «Sin dato: …» en la vista principal, visible sin bajar; «Sin avisos» solo con la tabla a la vista y ningún aviso (cambio por spec (D-039, E3')); si todas tienen dato y ninguna avisa, no sale.
 *  6. D5: del detalle del dueño salen «equilibrio», el dividendo próximo viejo y el bloque de la punta; «Dividendo por cobrar» SE QUEDA (FICTP: ex pasada y pago pendiente), y la sección
 *     «dividendo» no sale si no tiene filas.
 *  7. El aviso de la punta del dueño sale SIEMPRE que la punta se ignoró (Fábrica 12:07), aunque la señal 7 también lo diga; si las señales se degradan, el aviso sale igual.
 *  8. La misma comisión (con centavos) en la señal 2, en el desglose y en lo que entra en «Paga» o «Recibe».
 *  9. La fila v5 y la respuesta del dueño (`{ ok, vista, senales }`), y la SIM v4 (fixture) que se sigue leyendo (c3).
 * E3b (a) · A5: la v3 (senales-v3 y veredicto-v7) trae SIETE señales (la 5, «historia», entre la 4 y la 6) y la banda de las puntas; este archivo se ajustó a las siete (FICTS: 260 cierres en la ventana, la 5 en aviso a 2,72 % del mínimo del año;
 * FICTA: sin 200 cierres en 365 días, la 5 sin dato; las puntas sin precio de trii escrito dicen «sin precio de trii: no se revisó la banda»). Los casos de la 5 y de la banda, y los 4 avisos a 375 × 667, van en zz-operar-senales-e3b.spec.ts.
 * La degradación de las señales (D9) se simula en el navegador: la respuesta del POST vuelve con `senales: null`; el servidor y la fila no se tocan.
 */
import { expect, type Locator, type Page, type TestInfo } from "@playwright/test";
import { PUNTA_IGNORADA } from "../../src/app/operar/textos-simulador";
import { leerFilaGuardada } from "../../src/operar/guardadas/senales-guardadas";
import { clavesDelDueno, clavesDelPortafolioEn } from "../../src/operar/guardadas/claves-del-portafolio";
import { filaDeLaBase } from "../integracion/apoyo/fila-del-detector";
import { OPCIONES_FILA_DUENO, OPCIONES_HTTP_DUENO } from "../unit/operar/apoyo/esquema-dueno";
import { simularSiguiendoElAviso } from "./apoyo/aviso-precio";
import { iniciarSesionFamiliar } from "./apoyo/familia";
import { HUELLA_V4, simulacionV4Ficticia } from "./apoyo/simulacion-v4.ficticio";
import { baseE2E, cerrarBaseE2E, crearCuenta } from "./cuentas";
import { llevarAlTope } from "./primera-pantalla";
import { fecha } from "../../src/app/tablero/formato";
import { sumarDias } from "../../src/plan/fechas";
import { hoyDelE2E } from "./base";
import { sembrarSenalesE2, CIERRES_SEMBRADOS, DIAS_A_LA_EX, DIAS_AL_PAGO, NEMO_POR_COBRAR, POSICIONES_VERIFICADAS, VENTANA_TENDENCIA } from "./sembrar-senales-e2";
import { ipDePrueba, iniciarSesion, test } from "./sesion";
import { sembrarTarifaAV } from "./tarifa-av";
import { sembrarTarifaTrii } from "./tarifa-trii";

const VENTANA = { width: 375, height: 667 };
const PROHIBIDAS = /compre|venda|conviene|vale la pena/i;
/** Contraste AA (4,5 : 1; 3 : 1 si el texto es grande) de cada texto visible con texto propio dentro de `r`. Devuelve cuántos revisó y los que no cumplen (VB de Fábrica 12:08, B3). */
const bajoAA = (r: Locator) =>
  r.evaluate((raiz) => {
    const rgba = (c: string) => (c.match(/[\d.]+/g) ?? []).map(Number);
    const lum = ([rr, g, b]: number[]) => {
      const f = (v: number) => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; };
      return 0.2126 * f(rr!) + 0.7152 * f(g!) + 0.0722 * f(b!);
    };
    const fallos: string[] = [];
    let revisados = 0;
    for (const el of [raiz, ...raiz.querySelectorAll("*")]) {
      const propio = [...el.childNodes].filter((n) => n.nodeType === Node.TEXT_NODE && (n.textContent ?? "").trim() !== "").map((n) => (n.textContent ?? "").trim()).join(" ");
      if (propio === "" || !(el as HTMLElement).checkVisibility({ checkVisibilityCSS: true })) continue;
      revisados += 1;
      const e = getComputedStyle(el);
      let fondo: Element | null = el;
      while (fondo && (rgba(getComputedStyle(fondo).backgroundColor)[3] ?? 1) === 0) fondo = fondo.parentElement;
      const bg = fondo ? getComputedStyle(fondo).backgroundColor : getComputedStyle(document.body).backgroundColor;
      const [l1, l2] = [lum(rgba(e.color)), lum(rgba(bg))].sort((x, y) => y - x);
      const razon = (l1! + 0.05) / (l2! + 0.05);
      const px = parseFloat(e.fontSize);
      const grande = px >= 24 || (px >= 18.66 && Number(e.fontWeight) >= 700);
      if (razon < (grande ? 3 : 4.5)) fallos.push(`${el.tagName.toLowerCase()} «${propio.slice(0, 40)}» ${razon.toFixed(2)}:1 (${px}px)`);
    }
    return { revisados, fallos };
  });

// E3b (a) · A5 · la v3 trae SIETE señales: la 5 («historia») va entre la ganancia real y la tendencia (el orden de `ORDEN_SENALES_V3`, src/operar/senales/orden-senales.ts).
const ORDEN_SENALES = ["dividendo", "comision", "no-perder", "ganancia-real", "historia", "tendencia", "puntas", "escenarios"] as const;
/** B5 · la 8 («escenarios») va al final. FICTS tiene 260 cierres en días CORRIDOS (unos 186 hábiles, menos de los 250 que pide la 8 a 3 meses): la 8 sale SIN_DATO por HISTORIA_INSUFICIENTE. */
const OCHO_SIN_DATO_FICTS = "Sin dato: escenarios, historia insuficiente para 3 meses: menos de 250 cierres";
/** Una orden de 10 acciones a $ 1.592,3: $ 15.923, y con la tarifa ficticia (0,3137 %) la comisión es $ 49,95 (la misma en la señal 2, el desglose y «Paga» o «Recibe»). */
const PRECIO = "1.592,3";
const COMISION = "$ 49,95";
const PAGA = "Paga $ 15.972,95";
const RECIBE = "Recibe $ 15.873,05";
const DESGLOSE = "orden $ 15.923 + comisión $ 49,95 (0,31 %)";
const PUNTA_BUENA = { compra: "1.590", venta: "1.600", hora: "10:35" } as const;
const PUNTA_CRUZADA = { compra: "1.610", venta: "1.600", hora: "10:35" } as const;

const seccion = (page: Page) => page.locator("section.op-simulador");
const resultado = (page: Page) => seccion(page).locator(".op-sim-resultado");
const esSimular = (r: { url(): string; request(): { method(): string } }) => r.url().endsWith("/api/operar/simular") && r.request().method() === "POST";
const texto = async (l: Locator): Promise<string> => (await l.innerText()).replace(/\s+/g, " ").trim();
const desborde = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
/** Las cuatro orillas de un elemento, relativas a la ventana. */
const caja = (l: Locator) => l.evaluate((el) => {
  const b = el.getBoundingClientRect();
  const r2 = (n: number) => Math.round(n * 100) / 100;
  return { top: r2(b.top), bottom: r2(b.bottom), left: r2(b.left), right: r2(b.right) };
});

interface Punta { readonly compra: string; readonly venta: string; readonly hora: string }
interface Orden { readonly especie: RegExp; readonly lado: "COMPRAR" | "VENDER"; readonly punta?: Punta; readonly comisionista?: "AV" }

test.beforeAll(async () => {
  const db = baseE2E();
  await sembrarTarifaTrii();
  await sembrarTarifaAV();
  await sembrarSenalesE2(db);
});
test.afterAll(async () => { await cerrarBaseE2E(); });

/** Llena el formulario y simula (siguiendo el aviso del precio). El comisionista solo se elige si la prueba lo pide (la familia): el dueño no lo elige. */
async function simular(page: Page, o: Orden): Promise<Locator> {
  await page.goto("/operar");
  const s = seccion(page);
  await expect(s.getByRole("heading", { level: 2, name: "¿Y si…?" })).toBeVisible();
  const especie = s.getByLabel("Especie", { exact: true });
  await especie.selectOption({ label: await especie.locator("option").filter({ hasText: o.especie }).first().innerText() });
  await s.getByLabel("Operación", { exact: true }).selectOption(o.lado);
  await s.getByLabel("Cantidad de acciones", { exact: true }).fill("10");
  await s.getByLabel("Precio por acción ($)", { exact: true }).fill(PRECIO);
  if (o.comisionista !== undefined) await s.getByLabel("Comisionista", { exact: true }).selectOption(o.comisionista);
  if (o.punta !== undefined) {
    await s.locator("details.op-sim-mas-datos > summary").click();
    await s.getByLabel("Punta de compra en trii ($, opcional)", { exact: true }).fill(o.punta.compra);
    await s.getByLabel("Punta de venta en trii ($, opcional)", { exact: true }).fill(o.punta.venta);
    await s.getByLabel("Hora de la punta (opcional, como 10:35)", { exact: true }).fill(o.punta.hora);
  }
  await simularSiguiendoElAviso(s);
  const r = resultado(page);
  await expect(r.getByRole("heading", { level: 3, name: "Resultado de la simulación" })).toBeVisible();
  return r;
}

/** Simula y devuelve también el cuerpo del POST (la respuesta del servidor, sin tocar). */
async function simularConRespuesta(page: Page, o: Orden): Promise<{ r: Locator; cuerpo: Record<string, unknown> }> {
  const recibida = page.waitForResponse(esSimular);
  const r = await simular(page, o);
  const respuesta = await recibida;
  expect(respuesta.status()).toBe(200);
  return { r, cuerpo: (await respuesta.json()) as Record<string, unknown> };
}

const detalleDe = (r: Locator) => r.locator('[data-decision] details[data-plegado="calculo"]');
const abrirDetalle = async (r: Locator): Promise<Locator> => {
  const d = detalleDe(r);
  await expect(d).toHaveCount(1);
  if (!(await d.evaluate((e) => (e as HTMLDetailsElement).open))) await d.locator(":scope > summary").click();
  return d;
};
const lineas = (d: Locator) => d.locator("li[data-senal]");
const linea = (d: Locator, clave: string) => d.locator(`li[data-senal="${clave}"]`);
const principal = (r: Locator) => r.locator("[data-decision] [data-sin-dato-principal]");

/** Las filas guardadas del usuario (solo lectura), y la única de un dueño de prueba. */
async function filaCompleta(email: string) {
  const db = baseE2E();
  const u = await db.usuario.findUniqueOrThrow({ where: { email }, select: { id: true } });
  const filas = await db.simulacionGuardada.findMany({ where: { usuarioId: u.id } });
  expect(filas).toHaveLength(1);
  return filas[0]!;
}

for (const tema of ["light", "dark"] as const) {
  const nombre = tema === "light" ? "claro" : "oscuro";

  test.describe(`E2' a 375 × 667 · ${nombre}`, () => {
    test.use({ viewport: VENTANA, colorScheme: tema });

    // -----------------------------------------------------------------------------------------------------------------------------------------------------------------
    // §6.1 · la compra de una especie FICT sin posición (y la misma comisión en los tres lugares, y D3 cuando todas tienen dato)
    // -----------------------------------------------------------------------------------------------------------------------------------------------------------------
    test("§6.1 compra de FICTS sin posición: las 7 señales dentro de 375, estados, textos, sin colores en las 1, 2, 5 y 7, la misma comisión con centavos y sin línea «Sin dato»", async ({ page }, info) => {
      await iniciarSesion(page, info, `dueno-senales-compra-${tema}`);
      const r = await simular(page, { especie: /FICTS/, lado: "COMPRAR", punta: PUNTA_BUENA });
      const d = r.locator("[data-decision]");
      const cifra = (c: string) => d.locator(`[data-cifra="${c}"]`);

      // La comisión, con centavos, en el desglose y en lo que entra en «Paga»; D3: con todas las señales con dato, la línea «Sin dato» no sale.
      // B5: FICTS no llega a 250 hábiles, así que la 8 es SIN_DATO y la línea «Sin dato» dice SOLO su nombre (el motivo va al final del detalle).
      await expect(principal(r), "la 8 sin dato: una sola línea «Sin dato», con el nombre y sin el motivo").toHaveCount(1);
      expect(await texto(principal(r))).toBe("Sin dato: escenarios");
      expect(await texto(cifra("desglose"))).toBe(DESGLOSE);
      expect(await texto(cifra("paga"))).toBe(PAGA);

      const detalle = await abrirDetalle(r);
      const items = lineas(detalle);
      expect(await items.evaluateAll((l) => l.map((x) => x.getAttribute("data-senal"))), "las señales, en su orden").toEqual([...ORDEN_SENALES]);
      expect(await items.evaluateAll((l) => l.map((x) => x.getAttribute("data-estado"))), "E3b (a): la 1 en aviso (ex a 8 días, umbral 15), la 2 y la 7 sin aviso, la 5 en aviso (1.592,3 queda a 2,72 % del mínimo del año, umbral 10 %), las otras informativas").toEqual(["AVISO", "SIN_AVISO", "INFORMATIVA", "INFORMATIVA", "AVISO", "INFORMATIVA", "SIN_AVISO", "SIN_DATO"]);

      // Cada línea dentro de 375 (left >= 0 y right <= 375) y sin desborde horizontal.
      const medidas: Record<string, { left: number; right: number }> = {};
      const fuera: string[] = [];
      for (const clave of ORDEN_SENALES) {
        await expect(linea(detalle, clave)).toBeVisible();
        const c = await caja(linea(detalle, clave));
        medidas[clave] = { left: c.left, right: c.right };
        if (!(c.left >= 0 && c.right <= VENTANA.width)) fuera.push(`${clave}: left ${c.left}, right ${c.right}`);
      }
      info.annotations.push({ type: "medicion-375-lineas", description: `${nombre}: ${JSON.stringify(medidas)}` });
      expect(fuera, "cada señal dentro de 375 a lo ancho").toEqual([]);
      expect(await desborde(page), "sin desborde horizontal").toBe(0);

      // Los textos de cada señal (la 4 en una compra: «no aplica»).
      const t = async (clave: string) => texto(linea(detalle, clave));
      // La forma larga de la señal 1 (D3, VB de Fábrica 13:13): fechas con el reloj del e2e y `fecha()` del producto (día sin cero); 12,75 × 10 acciones = $ 127,5 (`pesos()` quita los ceros).
      const fechaEx = fecha(sumarDias(hoyDelE2E(), DIAS_A_LA_EX).toISOString().slice(0, 10));
      const fechaPago = fecha(sumarDias(hoyDelE2E(), DIAS_AL_PAGO).toISOString().slice(0, 10));
      expect(await t("dividendo")).toBe(`Dividendo: fecha ex ${fechaEx}, en ${DIAS_A_LA_EX} días; pago ${fechaPago}. $ 12,75 por acción, $ 127,5 por sus 10. Si compra antes de la fecha ex, lo recibe. · avisa con 15 días o menos`); // cambio por spec (D-039, E3'): el detalle lleva el umbral
      expect(await t("comision")).toMatch(new RegExp(`^Comisión \\(tarifa de Trii\\): ${COMISION.replace("$", "\\$")}, [\\d.,]+ % de la orden · avisa sobre 1 %$`)); // cambio por spec (D-039, E3')
      expect(await t("no-perder")).toMatch(/^Para no perder: vender sobre \$ [\d.,]+ \(/);
      expect(await t("ganancia-real")).toContain("Ganancia real: no aplica en una compra");
      // E3b (a) · la 5: FICTS tiene 260 cierres en los 365 días (mínimo $ 1.550,07, máximo $ 1.649,37) y el precio de la orden queda más cerca del mínimo; el detalle es la línea larga y trae su umbral.
      expect(await t("historia")).toMatch(/^Historia: máximo de 52 semanas \$ [\d.,]+, mínimo \$ [\d.,]+; el precio de la orden está a [\d,]+ % del máximo y a [\d,]+ % del mínimo · 260 cierres · media de 50 \$ [\d.,]+, media de 200 \$ [\d.,]+ · avisa a menos de 10 %$/);
      expect(await t("tendencia")).toMatch(/^Tendencia: la media de 50 cierres (está [\d.,]+ % (sobre|bajo) la de 200|es igual a la de 200) · volatilidad del mes [\d.,]+ %/);
      expect(await t("escenarios"), "B5: la 8 sin dato, una línea").toBe("Escenarios: sin dato");
      expect(await texto(detalle.locator("[data-sin-dato]")), "B5: el motivo de la 8, al final del detalle").toBe(OCHO_SIN_DATO_FICTS);
      expect(await t("puntas")).toMatch(/^Puntas: compra \$ 1\.590, venta \$ 1\.600, diferencia \$ 10 \(\d+,\d{2} %\) · avisa sobre 2 % · sin precio de trii: no se revisó la banda$/); // E3b (a): el precio de trii no se escribió, la banda no se revisó

      // La misma comisión en la señal 2.
      expect(await t("comision"), "la comisión de la señal 2 es la del desglose").toContain(`: ${COMISION},`);

      // cambio por spec (D-039, E3'): las 1, 2 y 7 tienen umbral: no llevan «Informativa»; la 1 dice «avisa con 15 días o menos» y la 2 y la 7 «avisa sobre …»; ninguna lleva [data-color]; las 3, 4 y 6 llevan «Informativa».
      for (const clave of ["dividendo", "comision", "historia", "puntas"] as const) expect(await t(clave), `${clave} no lleva «Informativa»`).not.toMatch(/informativa/i);
      expect(await t("dividendo")).toMatch(/ · avisa con 15 días o menos$/);
      expect(await t("comision"), "comision dice su umbral").toMatch(/ · avisa sobre \d+ %$/);
      expect(await t("puntas"), "puntas dice su umbral y, al final, que no se revisó la banda").toMatch(/ · avisa sobre \d+ % · sin precio de trii: no se revisó la banda$/);
      expect(await t("historia"), "historia dice su umbral").toMatch(/ · avisa a menos de \d+ %$/);
      for (const clave of ["no-perder", "ganancia-real", "tendencia"] as const) expect(await t(clave), `${clave} lleva «Informativa»`).toMatch(/Informativa/);
      await expect(detalle.locator("[data-color]"), "ninguna señal lleva [data-color]").toHaveCount(0);
      const colores = await detalle.evaluate((el, claves) => {
        const normal = getComputedStyle(el.querySelector("[data-senales]")!).color;
        return { normal, de: claves.map((c) => [c, getComputedStyle(el.querySelector(`li[data-senal="${c}"]`)!).color] as const) };
      }, ["dividendo", "comision", "historia", "puntas"]);
      // E3b (a): solo las señales en aviso (la 1 y la 5) van en rojo (`data-aviso`); la 2 y la 7, sin aviso, con el color del texto normal.
      await expect(linea(detalle, "dividendo")).toHaveAttribute("data-aviso", "");
      await expect(linea(detalle, "historia")).toHaveAttribute("data-aviso", "");
      for (const [clave, color] of colores.de) {
        if (clave === "dividendo" || clave === "historia") expect(color, `la señal ${clave} en aviso no lleva el color del texto normal`).not.toBe(colores.normal);
        else expect(color, `${clave}: el color es el del texto normal de la sección`).toBe(colores.normal);
      }
      // Y el aviso de la vista principal, a la vista (la posición exacta y la medida a 375 × 667: por medir en T10).
      await expect(d.locator('[data-aviso="dividendo"]')).toHaveText("Dividendo: fecha ex en 8 días (" + fecha(sumarDias(hoyDelE2E(), DIAS_A_LA_EX).toISOString().slice(0, 10)) + " · $ 12,75 por acción)");

      // La 5 en aviso, en la vista principal, con la palabra «Precio:» (E3b (a)): FICTS queda a 2,72 % del mínimo del año.
      await expect(d.locator('[data-aviso="historia"]')).toHaveText(/^Precio: a \d+,\d{2} % del mínimo del año$/);
      // Lenguaje; con la señal 1 en aviso, no sale «Sin avisos» (cambio por spec (D-039, E3'): sigue cierto, ahora por una razón distinta).
      expect(await r.innerText()).not.toMatch(PROHIBIDAS);
      expect((await r.textContent()) ?? "").not.toMatch(/Sin avisos/i);
    });

    // -----------------------------------------------------------------------------------------------------------------------------------------------------------------
    // §6.2 · la venta de FICTA, con posición: la señal 4 con su valor, y «Recibe» desde la señal 2
    // -----------------------------------------------------------------------------------------------------------------------------------------------------------------
    test("§6.2 venta de FICTA con posición: la señal 4 con su valor y «Recibe» con la misma comisión de la señal 2, y la línea «Sin dato» sin bajar", async ({ page }, info) => {
      await iniciarSesion(page, info, `dueno-senales-venta-${tema}`);
      const r = await simular(page, { especie: /FICTA/, lado: "VENDER" });
      const d = r.locator("[data-decision]");
      expect(await texto(d.locator('[data-cifra="recibe"]')), "Recibe = la orden menos la comisión de la señal 2").toBe(RECIBE);

      // D3: FICTA NO tiene «tendencia sin dato»: además de sus 5 cierres (sembrar.ts:38) tiene cierres yahoo inventados de lunes a viernes de 2019 a 2021 (sembrar-proyecciones.ts:28 y :71) y
      // cierres generados del 2024-04-08 al 2024-11-15 (sembrar-graficas.ts:30): más que el mínimo de 250. Sin dato quedan el dividendo (sin decreto) y las puntas (no se escribieron):
      // E3b (a): FICTA no tiene 200 cierres en los últimos 365 días (los suyos son de 2019 a 2024 y 5 más): la 5 también queda sin dato. La tabla está a la vista y la comisión no avisa (SIN_AVISO): la línea es
      // «Sin avisos · sin dato: dividendo, historia, puntas» (los nombres, en el orden de las señales).
      await expect(principal(r)).toHaveCount(1);
      expect(await texto(principal(r))).toBe("Sin avisos · sin dato: dividendo, historia, puntas");
      const reservado = await llevarAlTope(page, r);
      const c = await caja(principal(r));
      info.annotations.push({ type: "medicion-375x667", description: `venta ${nombre} (barras fijas: ${reservado} px): línea «Sin dato» ${JSON.stringify(c)}` });
      expect(c.top >= 0 && c.bottom <= VENTANA.height, `la línea «Sin dato» se ve sin bajar (top ${c.top}, bottom ${c.bottom})`).toBe(true);
      expect((await r.textContent()) ?? "", "con la tabla a la vista y ningún aviso, sale «Sin avisos»").toMatch(/Sin avisos/);

      const detalle = await abrirDetalle(r);
      const ganancia = linea(detalle, "ganancia-real");
      await expect(ganancia).toHaveAttribute("data-estado", "INFORMATIVA");
      expect(await texto(ganancia)).toMatch(/^((Ganancia|Pérdida) real \$ [\d.,]+|Sin ganancia ni pérdida) · costo promedio \$ [\d.,]+ por acción, ya con comisiones/);
      expect(await texto(ganancia), "la 4 lleva «Informativa»").toMatch(/Informativa/);
      expect(await texto(linea(detalle, "comision")), "la comisión de «Recibe» es la de la señal 2").toContain(`: ${COMISION},`);
      await expect(linea(detalle, "tendencia")).toHaveAttribute("data-estado", "INFORMATIVA");
      for (const clave of ORDEN_SENALES) {
        const caja2 = await caja(linea(detalle, clave));
        expect(caja2.left >= 0 && caja2.right <= VENTANA.width, `${clave} dentro de 375`).toBe(true);
      }
      expect(await desborde(page)).toBe(0);
      expect(await r.innerText()).not.toMatch(PROHIBIDAS);
    });

    // -----------------------------------------------------------------------------------------------------------------------------------------------------------------
    // §6.3 · la línea NO_VERIFICADO, con N y M exactos, dentro de la tendencia (y el «?» que la explica)
    // -----------------------------------------------------------------------------------------------------------------------------------------------------------------
    test("§6.3 la línea NO_VERIFICADO va dentro de la tendencia con N y M exactos (247 de los 250), no en «Con la historia, a 3 meses», y el «?» la explica", async ({ page }, info) => {
      await iniciarSesion(page, info, `dueno-senales-noverificado-${tema}`);
      const { r, cuerpo } = await simularConRespuesta(page, { especie: /FICTS/, lado: "COMPRAR", punta: PUNTA_BUENA });
      const noVerificados = VENTANA_TENDENCIA - POSICIONES_VERIFICADAS.length;
      expect(CIERRES_SEMBRADOS, "se sembraron más cierres que la ventana").toBeGreaterThan(VENTANA_TENDENCIA);
      expect((cuerpo["senales"] as { historia?: unknown } | null | undefined)?.historia, "la historia que usó la tendencia, en la respuesta").toEqual({ usados: VENTANA_TENDENCIA, noVerificados });

      const detalle = await abrirDetalle(r);
      const marcas = r.locator("[data-decision] [data-no-verificados]");
      await expect(marcas).toHaveCount(1);
      expect(await marcas.evaluate((e) => e.closest("li[data-senal]")?.getAttribute("data-senal") ?? null), "dentro de la tendencia").toBe("tendencia");
      expect(await texto(marcas)).toBe(`${noVerificados} de los ${VENTANA_TENDENCIA} cierres que usa la tendencia no están verificados`);
      const escenario = r.locator('[data-decision] [data-cifra="escenario"]');
      await expect(escenario).toHaveCount(1);
      await expect(escenario.locator("[data-no-verificados]"), "no en la línea del escenario a 3 meses").toHaveCount(0);
      expect((await escenario.textContent()) ?? "").not.toMatch(/verificad/i);

      // El «?» de las señales: cerrado por omisión; abierto dice contra qué se mide la ganancia real y qué quiere decir NO_VERIFICADO.
      const ayuda = detalle.locator("#sim-mas-senales");
      await expect(ayuda).toBeHidden();
      await detalle.locator('button[data-mas-boton="senales"]').click();
      await expect(ayuda).toBeVisible();
      expect(await texto(ayuda)).toContain("costo promedio");
      expect(await texto(ayuda)).toContain("historia de Yahoo, sin la verificación de la BVC");
      expect(await desborde(page)).toBe(0);
    });

    // -----------------------------------------------------------------------------------------------------------------------------------------------------------------
    // §6.4 · la familia sin cambios (control) y el dueño con señales y sin selector (control positivo, D6)
    // -----------------------------------------------------------------------------------------------------------------------------------------------------------------
    test("§6.4 la familia no cambia: sin señales ni `senales` en la respuesta, con selector de comisionista y con su aviso de «punta ignorada»", async ({ browser }, info) => {
      const contexto = await browser.newContext({
        baseURL: info.project.use.baseURL, viewport: VENTANA, colorScheme: tema, extraHTTPHeaders: { "cf-connecting-ip": ipDePrueba(info) },
      });
      try {
        const page = await contexto.newPage();
        await iniciarSesionFamiliar(page, info, `familiar-senales-${tema}`);
        const { r, cuerpo } = await simularConRespuesta(page, { especie: /FICTS/, lado: "COMPRAR", comisionista: "AV", punta: PUNTA_CRUZADA });
        const s = seccion(page);
        // Anclas: la familia sí ve su resultado de siempre, así que la ausencia de las señales dice algo.
        await expect(s).toContainText("Valor de la orden");
        await expect(r.locator("[data-decision]")).toHaveCount(0);
        await expect(s.locator("[data-senales], li[data-senal], [data-sin-dato-principal], [data-sin-dato], [data-no-verificados]")).toHaveCount(0);
        await expect(s).not.toContainText("Señales de la orden");
        // El selector de comisionista sigue, con AV.
        const selector = s.getByLabel("Comisionista", { exact: true });
        await expect(selector).toHaveCount(1);
        expect(await selector.locator("option").evaluateAll((o) => o.map((x) => (x as HTMLOptionElement).value))).toEqual(["TRII", "AV"]);
        // La respuesta no trae `senales` ni `tipo`; el aviso de la punta ignorada se conserva, tal cual.
        expect("senales" in cuerpo, "la respuesta de la familia no trae `senales`").toBe(false);
        expect("tipo" in (cuerpo["vista"] as Record<string, unknown>), "la vista de la familia no trae `tipo`").toBe(false);
        await expect(r.locator("[data-punta-ignorada]")).toHaveText(PUNTA_IGNORADA.COMPRA_MAYOR_QUE_VENTA);
      } finally {
        await contexto.close();
      }
    });

    test("§6.4 control positivo: el dueño, con la misma orden, tiene las señales y NO tiene el selector de comisionista (D6)", async ({ page }, info) => {
      await iniciarSesion(page, info, `dueno-senales-control-${tema}`);
      const { r, cuerpo } = await simularConRespuesta(page, { especie: /FICTS/, lado: "COMPRAR", punta: PUNTA_BUENA });
      await expect(seccion(page).getByLabel("Comisionista", { exact: true }), "el comisionista del dueño es fijo (TRII), sin selector").toHaveCount(0);
      expect(cuerpo["ok"]).toBe(true);
      const senales = cuerpo["senales"] as { version?: string; lista?: { clave: string }[] } | null | undefined;
      expect(senales, "la respuesta del dueño trae `senales`").toBeTruthy();
      expect(senales?.version).toBe("senales-v3"); // E3b (a)
      expect(senales?.lista?.map((x) => x.clave)).toEqual([...ORDEN_SENALES]);
      expect((cuerpo["vista"] as { tipo?: string }).tipo, "la vista del dueño trae `tipo`").toBe("DUENO");
      await abrirDetalle(r);
      await expect(lineas(r)).toHaveCount(ORDEN_SENALES.length);
    });

    // -----------------------------------------------------------------------------------------------------------------------------------------------------------------
    // D3 · la línea única «Sin dato: …» de la vista principal (con puntas sin escribir)
    // -----------------------------------------------------------------------------------------------------------------------------------------------------------------
    test("D3: con las puntas sin escribir sale UNA línea «Sin dato: puntas» a la vista, sin bajar y sin «Sin avisos»; el motivo va al final del detalle", async ({ page }, info) => {
      await iniciarSesion(page, info, `dueno-senales-sindato-${tema}`);
      const r = await simular(page, { especie: /FICTS/, lado: "COMPRAR" });
      const d = r.locator("[data-decision]");
      await expect(principal(r)).toHaveCount(1);
      expect(await texto(principal(r)), "solo los nombres, sin los motivos (B5: la 8 de FICTS también es sin dato)").toBe("Sin dato: puntas, escenarios");
      expect(await principal(r).evaluate((e) => e.closest("details") === null), "la línea va a la vista, fuera de todo plegado").toBe(true);

      // Sin bajar: el resultado llevado al borde de arriba (bajo las barras fijas), la línea dentro de 375 × 667 junto con la SIM y las cifras.
      const reservado = await llevarAlTope(page, r);
      const medidas: Record<string, { top: number; bottom: number }> = {};
      const fallos: string[] = [];
      for (const [clave, el] of [["sim", r.locator("[data-numero-simulacion]")], ["paga", d.locator('[data-cifra="paga"]')], ["escenario", d.locator('[data-cifra="escenario"]')], ["sin-dato", principal(r)]] as const) {
        await expect(el).toBeVisible();
        const c = await caja(el);
        medidas[clave] = { top: c.top, bottom: c.bottom };
        if (!(c.top >= 0 && c.bottom <= VENTANA.height)) fallos.push(`${clave}: top ${c.top}, bottom ${c.bottom}`);
      }
      info.annotations.push({ type: "medicion-375x667", description: `D3 ${nombre} (barras fijas: ${reservado} px): ${JSON.stringify(medidas)}` });
      expect(fallos, "se ven sin bajar (top >= 0 y bottom <= 667)").toEqual([]);
      expect(await desborde(page)).toBe(0);
      expect((await r.textContent()) ?? "", "nunca «Sin avisos»").not.toMatch(/Sin avisos/i);

      // El motivo, solo al final del detalle y después de todas las líneas; la señal 7 es SIN_DATO.
      const detalle = await abrirDetalle(r);
      await expect(linea(detalle, "puntas")).toHaveAttribute("data-estado", "SIN_DATO");
      const final = detalle.locator("[data-sin-dato]");
      await expect(final).toHaveCount(1);
      expect(await texto(final)).toBe("Sin dato: puntas, no las escribió, escenarios, historia insuficiente para 3 meses: menos de 250 cierres");
      expect(await final.evaluate((e) => e.closest("li[data-senal]") === null), "la línea del final no es una de las señales").toBe(true);
      expect(await detalle.evaluate((el) => {
        const ultima = [...el.querySelectorAll("li[data-senal]")].at(-1)!;
        return (ultima.compareDocumentPosition(el.querySelector("[data-sin-dato]")!) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
      }), "va después de la última señal").toBe(true);
    });

    // -----------------------------------------------------------------------------------------------------------------------------------------------------------------
    // D5 · lo viejo sale del detalle del dueño y «por cobrar» se queda
    // -----------------------------------------------------------------------------------------------------------------------------------------------------------------
    test("D5: del detalle salen «equilibrio», el dividendo próximo viejo y el bloque de la punta, y la sección «dividendo» no sale sin filas", async ({ page }, info) => {
      await iniciarSesion(page, info, `dueno-senales-d5-fuera-${tema}`);
      const r = await simular(page, { especie: /FICTS/, lado: "COMPRAR", punta: PUNTA_BUENA });
      const detalle = await abrirDetalle(r);
      expect(await detalle.locator("section[data-seccion]").evaluateAll((l) => l.map((x) => x.getAttribute("data-seccion"))), "solo queda la probabilidad").toEqual(["probabilidad"]);
      await expect(detalle.locator('[data-seccion="equilibrio"]')).toHaveCount(0);
      await expect(detalle.locator('[data-seccion="dividendo"]'), "la sección «dividendo» no sale sin filas de «por cobrar»").toHaveCount(0);
      await expect(r.locator("details[data-punta], [data-punta]"), "el bloque de la punta ya no está").toHaveCount(0);
      const secciones = await texto(detalle.locator("section[data-seccion]"));
      expect(secciones).not.toMatch(/Equilibrio|Costo de entrada|Fecha ex|Cobra|No hay decreto de dividendo próximo|Impuestos: por confirmar/);
      expect(await texto(detalle), "ni el spread de la punta").not.toMatch(/Spread/);
      // Ancla: lo que lo reemplaza sí está (las señales 1, 3 y 7).
      await expect(lineas(detalle)).toHaveCount(ORDEN_SENALES.length);
    });

    test("D5: «Dividendo por cobrar» SE QUEDA, con una ex ya pasada y un pago pendiente (FICTP, una venta), y lo viejo no sale", async ({ page }, info) => {
      await iniciarSesion(page, info, `dueno-senales-d5-cobrar-${tema}`);
      const r = await simular(page, { especie: new RegExp(NEMO_POR_COBRAR), lado: "VENDER" });
      const detalle = await abrirDetalle(r);
      const dividendo = detalle.locator('[data-seccion="dividendo"]');
      await expect(dividendo, "la sección «dividendo» sale porque tiene filas de «por cobrar»").toHaveCount(1);
      expect(await texto(dividendo)).toMatch(/Dividendo por cobrar: \$ 300 brutos el .+; lo recibe aun si vende/);
      expect(await texto(dividendo), "solo «por cobrar»: el dividendo próximo viejo no sale").not.toMatch(/Fecha ex|Cobra|No hay decreto de dividendo próximo|Impuestos: por confirmar/);
      expect(await detalle.locator("section[data-seccion]").evaluateAll((l) => l.map((x) => x.getAttribute("data-seccion")))).toEqual(["probabilidad", "dividendo"]);
      // Contraste AA de la sección «dividendo» cuando existe (VB 12:08, B3): la mide este archivo porque aquí es donde la sección sale con filas.
      const medido = await bajoAA(dividendo);
      expect(medido.revisados, "la sección «dividendo» tiene textos que medir").toBeGreaterThan(0);
      expect(medido.fallos, "contraste AA de la sección «dividendo»").toEqual([]);
      await expect(detalle.locator('[data-seccion="equilibrio"]')).toHaveCount(0);
      expect(await desborde(page)).toBe(0);
    });

    // -----------------------------------------------------------------------------------------------------------------------------------------------------------------
    // El aviso de la punta del dueño sale siempre que la punta se ignoró (Fábrica 12:07, que vuelve atrás la de las 11:36)
    // -----------------------------------------------------------------------------------------------------------------------------------------------------------------
    test("el aviso de la punta del dueño sale aunque la señal 7 diga que se ignoró (Fábrica 12:07)", async ({ page }, info) => {
      await iniciarSesion(page, info, `dueno-senales-aviso-uno-${tema}`);
      const r = await simular(page, { especie: /FICTS/, lado: "COMPRAR", punta: PUNTA_CRUZADA });
      const detalle = await abrirDetalle(r);
      await expect(linea(detalle, "puntas")).toHaveAttribute("data-estado", "SIN_DATO");
      await expect(detalle.locator("[data-sin-dato]")).toHaveText("Sin dato: puntas, la compra es mayor que la venta, se ignoraron, escenarios, historia insuficiente para 3 meses: menos de 250 cierres");
      const aviso = seccion(page).locator("[data-punta-ignorada]");
      await expect(aviso, "el aviso de la punta sale aunque la señal 7 lo diga").toBeVisible();
      await expect(aviso).toHaveText(PUNTA_IGNORADA.COMPRA_MAYOR_QUE_VENTA);
    });

    test("aviso de la punta (control, señales degradadas): si las señales se degradan, el aviso de la punta SÍ sale y la línea única dice «Sin dato: las señales»", async ({ page }, info) => {
      await iniciarSesion(page, info, `dueno-senales-aviso-degradada-${tema}`);
      // La degradación (D9) se simula en el navegador: la respuesta vuelve con `senales: null`; el servidor y la fila no se tocan.
      await page.route("**/api/operar/simular", async (ruta) => {
        const respuesta = await ruta.fetch();
        const cuerpo = (await respuesta.json()) as Record<string, unknown>;
        await ruta.fulfill({ status: respuesta.status(), contentType: "application/json", body: JSON.stringify({ ...cuerpo, senales: null }) });
      });
      const r = await simular(page, { especie: /FICTS/, lado: "COMPRAR", punta: PUNTA_CRUZADA });
      await expect(principal(r)).toHaveCount(1);
      expect(await texto(principal(r))).toBe("Sin dato: las señales");
      await expect(lineas(r)).toHaveCount(0);
      await expect(seccion(page).locator("[data-punta-ignorada]")).toHaveText(PUNTA_IGNORADA.COMPRA_MAYOR_QUE_VENTA);
      expect((await r.textContent()) ?? "").not.toMatch(/Sin avisos/i);
    });
  });
}

// -------------------------------------------------------------------------------------------------------------------------------------------------------------------
// §6.5 · la SIM nueva es v5 y la v4 se sigue leyendo (c3)
// -------------------------------------------------------------------------------------------------------------------------------------------------------------------
test.describe("§6.5 la fila v5 y la SIM v4", () => {
  test("la SIM nueva es v7: `versiones.senales` «senales-v3», `resultado.senales` con las 7 claves sin color, la respuesta del dueño `{ ok, vista, senales }` es espejo de la fila y sin claves del portafolio", async ({ page }, info: TestInfo) => {
    const cuenta = await iniciarSesion(page, info, "dueno-senales-v5");
    const { cuerpo } = await simularConRespuesta(page, { especie: /FICTS/, lado: "COMPRAR", punta: PUNTA_BUENA });
    const fila = await filaCompleta(cuenta.email);
    const versiones = fila.versiones as unknown as { veredicto: string; senales?: string };
    const resultado = fila.resultado as unknown as { senales?: { version: string; lista: Record<string, unknown>[]; historia: unknown } | null; tecnica?: { tipo?: string }; degradadas?: { parte: string }[] };

    expect(versiones.veredicto).toBe("veredicto-v7"); // E3b (a): una sola subida por despliegue, la de T4 y la señal 5
    expect(versiones.senales).toBe("senales-v3");
    expect(resultado.senales, "resultado.senales es null solo si SENALES se degradó").not.toBeNull();
    expect((resultado.degradadas ?? []).some((x) => x.parte === "SENALES")).toBe(false);
    expect(resultado.senales?.version).toBe("senales-v3");
    expect(resultado.senales?.lista.map((x) => x["clave"]), "las 8, en su orden").toEqual([...ORDEN_SENALES]);
    expect(resultado.senales?.historia).toEqual({ usados: VENTANA_TENDENCIA, noVerificados: VENTANA_TENDENCIA - POSICIONES_VERIFICADAS.length });
    for (const l of resultado.senales?.lista ?? []) {
      expect(Object.keys(l).sort(), `${String(l["clave"])}: sin color`).toEqual(["clave", "estado", "motivoSinDato", "umbral", "valor"]);
      // E3b (a): las señales con umbral (1, 2, 5 y 7) traen su umbral { valor, unidad }; las otras, null.
      if (["dividendo", "comision", "historia", "puntas"].includes(String(l["clave"]))) expect(Object.keys(l["umbral"] as object).sort(), `${String(l["clave"])}: su umbral`).toEqual(["unidad", "valor"]);
      else expect(l["umbral"], `${String(l["clave"])}: sin umbral`).toBeNull();
      expect(["AVISO", "SIN_AVISO", "INFORMATIVA", "SIN_DATO"]).toContain(l["estado"]);
    }
    expect(resultado.tecnica?.tipo, "resultado.tecnica es de la vista del dueño").toBe("DUENO");

    // La respuesta del POST es espejo de la fila: vista ↔ resultado.tecnica y senales ↔ resultado.senales.
    expect(cuerpo["ok"]).toBe(true);
    expect(Object.keys(cuerpo).sort(), "las claves de la respuesta del dueño").toEqual(["guardada", "ok", "senales", "vista"]);
    expect(cuerpo["senales"]).toEqual(resultado.senales);
    expect(cuerpo["vista"]).toEqual(resultado.tecnica);

    // Ni la respuesta ni la fila traen claves del portafolio.
    expect(clavesDelDueno(cuerpo, OPCIONES_HTTP_DUENO), "el POST del dueño").toEqual([]);
    expect(clavesDelDueno(filaDeLaBase(fila), OPCIONES_FILA_DUENO), "la fila del dueño").toEqual([]);
    expect(clavesDelPortafolioEn(filaDeLaBase(fila)), "la fila v5, detector del portafolio").toEqual([]);
  });

  test("c3) una SIM v4 (fixture ficticia, sin señales) se sigue leyendo: `leerFilaGuardada` la acepta, la huella es la misma, conserva «veredicto-v4» y da SIN_SENALES", async ({}, info: TestInfo) => {
    const db = baseE2E();
    const cuenta = await crearCuenta(info, "dueno-senales-v4", false);
    const dueno = await db.usuario.findUniqueOrThrow({ where: { email: cuenta.email }, select: { id: true } });
    const creada = await db.simulacionGuardada.create({ data: simulacionV4Ficticia(dueno.id) });
    const leida = await db.simulacionGuardada.findUniqueOrThrow({ where: { id: creada.id } });
    expect(leida.huella, "la huella guardada de la fixture").toBe(HUELLA_V4);

    const fila = { ...simulacionV4Ficticia(dueno.id), formato: leida.formato, huella: leida.huella, entradas: leida.entradas, precio: leida.precio, versiones: leida.versiones, resultado: leida.resultado };
    let leidaFila: ReturnType<typeof leerFilaGuardada> | undefined;
    expect(() => { leidaFila = leerFilaGuardada(fila); }, "leerFilaGuardada acepta la v4").not.toThrow();
    expect(leidaFila?.veredicto, "conserva su versión").toBe("veredicto-v4");
    expect(leidaFila?.huella, "la huella recalculada es la guardada").toBe(HUELLA_V4);
    expect(leidaFila?.senales, "una v4 no trae señales").toEqual({ tipo: "SIN_SENALES" });
    expect((leida.versiones as Record<string, unknown>)["senales"], "la v4 no trae versiones.senales").toBeUndefined();
    expect((leida.resultado as Record<string, unknown>)["senales"], "la v4 no trae resultado.senales").toBeUndefined();
  });
});
