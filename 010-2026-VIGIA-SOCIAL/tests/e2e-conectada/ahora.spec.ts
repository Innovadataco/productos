/** «Ahora» con sesión de verdad: salir, vencerse sola, y que atrás no traiga nada. */
import { expect } from "@playwright/test";
import { SESION_CERRADA, SIN_CONECTAR, SIN_DATOS } from "../../src/pantallas/ahora/textos";
import * as t from "../../src/pantallas/entrada/textos";
import { crearPersona } from "./apoyo/cuentas";
import { test } from "./apoyo/navegador";
import { enAhora, registrar } from "./apoyo/pasos";

const COOKIE = "__Host-vigia_sesion";
const ES_AHORA = (url: string) => new URL(url).pathname === "/api/ahora";

test("dice qué falta, y «Salir» cierra: ni atrás ni recargar la traen de vuelta", async ({ nav }) => {
  await registrar(nav, await crearPersona());
  await nav.tocar(t.BOTONES.continuar);
  await enAhora(nav);
  await expect(nav.page.getByText(SIN_CONECTAR)).toBeVisible();
  const [cookie] = (await nav.page.context().cookies()).filter((c) => c.name === COOKIE);

  await nav.tocar("Salir");

  await nav.titulo(t.ENTRAR.titulo);
  expect((await nav.page.context().cookies()).filter((c) => c.name === COOKIE)).toEqual([]);
  await nav.page.goBack().catch(() => null);
  await expect(nav.page.getByText(SIN_DATOS)).toHaveCount(0);
  // La cookie de antes tampoco sirve: se cerró en la base, no solo en el navegador.
  await nav.page.context().addCookies([cookie!]);
  await nav.page.goto("/");
  await nav.titulo(t.ENTRAR.titulo);
});

test("al minuto pregunta sola; si la sesión ya no está, borra la pantalla y muestra la entrada", async ({ nav }) => {
  await nav.page.clock.install();
  await registrar(nav, await crearPersona());
  await nav.tocar(t.BOTONES.continuar);
  await enAhora(nav);
  const primera = nav.page.waitForResponse((r) => ES_AHORA(r.url()));
  await nav.page.clock.fastForward("01:01");
  expect((await primera).status()).toBe(200);
  expect((await primera).headers()["cache-control"]).toBe("no-store");
  await enAhora(nav);

  await nav.page.context().clearCookies();
  const segunda = nav.page.waitForResponse((r) => ES_AHORA(r.url()));
  await nav.page.clock.fastForward("01:01");

  expect((await segunda).status()).toBe(401);
  await nav.titulo(t.ENTRAR.titulo);
  await expect(nav.page.getByText(SIN_DATOS)).toHaveCount(0);
});

test("sin red no puede salir: lo dice y sigue dentro", async ({ nav }) => {
  await registrar(nav, await crearPersona());
  await nav.tocar(t.BOTONES.continuar);
  await enAhora(nav);
  await nav.page.route("**/api/acceso/salir", (ruta) => ruta.abort());

  await nav.tocar("Salir");

  await expect(nav.page.getByRole("alert").filter({ hasText: "sigue abierta" })).toBeVisible();
  await enAhora(nav);
  await expect(nav.page.getByText(SESION_CERRADA)).toHaveCount(0);
});
