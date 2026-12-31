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

/** Playwright apaga la memoria de páginas, y el Chromium sin ventana no la tiene: aquí va el completo, con ella. */
const test = base.extend({
  context: async ({}, usar) => {
    const navegador = await chromium.launch({ channel: "chromium", ignoreDefaultArgs: ["--disable-back-forward-cache"] });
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

/**
 * Corre dentro de la página. Anota si el dato estuvo a la vista en algún cuadro (la marca pasa de un documento a otro), el
 * orden de los avisos del navegador, y pide permiso antes de cada `/api/ahora`: interceptar la red desde Playwright
 * apagaría la memoria de páginas.
 */
function vigilar(texto: string): void {
  const w = window as unknown as { __cuadros: number; __avisos: string[]; __pasar(): Promise<Red>; __contesto(codigo: number): void };
  w.__cuadros = 0;
  w.__avisos = [];
  const mirar = () => {
    w.__cuadros += 1;
    if (document.body?.innerText.includes(texto)) sessionStorage.setItem("visto", "si");
    requestAnimationFrame(mirar);
  };
  requestAnimationFrame(mirar);
  for (const tipo of ["pagehide", "pageshow"] as const) {
    window.addEventListener(tipo, (e) => {
      w.__avisos.push(`${tipo}:${e.persisted}`);
      // Hasta aquí se veía con razón. Lo que se pinte desde aquí es al volver.
      if (tipo === "pagehide") sessionStorage.removeItem("visto");
    }, true);
  }
  document.addEventListener("visibilitychange", () => w.__avisos.push(`visibilitychange:${document.visibilityState}`), true);
  const traer = window.fetch.bind(window);
  window.fetch = async (entrada, opciones) => {
    if (String(entrada) !== "/api/ahora") return traer(entrada, opciones);
    if ((await w.__pasar()) === "cortada") throw new TypeError("Failed to fetch");
    const respuesta = await traer(entrada, opciones);
    w.__contesto(respuesta.status);
    return respuesta;
  };
}

const dato = (page: Page) => page.locator("main [data-dice]").filter({ hasText: DATO });
const olvidar = (page: Page) => page.evaluate(() => sessionStorage.removeItem("visto"));
const seVio = (page: Page) => page.evaluate(() => sessionStorage.getItem("visto") !== null);
const cuadros = (page: Page) => page.evaluate(() => (window as unknown as { __cuadros: number }).__cuadros);
const avisos = (page: Page) => page.evaluate(() => (window as unknown as { __avisos: string[] }).__avisos);

/** Dentro de «Ahora», con datos a la vista. */
async function conDatosALaVista(nav: Navegador): Promise<{ readonly persona: Persona; readonly servidor: Servidor }> {
  const servidor: Servidor = { red: "normal", codigos: [], pedidos: 0 };
  await nav.page.addInitScript(vigilar, DATO);
  await nav.page.exposeFunction("__contesto", (codigo: number) => void servidor.codigos.push(codigo));
  await nav.page.exposeFunction("__pasar", async () => {
    servidor.pedidos += 1;
    while (servidor.red === "retenida") await new Promise((seguir) => setTimeout(seguir, 20));
    return servidor.red;
  });
  const persona = await crearPersona();
  await sembrarAhora(persona);
  await registrar(nav, persona);
  await nav.tocar(t.BOTONES.continuar);
  await expect(dato(nav.page)).toBeVisible();
  // Lo primero ya viene en el HTML: hay que esperar a que React tome la página.
  await nav.page.waitForFunction(() => Object.keys(document.querySelector("main") ?? {}).some((k) => k.startsWith("__react")));
  return { persona, servidor };
}

/** El navegador no deja ocultar una pestaña desde la prueba: se cambia lo que dice el documento y se avisa. */
const mostrar = (page: Page, visible: boolean) =>
  page.evaluate((estado) => {
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => estado });
    document.dispatchEvent(new Event("visibilitychange"));
  }, visible ? "visible" : "hidden");

/** `goBack` espera una carga que no ocurre cuando la página sale de memoria. */
const atras = (page: Page) => page.evaluate(() => void setTimeout(() => history.back()));

async function unosCuadros(page: Page): Promise<void> {
  const antes = await cuadros(page);
  await expect.poll(() => cuadros(page)).toBeGreaterThan(antes + 5);
}

test("«Ahora» sale de la base: la alerta, y una pregunta contestada con los mismos conteos", async ({ nav }) => {
  await conDatosALaVista(nav);
  await expect(dato(nav.page)).toContainText("12");

  const contestada = nav.page.waitForResponse((r) => new URL(r.url()).pathname === "/api/ahora/pregunta");
  await nav.page.getByRole("button", { name: `¿Qué tanto critican por ${TEMA}?` }).click();

  expect((await contestada).status()).toBe(200);
  const { estado, respuesta } = (await (await contestada).json()) as { estado: string; respuesta: { texto: string } };
  expect(estado).toBe("respondida");
  expect(respuesta.texto).toContain("12");
  await expect(nav.page.locator("main")).toContainText(respuesta.texto);
});

test("«Atrás» con la sesión cerrada en otra pestaña: no se ve ningún dato", async ({ nav }) => {
  const { servidor } = await conDatosALaVista(nav);
  await nav.page.evaluate(() => void window.dispatchEvent(new Event("online")));
  await expect.poll(() => servidor.codigos).toEqual([200]);
  const otra = await nav.page.context().newPage();
  await nav.page.goto("/primera-vez");
  await otra.goto("/");
  await otra.getByRole("button", { name: "Salir", exact: true }).click();
  await expect(otra.getByRole("heading", { level: 1 })).toHaveText(t.ENTRAR.titulo);

  await atras(nav.page);

  await nav.titulo(t.ENTRAR.titulo);
  expect(await seVio(nav.page)).toBe(false);
});

/** Chrome solo guarda la página en memoria durante el primer minuto: después de un pedido `no-store`, la vuelve a pedir. */
test("«Atrás» desde la memoria del navegador, con la sesión cerrada en la base: nada antes de que conteste", async ({ nav }) => {
  const { persona, servidor } = await conDatosALaVista(nav);
  await nav.page.goto("/primera-vez");
  await cerrarEnLaBase(persona);
  servidor.red = "retenida";

  await atras(nav.page);
  await expect.poll(() => avisos(nav.page).catch(() => [])).toContain("pageshow:true");
  await unosCuadros(nav.page);

  // El orden real: se suelta antes de guardarse, y al volver se avisa que se ve antes que «pageshow».
  expect(await avisos(nav.page)).toEqual(["pageshow:false", "pagehide:true", "visibilitychange:hidden", "visibilitychange:visible", "pageshow:true"]);
  expect(await seVio(nav.page)).toBe(false);
  await expect(dato(nav.page)).toHaveCount(0);

  servidor.red = "normal";
  await nav.titulo(t.ENTRAR.titulo);
  expect(await seVio(nav.page)).toBe(false);
  expect(servidor.codigos.at(-1)).toBe(401);
});

test("31 minutos con la página oculta: al volver se borra, se pregunta y sale la entrada", async ({ nav }) => {
  await nav.page.clock.install();
  const { persona, servidor } = await conDatosALaVista(nav);
  await mostrar(nav.page, false);
  const antes = servidor.pedidos;
  await nav.page.clock.fastForward(31 * MINUTO_MS);
  await pasarMinutos(persona, 31);
  expect(servidor.pedidos).toBe(antes);

  servidor.red = "retenida";
  await mostrar(nav.page, true);
  await expect(dato(nav.page)).toHaveCount(0);
  await expect.poll(() => servidor.pedidos).toBe(antes + 1);
  await olvidar(nav.page);
  await unosCuadros(nav.page);
  expect(await seVio(nav.page)).toBe(false);

  servidor.red = "normal";
  await nav.titulo(t.SESION_CERRADA.titulo);
  expect(await seVio(nav.page)).toBe(false);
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
  await olvidar(nav.page);

  servidor.red = "retenida";
  await nav.tocar("Intentar otra vez");
  await expect.poll(() => servidor.pedidos).toBe(antes + 2);
  await unosCuadros(nav.page);
  servidor.red = "normal";
  await nav.titulo(t.SESION_CERRADA.titulo);
  expect(await seVio(nav.page)).toBe(false);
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

test("salir en una pestaña borra enseguida la otra, aunque no haya red para preguntar", async ({ nav }) => {
  const { servidor } = await conDatosALaVista(nav);
  const otra = await nav.page.context().newPage();
  await otra.goto("/");
  servidor.red = "cortada";
  await otra.getByRole("button", { name: "Salir", exact: true }).click();

  await expect(dato(nav.page)).toHaveCount(0);
  await olvidar(nav.page);
  servidor.red = "normal";
  await nav.tocar("Intentar otra vez");
  await nav.titulo(t.ENTRAR.titulo);
  expect(await seVio(nav.page)).toBe(false);
});
