/** Cookies, almacenamiento, pedidos, consola y caché a lo largo de registrar y volver a entrar. */
import { expect, type Page } from "@playwright/test";
import * as t from "../../src/pantallas/entrada/textos";
import { crearEnlace, crearPersona } from "./apoyo/cuentas";
import { ORIGEN } from "./apoyo/entorno";
import { test } from "./apoyo/navegador";
import { enAhora, EQUIPO, hastaEntrar, hastaRegistrar } from "./apoyo/pasos";

const SESION = "__Host-vigia_sesion";
const RETO = "__Host-vigia_reto";

/** Solo los atributos: un fallo no debe imprimir valores. */
async function atributos(page: Page, nombre: string) {
  const cookie = (await page.context().cookies()).find((c) => c.name === nombre);
  if (!cookie) return null;
  const { httpOnly, secure, path, domain, sameSite } = cookie;
  return { httpOnly, secure, path, domain, sameSite };
}

const comun = { httpOnly: true, secure: true, path: "/", domain: "localhost" };

async function nadaGuardado(page: Page): Promise<void> {
  const guardado = await page.evaluate(async () => ({
    local: localStorage.length,
    sesion: sessionStorage.length,
    bases: (await indexedDB.databases()).length,
    cookiesVisibles: document.cookie,
  }));
  expect(guardado).toEqual({ local: 0, sesion: 0, bases: 0, cookiesVisibles: "" });
}

test("cookies protegidas, nada guardado, nada fuera de localhost, sin errores y sin caché", async ({ nav }) => {
  const { page } = nav;
  const fuera: string[] = [];
  const errores: string[] = [];
  const sinNoStore: string[] = [];
  const vistas: string[] = [];
  page.on("request", (pedido) => {
    const url = new URL(pedido.url());
    if (/^(https?|wss?):$/.test(url.protocol) && url.host !== new URL(ORIGEN).host) fuera.push(url.host);
  });
  page.on("console", (m) => {
    if (m.type() === "error") errores.push(m.text().replace(/#\S+/g, "#…"));
  });
  page.on("pageerror", (error) => errores.push(error.name));
  page.on("response", (respuesta) => {
    const { pathname } = new URL(respuesta.url());
    const esPagina = respuesta.request().resourceType() === "document" && (pathname === "/" || pathname === "/primera-vez");
    if (!esPagina && !pathname.startsWith("/api/acceso/")) return;
    vistas.push(pathname);
    if (!respuesta.headers()["cache-control"]?.includes("no-store")) sinNoStore.push(pathname);
  });

  await hastaRegistrar(nav, await crearEnlace(await crearPersona()));
  expect(await atributos(page, RETO)).toEqual({ ...comun, sameSite: "Strict" });
  await nadaGuardado(page);
  await nav.tocar(t.BOTONES.registrar(EQUIPO));
  await nav.titulo(t.REGISTRADO.titulo(EQUIPO));
  expect(await atributos(page, SESION)).toEqual({ ...comun, sameSite: "Lax" });
  await nav.tocar(t.BOTONES.continuar);
  await enAhora(nav);
  expect(await atributos(page, SESION)).toEqual({ ...comun, sameSite: "Lax" });
  await nadaGuardado(page);

  await hastaEntrar(nav);
  await nav.tocar(t.BOTONES.entrar(EQUIPO));
  await enAhora(nav);
  await nadaGuardado(page);

  expect(vistas).toEqual(
    expect.arrayContaining([
      "/",
      "/primera-vez",
      ...["enlace", "registro/empezar", "registro/terminar", "entrada/empezar", "entrada/terminar", "cliente"].map(
        (ruta) => `/api/acceso/${ruta}`,
      ),
    ]),
  );
  expect({ fuera, errores, sinNoStore }).toEqual({ fuera: [], errores: [], sinNoStore: [] });
});

test("el código del enlace solo viaja en el cuerpo: ni en la dirección, ni en el historial, ni en otro pedido", async ({ nav }) => {
  const { page } = nav;
  const enlace = await crearEnlace(await crearPersona());
  const codigo = new URL(enlace).hash.slice(1);
  const conCodigo: string[] = [];
  const cuerpos: string[] = [];
  page.on("request", async (pedido) => {
    const { pathname } = new URL(pedido.url());
    // Solo la ruta: un fallo no debe imprimir el código.
    const fuera = JSON.stringify([pedido.url(), await pedido.allHeaders()]).includes(codigo);
    if (fuera && pedido.resourceType() !== "document") conCodigo.push(pathname);
    if (pedido.postData()?.includes(codigo)) cuerpos.push(pathname);
  });
  const limpio = async () => {
    const visto = await page.evaluate(() => [location.href, JSON.stringify(history.state)].join(" "));
    expect(visto.includes(codigo), "el código sigue en la dirección o en history.state").toBe(false);
  };

  await hastaRegistrar(nav, enlace);
  await limpio();

  // Atrás y adelante. La página en blanco de `abrirEnlace` es la entrada anterior.
  await page.goBack();
  await page.goForward();
  // Según la caché del navegador vuelve la misma página o una nueva sin código: en ambas, limpio.
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.waitForFunction(() => "router" in ((window as unknown as { next?: object }).next ?? {}));
  await limpio();

  // `router.refresh()`: Next vuelve a pedir la página con la dirección que tiene guardada.
  const refresco = page.waitForRequest((p) => new URL(p.url()).pathname === "/primera-vez");
  await page.evaluate(() => (window as unknown as { next: { router: { refresh(): void } } }).next.router.refresh());
  await refresco;
  await limpio();

  expect(conCodigo).toEqual([]);
  expect([...new Set(cuerpos)].sort()).toEqual(["/api/acceso/enlace", "/api/acceso/registro/empezar"]);
});
