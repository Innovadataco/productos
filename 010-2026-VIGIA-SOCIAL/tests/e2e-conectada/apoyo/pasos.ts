/** Los tramos que varias pruebas recorren igual. */
import { expect } from "@playwright/test";
import { SIN_DATOS } from "../../../src/pantallas/ahora/textos";
import type { Equipo } from "../../../src/pantallas/entrada/contrato";
import * as t from "../../../src/pantallas/entrada/textos";
import { crearEnlace, type Persona } from "./cuentas";
import type { Navegador } from "./navegador";

/** «Desktop Chrome» no dice iPhone ni Android: la app habla de «equipo». */
export const EQUIPO: Equipo = "computador";

export async function enAhora(nav: Navegador): Promise<void> {
  await expect(nav.page.locator("main [data-dice]")).toContainText(SIN_DATOS);
}

/** Abre un enlace y espera a que el botón de registrar tenga sus opciones. */
export async function hastaRegistrar(nav: Navegador, enlace: string, equipo: Equipo = EQUIPO): Promise<void> {
  const antes = nav.leidos("registro/empezar");
  await nav.abrirEnlace(enlace);
  await nav.titulo(t.PRIMERA.titulo);
  await nav.opciones("registro", antes + 1);
  await expect(nav.boton(t.BOTONES.registrar(equipo))).toBeEnabled();
}

export async function registrar(nav: Navegador, persona: Persona, equipo: Equipo = EQUIPO): Promise<string> {
  const enlace = await crearEnlace(persona);
  await hastaRegistrar(nav, enlace, equipo);
  await nav.tocar(t.BOTONES.registrar(equipo));
  await nav.titulo(t.REGISTRADO.titulo(equipo));
  return enlace;
}

/** Sin cookies, «/» ofrece entrar. */
export async function hastaEntrar(nav: Navegador): Promise<void> {
  const antes = nav.leidos("entrada/empezar");
  await nav.page.context().clearCookies();
  await nav.page.goto("/");
  await nav.titulo(t.ENTRAR.titulo);
  await nav.opciones("entrada", antes + 1);
}
