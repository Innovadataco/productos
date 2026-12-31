/** Cookies, almacenamiento, pedidos, consola y caché a lo largo de registrar y volver a entrar. */
import { expect, type Page, type Request } from "@playwright/test";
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

/** Anota, de cada escritura en el historial, solo si la dirección o el estado llevan el código. Corre en la página. */
function vigilarHistorial(codigo: string): void {
  const escrituras: boolean[] = [];
  Object.assign(window, { __escrituras: escrituras });
  for (const cual of ["pushState", "replaceState"] as const) {
    const escribir = history[cual].bind(history);
    history[cual] = (estado, titulo, url) => {
      escribir(estado, titulo, url);
      escrituras.push([location.href, JSON.stringify(history.state)].join(" ").includes(codigo));
    };
  }
}

const escrituras = (page: Page) => page.evaluate(() => (window as unknown as { __escrituras: boolean[] }).__escrituras);

/** Desde la primera escritura limpia, ninguna vuelve a llevar el código. */
async function historialLimpio(page: Page): Promise<void> {
  const todas = await escrituras(page);
  const primeraLimpia = todas.indexOf(false);
  expect(primeraLimpia, "hubo una escritura que limpia la dirección").toBeGreaterThanOrEqual(0);
  expect(todas.slice(primeraLimpia).filter(Boolean), "escrituras que devuelven el código").toEqual([]);
}

test("el código del enlace solo viaja en el cuerpo: ni en la dirección, ni en el historial, ni en otro pedido", async ({ nav }) => {
  const { page } = nav;
  const enlace = await crearEnlace(await crearPersona());
  const codigo = new URL(enlace).hash.slice(1);
  const pedidos: Request[] = [];
  page.on("request", (pedido) => void pedidos.push(pedido));
  await page.addInitScript(vigilarHistorial, codigo);
  const limpio = async () => {
    const visto = await page.evaluate(() => [location.href, JSON.stringify(history.state)].join(" "));
    expect(visto.includes(codigo), "el código sigue en la dirección o en history.state").toBe(false);
  };

  await hastaRegistrar(nav, enlace);
  await limpio();

  // `router.refresh()`: Next vuelve a escribir en el historial la dirección que tiene guardada.
  const antes = (await escrituras(page)).length;
  await page.evaluate(() => (window as unknown as { next: { router: { refresh(): void } } }).next.router.refresh());
  await expect.poll(async () => (await escrituras(page)).length, { message: "escritura tras el refresco" }).toBeGreaterThan(antes);
  await historialLimpio(page);
  await limpio();

  // Atrás y adelante. La página en blanco de `abrirEnlace` es la entrada anterior.
  await page.goBack();
  await page.goForward();
  // Según la caché del navegador vuelve la misma página o una nueva sin código: en ambas, limpio.
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await limpio();

  const conCodigo: string[] = [];
  const cuerpos: string[] = [];
  for (const pedido of pedidos) {
    // Solo la ruta: un fallo no debe imprimir el código. El documento del enlace lo lleva en el fragmento, que no viaja.
    const { pathname } = new URL(pedido.url());
    if (pedido.postData()?.includes(codigo)) cuerpos.push(pathname);
    if (pedido.resourceType() === "document") continue;
    if (JSON.stringify([pedido.url(), await pedido.allHeaders()]).includes(codigo)) conCodigo.push(pathname);
  }
  expect(conCodigo).toEqual([]);
  expect([...new Set(cuerpos)].sort()).toEqual(["/api/acceso/enlace", "/api/acceso/registro/empezar"]);
});
