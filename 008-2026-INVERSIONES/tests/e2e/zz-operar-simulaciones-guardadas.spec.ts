/**
 * E2E de las simulaciones guardadas (D-038 R6b), contra la base e2e sembrada (tests/e2e/sembrar.ts). Datos inventados (FICTA).
 *  - El dueño simula: en pantalla «Simulación SIM-NNNNNN · fecha COT», IGUALES a la fila guardada (leída de la base e2e, solo lectura); dos
 *    simulaciones seguidas dan n y n+1; se anota el tamaño en bytes de la respuesta (informativo: la respuesta no tiene tope de tamaño; solo el bloque de la decisión tiene el suyo, de 6 KiB).
 *  - La familia simula: resultado sin número y ninguna fila nueva.
 *  - Guardado que falla (el 500 forzado con page.route): el mensaje y ningún resultado ni número.
 *  - Yahoo: con la foto sin tocar la línea de condiciones dice «Yahoo» con su hora; con el campo editado, «escrito por usted en trii Pro».
 * D-039 fase 1 (evidencia 4 del Líder: D-038 sigue funcionando), cada caso con un dueño propio (`entradasDe` espera 1 fila por usuario):
 *  a) simular SIN saldo guarda la SIM (el formulario no tiene el campo; `entradas.saldo` null; D-039 fase 2: la fila no cita la caja, `fuenteCaja` NO_APLICA, y ni la respuesta del POST ni la fila traen nada del portafolio);
 *  b) la SIM nueva trae `versiones.veredicto` = "veredicto-v7" (E3b: la v6 era la de E3' T5a y la v5 la de D-039 fase 2) y la pantalla muestra su número;
 *  c) una SIM vieja v2 (FIXTURE ficticia, sembrada con Prisma, sin SQL) se sigue leyendo: pasa los validadores de la fila, su huella recalculada con el código actual es la
 *     guardada y conserva "veredicto-v2";
 *  d) la fila v3 no trae NINGUNA clave del plan (CLAVES_DEL_PLAN, misma función de comprobación) y la fixture v2 SÍ las trae (control positivo); `versiones.plan` null en la v3.
 *  extra) un POST directo con un saldo escrito da 400 con el campo `saldoComisionista` y no crea fila.
 * Este archivo ESCRIBE en la base e2e (filas de simulacion_guardada, de solo inserción: la base se siembra de cero en cada corrida) y una barra
 * de Yahoo: el prefijo «zz-» lo hace correr al final. No borra nada.
 */
import { expect, type Locator, type Page, type TestInfo } from "@playwright/test";
import { emitirAccesoFamiliar } from "../../src/auth/familia";
import { infoSimulacion } from "../../src/operar/guardadas/formato";
import { armarFila } from "../../src/operar/guardadas/fila";
import { CLAVES_DEL_PLAN, clavesDelPlanEn } from "../../src/operar/guardadas/claves-del-plan";
import { clavesDelDueno, clavesDelPortafolioEn } from "../../src/operar/guardadas/claves-del-portafolio";
import { huellaSimulacion } from "../../src/operar/guardadas/huella";
import type { EntradasGuardadas, PrecioUsado, ResultadoGuardado, VersionesGuardadas } from "../../src/operar/guardadas/tipos";
import { filaDeLaBase } from "../integracion/apoyo/fila-del-detector";
import { OPCIONES_FILA_DUENO, OPCIONES_HTTP_DUENO } from "../unit/operar/apoyo/esquema-dueno";
import { baseE2E, cerrarBaseE2E, crearCuenta, sufijo } from "./cuentas";
import { HUELLA_VIEJA, simulacionViejaFicticia } from "./apoyo/simulacion-vieja.ficticio";
import { HUELLA_V3, simulacionV3Ficticia } from "./apoyo/simulacion-v3.ficticio";
import { simularSiguiendoElAviso } from "./apoyo/aviso-precio";
import { enrolarEnPagina, iniciarSesion, pasarClave, test } from "./sesion";
import { sembrarTarifaAV } from "./tarifa-av";
import { sembrarTarifaTrii } from "./tarifa-trii";

const NO_SE_GUARDO = "La simulación no se guardó. Intente de nuevo.";
const NUMERO = /^SIM-\d{6,}$/;
const FECHA = /^\d{2}-[a-z]{3}-\d{4} \d{2}:\d{2} COT$/;
const CAMPO_PRECIO_ACTUAL = "Precio actual en trii Pro ($, opcional)";
const seccion = (page: Page) => page.locator("section.op-simulador");
const esSimular = (r: { url(): string; request(): { method(): string } }) => r.url().endsWith("/api/operar/simular") && r.request().method() === "POST";

test.beforeAll(async () => {
  // El dueño usa Trii (comisionista fijo, sin selector: D6) y la familia conserva su selector con A&V: el archivo siembra las dos, sin depender de otro archivo.
  await sembrarTarifaTrii();
  await sembrarTarifaAV();
});
test.afterAll(async () => {
  await cerrarBaseE2E();
});

/** Llena el formulario con una compra de FICTA y pulsa «Simular» (siguiendo el aviso del precio si sale). */
async function simular(page: Page, cantidad = "10", comisionista?: "AV"): Promise<void> {
  const s = seccion(page);
  await expect(s.getByRole("heading", { level: 2, name: "¿Y si…?" })).toBeVisible();
  const especie = s.getByLabel("Especie", { exact: true });
  // Elegir otra vez la misma especie dispara el cambio y reinicia el campo del precio actual: solo se elige si aún no es FICTA.
  if (!/FICTA/.test(await especie.evaluate((el: HTMLSelectElement) => el.selectedOptions[0]?.textContent ?? ""))) await especie.selectOption({ label: await especie.locator("option").filter({ hasText: /FICTA/ }).first().innerText() });
  await s.getByLabel("Operación", { exact: true }).selectOption("COMPRAR");
  await s.getByLabel("Cantidad de acciones", { exact: true }).fill(cantidad);
  await s.getByLabel("Precio por acción ($)", { exact: true }).fill("1.000");
  // Solo la familia tiene selector de comisionista (D6): el dueño no lo tiene y usa Trii.
  if (comisionista !== undefined) await s.getByLabel("Comisionista", { exact: true }).selectOption(comisionista);
  await simularSiguiendoElAviso(s);
}

const titulo = (page: Page) => seccion(page).getByRole("heading", { level: 3, name: "Resultado de la simulación" });
const numeroEnPantalla = (page: Page): Locator => seccion(page).locator("[data-numero-simulacion]");
const fechaEnPantalla = (page: Page): Locator => seccion(page).locator("[data-simulacion-guardada] time");

/** Las simulaciones guardadas del usuario, de la más vieja a la más nueva (solo lectura). */
async function filasDe(email: string) {
  const db = baseE2E();
  const u = await db.usuario.findUniqueOrThrow({ where: { email }, select: { id: true } });
  return db.simulacionGuardada.findMany({ where: { usuarioId: u.id }, orderBy: { numero: "asc" }, select: { numero: true, creadaEn: true } });
}

test.describe("el dueño simula y la simulación queda guardada con su número", () => {
  test("número y fecha COT en pantalla, iguales a la fila; n y n+1; tamaño de la respuesta", async ({ page }, info: TestInfo) => {
    const cuenta = await iniciarSesion(page, info, "dueno-guardada");
    await page.goto("/operar");

    const primera = page.waitForResponse(esSimular);
    await simular(page);
    const respuesta = await primera;
    expect(respuesta.status()).toBe(200);
    await expect(titulo(page)).toBeVisible();
    const bytes = (await respuesta.body()).length;
    const cuerpo = JSON.parse((await respuesta.body()).toString("utf8")) as { vista: { decision?: { sinCifras?: string } } };
    const decision = cuerpo.vista.decision?.sinCifras ?? "con cifras";
    info.annotations.push({ type: "bytes-respuesta-dueno", description: `respuesta completa del dueño: ${bytes} bytes (informativo; la respuesta no tiene tope de tamaño, solo el bloque de la decisión, de 6 KiB); decisión ${decision}` });

    const filas = await filasDe(cuenta.email);
    expect(filas).toHaveLength(1);
    const fila = filas[0]!;
    const esperado = infoSimulacion(fila.numero, fila.creadaEn);
    await expect(numeroEnPantalla(page)).toHaveText(NUMERO);
    await expect(numeroEnPantalla(page)).toHaveText(`SIM-${String(fila.numero).padStart(6, "0")}`);
    await expect(fechaEnPantalla(page)).toHaveText(FECHA);
    await expect(fechaEnPantalla(page)).toHaveText(esperado.fecha);
    await expect(fechaEnPantalla(page)).toHaveAttribute("datetime", esperado.fechaHora);
    await expect(titulo(page)).toHaveAttribute("aria-describedby", "sim-guardada");
    await expect(seccion(page).locator("[data-condiciones-simulacion]")).toContainText("FICTA");

    // La segunda, seguida: el siguiente número, y su fila.
    await simular(page, "11");
    await expect(numeroEnPantalla(page)).not.toHaveText(`SIM-${String(fila.numero).padStart(6, "0")}`);
    const dos = await filasDe(cuenta.email);
    expect(dos).toHaveLength(2);
    expect(dos[1]!.numero).toBe(fila.numero + 1n);
    await expect(numeroEnPantalla(page)).toHaveText(`SIM-${String(fila.numero + 1n).padStart(6, "0")}`);
    await expect(fechaEnPantalla(page)).toHaveText(infoSimulacion(dos[1]!.numero, dos[1]!.creadaEn).fecha);
  });
});

test.describe("la familia simula sin número y sin guardar", () => {
  test("resultado sin número y ninguna fila nueva", async ({ page }, info) => {
    const cuenta = { email: `familiar-guardada-${sufijo(info)}@ejemplo.invalid`, clave: "clave-ficticia-familiar-guardada-e2e" };
    const { token } = await emitirAccesoFamiliar(baseE2E(), { email: cuenta.email, ahora: new Date() });
    await page.goto("about:blank");
    await page.goto(`/definir-clave#t=${token}&u=${encodeURIComponent(cuenta.email)}`);
    await page.getByLabel("Contraseña nueva").fill(cuenta.clave);
    await page.getByLabel("Repita la contraseña").fill(cuenta.clave);
    await page.getByRole("button", { name: "Definir contraseña" }).click();
    await expect(page.getByRole("main").getByRole("status")).toContainText("Contraseña definida");
    await pasarClave(page, cuenta, "/totp/enrolar");
    await enrolarEnPagina(page, cuenta);

    const antes = await baseE2E().simulacionGuardada.count();
    await page.goto("/operar");
    await simular(page, "10", "AV");
    await expect(titulo(page)).toBeVisible();
    await expect(seccion(page)).toContainText("Valor de la orden");
    await expect(seccion(page).locator("[data-numero-simulacion], [data-simulacion-guardada], [data-condiciones-simulacion]")).toHaveCount(0);
    await expect(titulo(page)).not.toHaveAttribute("aria-describedby", /.+/);
    expect(await baseE2E().simulacionGuardada.count()).toBe(antes);
  });
});

test.describe("si el guardado falla, no hay resultado ni número", () => {
  // El 500 forzado lo registra el navegador en la consola: es lo que se prueba.
  test.use({ erroresEsperados: [/\/api\/operar\/simular/] });

  test("el 500 muestra el mensaje y ningún resultado", async ({ page }, info) => {
    const cuenta = await iniciarSesion(page, info, "dueno-guardada-falla");
    await page.route("**/api/operar/simular", (ruta) => ruta.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: NO_SE_GUARDO }) }));
    await page.goto("/operar");
    await simular(page);
    await expect(seccion(page).getByRole("alert")).toContainText(NO_SE_GUARDO);
    await expect(titulo(page)).toHaveCount(0);
    await expect(seccion(page).locator("[data-numero-simulacion]")).toHaveCount(0);
    expect(await filasDe(cuenta.email)).toHaveLength(0);
  });
});

const diaBogota = (d: Date): string => new Date(d.getTime() - 5 * 3_600_000).toISOString().slice(0, 10);

test.describe("la fuente del precio en las condiciones", () => {
  test.beforeEach(async () => {
    const ahora = new Date();
    // Una barra de Yahoo del minuto en curso, al minuto exacto (como las reales: el puntero que viaja es el del minuto). Es la más nueva del día: la
    // de operar-yahoo.spec.ts (hace un minuto, con segundos) queda atrás y no la tapa.
    const instante = new Date(Math.floor(ahora.getTime() / 60_000) * 60_000);
    test.skip(diaBogota(instante) !== diaBogota(ahora), "justo pasada la medianoche de Bogotá: la barra sería de ayer");
    const db = baseE2E();
    const { id } = await db.instrumento.findFirstOrThrow({ where: { nemotecnico: "FICTA" }, select: { id: true } });
    await db.precioIntradia.create({ data: { instrumentoId: id, instante, precio: "1234.5", fuente: "yahoo", conRetraso: true, traidoEn: ahora } });
  });

  test("con la foto sin tocar dice «Yahoo» con su hora; con el campo editado, «escrito por usted en trii Pro»", async ({ page }, info) => {
    await iniciarSesion(page, info, "dueno-guardada-yahoo");
    await page.goto("/operar");
    const s = seccion(page);
    // La barra es de FICTA: se elige antes de mirar el campo (cambiar de especie lo reinicia).
    const especie = s.getByLabel("Especie", { exact: true });
    await especie.selectOption({ label: await especie.locator("option").filter({ hasText: /FICTA/ }).first().innerText() });
    await s.locator("details.op-sim-mas-datos > summary").click();
    const campo = s.getByLabel(CAMPO_PRECIO_ACTUAL, { exact: true });
    await expect(campo).not.toHaveValue("");

    await simular(page);
    await expect(titulo(page)).toBeVisible();
    await expect(s.locator("[data-condiciones-simulacion]")).toContainText(/Yahoo, .*\d{2}:\d{2}/);
    await expect(s.locator("[data-condiciones-simulacion]")).not.toContainText("escrito por usted");

    // Un valor distinto del de la barra: escribir el mismo no cambia nada para la página.
    await campo.fill("1.300");
    await expect(s.locator("#sim-yahoo")).toHaveCount(0);
    await simular(page);
    await expect(s.locator("[data-condiciones-simulacion]")).toContainText("escrito por usted en trii Pro");
    await expect(s.locator("[data-condiciones-simulacion]")).not.toContainText("Yahoo");
  });
});

// ---------------------------------------------------------------------------------------------------------------------------------------------------------------
// D-039 fase 1 · D-038 sigue funcionando
// ---------------------------------------------------------------------------------------------------------------------------------------------------------------

/** La única fila del usuario (solo lectura), completa. */
async function filaCompleta(email: string) {
  const db = baseE2E();
  const u = await db.usuario.findUniqueOrThrow({ where: { email }, select: { id: true } });
  const filas = await db.simulacionGuardada.findMany({ where: { usuarioId: u.id } });
  expect(filas).toHaveLength(1);
  return filas[0]!;
}

test.describe("D-039 fase 1: lo de D-038 sigue funcionando", () => {
  // El 400 del POST directo lo registra el navegador en la consola: es lo que se prueba.
  test.use({ erroresEsperados: [/\/api\/operar\/simular/] });

  test("a) sin campo de saldo, simular guarda la SIM: saldo null, caja NO_APLICA y nada del portafolio en el POST ni en la fila; b) la fila nueva es veredicto-v7 y la pantalla muestra su número", async ({ page }, info: TestInfo) => {
    const cuenta = await iniciarSesion(page, info, "dueno-fase1-guarda");
    await page.goto("/operar");
    const s = seccion(page);
    await expect(s.getByRole("heading", { level: 2, name: "¿Y si…?" })).toBeVisible();
    // El formulario no tiene el campo del saldo (ni cerrado ni abierto en «Datos de trii (opcional)»).
    await s.locator("details.op-sim-mas-datos > summary").click();
    await expect(s.getByLabel(/saldo/i)).toHaveCount(0);
    expect(await s.locator("form").evaluate((f) => f.textContent ?? "")).not.toMatch(/saldo/i);
    const respuesta = page.waitForResponse(esSimular);
    await simular(page);
    const recibida = await respuesta;
    expect(recibida.status()).toBe(200);
    await expect(titulo(page)).toBeVisible();

    const fila = await filaCompleta(cuenta.email);
    // D-039 fase 2: lo que llegó al navegador y lo que quedó en la fila no traen nada del portafolio ni del plan.
    expect(clavesDelDueno(await recibida.json(), OPCIONES_HTTP_DUENO), "el POST del dueño").toEqual([]);
    expect(clavesDelDueno(filaDeLaBase(fila), OPCIONES_FILA_DUENO), "la fila del dueño").toEqual([]);
    expect(clavesDelPlanEn(fila), "la fila del dueño, plan").toEqual([]);
    const entradas = fila.entradas as unknown as EntradasGuardadas;
    const versiones = fila.versiones as unknown as VersionesGuardadas;
    expect(fila.saldo, "columna saldo").toBeNull();
    expect(entradas.saldo, "entradas.saldo").toBeNull();
    expect((entradas.recibidas as Record<string, string>).saldoComisionista, "el cliente manda siempre saldoComisionista vacío").toBe("");
    expect(versiones.fuenteCaja, "la fila del dueño no cita la caja").toBe("NO_APLICA");
    expect(versiones, "sin certificación ni corte").not.toHaveProperty("certificacionId");
    expect(versiones, "sin certificación ni corte").not.toHaveProperty("fechaCorte");
    expect(versiones.veredicto).toBe("veredicto-v7");
    expect(fila.formato).toBe("simulacion-guardada-v1");
    await expect(numeroEnPantalla(page)).toHaveText(`SIM-${String(fila.numero).padStart(6, "0")}`);
    await expect(numeroEnPantalla(page)).toHaveText(NUMERO);
  });

  test("c) una SIM vieja v2 (fixture ficticia) se sigue leyendo; d) la v3 no trae las reglas del plan y la v2 sí (control positivo)", async ({ page }, info: TestInfo) => {
    const db = baseE2E();
    // La fila v2 va para un dueño propio de la prueba (la inserción exige el rol DUENO); se siembra con Prisma, nunca con SQL.
    const vieja = await crearCuenta(info, "dueno-fase1-vieja", false);
    const duenoViejo = await db.usuario.findUniqueOrThrow({ where: { email: vieja.email }, select: { id: true } });
    const creada = await db.simulacionGuardada.create({ data: simulacionViejaFicticia(duenoViejo.id) });
    const leida = await db.simulacionGuardada.findUniqueOrThrow({ where: { id: creada.id } });

    // c) se lee con Prisma y pasa los validadores de la fila del código actual (armarFila corre validarEntradas, validarPrecio, validarVersiones y validarResultado).
    const partes = {
      entradas: leida.entradas as unknown as EntradasGuardadas,
      precio: leida.precio as unknown as PrecioUsado,
      versiones: leida.versiones as unknown as VersionesGuardadas,
      resultado: leida.resultado as unknown as ResultadoGuardado,
    };
    const armada = armarFila(partes);
    expect(armada.huella, "la huella que arma el código actual").toBe(HUELLA_VIEJA);
    expect(leida.huella, "la huella guardada de la fixture").toBe(HUELLA_VIEJA);
    expect(huellaSimulacion({ formato: leida.formato, entradas: partes.entradas, precio: partes.precio, versiones: partes.versiones }), "recalculada con huella.ts").toBe(leida.huella);
    expect(partes.versiones.veredicto, "conserva su versión").toBe("veredicto-v2");
    expect(leida.formato).toBe("simulacion-guardada-v1");

    // d) la v2 SÍ trae las claves del plan (control positivo: si la comprobación no las detecta, la prueba falla). Se le pasa la fila entera (resultado y versiones), con la misma
    // función. «vacio[solo reglas]» es la forma alterna de «items[regla]» + «mas[reglas]» (la fixture trae los ítems): no se exige.
    const detectadas = clavesDelPlanEn(leida);
    expect(detectadas.length, "control positivo: la comprobación detecta el plan en la v2").toBeGreaterThan(0);
    for (const clave of CLAVES_DEL_PLAN.filter((c) => !c.includes(".vacio["))) expect(detectadas, clave).toContain(clave);
    expect((partes.versiones as { plan?: unknown }).plan, "control positivo: la v2 trae versiones.plan lleno").not.toBeNull();

    // d) la v3 recién hecha por la pantalla no trae NINGUNA.
    const cuenta = await iniciarSesion(page, info, "dueno-fase1-sin-plan");
    await page.goto("/operar");
    await simular(page);
    await expect(titulo(page)).toBeVisible();
    const nueva = await filaCompleta(cuenta.email);
    expect((nueva.versiones as unknown as VersionesGuardadas).veredicto).toBe("veredicto-v7");
    expect(clavesDelPlanEn(nueva), "la fila v3 (resultado y versiones) no trae ninguna clave del plan").toEqual([]);
    for (const clave of ["reglas", "suPlan"]) expect(JSON.stringify(nueva.resultado)).not.toContain(`"${clave}"`);
    expect(JSON.stringify(nueva.resultado)).not.toMatch(/Su plan dice|Plan vigente desde|MONTO_ORDEN_BAJO|veredicto-v2/);
  });

  test("c2) una SIM v3 (la de la fase 1, con la caja y el portafolio) se siembra y se sigue leyendo como la v2; el detector del portafolio la marca y a la v5 recién hecha no", async ({ page }, info: TestInfo) => {
    const db = baseE2E();
    const v3 = await crearCuenta(info, "dueno-fase2-v3", false);
    const duenoV3 = await db.usuario.findUniqueOrThrow({ where: { email: v3.email }, select: { id: true } });
    const creada = await db.simulacionGuardada.create({ data: simulacionV3Ficticia(duenoV3.id) });
    const leida = await db.simulacionGuardada.findUniqueOrThrow({ where: { id: creada.id } });
    const partes = {
      entradas: leida.entradas as unknown as EntradasGuardadas,
      precio: leida.precio as unknown as PrecioUsado,
      versiones: leida.versiones as unknown as VersionesGuardadas,
      resultado: leida.resultado as unknown as ResultadoGuardado,
    };
    expect(armarFila(partes).huella, "la huella que arma el código actual").toBe(HUELLA_V3);
    expect(leida.huella, "la huella guardada de la fixture").toBe(HUELLA_V3);
    expect(partes.versiones.veredicto, "conserva su versión").toBe("veredicto-v3");
    // control positivo: la v3 trae claves del portafolio; la fila v5 hecha por la pantalla, ninguna.
    expect(clavesDelPortafolioEn(filaDeLaBase(leida)).length, "control positivo del detector").toBeGreaterThan(0);
    expect(clavesDelDueno(filaDeLaBase(leida), OPCIONES_FILA_DUENO).some((h) => h.startsWith("clave nueva: ")), "control positivo con el esquema del dueño").toBe(true);
    const cuenta = await iniciarSesion(page, info, "dueno-fase2-v4");
    await page.goto("/operar");
    await simular(page);
    await expect(titulo(page)).toBeVisible();
    const nueva = await filaCompleta(cuenta.email);
    expect((nueva.versiones as unknown as VersionesGuardadas).veredicto).toBe("veredicto-v7");
    expect(clavesDelDueno(filaDeLaBase(nueva), OPCIONES_FILA_DUENO)).toEqual([]);
  });

  test("d2) la fila v3 trae versiones.plan en null", async ({ page }, info: TestInfo) => {
    const cuenta = await iniciarSesion(page, info, "dueno-fase1-plan-null");
    await page.goto("/operar");
    await simular(page);
    await expect(titulo(page)).toBeVisible();
    const nueva = await filaCompleta(cuenta.email);
    expect((nueva.versiones as unknown as { plan?: unknown }).plan, "la fila v3 no guarda la versión del plan").toBeNull();
  });

  test("extra) un POST directo con un saldo escrito da 400 con el campo saldoComisionista y no crea fila", async ({ page }, info: TestInfo) => {
    const cuenta = await iniciarSesion(page, info, "dueno-fase1-saldo-400");
    await page.goto("/operar");
    const { id } = await baseE2E().instrumento.findFirstOrThrow({ where: { nemotecnico: "FICTA" }, select: { id: true } });
    const r = await page.evaluate(async (instrumentoId) => {
      const cuerpo = { instrumentoId, lado: "COMPRAR", cantidad: "10", precioLimite: "1.000", comisionista: "AV", saldoComisionista: "1.000.000", precioActual: "" };
      const res = await fetch("/api/operar/simular", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(cuerpo) });
      return { estado: res.status, cuerpo: (await res.json()) as { campos?: string[] } };
    }, id);
    expect(r.estado).toBe(400);
    expect(r.cuerpo.campos).toContain("saldoComisionista");
    expect(await filasDe(cuenta.email)).toHaveLength(0);
  });
});
