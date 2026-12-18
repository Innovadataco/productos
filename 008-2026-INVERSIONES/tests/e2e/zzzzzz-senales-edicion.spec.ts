/**
 * E2E de /edicion/senales (F6, D-039), contra la base e2e sembrada (la v1 de los umbrales la siembra la migración: 15 días · 1 % · 10 % · 2 % · banda 10 % ·
 * tolerancia 0,5 %):
 *  - el dueño abre /edicion/senales y ve la versión vigente (con sus seis valores) y el formulario precargado con ella; el índice y los atajos la enlazan;
 *  - guarda una versión con LOS MISMOS valores que la v1 y un motivo ficticio, ve la versión nueva como vigente y marcada en la historia, y la fila de la base
 *    lleva esos valores, el motivo y como autor al dueño de la sesión;
 *  - un valor fuera de rango, uno con decimales de más, un entero con decimales y un motivo vacío se marcan en pantalla (resumen con el foco, cada campo con
 *    su error) y no escriben nada;
 *  - la familia recibe 404 en la página y 403 en la API, sin cambiar la base;
 *  - a 375 px, en claro y en oscuro: sin desborde y todos los textos (también con errores) pasan el contraste AA.
 *
 * ESCRIBE UNA VERSIÓN IRREVERSIBLE en la base e2e: la tabla umbral_senal_version es de solo inserción (un disparador rechaza UPDATE y DELETE), así que la
 * versión que guarda este archivo queda para siempre y cada corrida suma otra. Por eso el nombre: «zzzzzz-» hace que corra la ÚLTIMA (Playwright ordena los
 * archivos por nombre con localeCompare y un solo proceso), y por eso guarda los mismos valores que la v1: ninguna otra prueba (ni una repetición) ve un umbral
 * distinto del sembrado. El número de la versión nueva no se supone: se calcula contra la vigente que hay en la base al empezar.
 *
 * LÍMITE: la base e2e conecta como el superusuario `inversiones` y el rol `inv_app` no existe ahí, así que este e2e NO prueba el GRANT INSERT por columna de
 * `inv_app` (sin `creadaEn`). Eso lo prueba la integración con `SET LOCAL ROLE inv_app` (tests/integracion/senales-umbrales-crear.test.ts).
 * Datos inventados.
 */
import { expect, type Page, type TestInfo } from "@playwright/test";
import { emitirAccesoFamiliar } from "../../src/auth/familia";
import { MENSAJE_SOLO_LECTURA } from "../../src/auth/respuestas";
import { CAMPOS_SENALES, ETIQUETAS_SENALES, mensajeSenales } from "../../src/app/edicion/senales/textos-senales";
import { prohibidasEn } from "../unit/operar/informe/lenguaje";
import { bajoAA } from "./contraste-aa";
import { baseE2E, cerrarBaseE2E, sufijo } from "./cuentas";
import { enrolarEnPagina, iniciarSesion, pasarClave, test } from "./sesion";

const MOVIL = { width: 375, height: 812 };
const GUARDAR = "Guardar la versión";
const MOTIVO = "Umbrales ficticios del e2e: mismos valores que la v1";

/** Los valores de la v1 (la siembra de la migración), escritos como en la ficha. Una prueba comprueba que la base los trae. */
const V1: Readonly<Record<(typeof CAMPOS_SENALES)[number], string>> = {
  dividendoDiasAviso: "15",
  comisionPctAviso: "1",
  historiaDistanciaPctAviso: "10",
  puntasDiferenciaPctAviso: "2",
  puntasBandaPct: "10",
  puntasBandaToleranciaPct: "0,5",
};
const RESUMEN_V1 = "Dividendo 15 días · Comisión 1 % · Historia 10 % · Puntas 2 % · Banda 10 % · Tolerancia 0,5 %";

test.afterAll(async () => {
  await cerrarBaseE2E();
});

const desborde = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const campo = (page: Page, nombre: (typeof CAMPOS_SENALES)[number] | "motivo") => page.getByLabel(ETIQUETAS_SENALES[nombre], { exact: true });
const botonGuardar = (page: Page) => page.getByRole("button", { name: GUARDAR, exact: true });
const versiones = () => baseE2E().umbralSenalVersion.count();
const comoEnLaFicha = (valor: { toString(): string } | number): string => String(Number(valor.toString())).replace(".", ",");

/** La versión vigente de la base (la de mayor número). */
async function vigenteEnBase() {
  const fila = await baseE2E().umbralSenalVersion.findFirst({ orderBy: { version: "desc" } });
  expect(fila, "la migración siembra la v1: tiene que haber una versión").not.toBeNull();
  return fila!;
}

const valoresDe = (f: Awaited<ReturnType<typeof vigenteEnBase>>): Record<(typeof CAMPOS_SENALES)[number], string> => ({
  dividendoDiasAviso: comoEnLaFicha(f.dividendoDiasAviso),
  comisionPctAviso: comoEnLaFicha(f.comisionPctAviso),
  historiaDistanciaPctAviso: comoEnLaFicha(f.historiaDistanciaPctAviso),
  puntasDiferenciaPctAviso: comoEnLaFicha(f.puntasDiferenciaPctAviso),
  puntasBandaPct: comoEnLaFicha(f.puntasBandaPct),
  puntasBandaToleranciaPct: comoEnLaFicha(f.puntasBandaToleranciaPct),
});

/** Cada control de los formularios tiene su etiqueta (nombre accesible). */
const controlesSinEtiqueta = (page: Page) =>
  page.locator("main form").evaluate((f) => [...f.querySelectorAll("input, select, textarea")].filter((c) => (c as HTMLInputElement).labels?.length === 0).map((c) => c.id || c.tagName));

test.describe("el dueño ve y guarda los umbrales de las señales", () => {
  test("la v1 de la base son los valores que este archivo da por sembrados", async () => {
    const v1 = await baseE2E().umbralSenalVersion.findUnique({ where: { version: 1 } });
    expect(v1, "falta la v1").not.toBeNull();
    expect(valoresDe(v1!)).toEqual(V1);
  });

  test("abre /edicion/senales y ve la vigente con sus seis valores y el formulario precargado; el índice y los atajos la enlazan", async ({ page }, info) => {
    await iniciarSesion(page, info, "dueno-senales");
    const vigente = await vigenteEnBase();
    const valores = valoresDe(vigente);

    await page.goto("/edicion");
    await expect(page.getByRole("link", { name: "Señales del simulador", exact: true })).toHaveAttribute("href", "/edicion/senales");
    await page.goto("/edicion/tarifas");
    await expect(page.locator(".hero").getByRole("link", { name: "Señales del simulador", exact: true })).toHaveAttribute("href", "/edicion/senales");

    await page.getByRole("link", { name: "Señales del simulador", exact: true }).click();
    await expect(page).toHaveURL("/edicion/senales");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Señales del simulador");
    await expect(page.locator(".senales-vigente h2")).toHaveText(`Versión vigente: ${vigente.version}`);
    for (const nombre of CAMPOS_SENALES) {
      await expect(page.locator(".senales-valor").filter({ hasText: ETIQUETAS_SENALES[nombre] }).locator("dd")).toHaveText(valores[nombre]);
      await expect(campo(page, nombre)).toHaveValue(valores[nombre]);
    }
    await expect(campo(page, "motivo")).toHaveValue("");
    expect(await controlesSinEtiqueta(page)).toEqual([]);
    await expect(page.locator(".senales-historia li").first()).toContainText(`Versión ${vigente.version}`);
    expect(prohibidasEn(await page.locator("main").innerText())).toEqual([]);
  });

  test("guarda una versión con los mismos valores que la v1 y la ve como vigente y marcada en la historia", async ({ page }, info) => {
    const cuenta = await iniciarSesion(page, info, "dueno-senales-guarda");
    const antes = await vigenteEnBase();
    const total = await versiones();
    const nueva = antes.version + 1;

    await page.goto("/edicion/senales");
    for (const nombre of CAMPOS_SENALES) await campo(page, nombre).fill(V1[nombre]);
    await campo(page, "motivo").fill(MOTIVO);
    await botonGuardar(page).click();

    await expect(page).toHaveURL(new RegExp(`/edicion/senales\\?guardada=${nueva}$`));
    await expect(page.locator(".senales-vigente h2")).toHaveText(`Versión vigente: ${nueva}`);
    const guardada = page.locator(".senales-historia li").filter({ hasText: "Versión guardada" });
    await expect(guardada).toHaveCount(1);
    await expect(guardada).toContainText(`Versión ${nueva}`);
    await expect(guardada).toContainText(RESUMEN_V1);
    await expect(guardada).toContainText(MOTIVO);
    // La versión nueva parte de lo vigente: el formulario trae los valores de la nueva.
    for (const nombre of CAMPOS_SENALES) await expect(campo(page, nombre)).toHaveValue(V1[nombre]);
    expect(prohibidasEn(await page.locator("main").innerText())).toEqual([]);

    // La base: una fila más, la siguiente a la anterior vigente, con los valores de la v1, el motivo y el autor de la sesión (nunca del cuerpo).
    expect(await versiones()).toBe(total + 1);
    const fila = await baseE2E().umbralSenalVersion.findUnique({ where: { version: nueva } });
    expect(fila).not.toBeNull();
    expect(valoresDe(fila!)).toEqual(V1);
    expect(fila!.motivo).toBe(MOTIVO);
    const dueno = await baseE2E().usuario.findUnique({ where: { email: cuenta.email }, select: { id: true } });
    expect(fila!.autorId).toBe(dueno!.id);
    expect(fila!.creadaEn.getTime()).toBeGreaterThan(Date.now() - 5 * 60_000);
  });

  // El 400 del servidor se registra en la consola del navegador: es lo que se prueba.
  test.describe("con valores inválidos", () => {
    test.use({ erroresEsperados: [/\/api\/senales\/umbrales$/] });

    test("un valor fuera de rango, con decimales de más, un entero con decimales y un motivo vacío se marcan en su campo y no guardan", async ({ page }, info) => {
      await iniciarSesion(page, info, "dueno-senales-rango");
      await page.goto("/edicion/senales");
      const total = await versiones();
      await campo(page, "comisionPctAviso").fill("9");
      await campo(page, "dividendoDiasAviso").fill("15,5");
      await campo(page, "puntasBandaToleranciaPct").fill("0,555");
      await botonGuardar(page).click();

      const resumen = page.locator(".edicion-resumen");
      await expect(resumen).toBeFocused();
      await expect(resumen).toContainText(`${ETIQUETAS_SENALES.comisionPctAviso}: ${mensajeSenales("FUERA_DE_RANGO")}`);
      await expect(resumen).toContainText(`${ETIQUETAS_SENALES.dividendoDiasAviso}: ${mensajeSenales("DEBE_SER_ENTERO")}`);
      await expect(resumen).toContainText(`${ETIQUETAS_SENALES.puntasBandaToleranciaPct}: ${mensajeSenales("DECIMALES_DE_MAS")}`);
      for (const nombre of ["comisionPctAviso", "dividendoDiasAviso", "puntasBandaToleranciaPct", "motivo"] as const) {
        await expect(campo(page, nombre), nombre).toHaveAttribute("aria-invalid", "true");
      }
      await expect(page.locator("#senales-comisionPctAviso-error")).toHaveText(mensajeSenales("FUERA_DE_RANGO"));
      await expect(page.locator("#senales-dividendoDiasAviso-error")).toHaveText(mensajeSenales("DEBE_SER_ENTERO"));
      await expect(page.locator("#senales-puntasBandaToleranciaPct-error")).toHaveText(mensajeSenales("DECIMALES_DE_MAS"));
      await expect(page.locator("#senales-motivo-error")).toHaveText(mensajeSenales("VACIO"));
      // Los campos sin error no se marcan.
      await expect(campo(page, "historiaDistanciaPctAviso")).not.toHaveAttribute("aria-invalid", "true");
      await expect(page).toHaveURL("/edicion/senales");
      expect(await versiones()).toBe(total);
      expect(prohibidasEn(await page.locator("main").innerText())).toEqual([]);
    });
  });
});

/** El alta por el camino del comando de Jelk (como tests/e2e/zz-alertas.spec.ts). */
async function altaDeFamiliar(page: Page, info: TestInfo): Promise<void> {
  const cuenta = { email: `familiar-senales-${sufijo(info)}@ejemplo.invalid`, clave: "clave-ficticia-familiar-senales-e2e" };
  const { token } = await emitirAccesoFamiliar(baseE2E(), { email: cuenta.email, ahora: new Date() });
  await page.goto("about:blank");
  await page.goto(`/definir-clave#t=${token}&u=${encodeURIComponent(cuenta.email)}`);
  await page.getByLabel("Contraseña nueva").fill(cuenta.clave);
  await page.getByLabel("Repita la contraseña").fill(cuenta.clave);
  await page.getByRole("button", { name: "Definir contraseña" }).click();
  await expect(page.getByRole("main").getByRole("status")).toContainText("Contraseña definida");
  await pasarClave(page, cuenta, "/totp/enrolar");
  await enrolarEnPagina(page, cuenta);
}

test.describe("la familia no ve ni guarda los umbrales de las señales", () => {
  // /edicion/senales le responde 404 y la API 403 (el navegador lo registra en la consola): es lo que se prueba.
  test.use({ erroresEsperados: [/\/edicion\/senales|\/api\/senales\/umbrales$/] });

  test("/edicion/senales le da 404 y su POST a /api/senales/umbrales, 403, sin cambiar la base", async ({ page }, info) => {
    await altaDeFamiliar(page, info);
    const vigente = await vigenteEnBase();
    const total = await versiones();

    expect((await page.goto("/edicion/senales"))?.status()).toBe(404);

    await page.goto("/operar");
    const cuerpo = {
      umbrales: { dividendoDiasAviso: 15, comisionPctAviso: 1, historiaDistanciaPctAviso: 10, puntasDiferenciaPctAviso: 2, puntasBandaPct: 10, puntasBandaToleranciaPct: 0.5 },
      motivo: "Intento ficticio de la familia",
      versionBase: vigente.version,
    };
    const r = await page.evaluate(async (c) => {
      const res = await fetch("/api/senales/umbrales", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(c) });
      return { estado: res.status, cuerpo: (await res.json()) as unknown };
    }, cuerpo);
    expect(r).toEqual({ estado: 403, cuerpo: { error: MENSAJE_SOLO_LECTURA } });
    expect(await versiones()).toBe(total);
    expect((await vigenteEnBase()).version).toBe(vigente.version);
  });
});

test.describe("a 375 px, en claro y en oscuro", () => {
  // El 400 de la parte con errores se registra en la consola del navegador: es lo que se prueba.
  test.use({ erroresEsperados: [/\/api\/senales\/umbrales$/] });

  test("sin desborde y con todos los textos en contraste AA, también con los errores a la vista", async ({ page }, info) => {
    await iniciarSesion(page, info, "dueno-senales-movil");
    await page.setViewportSize(MOVIL);
    const total = await versiones();
    for (const esquema of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme: esquema });
      await page.goto("/edicion/senales");
      await expect(botonGuardar(page)).toBeEnabled();
      expect(await desborde(page), `/edicion/senales ${esquema}`).toBe(0);
      const limpia = await bajoAA(page.locator("main"));
      expect(limpia.revisados, `textos revisados ${esquema}`).toBeGreaterThan(15);
      expect(limpia.fallos, `contraste ${esquema}`).toEqual([]);

      // Con errores (comisión fuera de rango y motivo vacío): nada se escribe y el resumen y cada error se leen.
      await campo(page, "comisionPctAviso").fill("9");
      await botonGuardar(page).click();
      await expect(page.locator(".edicion-resumen")).toBeFocused();
      await expect(page.locator("#senales-comisionPctAviso-error")).toBeVisible();
      expect(await desborde(page), `con errores ${esquema}`).toBe(0);
      const conErrores = await bajoAA(page.locator("main"));
      expect(conErrores.fallos, `contraste con errores ${esquema}`).toEqual([]);
    }
    expect(await versiones()).toBe(total);
  });
});
