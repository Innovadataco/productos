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
