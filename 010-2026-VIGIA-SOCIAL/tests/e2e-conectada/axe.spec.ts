/** axe sin ninguna violación en las pantallas alcanzadas de verdad, en celular y en escritorio. Sin capturas. */
import AxeBuilder from "@axe-core/playwright";
import { devices, expect, type Page } from "@playwright/test";
import type { Equipo } from "../../src/pantallas/entrada/contrato";
import * as t from "../../src/pantallas/entrada/textos";
import { crearEnlace, crearPersona, crearPersonaConDosClientes, crearPersonaSinCliente, enlaceInventado } from "./apoyo/cuentas";
import { test } from "./apoyo/navegador";
import { enAhora, hastaEntrar, hastaRegistrar, registrar } from "./apoyo/pasos";

async function sinViolaciones(page: Page, pantalla: string): Promise<void> {
  await expect(page.locator("canvas")).toHaveAttribute("width", /\d+/);
  // El contraste se mide con las animaciones que terminan ya terminadas.
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((a) => Number.isFinite(a.effect?.getComputedTiming().endTime))
        .map((a) => a.finished),
    ),
  );
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect.soft(violations.map((v) => ({ id: v.id, donde: v.nodes.map((n) => n.target.join(" ")) })), pantalla).toEqual([]);
}

const TAMANOS: ReadonlyArray<{ equipo: Equipo; width: number; height: number; userAgent: string }> = [
  // El servidor elige las palabras por el User-Agent.
  { equipo: "celular", width: 375, height: 812, userAgent: devices["iPhone 13"].userAgent },
  { equipo: "computador", width: 1280, height: 800, userAgent: devices["Desktop Chrome"].userAgent },
];

for (const { equipo, width, height, userAgent } of TAMANOS) {
  test.describe(`axe a ${width}x${height} (${equipo})`, () => {
    test.use({ viewport: { width, height }, userAgent });

    test("primera vez, qué guarda, cancelar, registrado, «Ahora», entrar y sus avisos", async ({ nav }) => {
      const { page } = nav;
      await hastaRegistrar(nav, await crearEnlace(await crearPersona()), equipo);
      await sinViolaciones(page, "primera");
      await nav.tocar(t.BOTONES.queGuarda);
      await nav.titulo(t.QUE_GUARDA.titulo(equipo));
      await sinViolaciones(page, "qué guarda");
      await nav.cancelarLaProxima("NotAllowedError");
      await nav.tocar(t.BOTONES.registrar(equipo));
      await nav.titulo(t.REGISTRO_FALLIDO.titulo(equipo));
      await sinViolaciones(page, "registro fallido");
      await nav.opciones("registro", 2);
      await nav.tocar(t.BOTONES.reintentar);
      await nav.titulo(t.REGISTRADO.titulo(equipo));
      await sinViolaciones(page, "registrado");
      await nav.tocar(t.BOTONES.continuar);
      await enAhora(nav);
      await sinViolaciones(page, "ahora");

      await hastaEntrar(nav);
      await sinViolaciones(page, "entrar");
      await nav.cancelarLaProxima("NotAllowedError");
      await nav.tocar(t.BOTONES.entrar(equipo));
      await nav.titulo(t.ENTRADA_FALLIDA.titulo);
      await sinViolaciones(page, "entrada fallida");
      await nav.tocar(t.BOTONES.perdiOCambie);
      await nav.titulo(t.CELULAR_PERDIDO.titulo);
      await sinViolaciones(page, "celular perdido");
    });

    test("enlaces que no sirven, ya registrado y registro incierto", async ({ nav }) => {
      const { page } = nav;
      await nav.abrirEnlace(enlaceInventado());
      await nav.titulo(t.ENLACE_NO_SIRVE.titulo);
      await sinViolaciones(page, "enlace no sirve");
      await page.reload();
      await nav.titulo(t.ENLACE_SIN_CODIGO.titulo);
      await sinViolaciones(page, "enlace sin código");

      const persona = await crearPersona();
      await registrar(nav, persona, equipo);
      await page.context().clearCookies();
      await hastaRegistrar(nav, await crearEnlace(persona), equipo);
      await nav.tocar(t.BOTONES.registrar(equipo));
      await nav.titulo(t.YA_REGISTRADO.titulo(equipo));
      await sinViolaciones(page, "ya registrado");

      await hastaRegistrar(nav, await crearEnlace(await crearPersona()), equipo);
      await page.route("**/api/acceso/registro/terminar", (ruta) => ruta.abort("connectionreset"));
      await nav.tocar(t.BOTONES.registrar(equipo));
      await nav.titulo(t.REGISTRO_INCIERTO.titulo);
      await sinViolaciones(page, "registro incierto");
    });

    for (const { pantalla, sembrar, titulo } of [
      { pantalla: "sin cliente", sembrar: crearPersonaSinCliente, titulo: t.SIN_CLIENTE.titulo },
      { pantalla: "varios clientes", sembrar: crearPersonaConDosClientes, titulo: t.VARIOS_CLIENTES.titulo },
    ]) {
      test(pantalla, async ({ nav }) => {
        await registrar(nav, await sembrar(), equipo);
        await nav.tocar(t.BOTONES.continuar);
        await nav.titulo(titulo);
        await sinViolaciones(nav.page, pantalla);
      });
    }
  });
}
