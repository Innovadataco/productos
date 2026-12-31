/**
 * T0 de E1-PR1b: ¿Chromium guarda y devuelve `__Host-vigia_sesion`, con `Secure`, en `http://localhost:<puerto>`? La
 * app no tiene rutas de prueba: la pone un servidor propio de esta prueba, por la red de verdad, en otro puerto de
 * `localhost` (las cookies son del equipo, no del puerto). Vale solo para el Chromium de Playwright.
 */
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { expect, test } from "@playwright/test";
import { cabeceraDeSesion, NOMBRE_DE_COOKIE_DE_SESION } from "../apoyo/cookie-de-prueba";

const TOKEN = "token-inventado";
const PAR = `${NOMBRE_DE_COOKIE_DE_SESION}=${TOKEN}`;
const CON_SECURE = cabeceraDeSesion(TOKEN, 600);

let servidor: Server;
let origen: string;

test.beforeAll(async () => {
  // `/poner` y `/poner-sin-secure` ponen la cookie; cualquier otra ruta responde con la cabecera Cookie que llegó.
  servidor = createServer((pedido, respuesta) => {
    const poner: Record<string, string> = { "/poner": CON_SECURE, "/poner-sin-secure": CON_SECURE.replace("; Secure", "") };
    const cookie = poner[pedido.url ?? ""];
    respuesta.writeHead(200, { "Content-Type": "text/plain", ...(cookie ? { "Set-Cookie": cookie } : {}) });
    respuesta.end(pedido.headers.cookie ?? "sin cookie");
  });
  await new Promise<void>((listo) => servidor.listen(0, "127.0.0.1", listo));
  origen = `http://localhost:${(servidor.address() as AddressInfo).port}`;
});

test.afterAll(async () => {
  await new Promise((cerrado) => servidor.close(cerrado));
});

test("Chromium guarda la cookie de sesión en http://localhost y la devuelve", async ({ page, context, baseURL }) => {
  await page.goto(`${origen}/poner`);

  expect(await context.cookies(origen)).toEqual([
    expect.objectContaining({
      name: NOMBRE_DE_COOKIE_DE_SESION,
      value: TOKEN,
      domain: "localhost",
      path: "/",
      secure: true,
      httpOnly: true,
      sameSite: "Lax",
    }),
  ]);
  expect(await page.evaluate(() => fetch("/ver", { method: "POST" }).then((r) => r.text()))).toBe(PAR);
  await page.goto(`${origen}/ver`);
  await expect(page.locator("body")).toHaveText(PAR);
  // También llega a la app, en su puerto.
  expect(baseURL).toMatch(/^http:\/\/localhost:\d+$/);
  const enLaApp = await page.goto("/api/salud");
  expect((await enLaApp!.request().allHeaders()).cookie).toBe(PAR);
});

test("mutación: sin Secure, Chromium no la guarda", async ({ page, context }) => {
  await page.goto(`${origen}/poner-sin-secure`);

  expect(await context.cookies(origen)).toEqual([]);
  await page.goto(`${origen}/ver`);
  await expect(page.locator("body")).toHaveText("sin cookie");
});
