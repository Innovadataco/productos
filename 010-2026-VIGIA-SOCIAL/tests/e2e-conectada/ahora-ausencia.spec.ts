/**
 * Los datos no quedan a la vista con la sesión cerrada: al volver con «Atrás», tras 31 minutos oculta y al despertar.
 * La sesión, las menciones (inventadas) y lo que contesta el servidor son de verdad. La prueba solo retiene o corta la red.
 */
import { chromium, expect, type Page } from "@playwright/test";
import * as t from "../../src/pantallas/entrada/textos";
import { crearPersona, type Persona } from "./apoyo/cuentas";
import { ORIGEN } from "./apoyo/entorno";
import { type Navegador, test as base } from "./apoyo/navegador";
import { registrar } from "./apoyo/pasos";
import { sembrarAhora, TEMA } from "./apoyo/sembrar-ahora";
import { cerrarEnLaBase, pasarMinutos } from "./apoyo/sesiones";

const MINUTO_MS = 60_000;
/** Está en la frase del agente y en su pregunta. */
const DATO = TEMA;

/** Playwright apaga la memoria de páginas del navegador: aquí hace falta. */
const test = base.extend({
  context: async ({}, usar) => {
    const navegador = await chromium.launch({ ignoreDefaultArgs: ["--disable-back-forward-cache"] });
    const contexto = await navegador.newContext({ baseURL: ORIGEN });
    await usar(contexto);
    await navegador.close();
  },
  page: async ({ context }, usar) => usar(await context.newPage()),
});

type Red = "normal" | "retenida" | "cortada";

interface Servidor {
  red: Red;
  /** Los códigos que contestó de verdad, en orden. */
  readonly codigos: number[];
  /** Pedidos que salieron, contestados o no. */
  pedidos: number;
}

/** Anota si el dato estuvo a la vista en cualquier cuadro, y el orden de los avisos del navegador. */
function vigilar(dato: string): void {
  const w = window as unknown as { __cuadros: boolean[]; __avisos: string[]; __oculta?: boolean };
  w.__cuadros = [];
  w.__avisos = [];
  const mirar = () => {
    w.__cuadros.push(document.body?.innerText.includes(dato) ?? false);
    requestAnimationFrame(mirar);
  };
  requestAnimationFrame(mirar);
  for (const tipo of ["pagehide", "pageshow"] as const) {
    window.addEventListener(tipo, (e) => {
      w.__avisos.push(`${tipo}:${e.persisted}`);
      if (tipo === "pageshow") w.__cuadros = [];
    }, true);
  }
  document.addEventListener("visibilitychange", () => w.__avisos.push(`visibilitychange:${document.visibilityState}`), true);
}

const dato = (page: Page) => page.locator("main [data-dice]").filter({ hasText: DATO });
const olvidarCuadros = (page: Page) => page.evaluate(() => void ((window as unknown as { __cuadros: boolean[] }).__cuadros = []));
const seVio = (page: Page) => page.evaluate(() => (window as unknown as { __cuadros: boolean[] }).__cuadros.includes(true));
const cuadros = (page: Page) => page.evaluate(() => (window as unknown as { __cuadros: boolean[] }).__cuadros.length);
const avisos = (page: Page) => page.evaluate(() => (window as unknown as { __avisos: string[] }).__avisos);

/** Dentro de «Ahora», con datos a la vista. */
async function conDatosALaVista(nav: Navegador): Promise<{ readonly persona: Persona; readonly servidor: Servidor }> {
  const servidor: Servidor = { red: "normal", codigos: [], pedidos: 0 };
  await nav.page.addInitScript(vigilar, DATO);
  await nav.page.route("**/api/ahora", async (ruta) => {
    servidor.pedidos += 1;
    if (servidor.red === "cortada") return ruta.abort();
    while (servidor.red === "retenida") await new Promise((seguir) => setTimeout(seguir, 20));
    const respuesta = await ruta.fetch();
    servidor.codigos.push(respuesta.status());
    return ruta.fulfill({ response: respuesta });
  });
  const persona = await crearPersona();
  await sembrarAhora(persona);
  await registrar(nav, persona);
  await nav.tocar(t.BOTONES.continuar);
  await expect(dato(nav.page)).toBeVisible();
  return { persona, servidor };
}

/** El navegador no deja ocultar una pestaña desde la prueba: se cambia lo que dice el documento y se avisa. */
const mostrar = (page: Page, visible: boolean) =>
  page.evaluate((estado) => {
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => estado });
    document.dispatchEvent(new Event("visibilitychange"));
  }, visible ? "visible" : "hidden");

async function unosCuadros(page: Page): Promise<void> {
  const antes = await cuadros(page);
  await expect.poll(() => cuadros(page)).toBeGreaterThan(antes + 5);
}

test("«Ahora» sale de la base: la alerta, y una pregunta contestada con los mismos conteos", async ({ nav }) => {
  await conDatosALaVista(nav);
  await expect(dato(nav.page)).toContainText("12");

  await nav.page.getByRole("button", { name: `¿Qué tanto critican ${TEMA}?` }).click();

  await expect(nav.page.locator("main")).toContainText("12 cuentas");
  await expect(nav.page.getByRole("alert")).toHaveCount(0);
});

test("«Atrás» con la sesión cerrada en otra pestaña: no se ve ningún dato", async ({ nav }) => {
  await conDatosALaVista(nav);
  const otra = await nav.page.context().newPage();
  await nav.page.goto("/primera-vez");
  await otra.goto("/");
  await otra.getByRole("button", { name: "Salir", exact: true }).click();
  await expect(otra.getByRole("heading", { level: 1 })).toHaveText(t.ENTRAR.titulo);

  await nav.page.goBack();

  await nav.titulo(t.ENTRAR.titulo);
  expect(await seVio(nav.page)).toBe(false);
});

test("«Atrás» desde la memoria del navegador, con la sesión cerrada en la base: nada antes de que conteste", async ({ nav }) => {
  const { persona, servidor } = await conDatosALaVista(nav);
  await nav.page.goto("/primera-vez");
  await cerrarEnLaBase(persona);
  servidor.red = "retenida";

  await nav.page.goBack({ waitUntil: "commit" });
  await expect.poll(() => avisos(nav.page)).toContain("pageshow:true");
  await unosCuadros(nav.page);

  // El orden real: se suelta antes de guardarse, y al volver se avisa que se ve antes que «pageshow».
  expect(await avisos(nav.page)).toEqual(["pageshow:false", "pagehide:true", "visibilitychange:hidden", "visibilitychange:visible", "pageshow:true"]);
  expect(await seVio(nav.page)).toBe(false);
  await expect(dato(nav.page)).toHaveCount(0);

  servidor.red = "normal";
  await nav.titulo(t.ENTRAR.titulo);
  expect(servidor.codigos.at(-1)).toBe(401);
});

test("31 minutos con la página oculta: al volver se borra, se pregunta y sale la entrada", async ({ nav }) => {
  await nav.page.clock.install();
  const { persona, servidor } = await conDatosALaVista(nav);
  await mostrar(nav.page, false);
  const antes = servidor.pedidos;
  await nav.page.clock.runFor(31 * MINUTO_MS);
  await pasarMinutos(persona, 31);
  expect(servidor.pedidos).toBe(antes);

  servidor.red = "retenida";
  await mostrar(nav.page, true);
  await expect(dato(nav.page)).toHaveCount(0);
  await expect.poll(() => servidor.pedidos).toBe(antes + 1);

  servidor.red = "normal";
  await nav.titulo(t.ENTRAR.titulo);
  expect(servidor.codigos.at(-1)).toBe(401);
});

test("equipo dormido 40 minutos con la página a la vista: nada reaparece, tampoco si el primer pedido falla", async ({ nav }) => {
  await nav.page.clock.install();
  const { persona, servidor } = await conDatosALaVista(nav);
  await pasarMinutos(persona, 40);
  servidor.red = "cortada";
  const antes = servidor.pedidos;

  // Avanza la hora y ningún temporizador: así despierta un equipo.
  await nav.page.clock.setSystemTime(Date.now() + 40 * MINUTO_MS);
  await expect.poll(() => servidor.pedidos).toBe(antes + 1);
  await expect(nav.boton("Intentar otra vez")).toBeVisible();
  await expect(dato(nav.page)).toHaveCount(0);
  await olvidarCuadros(nav.page);

  servidor.red = "normal";
  await nav.tocar("Intentar otra vez");
  await nav.titulo(t.ENTRAR.titulo);
  expect(servidor.codigos.at(-1)).toBe(401);
});

test("dormido 15 segundos: pide al despertar, sin esperar el minuto, y los datos siguen", async ({ nav }) => {
  await nav.page.clock.install();
  const { servidor } = await conDatosALaVista(nav);
  const antes = servidor.pedidos;

  await nav.page.clock.setSystemTime(Date.now() + 15_000);

  await expect.poll(() => servidor.codigos.length).toBe(antes + 1);
  expect(servidor.codigos.at(-1)).toBe(200);
  await expect(dato(nav.page)).toBeVisible();
});
