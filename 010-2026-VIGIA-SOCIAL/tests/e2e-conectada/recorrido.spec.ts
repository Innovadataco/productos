/** Registrar, volver a entrar, cancelar, repetir un equipo, la pantalla que envejece y las cuentas que no pasan. */
import { expect } from "@playwright/test";
import * as t from "../../src/pantallas/entrada/textos";
import { crearEnlace, crearPersona, crearPersonaConDosClientes, crearPersonaSinCliente } from "./apoyo/cuentas";
import { test, type Anotacion } from "./apoyo/navegador";
import { enAhora, EQUIPO, hastaEntrar, hastaRegistrar, registrar } from "./apoyo/pasos";

const REGISTRAR = t.BOTONES.registrar(EQUIPO);
const ENTRAR = t.BOTONES.entrar(EQUIPO);

test("registrar: el código sale de la dirección antes del primer pedido y termina en «Ahora»", async ({ nav }) => {
  await hastaRegistrar(nav, await crearEnlace(await crearPersona()));
  // Con booleanos: un fallo no debe imprimir la dirección con el código.
  expect(new URL(nav.page.url()).hash === "", "la dirección quedó sin fragmento").toBe(true);
  expect(new URL(nav.page.url()).pathname).toBe("/primera-vez");
  const pedidos = nav.diario.filter((a): a is Extract<Anotacion, { tipo: "pedido" }> => a.tipo === "pedido");
  expect(pedidos[0]?.ruta).toBe("enlace");
  expect(pedidos.filter((p) => p.conFragmento)).toEqual([]);

  await nav.tocar(REGISTRAR);
  await nav.titulo(t.REGISTRADO.titulo(EQUIPO));
  await nav.llaveSinPedidosPrevios("create");
  await nav.tocar(t.BOTONES.continuar);
  await enAhora(nav);
  expect(new URL(nav.page.url()).pathname).toBe("/");
});

test("sin cookies, se vuelve a entrar con la llave", async ({ nav }) => {
  await registrar(nav, await crearPersona());
  await hastaEntrar(nav);
  await nav.tocar(ENTRAR);
  await enAhora(nav);
  await nav.llaveSinPedidosPrevios("get");
  expect(nav.pedidos("entrada/terminar")).toBe(1);
});

test("cancelar al registrar avisa, y el segundo intento funciona", async ({ nav }) => {
  await hastaRegistrar(nav, await crearEnlace(await crearPersona()));
  await nav.cancelarLaProxima("NotAllowedError");
  await nav.tocar(REGISTRAR);
  await nav.titulo(t.REGISTRO_FALLIDO.titulo(EQUIPO));
  await expect(nav.page.getByText(t.REGISTRO_FALLIDO.texto)).toBeVisible();
  expect(nav.pedidos("registro/terminar")).toBe(0);

  await nav.opciones("registro", 2);
  await expect(nav.boton(t.BOTONES.reintentar)).toBeEnabled();
  await nav.tocar(t.BOTONES.reintentar);
  await nav.titulo(t.REGISTRADO.titulo(EQUIPO));
  await nav.llaveSinPedidosPrevios("create");
});

test("cancelar al entrar avisa, y el segundo intento funciona", async ({ nav }) => {
  await registrar(nav, await crearPersona());
  await hastaEntrar(nav);
  await nav.cancelarLaProxima("AbortError");
  await nav.tocar(ENTRAR);
  await nav.titulo(t.ENTRADA_FALLIDA.titulo);
  expect(nav.pedidos("entrada/terminar")).toBe(0);

  await nav.opciones("entrada", 2);
  await expect(nav.boton(t.BOTONES.reintentar)).toBeEnabled();
  await nav.tocar(t.BOTONES.reintentar);
  await enAhora(nav);
  await nav.llaveSinPedidosPrevios("get");
});

test("un equipo ya registrado con un enlace nuevo lo dice, y desde ahí entra", async ({ nav }) => {
  const persona = await crearPersona();
  await registrar(nav, persona);
  await nav.page.context().clearCookies();
  await hastaRegistrar(nav, await crearEnlace(persona));
  const entradas = nav.leidos("entrada/empezar");
  await nav.tocar(REGISTRAR);
  await nav.titulo(t.YA_REGISTRADO.titulo(EQUIPO));
  await nav.opciones("entrada", entradas + 1);
  await nav.tocar(ENTRAR);
  await enAhora(nav);
});

for (const { caso, sembrar, titulo } of [
  { caso: "sin cliente", sembrar: crearPersonaSinCliente, titulo: t.SIN_CLIENTE.titulo },
  { caso: "con dos clientes", sembrar: crearPersonaConDosClientes, titulo: t.VARIOS_CLIENTES.titulo },
]) {
  test(`${caso}: su aviso, y «Salir» vuelve a la entrada`, async ({ nav }) => {
    await registrar(nav, await sembrar());
    await nav.tocar(t.BOTONES.continuar);
    await nav.titulo(titulo);
    const entradas = nav.leidos("entrada/empezar");
    await nav.tocar(t.BOTONES.salir);
    await nav.titulo(t.ENTRAR.titulo);
    expect((await nav.page.context().cookies()).filter((c) => c.name === "__Host-vigia_sesion").length).toBe(0);
    await nav.opciones("entrada", entradas + 1);
    await nav.tocar(ENTRAR);
    await nav.titulo(titulo);
  });
}

/*
 * El reloj adelantado es solo el de la página. Se prueba que la app pide opciones nuevas y que el toque usa ESE reto.
 * No se prueba el vencimiento del reto en el servidor ni el de la cookie: corren con el reloj real.
 */
const MAS_DE_CINCO_MINUTOS = "05:01";

test("registro: tras más de cinco minutos abierta, el toque usa opciones renovadas", async ({ nav }) => {
  await nav.page.clock.install();
  await hastaRegistrar(nav, await crearEnlace(await crearPersona()));
  const nuevas = nav.page.waitForResponse((r) => new URL(r.url()).pathname === "/api/acceso/registro/empezar");
  await nav.page.clock.fastForward(MAS_DE_CINCO_MINUTOS);
  const reto = ((await (await nuevas).json()) as { opciones: { challenge: string } }).opciones.challenge;
  await nav.opciones("registro", 2);
  await nav.tocar(REGISTRAR);
  await nav.titulo(t.REGISTRADO.titulo(EQUIPO));
  await nav.llaveSinPedidosPrevios("create");
  expect(nav.diario.filter((a) => a.tipo === "llave").at(-1)).toMatchObject({ reto });
});

test("entrada: tras más de cinco minutos abierta, el toque usa opciones renovadas", async ({ nav }) => {
  await nav.page.clock.install();
  await registrar(nav, await crearPersona());
  await hastaEntrar(nav);
  const antes = nav.leidos("entrada/empezar");
  const nuevas = nav.page.waitForResponse((r) => new URL(r.url()).pathname === "/api/acceso/entrada/empezar");
  await nav.page.clock.fastForward(MAS_DE_CINCO_MINUTOS);
  const reto = ((await (await nuevas).json()) as { opciones: { challenge: string } }).opciones.challenge;
  await nav.opciones("entrada", antes + 1);
  await nav.tocar(ENTRAR);
  await enAhora(nav);
  await nav.llaveSinPedidosPrevios("get");
  expect(nav.diario.filter((a) => a.tipo === "llave").at(-1)).toMatchObject({ reto });
});
