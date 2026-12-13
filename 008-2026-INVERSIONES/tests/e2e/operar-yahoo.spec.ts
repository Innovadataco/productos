/**
 * E2E del precio de Yahoo autollenado en el simulador de /operar (S7), contra la base e2e sembrada (tests/e2e/sembrar.ts).
 * Siembra una barra de Yahoo de «hace un minuto» de la especie FICTA (la hora que muestra el rótulo es la de la barra, en Bogotá) y
 * ninguna de FICTB. El dueño ve el campo prellenado con el rótulo fijo; lo que escribe manda aunque cambie de especie; sin barra
 * del día el campo queda vacío y sin rótulo; a 375 px no hay desborde y el rótulo se lee (contraste AA). Datos inventados.
 */
import { expect, type Page } from "@playwright/test";
import { prohibidasEn } from "../unit/operar/informe/lenguaje";
import { baseE2E } from "./cuentas";
import { PaginaTablero } from "./pagina-tablero";
import { test } from "./sesion";

const MOVIL = { width: 375, height: 812 };
const CAMPO = "Precio actual en trii Pro ($, opcional)";
const ROTULO = /^Yahoo, \d{2}:\d{2}; escriba el de trii si lo tiene$/;
const seccion = (page: Page) => page.locator("section.op-simulador");
const diaBogota = (d: Date): string => new Date(d.getTime() - 5 * 3_600_000).toISOString().slice(0, 10);

test.describe("precio de Yahoo en el simulador", () => {
  test.use({ viewport: MOVIL });

  test.beforeEach(async () => {
    const ahora = new Date();
    const instante = new Date(ahora.getTime() - 60_000);
    test.skip(diaBogota(instante) !== diaBogota(ahora), "justo pasada la medianoche de Bogotá: la barra sería de ayer");
    const db = baseE2E();
    const { id } = await db.instrumento.findFirstOrThrow({ where: { nemotecnico: "FICTA" }, select: { id: true } });
    // La tabla es de solo inserción (no se borra): la base e2e se siembra de cero en cada corrida.
    await db.precioIntradia.create({ data: { instrumentoId: id, instante, precio: "2345.5", fuente: "yahoo", conRetraso: true, traidoEn: ahora } });
  });

  test("prellena con el vigente de Yahoo y su rótulo; lo escrito manda en su especie; sin barra queda vacío; a 375 px sin desborde", async ({ page }, info) => {
    await PaginaTablero.abrir(page, info);
    await page.goto("/operar");
    const s = seccion(page);
    // Ajuste (formulario mínimo): el precio actual es opcional y va bajo «Datos de trii (opcional)»; se abre para verlo, rotularlo y escribir.
    await s.locator("details.op-sim-mas-datos > summary").click();
    const campo = s.getByLabel(CAMPO, { exact: true });
    const rotulo = s.locator("#sim-yahoo");

    const valorDe = (nemo: RegExp) => s.locator("#sim-especie option", { hasText: nemo }).getAttribute("value");
    await s.getByLabel("Especie", { exact: true }).selectOption((await valorDe(/^FICTA \(/))!);
    await expect(campo).toHaveValue("2.345,50");
    await expect(rotulo).toHaveText(ROTULO);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
    expect(prohibidasEn((await s.textContent()) ?? "")).toEqual([]);
    await page.screenshot({ path: info.outputPath("operar-yahoo-375-prellenado.png"), fullPage: true });

    // Sin barra del día (FICTB): el campo vacío y sin rótulo; no se muestra un precio de otro día.
    await s.getByLabel("Especie", { exact: true }).selectOption((await valorDe(/^FICTB \(/))!);
    await expect(campo).toHaveValue("");
    await expect(rotulo).toHaveCount(0);
    await page.screenshot({ path: info.outputPath("operar-yahoo-375-sin-barra.png"), fullPage: true });

    // El dueño escribe y manda en esa especie; al cambiar de especie lo escrito no viaja: toma el Yahoo de la nueva y no reaparece al volver.
    await campo.fill("2.400");
    await expect(campo).toHaveValue("2.400");
    await expect(rotulo).toHaveCount(0);
    await page.screenshot({ path: info.outputPath("operar-yahoo-375-escrito.png"), fullPage: true });
    await s.getByLabel("Especie", { exact: true }).selectOption((await valorDe(/^FICTA \(/))!);
    await expect(campo).toHaveValue("2.345,50");
    await expect(rotulo).toHaveText(ROTULO);
    await s.getByLabel("Especie", { exact: true }).selectOption((await valorDe(/^FICTB \(/))!);
    await expect(campo).toHaveValue("");
  });
});
