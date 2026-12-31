/** Enlaces que no sirven y el registro del que no se sabe cómo terminó. */
import { expect, type Route } from "@playwright/test";
import * as t from "../../src/pantallas/entrada/textos";
import { crearEnlace, crearPersona, enlaceInventado } from "./apoyo/cuentas";
import { test, type Navegador } from "./apoyo/navegador";
import { enAhora, EQUIPO, hastaRegistrar, registrar } from "./apoyo/pasos";

async function recargarNoCulpaAlEnlace(nav: Navegador): Promise<void> {
  await nav.page.reload();
  await nav.titulo(t.ENLACE_SIN_CODIGO.titulo);
  await expect(nav.page.getByText(t.ENLACE_NO_SIRVE.titulo)).toHaveCount(0);
}

test("un enlace ya usado lo dice; al recargar pide abrirlo otra vez", async ({ nav }) => {
  const enlace = await registrar(nav, await crearPersona());
  await nav.page.context().clearCookies();
  await nav.abrirEnlace(enlace);
  await nav.titulo(t.ENLACE_NO_SIRVE.titulo);
  await recargarNoCulpaAlEnlace(nav);
});

test("un enlace inventado lo dice; al recargar pide abrirlo otra vez", async ({ nav }) => {
  await nav.abrirEnlace(enlaceInventado());
  await nav.titulo(t.ENLACE_NO_SIRVE.titulo);
  await recargarNoCulpaAlEnlace(nav);
});

test("/primera-vez sin código no dice que el enlace no sirve", async ({ nav }) => {
  await nav.page.goto("/primera-vez");
  await nav.titulo(t.ENLACE_SIN_CODIGO.titulo);
  await recargarNoCulpaAlEnlace(nav);
  expect(nav.pedidos("enlace")).toBe(0);
});

test("recargar con un enlace que sirve no lo da por perdido", async ({ nav }) => {
  await hastaRegistrar(nav, await crearEnlace(await crearPersona()));
  await recargarNoCulpaAlEnlace(nav);
});

const TERMINAR = "**/api/acceso/registro/terminar";

const CASOS: ReadonlyArray<{ caso: string; responder: (ruta: Route) => Promise<void>; quedoRegistrado: boolean }> = [
  {
    caso: "503",
    responder: (ruta) => ruta.fulfill({ status: 503, contentType: "application/json", body: '{"estado":"no_disponible"}' }),
    quedoRegistrado: false,
  },
  { caso: "el pedido sin llegar", responder: (ruta) => ruta.abort("connectionreset"), quedoRegistrado: false },
  {
    caso: "la respuesta perdida tras registrar",
    responder: async (ruta) => {
      await ruta.fetch();
      await ruta.abort("connectionreset");
    },
    quedoRegistrado: true,
  },
];

for (const { caso, responder, quedoRegistrado } of CASOS) {
  test(`terminar el registro con ${caso}: «No sé si…», sin reenviar`, async ({ nav }) => {
    await hastaRegistrar(nav, await crearEnlace(await crearPersona()));
    await nav.page.route(TERMINAR, responder);
    await nav.tocar(t.BOTONES.registrar(EQUIPO));
    await nav.titulo(t.REGISTRO_INCIERTO.titulo);
    await expect(nav.page.getByText(t.REGISTRO_INCIERTO.texto(EQUIPO))).toBeVisible();
    await expect(nav.page.locator("body")).not.toContainText("Nada se perdió");
    expect(nav.pedidos("registro/terminar")).toBe(1);

    // Solo queda entrar. La sesión que `route.fetch` pudo guardar se borra: un navegador no la habría recibido.
    await nav.page.context().clearCookies({ name: "__Host-vigia_sesion" });
    await nav.opciones("entrada");
    await nav.tocar(t.BOTONES.entrar(EQUIPO));
    if (quedoRegistrado) await enAhora(nav);
    else await nav.titulo(t.ENTRADA_FALLIDA.titulo);
    expect(nav.pedidos("registro/terminar")).toBe(1);
  });
}
