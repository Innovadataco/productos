/**
 * E2E del botón «Explicar con IA» de /operar (frente C, C8) contra la base e2e sembrada (tests/e2e/sembrar.ts). NADA contra
 * Ollama ni contra el servicio de IA: el navegador habla con un doble de /api/operar/explicar (page.route); la simulación
 * es la REAL (/api/operar/simular), con su `huellaCambios`.
 *  - el dueño con los dos interruptores (config_ia: `analisisDemanda` y la tarea SIMULACION, con la puerta local) y con al
 *    menos un punto del después ve el botón; con cualquiera apagado, la IA en modo apagado o sin puntos del después, no;
 *    la familia nunca lo ve y la ruta le responde 403;
 *  - publicado: h4 «Explicación con IA», hasta 4 párrafos, «Para revisar:» con un <ol> y el aviso fijo; el pedido manda
 *    la simulación mostrada con su huella;
 *  - rechazado, tiempo agotado (a los 60 s desde EN_CURSO), ocupado y espera mínima: el motivo en palabras y la lista del
 *    paso 1, que siempre se ve;
 *  - solo el estado del pedido es región viva; la lista del paso 1 no;
 *  - a 375 px, en claro y en oscuro: sin desborde, contraste AA, teclado (Enter y Espacio) y el foco no se pierde.
 * D-039 fase 1: el dueño YA NO ve «Explicar con IA» (la IA queda apagada, no borrada): con todo encendido no hay botón, ni «Para revisar», ni estado, ni región viva. Los casos del flujo
 * (publicado, rechazado, tiempo agotado y ocupado) necesitan el botón en pantalla, que ninguna vista tiene hoy (la familia nunca lo vio): quedan en `test.fixme` hasta que la IA se encienda
 * en la fase que lo decida, con el código intacto. La familia sigue como hoy: sin botón y con la ruta en 403.
 * ESCRIBE en la base e2e (config_ia, de solo inserción): el prefijo `zzzz-` lo hace correr al final, después de
 * zzz-analizar-ia. Correos y contraseñas inventados.
 */
import { modoPortafolio } from "./modo-resultado";
import { Prisma } from "@prisma/client";
import { expect, type Locator, type Page, type TestInfo } from "@playwright/test";
import { emitirAccesoFamiliar } from "../../src/auth/familia";
import { prohibidasEn } from "../unit/operar/informe/lenguaje";
import { IP_FICTICIA, PUERTO_FICTICIO } from "../unit/ia/local/apoyo/red.ficticio";
import { baseE2E, cerrarBaseE2E, sufijo } from "./cuentas";
import { simularSiguiendoElAviso } from "./apoyo/aviso-precio";
import { PaginaTablero } from "./pagina-tablero";
import { enrolarEnPagina, pasarClave, test } from "./sesion";

const MOVIL = { width: 375, height: 812 };
const BOTON = "Explicar con IA";
const API = "**/api/operar/explicar**";
const HASH = "ab12".repeat(16);
const AVISO = "Descripción informativa del portafolio simulado, con cifras calculadas por el sistema; no es una recomendación de compra ni de venta.";
const PUBLICADO = {
  estado: "PUBLICADO", aviso: AVISO, generadoEn: "2027-03-17T15:04:00.000Z",
  frases: ["El peso de la especie queda en 45,13 %, muy elevado.", "La concentración del portafolio queda en 0,318, elevada."],
  revisar: ["El peso de la especie", "La concentración del portafolio"],
};
/** Operaciones para probar, de la más a la menos probable de dejar un punto presente en el después. */
const CANDIDATAS = [
  { lado: "COMPRAR", cantidad: "400", precio: "1.913" },
  { lado: "COMPRAR", cantidad: "100", precio: "1.100" },
  { lado: "VENDER", cantidad: "30", precio: "1.913" },
  { lado: "VENDER", cantidad: "80", precio: "1.913" },
] as const;

test.afterAll(async () => {
  await cerrarBaseE2E();
});

const seccion = (page: Page): Locator => page.locator("section.op-simulador");
const desborde = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

/** Contraste WCAG del texto contra el primer fondo opaco de sus ancestros. */
const contraste = (l: Locator) =>
  l.evaluate((el) => {
    const rgba = (c: string) => (c.match(/[\d.]+/g) ?? []).map(Number);
    const lum = ([r, g, b]: number[]) => {
      const f = (v: number) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
      return 0.2126 * f(r!) + 0.7152 * f(g!) + 0.0722 * f(b!);
    };
    let fondo: Element | null = el;
    while (fondo && (rgba(getComputedStyle(fondo).backgroundColor)[3] ?? 1) === 0) fondo = fondo.parentElement;
    const bg = fondo ? getComputedStyle(fondo).backgroundColor : getComputedStyle(document.body).backgroundColor;
    const [l1, l2] = [lum(rgba(getComputedStyle(el).color)), lum(rgba(bg))].sort((x, y) => y - x);
    return (l1! + 0.05) / (l2! + 0.05);
  });

interface Interruptores {
  readonly analisisDemanda: boolean;
  readonly simulacion: boolean;
  readonly modo?: "local" | "apagado";
}

/** Una versión nueva de config_ia (solo inserción). Con la local, el destino inventado se arma al correr (nunca una IP escrita). */
async function guardarConfig({ analisisDemanda, simulacion, modo = "local" }: Interruptores): Promise<void> {
  const db = baseE2E();
  const dueno = await db.usuario.findFirstOrThrow({ where: { rol: "DUENO" }, select: { id: true } });
  const ultima = (await db.configIa.findFirst({ orderBy: { version: "desc" }, select: { version: true } }))?.version ?? 0;
  const local = modo === "local";
  await db.configIa.create({
    data: {
      version: ultima + 1, modo, ollamaHost: local ? IP_FICTICIA : null, ollamaPuerto: local ? PUERTO_FICTICIO : null, temperaturaLocal: new Prisma.Decimal("0"),
      tareas: {
        DIARIO: { activo: false, modeloLocal: null }, REGLAS: { activo: false, modeloLocal: null }, ESCENARIOS: { activo: false, modeloLocal: null },
        SIMULACION: { activo: simulacion, modeloLocal: simulacion ? "qwen2.5:14b" : null },
      },
      modeloNube: "claude-opus-5-5", horaResumen: "19:00", limiteSegundos: 60, esfuerzoNube: "low", analisisDemanda,
      motivo: `Prueba de Explicar con IA (e2e) ${Date.now()}`, autorId: dueno.id,
    },
  });
}

/** Simula (la ruta REAL) la primera operación de la lista que deja un punto presente en el después; devuelve su huella. */
async function simularConPuntos(page: Page): Promise<string> {
  const s = seccion(page);
  for (const c of CANDIDATAS) {
    await s.getByLabel("Operación", { exact: true }).selectOption(c.lado);
    await s.getByLabel("Cantidad de acciones", { exact: true }).fill(c.cantidad);
    await s.getByLabel("Precio por acción ($)", { exact: true }).fill(c.precio);
    const respuesta = page.waitForResponse((r) => r.url().endsWith("/api/operar/simular") && r.request().method() === "POST");
    await s.getByRole("button", { name: "Simular", exact: true }).click();
    const cuerpo = (await (await respuesta).json()) as { ok: boolean; vista?: { analisis: { puedeExplicar: boolean; huellaCambios: string } | null } };
    await expect(s.getByRole("heading", { level: 3, name: "Resultado de la simulación" })).toBeVisible();
    // S5a-MIN: «Dónde mirar» y su botón van dentro del plegado «Resumen y datos de la simulación», cerrado por omisión: se abre para usarlo.
    const resumen = s.locator('.op-sim-resultado details[data-plegado="simulacion"]');
    if ((await resumen.count()) > 0 && !(await resumen.evaluate((e) => (e as HTMLDetailsElement).open))) await resumen.locator(":scope > summary").click();
    if (cuerpo.ok && cuerpo.vista?.analisis?.puedeExplicar === true) return cuerpo.vista.analisis.huellaCambios;
  }
  throw new Error("Ninguna operación de la lista dejó un punto presente en el después: ajustar CANDIDATAS al sembrado del e2e.");
}

async function abrirOperar(page: Page, info: TestInfo): Promise<void> {
  await modoPortafolio(page);
  await PaginaTablero.abrir(page, info);
  await page.goto("/operar");
  await expect(seccion(page).getByRole("heading", { level: 2, name: "¿Y si…?" })).toBeVisible();
}

for (const tema of ["light", "dark"] as const) {
  const nombre = tema === "light" ? "claro" : "oscuro";

  test.describe(`el dueño con los dos interruptores · 375 px · ${nombre}`, () => {
    // El tablero (por donde se entra) trae el botón «Analizar con IA»: lee su estado y la app de pruebas no tiene el servicio de
    // IA (503); y las respuestas 429 y 409 de los dobles de «Explicar» son lo que se prueba. El navegador las registra.
    test.use({ viewport: MOVIL, colorScheme: tema, erroresEsperados: [/\/api\/ia\/analizar$|\/api\/operar\/explicar/] });
    test.beforeAll(async () => {
      await guardarConfig({ analisisDemanda: true, simulacion: true });
    });

    test("con todo encendido el dueño ya no ve «Explicar con IA»: ni botón, ni «Para revisar», ni estado, ni región viva", async ({ page }, info) => {
      await abrirOperar(page, info);
      const s = seccion(page);
      expect(await s.getByRole("button", { name: BOTON }).count()).toBe(0);
      for (const c of CANDIDATAS) {
        await s.getByLabel("Operación", { exact: true }).selectOption(c.lado);
        await s.getByLabel("Cantidad de acciones", { exact: true }).fill(c.cantidad);
        await s.getByLabel("Precio por acción ($)", { exact: true }).fill(c.precio);
        await simularSiguiendoElAviso(s);
        await expect(s.getByRole("heading", { level: 3, name: "Resultado de la simulación" })).toBeVisible();
        await expect(s.locator("[data-decision]")).toBeVisible();
        const r = s.locator(".op-sim-resultado");
        await expect(s.getByRole("button", { name: BOTON })).toHaveCount(0);
        await expect(r.locator(".op-explicar-estado, .op-explicacion, ol.op-sim-revisar, ol.op-sim-revisar-todos")).toHaveCount(0);
        expect((await r.textContent()) ?? "").not.toMatch(/Explicar con IA|Para revisar|Explicación con IA/);
        expect(await s.locator("[aria-live], [role=status]:not([data-sim-estado])").count()).toBe(0);
        expect(await desborde(page)).toBe(0);
      }
    });

    test.fixme("publicado: la explicación, «Para revisar:», el aviso, una sola región viva, contraste y teclado", async ({ page }, info) => {
      let pedidos = 0;
      let cuerpoPedido: Record<string, unknown> = {};
      let lecturas = 0;
      await page.route(API, async (ruta) => {
        if (ruta.request().method() === "POST") {
          pedidos += 1;
          cuerpoPedido = ruta.request().postDataJSON() as Record<string, unknown>;
          return ruta.fulfill({ status: 202, contentType: "application/json", body: JSON.stringify({ estado: "ACEPTADO", lugar: "EN_CURSO", hash: HASH }) });
        }
        lecturas += 1;
        expect(new URL(ruta.request().url()).searchParams.get("h")).toBe(HASH);
        return ruta.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(lecturas < 2 ? { estado: "EN_CURSO" } : PUBLICADO) });
      });
      await abrirOperar(page, info);
      const s = seccion(page);
      expect(await s.getByRole("button", { name: BOTON }).count()).toBe(0);
      const huella = await simularConPuntos(page);
      const boton = s.getByRole("button", { name: BOTON });
      await expect(boton).toBeVisible();
      // La lista del paso 1 sigue ahí y sin región viva; el botón va después de ella.
      const lista = s.locator("ol.op-sim-revisar");
      await expect(lista).toBeVisible();
      expect(await lista.locator("[aria-live], [role=status]:not([data-sim-estado])").count()).toBe(0);
      expect(await s.locator("[aria-live], [role=status]:not([data-sim-estado])").count()).toBe(1);
      expect(await contraste(boton), "contraste del botón").toBeGreaterThanOrEqual(4.5);
      expect(await desborde(page)).toBe(0);

      // Teclado: se llega al botón con el foco y se pide con Enter; el foco no se pierde mientras espera.
      await boton.focus();
      await expect(boton).toBeFocused();
      await page.keyboard.press("Enter");
      const estado = s.locator(".op-explicar-estado");
      await expect(estado).toHaveText("La IA está describiendo cómo queda el portafolio después de la operación…");
      await expect(boton).toHaveAttribute("aria-disabled", "true");
      await expect(boton).toBeFocused();
      expect(await contraste(estado), "contraste del estado").toBeGreaterThanOrEqual(4.5);
      expect(await desborde(page)).toBe(0);
      expect(cuerpoPedido).toHaveProperty("huellaCambios", huella);
      expect(Object.keys(cuerpoPedido)).toHaveLength(8);

      const caja = s.locator(".op-explicacion");
      await expect(caja).toBeVisible({ timeout: 15_000 });
      await expect(caja.getByRole("heading", { level: 4, name: "Explicación con IA" })).toBeVisible();
      await expect(caja.locator("p.op-explicacion-frase")).toHaveText(PUBLICADO.frases);
      await expect(caja.locator(".op-explicacion-revisar")).toHaveText("Para revisar:");
      await expect(caja.locator("ol li")).toHaveText(PUBLICADO.revisar);
      await expect(caja.locator(".op-explicacion-aviso")).toHaveText(AVISO);
      await expect(estado).toHaveText("Explicación lista.");
      await expect(boton).toHaveAttribute("aria-disabled", "false");
      expect(pedidos).toBe(1);
      for (const l of [caja.locator("p.op-explicacion-frase").first(), caja.locator(".op-explicacion-revisar"), caja.locator("ol li").first(), caja.locator(".op-explicacion-aviso"), caja.getByRole("heading", { level: 4 })]) {
        expect(await contraste(l), await l.innerText()).toBeGreaterThanOrEqual(4.5);
      }
      expect(await desborde(page)).toBe(0);
      expect(await s.locator("[aria-live], [role=status]:not([data-sim-estado])").count()).toBe(1);
      // El aviso fijo nombra la recomendación para negarla (como el de las tarjetas): el barrido es de lo que escribe la IA.
      expect(prohibidasEn((await caja.locator("h4, p.op-explicacion-frase, .op-explicacion-revisar, ol").allInnerTexts()).join(" "))).toEqual([]);
      await page.screenshot({ path: info.outputPath(`operar-explicar-publicado-375-${tema}.png`), fullPage: true });

      // Otro pedido con la barra espaciadora (el botón es un <button>: Enter y Espacio lo activan).
      await boton.focus();
      await page.keyboard.press("Space");
      await expect.poll(() => pedidos).toBe(2);
    });

    test.fixme("rechazado: el motivo en palabras, sin códigos, y la lista del paso 1 a la vista", async ({ page }, info) => {
      await page.route(API, (ruta) =>
        ruta.request().method() === "POST"
          ? ruta.fulfill({ status: 202, contentType: "application/json", body: JSON.stringify({ estado: "ACEPTADO", lugar: "EN_CURSO", hash: HASH }) })
          : ruta.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ estado: "RECHAZADO", motivos: ["atribuyó el cambio a una acción, y el sistema solo describe cómo queda"] }) }));
      await abrirOperar(page, info);
      const s = seccion(page);
      await simularConPuntos(page);
      await s.getByRole("button", { name: BOTON }).click();
      const estado = s.locator(".op-explicar-estado");
      await expect(estado).toContainText("El sistema no publicó la explicación de la IA porque atribuyó el cambio a una acción", { timeout: 15_000 });
      await expect(estado).not.toContainText("ATRIBUCION");
      await expect(s.locator(".op-explicacion")).toHaveCount(0);
      await expect(s.locator("ol.op-sim-revisar")).toBeVisible();
      await expect(s.getByRole("button", { name: BOTON })).toHaveAttribute("aria-disabled", "false");
      expect(await contraste(estado)).toBeGreaterThanOrEqual(4.5);
      expect(await desborde(page)).toBe(0);
      expect(prohibidasEn(await estado.innerText())).toEqual([]);
    });

    test.fixme("tiempo agotado: a los 60 s desde EN_CURSO dice «tardó más de 60 s», deja de sondear y el botón queda libre", async ({ page }, info) => {
      let lecturas = 0;
      await page.route(API, (ruta) => {
        if (ruta.request().method() === "POST") return ruta.fulfill({ status: 202, contentType: "application/json", body: JSON.stringify({ estado: "ACEPTADO", lugar: "EN_CURSO", hash: HASH }) });
        lecturas += 1;
        return ruta.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ estado: "EN_CURSO" }) });
      });
      await abrirOperar(page, info);
      const s = seccion(page);
      await simularConPuntos(page);
      // El reloj falso se instala con la pantalla ya hidratada: solo gobierna los temporizadores del botón.
      await page.clock.install();
      await s.getByRole("button", { name: BOTON }).click();
      const estado = s.locator(".op-explicar-estado");
      await expect(estado).toHaveText("La IA está describiendo cómo queda el portafolio después de la operación…");
      await page.clock.runFor(59_000);
      await expect(estado).toHaveText("La IA está describiendo cómo queda el portafolio después de la operación…");
      await page.clock.runFor(4_000);
      await expect(estado).toHaveText("La IA tardó más de 60 s. La lista de «Dónde mirar» de arriba muestra qué cambia con esta operación.");
      await expect(s.getByRole("button", { name: BOTON })).toHaveAttribute("aria-disabled", "false");
      await expect(s.locator("ol.op-sim-revisar")).toBeVisible();
      const antes = lecturas;
      await page.clock.runFor(30_000);
      expect(lecturas).toBe(antes);
      expect(await contraste(estado)).toBeGreaterThanOrEqual(4.5);
      expect(await desborde(page)).toBe(0);
    });

    test.fixme("ocupado y espera mínima: el mensaje claro y el botón sigue disponible", async ({ page }, info) => {
      let respuesta: { status: number; body: unknown } = { status: 429, body: { error: "x", codigo: "OCUPADO" } };
      await page.route(API, (ruta) => ruta.fulfill({ status: respuesta.status, contentType: "application/json", body: JSON.stringify(respuesta.body) }));
      await abrirOperar(page, info);
      const s = seccion(page);
      await simularConPuntos(page);
      const boton = s.getByRole("button", { name: BOTON });
      const estado = s.locator(".op-explicar-estado");
      await boton.click();
      await expect(estado).toHaveText("Hay un análisis anterior terminando. Puede volver a pedirlo en un momento.");
      await expect(boton).toHaveAttribute("aria-disabled", "false");
      respuesta = { status: 429, body: { error: "x", codigo: "ESPERA_MINIMA", reintentarEnS: 75 } };
      await boton.click();
      await expect(estado).toContainText("1 min 15 s");
      respuesta = { status: 409, body: { error: "x", codigo: "VUELVA_A_SIMULAR" } };
      await boton.click();
      await expect(estado).toHaveText("La simulación cambió. Vuelva a simular.");
      expect(await contraste(estado)).toBeGreaterThanOrEqual(4.5);
      expect(await desborde(page)).toBe(0);
    });
  });
}

test.describe("el botón no se ofrece si falta algo", () => {
  // El tablero (por donde se entra) lee el estado de «Analizar con IA»: la app de pruebas no tiene el servicio de IA (503).
  test.use({ viewport: MOVIL, erroresEsperados: [/\/api\/ia\/analizar$/] });

  for (const [caso, interruptores] of [
    ["con `analisisDemanda` apagado", { analisisDemanda: false, simulacion: true }],
    ["con la tarea SIMULACION apagada (el valor de omisión)", { analisisDemanda: true, simulacion: false }],
    ["con la IA en modo apagado", { analisisDemanda: true, simulacion: false, modo: "apagado" }],
  ] as const) {
    test(`${caso}: el dueño simula y no ve el botón ni región viva (falla cerrada)`, async ({ page }, info) => {
      await guardarConfig(interruptores);
      await abrirOperar(page, info);
      const s = seccion(page);
      await s.getByLabel("Cantidad de acciones", { exact: true }).fill("400");
      await s.getByLabel("Precio por acción ($)", { exact: true }).fill("1.913");
      await s.getByRole("button", { name: "Simular", exact: true }).click();
      await expect(s.getByRole("heading", { level: 3, name: "Resultado de la simulación" })).toBeVisible();
      await expect(s.getByRole("button", { name: BOTON })).toHaveCount(0);
      expect(await s.locator("[aria-live], [role=status]:not([data-sim-estado])").count()).toBe(0);
    });
  }

  test("D-039 fase 2: la respuesta del dueño ya no trae análisis (ni `puedeExplicar`): no hay botón aunque todo esté encendido", async ({ page }, info) => {
    await guardarConfig({ analisisDemanda: true, simulacion: true });
    // La simulación es la REAL: antes se le bajaba la bandera `puedeExplicar`; ahora el dueño no recibe el análisis (el servidor ni lo calcula), así que no hay de dónde sacar el botón.
    let analisisEnLaRespuesta: unknown = "sin respuesta";
    await page.route("**/api/operar/simular", async (ruta) => {
      const respuesta = await ruta.fetch();
      const json = (await respuesta.json()) as { ok: boolean; vista?: Record<string, unknown> };
      analisisEnLaRespuesta = json.vista === undefined ? "sin vista" : "analisis" in json.vista ? json.vista["analisis"] : undefined;
      await ruta.fulfill({ response: respuesta, json });
    });
    await abrirOperar(page, info);
    const s = seccion(page);
    await s.getByLabel("Operación", { exact: true }).selectOption(CANDIDATAS[0]!.lado);
    await s.getByLabel("Cantidad de acciones", { exact: true }).fill(CANDIDATAS[0]!.cantidad);
    await s.getByLabel("Precio por acción ($)", { exact: true }).fill(CANDIDATAS[0]!.precio);
    const respuesta = page.waitForResponse((r) => r.url().endsWith("/api/operar/simular") && r.request().method() === "POST");
    await simularSiguiendoElAviso(s);
    await respuesta;
    await expect(s.getByRole("heading", { level: 3, name: "Resultado de la simulación" })).toBeVisible();
    expect(analisisEnLaRespuesta, "el dueño no recibe la clave `analisis`").toBeUndefined();
    await expect(s.locator(".op-sim-resultado [data-decision]")).toBeVisible();
    await expect(s.getByRole("button", { name: BOTON })).toHaveCount(0);
    expect(await s.locator("[aria-live], [role=status]:not([data-sim-estado])").count()).toBe(0);
  });
});

test.describe("la familia (solo lectura)", () => {
  // Las respuestas 403 son lo que se prueba: el navegador las registra como «Failed to load resource».
  test.use({ viewport: MOVIL, erroresEsperados: [/\/api\/operar\/explicar/] });

  test("no ve el botón aunque todo esté encendido y la ruta le responde 403", async ({ page }, info) => {
    await guardarConfig({ analisisDemanda: true, simulacion: true });
    const cuenta = { email: `familiar-explicar-${sufijo(info)}@ejemplo.invalid`, clave: "clave-ficticia-familiar-e2e" };
    const { token } = await emitirAccesoFamiliar(baseE2E(), { email: cuenta.email, ahora: new Date() });
    await page.goto("about:blank");
    await page.goto(`/definir-clave#t=${token}&u=${encodeURIComponent(cuenta.email)}`);
    await page.getByLabel("Contraseña nueva").fill(cuenta.clave);
    await page.getByLabel("Repita la contraseña").fill(cuenta.clave);
    await page.getByRole("button", { name: "Definir contraseña" }).click();
    await expect(page.getByRole("main").getByRole("status")).toContainText("Contraseña definida");
    await pasarClave(page, cuenta, "/totp/enrolar");
    await enrolarEnPagina(page, cuenta);
    await modoPortafolio(page);
    await page.goto("/operar");
    const s = seccion(page);
    await s.getByLabel("Cantidad de acciones", { exact: true }).fill("400");
    await s.getByLabel("Precio por acción ($)", { exact: true }).fill("1.913");
    await s.getByRole("button", { name: "Simular", exact: true }).click();
    await expect(s.getByRole("heading", { level: 3, name: "Resultado de la simulación" })).toBeVisible();
    await expect(page.getByRole("button", { name: BOTON })).toHaveCount(0);
    // Desde el navegador (con su Origin y su sesión), como lo haría la pantalla.
    const respuestas = await page.evaluate(async (hash) => {
      const cuerpo = { instrumentoId: "x", lado: "COMPRAR", cantidad: "1", precioLimite: "1", comisionista: "TRII", saldoComisionista: "", precioActual: "", huellaCambios: hash };
      const pedido = await fetch("/api/operar/explicar", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(cuerpo) });
      const lectura = await fetch(`/api/operar/explicar?h=${hash}`);
      return { pedido: pedido.status, lectura: lectura.status };
    }, HASH);
    expect(respuestas).toEqual({ pedido: 403, lectura: 403 });
  });
});
