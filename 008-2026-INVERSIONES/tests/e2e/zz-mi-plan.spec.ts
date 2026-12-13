/**
 * E2E de «Mi plan» (/mi-plan) contra la base e2e sembrada (tests/e2e/sembrar.ts y sembrar-plan.ts: v1 desde el 1-jul-2024 con
 * cinco reglas y v2 programada para hoy+30). Solo el dueño; nada se guarda sin su clic:
 *  - ver la página, escribir en una fila y recargar NO cambia ni una fila de plan_version ni de regla_plan;
 *  - el clic en «Guardar esta especie» crea UNA versión nueva (la fila en palabras, las reglas en la base, lo demás copiado);
 *  - «Guardar todo el plan» no guarda al pulsarlo: abre una confirmación (diálogo) y solo su botón crea UNA versión con todas las filas;
 *  - con una versión programada el botón queda deshabilitado y la ruta responde 409 sin escribir;
 *  - la familia recibe 404 en la página y 403 en la ruta, sin cambiar la base;
 *  - a 375 px sin desborde, en claro y en oscuro (AA), y ningún enum de la base en el HTML.
 * Este archivo ESCRIBE en la base e2e: el prefijo «zz-» lo hace correr al final (después de plan.spec.ts, que cuenta las
 * versiones). Para partir de un plan que rige hoy, quita las versiones programadas que haya (v2 y la que deje zz-edicion) y, al
 * terminar, borra lo que creó y vuelve a dejar una programada como la de la siembra. Datos inventados.
 */
import { expect, type Page, type TestInfo } from "@playwright/test";
import { emitirAccesoFamiliar } from "../../src/auth/familia";
import { MENSAJE_SOLO_LECTURA } from "../../src/auth/respuestas";
import { fecha } from "../../src/app/tablero/formato";
import { sumarDias } from "../../src/plan/fechas";
import { crearVersionPlan } from "../../src/plan/versiones";
import { limpiarPlan } from "../integracion/apoyo/limpiar-plan";
import { hoyDelE2E } from "./base";
import { describirViolaciones, violacionesAxe } from "./apoyo/axe";
import { bajoAA } from "./contraste-aa";
import { baseE2E, cerrarBaseE2E, sufijo } from "./cuentas";
import { enrolarEnPagina, iniciarSesion, pasarClave, test } from "./sesion";

const MOVIL = { width: 375, height: 812 };
/** Los enums de la base: ni en lo que se ve ni en lo que la página manda al navegador. */
const ENUMS_DE_LA_BASE = /\b(NO_COMPRAR|NO_VENDER|NO_TOCAR|NO_ACTUAR|CIERRE_BAJO|CIERRE_SOBRE|MONTO_ORDEN_BAJO|NINGUNA|LIBRE)\b/;
/** Los códigos internos de la pantalla: no se ven (el origen de la fila solo viaja como dato del formulario). */
const CODIGOS_INTERNOS = /\b(PROPUESTA|GUARDADA)\b/;
const iso = (d: Date) => d.toISOString().slice(0, 10);
const HOY = hoyDelE2E();

test.describe.configure({ mode: "serial" });

const conteos = async () => {
  const db = baseE2E();
  return [await db.planVersion.count(), await db.reglaPlan.count()];
};
const ultima = () => baseE2E().planVersion.findFirstOrThrow({ orderBy: { version: "desc" } });
const desborde = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const fila = (page: Page, nemo: string) => page.locator("form.mi-plan-especie").filter({ has: page.getByRole("heading", { name: nemo, exact: true }) });
const control = (dentro: Page | ReturnType<Page["locator"]>, etiqueta: string) => dentro.getByLabel(etiqueta, { exact: true });

let baseVersion = 0;
let programadaSembrada: { motivo: string; autorId: string } | null = null;

test.beforeAll(async () => {
  const db = baseE2E();
  const programadas = await db.planVersion.findMany({ where: { vigenteDesde: { gt: HOY } }, select: { id: true, motivo: true, aprobadaPorId: true }, orderBy: { version: "asc" } });
  if (programadas.length > 0) programadaSembrada = { motivo: programadas[0]!.motivo, autorId: programadas[0]!.aprobadaPorId };
  await limpiarPlan(db, programadas.map((p) => p.id));
  baseVersion = (await ultima()).version;
});

test.afterAll(async () => {
  const db = baseE2E();
  const mias = await db.planVersion.findMany({ where: { version: { gt: baseVersion } }, select: { id: true } });
  await limpiarPlan(db, mias.map((v) => v.id));
  if (programadaSembrada) {
    const ficta = await db.instrumento.findFirstOrThrow({ where: { nemotecnico: "FICTA" }, select: { id: true } });
    await crearVersionPlan(db, {
      vigenteDesde: sumarDias(HOY, 30), motivo: programadaSembrada.motivo, autorId: programadaSembrada.autorId,
      reglas: [{ instrumentoId: ficta.id, condicion: "NINGUNA", nivel: null, accion: "NO_ACTUAR", cantidad: null, plazoHasta: null, detalle: "Mantener FICTA (ficticia)" }],
    }, { hoy: HOY });
  }
  await cerrarBaseE2E();
});

test.describe("el dueño ve su plan en palabras y nada se guarda sin su clic", () => {
  test("ver, escribir y recargar no cambian la base; la propuesta se avisa y no hay enums en el HTML", async ({ page }, info) => {
    await iniciarSesion(page, info, "dueno-mi-plan");
    const antes = await conteos();
    await page.goto("/mi-plan");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Mi plan");
    await expect(page.getByText("Lo que ve es una propuesta calculada de la versión 1 de su plan. Nada se ha guardado", { exact: false })).toBeVisible();
    await expect(fila(page, "FICTA")).toBeVisible();
    await expect(fila(page, "FICTC")).toBeVisible();
    // Escribir y elegir en una fila, sin pulsar «Guardar»: ni una petición a la ruta.
    const pedidos: string[] = [];
    page.on("request", (r) => { if (r.method() === "POST") pedidos.push(r.url()); });
    const ficta = fila(page, "FICTA");
    await control(ficta, "Comprar").selectOption("NO");
    await control(ficta, "Nota corta").fill("Nota que no se guarda (ficticia, e2e)");
    await control(ficta, "Vender").selectOption("SOLO_SI");
    await control(ficta, "Nivel ($)").fill("1.250");
    await expect(ficta.locator(".mi-plan-resumen")).toContainText("Vender: solo si el precio de su orden es menor o igual que $ 1.250 (todas)");
    await page.waitForTimeout(500);
    await page.reload();
    await page.goto("/mi-plan");
    expect(pedidos).toEqual([]);
    expect(await conteos()).toEqual(antes);
    expect(ENUMS_DE_LA_BASE.exec(await page.content())?.[0] ?? null).toBeNull();
    expect(ENUMS_DE_LA_BASE.exec(await page.locator("main").innerHTML())?.[0] ?? null).toBeNull();
    expect(CODIGOS_INTERNOS.exec(await page.locator("main").innerHTML())?.[0] ?? null).toBeNull();
    // Los textos de «Mi plan» no dicen «cierra»; las reglas conservadas se muestran tal como las escribió el dueño (la sembrada dice «Si cierra sobre…»).
    const propio = await page.locator("main").evaluate((m) => { const c = m.cloneNode(true) as HTMLElement; c.querySelectorAll(".mi-plan-conservadas").forEach((n) => n.remove()); return c.textContent ?? ""; });
    expect(propio.toLowerCase()).not.toMatch(/\bcierra\b/);
    await expect(page.locator(".mi-plan-conservadas").filter({ hasText: "Si cierra sobre el nivel, vender 50 (ficticia)" })).toBeVisible();
  });

  test("el clic en «Guardar esta especie» crea UNA versión nueva con la fila y copia lo demás", async ({ page }, info) => {
    await iniciarSesion(page, info, "dueno-mi-plan-guardar");
    await page.goto("/mi-plan");
    const antes = await conteos();
    const antesUltima = await ultima();
    const hasta = iso(sumarDias(HOY, 60));
    const ficta = fila(page, "FICTA");
    await control(ficta, "Comprar").selectOption("NO");
    await control(ficta, "Vender").selectOption("SOLO_SI");
    await control(ficta, "Nivel ($)").fill("1.250");
    await control(ficta, "Cantidad a vender").selectOption("NUMERO");
    await control(ficta, "Cuántas acciones").fill("30");
    await control(ficta, "Hasta (ese día incluido)").fill(hasta);
    await control(ficta, "Nota corta").fill("Fila ficticia del e2e");
    await expect(ficta.getByRole("button", { name: "Guardar esta especie", exact: true })).toBeEnabled();
    expect(await conteos()).toEqual(antes);
    await ficta.getByRole("button", { name: "Guardar esta especie", exact: true }).click();
    // Guardar quita la condicional que traía la sembrada: antes de escribir, el diálogo lo dice («Se quita: …») y nada se guarda.
    const dialogo = page.getByRole("dialog", { name: "Guardar esta especie" });
    await expect(dialogo).toBeVisible();
    await expect(dialogo.locator("li", { hasText: "Se quita:" })).not.toHaveCount(0);
    expect(await conteos()).toEqual(antes);
    await dialogo.getByRole("button", { name: "Guardar y quitar", exact: true }).click();
    await expect(page).toHaveURL(`/mi-plan?guardada=${antesUltima.version + 1}`);
    await expect(page.getByText(`Se guardó la versión ${antesUltima.version + 1} del plan.`, { exact: true })).toBeVisible();
    expect(await conteos()).toEqual([antes[0]! + 1, expect.any(Number)]);
    // En la base: las reglas canónicas de FICTA y lo demás de la vigente copiado (menos lo vencido).
    const db = baseE2E();
    const nueva = await db.planVersion.findFirstOrThrow({ where: { version: antesUltima.version + 1 }, include: { reglas: { include: { instrumento: { select: { nemotecnico: true } } } } } });
    expect([nueva.motivo, iso(nueva.vigenteDesde)]).toEqual(["Mi plan: FICTA", iso(HOY)]);
    const deFicta = nueva.reglas.filter((r) => r.instrumento?.nemotecnico === "FICTA").map((r) => [r.accion, r.condicion, r.nivel?.toString() ?? null, r.cantidad === null ? null : String(r.cantidad), r.plazoHasta ? iso(r.plazoHasta) : null]);
    expect(deFicta).toEqual(expect.arrayContaining([["NO_TOCAR", "NINGUNA", null, null, hasta], ["VENDER", "CIERRE_BAJO", "1250", "30", hasta]]));
    expect(nueva.reglas.some((r) => r.instrumento?.nemotecnico === "FICTC")).toBe(true);
    expect(nueva.reglas.some((r) => r.instrumento?.nemotecnico === "FICTB")).toBe(false); // venció el 31-dic-2024
    // La pantalla ya lo lee como lo guardó el dueño.
    await expect(fila(page, "FICTA").locator(".mi-plan-resumen")).toHaveText(`Comprar: No · Vender: solo si el precio de su orden es menor o igual que $ 1.250 (30 acciones) · hasta el ${fecha(hasta)}`);
    // La fila guardada ya no es propuesta; los generales siguen con el texto del importador y por eso el aviso general sigue.
    await expect(fila(page, "FICTA").getByText("Propuesta leída de su plan", { exact: false })).toHaveCount(0);
    await expect(page.locator("form.mi-plan-generales").getByText("Propuesta leída de su plan", { exact: false })).toHaveCount(1);
  });
});

test.describe("«Guardar todo el plan»: UNA versión, y solo tras la confirmación", () => {
  test("el botón abre la confirmación sin guardar; Cancelar no guarda; confirmar crea UNA versión con todas las filas y los generales", async ({ page }, info) => {
    await iniciarSesion(page, info, "dueno-mi-plan-todo");
    await page.goto("/mi-plan");
    // Lo «por definir» se resuelve a mano (Sí; sin fecha): «Guardar todo» no admite filas por definir.
    for (const f of await page.locator("form.mi-plan-especie").all()) {
      for (const campo of ["Comprar", "Vender"]) if ((await control(f, campo).inputValue()) === "") await control(f, campo).selectOption("SI");
      const sinFecha = f.getByRole("button", { name: "Sin fecha", exact: true });
      if (await sinFecha.count()) await sinFecha.click();
    }
    const antes = await conteos();
    const antesUltima = await ultima();
    const pedidos: string[] = [];
    page.on("request", (r) => { if (r.method() === "POST") pedidos.push(r.url()); });
    const abrir = page.getByRole("button", { name: "Guardar todo el plan", exact: true });
    await abrir.click();
    const dialogo = page.getByRole("dialog", { name: "Guardar todo el plan" });
    await expect(dialogo).toBeVisible();
    await expect(dialogo.getByText("Esto guarda su plan completo como nueva versión", { exact: false })).toBeVisible();
    await expect(dialogo.getByRole("button", { name: "Cancelar", exact: true })).toBeFocused();
    expect(pedidos).toEqual([]);
    expect(await conteos()).toEqual(antes);
    await page.keyboard.press("Escape");
    await expect(dialogo).toBeHidden();
    await expect(abrir).toBeFocused();
    await abrir.click();
    await dialogo.getByRole("button", { name: "Cancelar", exact: true }).click();
    await expect(dialogo).toBeHidden();
    expect(pedidos).toEqual([]);
    expect(await conteos()).toEqual(antes);
    // Confirmar: UNA versión nueva con el motivo del plan completo.
    await abrir.click();
    await dialogo.getByRole("button", { name: "Guardar el plan completo", exact: true }).click();
    await expect(page).toHaveURL(`/mi-plan?guardada=${antesUltima.version + 1}`);
    expect(pedidos).toHaveLength(1);
    expect((await conteos())[0]).toBe(antes[0]! + 1);
    const nueva = await ultima();
    expect([nueva.version, nueva.motivo]).toEqual([antesUltima.version + 1, "Mi plan: validación completa"]);
  });

  // Va antes de la versión programada de abajo: con una programada el botón queda deshabilitado.
  test("el diálogo de confirmación abierto: axe en 0 y AA en claro y en oscuro, y se recorre con el teclado (Tab y Shift+Tab atrapados, Escape cierra y el foco vuelve)", async ({ page }, info) => {
    await iniciarSesion(page, info, "dueno-mi-plan-dialogo");
    await page.setViewportSize(MOVIL);
    for (const esquema of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme: esquema });
      await page.goto("/mi-plan");
      // Lo «por definir» se resuelve a mano: «Guardar todo» no admite filas por definir.
      for (const f of await page.locator("form.mi-plan-especie").all()) {
        for (const campo of ["Comprar", "Vender"]) if ((await control(f, campo).inputValue()) === "") await control(f, campo).selectOption("SI");
        const sinFecha = f.getByRole("button", { name: "Sin fecha", exact: true });
        if (await sinFecha.count()) await sinFecha.click();
      }
      const abrir = page.getByRole("button", { name: "Guardar todo el plan", exact: true });
      await abrir.click();
      const dialogo = page.getByRole("dialog", { name: "Guardar todo el plan" });
      await expect(dialogo).toBeVisible();
      const axe = await violacionesAxe(page);
      expect(axe, `${esquema}: ${describirViolaciones(axe)}`).toEqual([]);
      const aa = await bajoAA(dialogo);
      expect(aa.revisados, esquema).toBeGreaterThan(2);
      expect(aa.fallos, esquema).toEqual([]);
      expect(await desborde(page), esquema).toBe(0);
      // Teclado: el foco empieza en «Cancelar», Tab y Shift+Tab dan la vuelta dentro del diálogo y no salen.
      const cancelar = dialogo.getByRole("button", { name: "Cancelar", exact: true });
      const confirmar = dialogo.getByRole("button", { name: "Guardar el plan completo", exact: true });
      await expect(cancelar).toBeFocused();
      await page.keyboard.press("Tab");
      await expect(confirmar).toBeFocused();
      await page.keyboard.press("Tab");
      await expect(cancelar).toBeFocused();
      await page.keyboard.press("Shift+Tab");
      await expect(confirmar).toBeFocused();
      await page.keyboard.press("Shift+Tab");
      await expect(cancelar).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(dialogo).toBeHidden();
      await expect(abrir).toBeFocused();
    }
  });
});

test.describe("una versión programada bloquea el guardado", () => {
  // La ruta responde 409 y el navegador lo registra en la consola: es lo que se prueba.
  test.use({ erroresEsperados: [/\/api\/plan\/mi-plan$/] });

  test("con una versión programada no guarda: el botón queda deshabilitado y la ruta responde 409 sin escribir", async ({ page }, info) => {
    const db = baseE2E();
    const dueno = await db.usuario.findFirstOrThrow({ where: { rol: "DUENO" }, select: { id: true } });
    const ficta = await db.instrumento.findFirstOrThrow({ where: { nemotecnico: "FICTA" }, select: { id: true } });
    const previa = await ultima();
    await crearVersionPlan(db, { vigenteDesde: sumarDias(HOY, 20), motivo: "Programada ficticia del e2e de Mi plan", autorId: dueno.id, reglas: [{ instrumentoId: ficta.id, condicion: "NINGUNA", nivel: null, accion: "NO_ACTUAR", cantidad: null, plazoHasta: null, detalle: "Mantener FICTA (ficticia, e2e)" }] }, { hoy: HOY, ultimaEsperada: previa.version });
    await iniciarSesion(page, info, "dueno-mi-plan-programada");
    await page.goto("/mi-plan");
    await expect(page.getByText(`La versión ${previa.version + 1} está programada desde el`, { exact: false })).toBeVisible();
    await expect(fila(page, "FICTA").getByRole("button", { name: "Guardar esta especie", exact: true })).toBeDisabled();
    await expect(page.getByRole("button", { name: "Guardar las reglas generales", exact: true })).toBeDisabled();
    const antes = await conteos();
    const r = await page.evaluate(async ({ especie, versionBase }) => {
      const respuesta = await fetch("/api/plan/mi-plan", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ versionBase, especie, filas: [{ comprar: "SI", vender: "NO", soloSi: null, hasta: "", hastaPorDefinir: false, nota: "no debe guardarse" }], generales: null }),
      });
      return { estado: respuesta.status, cuerpo: (await respuesta.json()) as { codigo?: string } };
    }, { especie: ficta.id, versionBase: previa.version + 1 });
    expect([r.estado, r.cuerpo.codigo]).toEqual([409, "PLAN_PROGRAMADO"]);
    expect(await conteos()).toEqual(antes);
  });

});

test.describe("«Mi plan» a 375 px", () => {
  test("sin desborde y con el texto legible (AA) en claro y en oscuro", async ({ page }, info) => {
    await iniciarSesion(page, info, "dueno-mi-plan-movil");
    await page.setViewportSize(MOVIL);
    for (const esquema of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme: esquema });
      await page.goto("/mi-plan");
      await expect(page.getByRole("heading", { level: 1 })).toHaveText("Mi plan");
      expect(await desborde(page), esquema).toBe(0);
      const aa = await bajoAA(page.getByRole("main"));
      expect(aa.revisados, esquema).toBeGreaterThan(20);
      expect(aa.fallos, esquema).toEqual([]);
      // También con una fila de «solo si» abierta y su plegable de explicación.
      const f = fila(page, "FICTC");
      await control(f, "Vender").selectOption("SOLO_SI");
      await f.locator("details summary").click();
      const aa2 = await bajoAA(f);
      expect(aa2.fallos, `${esquema} · solo si`).toEqual([]);
      expect(await desborde(page), `${esquema} · solo si`).toBe(0);
    }
  });

});

/** El alta por el camino del comando de Jelk (como tests/e2e/familia.spec.ts). */
async function altaDeFamiliar(page: Page, info: TestInfo): Promise<void> {
  const cuenta = { email: `familiar-mi-plan-${sufijo(info)}@ejemplo.invalid`, clave: "clave-ficticia-familiar-mi-plan-e2e" };
  const { token } = await emitirAccesoFamiliar(baseE2E(), { email: cuenta.email, ahora: new Date() });
  await page.goto("about:blank");
  await page.goto(`/definir-clave#t=${token}&u=${encodeURIComponent(cuenta.email)}`);
  await page.getByLabel("Contraseña nueva").fill(cuenta.clave);
  await page.getByLabel("Repita la contraseña").fill(cuenta.clave);
  await page.getByRole("button", { name: "Definir contraseña" }).click();
  await expect(page.getByRole("main").getByRole("status")).toContainText("Contraseña definida");
  await pasarClave(page, cuenta, "/totp/enrolar");
  await enrolarEnPagina(page, cuenta);
}

test.describe("la familia no ve «Mi plan»", () => {
  // La página le responde 404 y la ruta 403 (el navegador lo registra en la consola): es lo que se prueba.
  test.use({ erroresEsperados: [/\/mi-plan$|\/api\/plan\/mi-plan$/] });

  test("la página le da 404, no ve el enlace y la ruta le responde 403 sin cambiar la base", async ({ page }, info) => {
    await altaDeFamiliar(page, info);
    const antes = await conteos();
    const r = await page.goto("/mi-plan");
    expect(r?.status()).toBe(404);
    for (const ruta of ["/plan", "/"]) {
      await page.goto(ruta);
      await expect(page.locator('a[href^="/mi-plan"]'), ruta).toHaveCount(0);
    }
    const respuesta = await page.evaluate(async () => {
      const x = await fetch("/api/plan/mi-plan", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ versionBase: 0, especie: null, filas: [], generales: { minimo: "", excepciones: [], sinTopeDePeso: false } }),
      });
      return { estado: x.status, cuerpo: (await x.json()) as unknown };
    });
    expect(respuesta.estado).toBe(403);
    expect(respuesta.cuerpo).toEqual({ error: MENSAJE_SOLO_LECTURA });
    expect(await conteos()).toEqual(antes);
  });
});
