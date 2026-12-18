/**
 * E2E de E3b (a) · A5 · las SIETE señales (v3) y la banda de la 7 en /operar, sobre la base de zz-operar-senales-e2 (`caja()` con getBoundingClientRect, `llevarAlTope`). Solo especies FICT y archivos `.ficticio.`;
 * la siembra va con Prisma (tests/e2e/sembrar-senales-e2.ts, `sembrarSenalesE3b`), nunca con SQL. Escribe filas de simulacion_guardada (el dueño es de cada prueba) y una barra de Yahoo de FICTG: «zz-».
 * Fuente: plan-a-T4-senal5-ALTO2 §2 A5 y §4, ESPECIFICACION-SENALES-SIMULADOR-D039 §1b (criterio medible, l.69-77), §1c (señal 5) y §1d (reglas de la banda de T4). Los textos son los autorizados (src/app/operar/decision/textos-senales.ts): aquí se escriben tal cual.
 *  FICTG: 364 cierres en la ventana de 365 días, rampa de $ 300 (mínimo, hace 364 días) a $ 500 (máximo, ayer), y 36 cierres de extremos FUERA de la ventana (hoy − 365: $ 900; antes: $ 100) que no deben contar; decreto con la ex a 8 días y $ 6 por acción. FICTQ: solo 2 cierres.
 *  1. La 5 con aviso («Precio: a 2,4 % del máximo del año»), sin aviso (en el borde exacto: 10 % NO avisa, 9,8 % sí), sobre el máximo y bajo el mínimo, y con la historia insuficiente (FICTQ: «menos de 200 cierres en 365 días», sin mezclarse con los 250 de la 6).
 *  2. La banda de la 7: la punta en el límite (exacto, en la tolerancia, justo fuera de ella y en el límite de abajo) con el precio de trii ESCRITO por el dueño; las puntas válidas sin precio de trii («· sin precio de trii: no se revisó la banda»).
 *  3. La marca: el precio escrito por el dueño envía `precioActualEscritoPorDueno: "SI"` y no el puntero de Yahoo; el PRELLENADO por Yahoo no la envía (y sí el puntero); y sin marca el servidor no revisa la banda aunque el precio llegue.
 *  4. A 375 × 667, claro y oscuro: 4 avisos a la vez (1, 2, 5 y 7), cada uno dentro de 375, sin cortar texto ni desbordar; contraste AA; «Ver detalle» con la línea de la 5; y el criterio de la l.70-75 (sin bajar).
 *  5. El redondeo de la 5 no cruza el umbral (A5): a $ 450,02 (9,996 % del máximo) y a $ 450,01 (9,998 %) dice «a 9,99 %»; a $ 450 (10 %) no avisa; a $ 449,99 (10,002 %) no avisa y dice «a 10 %».
 * La VENTA con los 4 avisos y el escenario a 3 meses con dato real (FICTV, con posición viva) están en zzzzz-operar-senales-e3b-venta.spec.ts; los ayudantes comunes, en apoyo/senales-e3b.ts.
 * Las medidas salen por consola («MEDIDA-375x667 …») y, con E2E_CAPTURAS_DIR, en esa carpeta junto con las capturas.
 */
import { expect, type Locator, type Page } from "@playwright/test";
import { fecha } from "../../src/app/tablero/formato";
import { sumarDias } from "../../src/plan/fechas";
import { hoyDelE2E } from "./base";
import { bajoAA } from "./contraste-aa";
import { baseE2E, cerrarBaseE2E } from "./cuentas";
import { simularSiguiendoElAviso } from "./apoyo/aviso-precio";
import {
  abrirDetalle, aviso, caja, CAMPO_PRECIO_ACTUAL, cortes, desborde, esPedido, esSimularRespuesta, guardarMedida, linea, ORDEN_V3, type Orden, principal, PROHIBIDAS, resultado, rutaCaptura, seccion, simular, texto, VENTANA,
} from "./apoyo/senales-e3b";
import { llevarAlTope } from "./primera-pantalla";
import {
  CIERRES_HISTORIA, DIAS_A_LA_EX, MAXIMO_HISTORIA, mediaDeHistoria, MINIMO_HISTORIA, NEMO_HISTORIA, NEMO_POCA_HISTORIA, sembrarSenalesE2, sembrarSenalesE3b,
} from "./sembrar-senales-e2";
import { iniciarSesion, test } from "./sesion";
import { sembrarTarifaAV } from "./tarifa-av";
import { sembrarTarifaTrii } from "./tarifa-trii";

const MARCA = "precioActualEscritoPorDueno";
const SIN_PRECIO_TRII = " · sin precio de trii: no se revisó la banda";
const LIMITES = "límites de la banda, no son órdenes";
/** El precio de trii escrito y la banda sembrada (10 %): los límites son $ 405 y $ 495. La tolerancia sembrada es 0,5 % del límite ($ 2,475 en el de arriba). */
const PRECIO_TRII = "450";

test.beforeAll(async () => {
  const db = baseE2E();
  await sembrarTarifaTrii();
  await sembrarTarifaAV();
  await sembrarSenalesE2(db);
  await sembrarSenalesE3b(db);
});
test.afterAll(async () => { await cerrarBaseE2E(); });

/** La única fila guardada del dueño de la prueba (solo lectura). */
async function filaDe(email: string) {
  const db = baseE2E();
  const u = await db.usuario.findUniqueOrThrow({ where: { email }, select: { id: true } });
  const filas = await db.simulacionGuardada.findMany({ where: { usuarioId: u.id } });
  expect(filas).toHaveLength(1);
  const f = filas[0]!;
  return {
    versiones: f.versiones as unknown as { veredicto: string; senales?: string },
    entradas: f.entradas as unknown as { recibidas: Record<string, string> },
    senales: (f.resultado as unknown as { senales: { version: string; lista: { clave: string; estado: string; motivoSinDato: string | null; valor: Record<string, unknown> | null }[] } }).senales,
  };
}
const senalDeFila = (f: Awaited<ReturnType<typeof filaDe>>, clave: string) => f.senales.lista.find((x) => x.clave === clave)!;

/** Pesos como los escribe la pantalla: «$ 487,05» o «$ 500» (solo coma decimal, sin ceros a la derecha). */
const numeroDePesos = (t: string): number => Number(t.replace(/^\$ /, "").replace(/\./g, "").replace(",", "."));

// ---------------------------------------------------------------------------------------------------------------------------------------------------------------------
// 1 · la señal 5, a 375 × 667 en claro
// ---------------------------------------------------------------------------------------------------------------------------------------------------------------------
test.describe("E3b (a) · señal 5 · precio frente a su historia", () => {
  test.use({ viewport: VENTANA });

  test("con aviso: FICTG a $ 488 (364 cierres en la ventana, más $ 900 y $ 100 fuera de ella) dice «Precio: a 2,4 % del máximo del año», en el orden de las siete, y el detalle trae la línea larga con sus cifras y su umbral", async ({ page }, info) => {
    const cuenta = await iniciarSesion(page, info, "e3b-historia-aviso");
    const { r, respuesta } = await simular(page, { especie: new RegExp(NEMO_HISTORIA), precio: "488" });

    await expect(aviso(r, "historia"), "el aviso de la vista principal, con «Precio:» en negrita").toHaveText("Precio: a 2,4 % del máximo del año");
    await expect(aviso(r, "historia").locator("strong")).toHaveText("Precio:");
    const detalle = await abrirDetalle(r);
    const items = detalle.locator("li[data-senal]");
    expect(await items.evaluateAll((l) => l.map((x) => x.getAttribute("data-senal"))), "las ocho, con la 5 entre la 4 y la 6 y la 8 al final").toEqual([...ORDEN_V3]);
    const h = linea(detalle, "historia");
    await expect(h).toHaveAttribute("data-estado", "AVISO");
    await expect(h).toHaveAttribute("data-aviso", "");
    await expect(h.locator("strong")).toHaveText("Historia:");
    const t = await texto(h);
    const m = /^Historia: máximo de 52 semanas (\$ [\d.,]+), mínimo (\$ [\d.,]+); el precio de la orden está a 2,4 % del máximo y a 62,67 % del mínimo · (\d+) cierres · media de 50 (\$ [\d.,]+), media de 200 (\$ [\d.,]+) · avisa a menos de 10 %$/.exec(t);
    expect(m, `la línea larga de la 5: «${t}»`).not.toBeNull();
    expect(numeroDePesos(m![1]!), "máximo de 52 semanas").toBe(MAXIMO_HISTORIA);
    expect(numeroDePesos(m![2]!), "mínimo").toBe(MINIMO_HISTORIA);
    expect(Number(m![3]), "cierres que usó").toBe(CIERRES_HISTORIA);
    expect(numeroDePesos(m![4]!), "media de 50").toBeCloseTo(mediaDeHistoria(50), 2);
    expect(numeroDePesos(m![5]!), "media de 200").toBeCloseTo(mediaDeHistoria(200), 2);
    expect(t, "las medias solo en el detalle, y no avisan: la 6 sigue siendo informativa").not.toMatch(/informativa/i);
    expect(await texto(linea(detalle, "tendencia"))).toMatch(/Informativa/);

    // La respuesta y la fila: la v3, siete claves y la 5 con su umbral y su valor.
    const senales = respuesta["senales"] as { version: string; lista: { clave: string }[] };
    expect(senales.version).toBe("senales-v3");
    expect(senales.lista.map((x) => x.clave)).toEqual([...ORDEN_V3]);
    const fila = await filaDe(cuenta.email);
    expect(fila.versiones).toMatchObject({ veredicto: "veredicto-v7", senales: "senales-v3" });
    expect(senalDeFila(fila, "historia").valor).toMatchObject({ cierresEnVentana: CIERRES_HISTORIA, extremoCercano: "MAXIMO", fueraDelRango: false });
    expect(await r.innerText()).not.toMatch(PROHIBIDAS);
  });

  test("sin aviso: a $ 450 (exactamente 10 % del máximo) NO avisa («a menos del 10 %» es estricto) y la línea dice su umbral; a $ 451 (9,8 %) sí avisa", async ({ page }, info) => {
    await iniciarSesion(page, info, "e3b-historia-sin-aviso");
    const sin = await simular(page, { especie: new RegExp(NEMO_HISTORIA), precio: "450" });
    await expect(sin.r.locator("[data-decision] [data-aviso=\"historia\"]"), "en el borde exacto no hay aviso de la 5").toHaveCount(0);
    const detalle = await abrirDetalle(sin.r);
    await expect(linea(detalle, "historia")).toHaveAttribute("data-estado", "SIN_AVISO");
    await expect(linea(detalle, "historia")).not.toHaveAttribute("data-aviso", "");
    expect(await texto(linea(detalle, "historia"))).toMatch(/^Historia: máximo de 52 semanas \$ 500, mínimo \$ 300; el precio de la orden está a 10 % del máximo y a 50 % del mínimo · 364 cierres · media de 50 .+ · avisa a menos de 10 %$/);

    const con = await simular(page, { especie: new RegExp(NEMO_HISTORIA), precio: "451" });
    await expect(aviso(con.r, "historia")).toHaveText("Precio: a 9,8 % del máximo del año");
  });

  test("el redondeo no cruza el umbral: a $ 450,02 (9,996 % del máximo) y a $ 450,01 (9,998 %) dice «a 9,99 %» y avisa; a $ 450 (10 %) no avisa; a $ 449,99 (10,002 %) no avisa y dice «a 10 %»", async ({ page }, info) => {
    await iniciarSesion(page, info, "e3b-historia-truncada");
    const distanciaDe = (respuesta: Record<string, unknown>): string => ((respuesta["senales"] as { lista: { clave: string; valor: { distanciaCercanaPct: string } | null }[] }).lista.find((x) => x.clave === "historia")!.valor!).distanciaCercanaPct;
    // La cuenta: máximo $ 500 (el cierre de ayer, FICTG), distancia = (500 − P) / 500 × 100. P = 450,02 → 49,98 / 500 = 9,996 %; P = 450,01 → 49,99 / 500 = 9,998 %; P = 450 → 10 %; P = 449,99 → 10,002 %.
    // Redondeado a dos decimales, 9,996 y 9,998 se verían «10 %», igual al umbral estando por debajo de él: la pantalla los trunca a 9,99.
    for (const [precio, exacta] of [["450,02", "9.996"], ["450,01", "9.998"]] as const) {
      const bajo = await simular(page, { especie: new RegExp(NEMO_HISTORIA), precio });
      expect(distanciaDe(bajo.respuesta), `la distancia real del servidor a $ ${precio}`).toBe(exacta);
      await expect(aviso(bajo.r, "historia"), `a $ ${precio} (${exacta} %) el aviso trunca y no dice «10 %»`).toHaveText("Precio: a 9,99 % del máximo del año");
      const detalle = await abrirDetalle(bajo.r);
      await expect(linea(detalle, "historia")).toHaveAttribute("data-estado", "AVISO");
      const t = await texto(linea(detalle, "historia"));
      expect(t, `la línea larga a $ ${precio} trunca el máximo a 9,99 % y trae su umbral`).toMatch(/el precio de la orden está a 9,99 % del máximo y a [\d,]+ % del mínimo · 364 cierres · .* · avisa a menos de 10 %$/);
      expect(t).not.toMatch(/está a 10 % del máximo/);
    }
    const igual = await simular(page, { especie: new RegExp(NEMO_HISTORIA), precio: "450" });
    expect(distanciaDe(igual.respuesta)).toBe("10");
    await expect(igual.r.locator('[data-decision] [data-aviso="historia"]'), "a $ 450 (10 %, el umbral) no avisa").toHaveCount(0);
    const sobre = await simular(page, { especie: new RegExp(NEMO_HISTORIA), precio: "449,99" });
    expect(distanciaDe(sobre.respuesta)).toBe("10.002");
    await expect(sobre.r.locator('[data-decision] [data-aviso="historia"]'), "a $ 449,99 (10,002 %) no avisa").toHaveCount(0);
    const l = linea(await abrirDetalle(sobre.r), "historia");
    await expect(l).toHaveAttribute("data-estado", "SIN_AVISO");
    expect(await texto(l), "sobre el umbral se redondea como siempre: «a 10 %», sin contradecir «avisa a menos de 10 %»").toMatch(/el precio de la orden está a 10 % del máximo y a [\d,]+ % del mínimo · 364 cierres · .* · avisa a menos de 10 %$/);
  });

  test("fuera del rango del año: sobre el máximo ($ 590) y bajo el mínimo ($ 250) avisan sin cifra, y el detalle dice qué lado queda fuera", async ({ page }, info) => {
    await iniciarSesion(page, info, "e3b-historia-fuera");
    const sobre = await simular(page, { especie: new RegExp(NEMO_HISTORIA), precio: "590" });
    await expect(aviso(sobre.r, "historia")).toHaveText("Precio: sobre el máximo del año");
    expect(await texto(linea(await abrirDetalle(sobre.r), "historia"))).toMatch(/el precio de la orden está sobre el máximo y a 96,67 % del mínimo · 364 cierres/);

    const bajo = await simular(page, { especie: new RegExp(NEMO_HISTORIA), precio: "250" });
    await expect(aviso(bajo.r, "historia")).toHaveText("Precio: bajo el mínimo del año");
    expect(await texto(linea(await abrirDetalle(bajo.r), "historia"))).toMatch(/el precio de la orden está a 50 % del máximo y bajo el mínimo · 364 cierres/);
  });

  test("historia insuficiente: FICTQ (2 cierres) deja la 5 sin dato con «menos de 200 cierres en 365 días», y la 6 sigue con sus 250 cierres (cada señal con su texto)", async ({ page }, info) => {
    const cuenta = await iniciarSesion(page, info, "e3b-historia-insuficiente");
    const { r } = await simular(page, { especie: new RegExp(NEMO_POCA_HISTORIA), precio: "400" });
    const detalle = await abrirDetalle(r);
    await expect(linea(detalle, "historia")).toHaveAttribute("data-estado", "SIN_DATO");
    expect(await texto(linea(detalle, "historia"))).toBe("Historia: sin dato · avisa a menos de 10 %");
    await expect(linea(detalle, "tendencia")).toHaveAttribute("data-estado", "SIN_DATO");
    const final = await texto(detalle.locator("[data-sin-dato]"));
    expect(final, "el motivo de la 5, con su mínimo y su ventana").toContain("historia, historia insuficiente: menos de 200 cierres en 365 días");
    expect(final, "el motivo de la 6, con los 250 de siempre").toContain("tendencia, historia insuficiente: menos de 250 cierres");
    expect(final).not.toContain("menos de 250 cierres en 365 días");
    expect(await texto(principal(r))).toMatch(/sin dato: .*historia/);
    const fila = await filaDe(cuenta.email);
    expect(senalDeFila(fila, "historia")).toMatchObject({ estado: "SIN_DATO", motivoSinDato: "HISTORIA_INSUFICIENTE", valor: null });
  });
});

// ---------------------------------------------------------------------------------------------------------------------------------------------------------------------
// 2 · la banda de la señal 7 (T4)
// ---------------------------------------------------------------------------------------------------------------------------------------------------------------------
test.describe("E3b (a) · señal 7 · la banda del precio de trii", () => {
  test.use({ viewport: VENTANA });

  const orden = (venta: string, compra = "490"): Orden => ({ especie: new RegExp(NEMO_HISTORIA), precio: PRECIO_TRII, precioActual: PRECIO_TRII, punta: { compra, venta } });

  test("coincide: con el precio de trii ESCRITO ($ 450, banda 10 %) una punta en el límite de arriba ($ 495) da «límites de la banda, no son órdenes»; viaja la marca y la fila guarda el motivo", async ({ page }, info) => {
    const cuenta = await iniciarSesion(page, info, "e3b-banda-coincide");
    const { r, pedido } = await simular(page, orden("495"));
    expect(pedido).toMatchObject({ precioActual: PRECIO_TRII, [MARCA]: "SI" });
    expect(pedido, "con el precio escrito no viaja el puntero de Yahoo").not.toHaveProperty("instanteYahoo");
    const detalle = await abrirDetalle(r);
    await expect(linea(detalle, "puntas")).toHaveAttribute("data-estado", "SIN_DATO");
    expect(await texto(detalle.locator("[data-sin-dato]"))).toContain(`puntas, ${LIMITES}`);
    expect(await texto(principal(r)), "la vista principal dice solo el nombre").toBe("Sin dato: puntas");
    const fila = await filaDe(cuenta.email);
    expect(senalDeFila(fila, "puntas")).toMatchObject({ estado: "SIN_DATO", motivoSinDato: "LIMITES_DE_BANDA", valor: null });
    expect(fila.entradas.recibidas).toMatchObject({ precioActual: PRECIO_TRII, [MARCA]: "SI" });
    expect(await r.innerText()).not.toMatch(PROHIBIDAS);
  });

  test("el borde de la tolerancia (0,5 % del límite = $ 2,475): $ 497 coincide, $ 498 no (la banda se revisó y la línea no dice «sin precio de trii»)", async ({ page }, info) => {
    await iniciarSesion(page, info, "e3b-banda-borde");
    const dentro = await simular(page, orden("497"));
    await expect(linea(await abrirDetalle(dentro.r), "puntas")).toHaveAttribute("data-estado", "SIN_DATO");
    expect(await texto(dentro.r.locator("[data-decision] [data-sin-dato]"))).toContain(`puntas, ${LIMITES}`);

    const fuera = await simular(page, orden("498"));
    const puntas = linea(await abrirDetalle(fuera.r), "puntas");
    await expect(puntas).toHaveAttribute("data-estado", "SIN_AVISO");
    expect(await texto(puntas), "revisada: sin texto de banda").toBe("Puntas: compra $ 490, venta $ 498, diferencia $ 8 (1,62 %) · avisa sobre 2 %");
  });

  test("el límite de abajo ($ 405 = 450 × 0,9) también coincide: la compra en $ 405 da «límites de la banda»", async ({ page }, info) => {
    await iniciarSesion(page, info, "e3b-banda-abajo");
    const { r } = await simular(page, orden("410", "405"));
    await expect(linea(await abrirDetalle(r), "puntas")).toHaveAttribute("data-estado", "SIN_DATO");
    expect(await texto(r.locator("[data-decision] [data-sin-dato]"))).toContain(`puntas, ${LIMITES}`);
  });

  test("sin precio de trii: puntas válidas sin escribir el precio de trii dicen «sin precio de trii: no se revisó la banda», sin marca en el pedido y con la banda sin revisar en la fila", async ({ page }, info) => {
    const cuenta = await iniciarSesion(page, info, "e3b-banda-sin-precio");
    const { r, pedido } = await simular(page, { especie: new RegExp(NEMO_HISTORIA), precio: PRECIO_TRII, punta: { compra: "490", venta: "495" } });
    expect(pedido, "el dueño no escribió el precio de trii: ni marca ni precio").not.toHaveProperty(MARCA);
    const puntas = linea(await abrirDetalle(r), "puntas");
    await expect(puntas).toHaveAttribute("data-estado", "SIN_AVISO");
    expect(await texto(puntas)).toBe(`Puntas: compra $ 490, venta $ 495, diferencia $ 5 (1,02 %) · avisa sobre 2 %${SIN_PRECIO_TRII}`);
    await expect(r.locator("[data-decision] [data-sin-dato]"), "no es un sin dato: la señal se calculó").toHaveCount(0);
    const fila = await filaDe(cuenta.email);
    expect(senalDeFila(fila, "puntas").valor).toMatchObject({ banda: "SIN_PRECIO_TRII" });
    expect(fila.entradas.recibidas).not.toHaveProperty(MARCA);
  });

  test("con aviso y sin precio de trii: la línea del aviso de la vista principal también lo dice («pasa del 2 %» y luego «sin precio de trii»)", async ({ page }, info) => {
    await iniciarSesion(page, info, "e3b-banda-aviso-sin-precio");
    const { r } = await simular(page, { especie: new RegExp(NEMO_HISTORIA), precio: PRECIO_TRII, punta: { compra: "430", venta: "450" } });
    await expect(aviso(r, "puntas")).toHaveText(`Puntas: compra $ 430, venta $ 450, diferencia $ 20 (4,55 %); pasa del 2 %${SIN_PRECIO_TRII}`);
  });

  test("la banda revisada y con la punta fuera de los límites no agrega texto: precio de trii escrito, puntas $ 440 y $ 445", async ({ page }, info) => {
    const cuenta = await iniciarSesion(page, info, "e3b-banda-revisada");
    const { r } = await simular(page, orden("445", "440"));
    expect(await texto(linea(await abrirDetalle(r), "puntas"))).toBe("Puntas: compra $ 440, venta $ 445, diferencia $ 5 (1,13 %) · avisa sobre 2 %");
    expect(senalDeFila(await filaDe(cuenta.email), "puntas").valor).toMatchObject({ banda: "REVISADA" });
  });
});

// ---------------------------------------------------------------------------------------------------------------------------------------------------------------------
// 4 · 375 × 667 con 4 avisos (1, 2, 5 y 7), el peor caso del criterio medible (spec §1b, l.77), en claro y en oscuro
// ---------------------------------------------------------------------------------------------------------------------------------------------------------------------
/** Una acción de FICTG a $ 488: la comisión mínima ($ 9,17) pasa del 1 %, la ex es a 8 días, el precio queda a 2,4 % del máximo y las puntas ($ 480 y $ 495) pasan del 2 %; sin precio de trii escrito (la línea de las puntas, la más larga). */
const CUATRO_AVISOS: Orden = { especie: new RegExp(NEMO_HISTORIA), cantidad: "1", precio: "488", punta: { compra: "480", venta: "495" } };
for (const tema of ["light", "dark"] as const) {
  const nombre = tema === "light" ? "claro" : "oscuro";

  test.describe(`E3b (a) · 375 × 667 · 4 avisos · ${nombre}`, () => {
    test.use({ viewport: VENTANA, colorScheme: tema });

    test("los 4 avisos a la vez (1, 2, 5 y 7): cada uno dentro de 375, sin cortar texto ni desbordar; sus textos y su orden; contraste AA; «Ver detalle» con la línea de la 5 sin cortarse", async ({ page }, info) => {
      await iniciarSesion(page, info, `e3b-cuatro-avisos-${tema}`);
      const { r } = await simular(page, CUATRO_AVISOS);
      const d = r.locator("[data-decision]");

      // Los cuatro avisos, en el orden de las señales, con sus textos autorizados.
      const claves = await d.locator("[data-avisos] > [data-aviso]").evaluateAll((l) => l.map((x) => x.getAttribute("data-aviso")));
      expect(claves, "los cuatro avisos, en el orden de las señales").toEqual(["dividendo", "comision", "historia", "puntas"]);
      const ex = fecha(sumarDias(hoyDelE2E(), DIAS_A_LA_EX).toISOString().slice(0, 10));
      await expect(aviso(r, "dividendo")).toHaveText(`Dividendo: fecha ex en ${DIAS_A_LA_EX} días (${ex} · $ 6 por acción)`);
      await expect(aviso(r, "comision")).toHaveText("Comisión: 1,88 % de la orden; desde 2 acciones baja del 1 %");
      await expect(aviso(r, "historia")).toHaveText("Precio: a 2,4 % del máximo del año");
      await expect(aviso(r, "puntas")).toHaveText(`Puntas: compra $ 480, venta $ 495, diferencia $ 15 (3,08 %); pasa del 2 %${SIN_PRECIO_TRII}`);
      await expect(d.locator("[data-sin-avisos]"), "con avisos no sale «Sin avisos»").toHaveCount(0);

      // Medida de la vista principal (cada aviso y cada cifra): dentro de 375 a lo ancho y sin texto cortado.
      const medidas: Record<string, { top: number; bottom: number; left: number; right: number; alto: number; ancho: number }> = {};
      const fuera: string[] = [];
      const cortados: string[] = [];
      for (const [clave, el] of [
        ["sim", r.locator("[data-numero-simulacion]")],
        ...(await d.locator("[data-cifra]").evaluateAll((l) => l.map((x) => x.getAttribute("data-cifra") ?? ""))).map((c) => [`cifra-${c}`, d.locator(`[data-cifra="${c}"]`)] as const),
        ...claves.map((c) => [`aviso-${c}`, aviso(r, c ?? "")] as const),
      ] as const) {
        await expect(el.first()).toBeVisible();
        const c = await caja(el.first());
        medidas[clave] = c;
        if (!(c.left >= 0 && c.right <= VENTANA.width)) fuera.push(`${clave}: left ${c.left}, right ${c.right}`);
        cortados.push(...(await cortes(el.first())).map((m) => `${clave} → ${m}`));
      }
      const sobra = await desborde(page);
      guardarMedida(info, `4-avisos-vista-principal-${nombre}`, { medidas, desborde: sobra });
      expect(fuera, "cada aviso y cada cifra dentro de 375 a lo ancho").toEqual([]);
      expect(cortados, "ningún texto cortado (scroll mayor que su caja)").toEqual([]);
      expect(sobra, "sin desborde horizontal de la página").toBe(0);

      // «Ver detalle»: la línea de la 5 completa y dentro de 375, y las siete dentro de 375.
      const detalle = await abrirDetalle(r);
      const medidasDetalle: Record<string, { top: number; bottom: number; left: number; right: number; alto: number; ancho: number }> = {};
      const fueraDetalle: string[] = [];
      const cortadosDetalle: string[] = [];
      for (const clave of ORDEN_V3) {
        await expect(linea(detalle, clave)).toBeVisible();
        const c = await caja(linea(detalle, clave));
        medidasDetalle[clave] = c;
        if (!(c.left >= 0 && c.right <= VENTANA.width)) fueraDetalle.push(`${clave}: left ${c.left}, right ${c.right}`);
        cortadosDetalle.push(...(await cortes(linea(detalle, clave))).map((m) => `${clave} → ${m}`));
      }
      const textoHistoria = await texto(linea(detalle, "historia"));
      guardarMedida(info, `4-avisos-ver-detalle-${nombre}`, { medidas: medidasDetalle, desborde: await desborde(page), historia: textoHistoria });
      expect(textoHistoria, "la línea de la 5 en el detalle, entera").toMatch(/^Historia: máximo de 52 semanas \$ 500, mínimo \$ 300; el precio de la orden está a 2,4 % del máximo y a 62,67 % del mínimo · 364 cierres · media de 50 \$ [\d.,]+, media de 200 \$ [\d.,]+ · avisa a menos de 10 %$/);
      expect(fueraDetalle, "las ocho señales del detalle dentro de 375").toEqual([]);
      expect(cortadosDetalle, "ninguna línea del detalle cortada").toEqual([]);
      expect(await desborde(page), "sin desborde horizontal con el detalle abierto").toBe(0);
      for (const clave of ["dividendo", "comision", "historia", "puntas"] as const) await expect(linea(detalle, clave)).toHaveAttribute("data-aviso", "");

      // Contraste AA (4,5 : 1; 3 : 1 si el texto es grande) de todo lo visible de la zona, con el detalle abierto, y de los avisos en particular.
      const zona = await bajoAA(d);
      const soloAvisos = await bajoAA(d.locator("[data-avisos]"));
      guardarMedida(info, `4-avisos-contraste-AA-${nombre}`, { zona, avisos: soloAvisos });
      expect(soloAvisos.revisados, "los avisos tienen textos que medir").toBeGreaterThanOrEqual(4);
      expect(soloAvisos.fallos, `contraste AA de los avisos (${nombre})`).toEqual([]);
      expect(zona.revisados, "la zona de decisión tiene textos que medir").toBeGreaterThan(0);
      expect(zona.fallos, `contraste AA de la zona de decisión con el detalle abierto (${nombre})`).toEqual([]);

      await page.screenshot({ path: rutaCaptura(info, `4-avisos-pagina-completa-${nombre}`), fullPage: true });
      expect(await r.innerText()).not.toMatch(PROHIBIDAS);
    });

    test("criterio medible de la spec (l.70-75) con 4 avisos: sin bajar, en 375 × 667, se ven el número de la SIM, el total, el «para no perder», los avisos y el escenario", async ({ page }, info) => {
      await iniciarSesion(page, info, `e3b-cuatro-avisos-sin-bajar-${tema}`);
      const { r } = await simular(page, CUATRO_AVISOS);
      const d = r.locator("[data-decision]");
      const reservado = await llevarAlTope(page, r);
      const medidas: Record<string, { top: number; bottom: number; alto: number }> = {};
      const fallos: string[] = [];
      const cifras = await d.locator("[data-cifra]").evaluateAll((l) => l.map((x) => x.getAttribute("data-cifra") ?? ""));
      for (const [clave, el] of [
        ["sim", r.locator("[data-numero-simulacion]")],
        ...cifras.map((c) => [`cifra-${c}`, d.locator(`[data-cifra="${c}"]`)] as const),
        ...(["dividendo", "comision", "historia", "puntas"] as const).map((c) => [`aviso-${c}`, aviso(r, c)] as const),
      ] as const) {
        await expect(el.first()).toBeVisible();
        const c = await caja(el.first());
        medidas[clave] = { top: c.top, bottom: c.bottom, alto: c.alto };
        if (!(c.top >= 0 && c.bottom <= VENTANA.height)) fallos.push(`${clave}: top ${c.top}, bottom ${c.bottom} (la ventana mide ${VENTANA.height})`);
      }
      // B3: FICTG (cantidad 0) ya trae el escenario CON DATO (la corrida única lee la historia de la especie operada): lo medido arriba es la línea real. Para el caso más largo que el del boceto (un porcentaje de tres cifras
      // y un precio de siete) se mide además con ese texto puesto en el mismo elemento (solo en la página de la prueba; el producto no se toca).
      const escenario = d.locator('[data-cifra="escenario"]');
      const textoEscenario = await texto(escenario);
      expect(textoEscenario, "B3: el escenario real de FICTG, con dato").toMatch(/^Con la historia: (\d{1,2}|más de 99|menos de 1) % de estar sobre \$ [\d.,]+ en 3 meses$/);
      await page.screenshot({ path: rutaCaptura(info, `4-avisos-sin-bajar-${nombre}`) });
      const conDato = await escenario.evaluate((el) => {
        const antes = el.getBoundingClientRect();
        el.textContent = "Con la historia: más de 99 % de estar sobre $ 1.234.567 en 3 meses";
        const despues = el.getBoundingClientRect();
        return { top: Math.round(despues.top * 100) / 100, bottom: Math.round(despues.bottom * 100) / 100, alto: Math.round(despues.height * 100) / 100, altoAntes: Math.round(antes.height * 100) / 100, left: despues.left, right: despues.right };
      });
      if (!(conDato.bottom <= VENTANA.height)) fallos.push(`escenario con dato (simulado): bottom ${conDato.bottom} (la ventana mide ${VENTANA.height})`);
      guardarMedida(info, `4-avisos-sin-bajar-${nombre}`, { barrasFijas: reservado, cifrasQueSalen: cifras, medidas, textoEscenarioReal: textoEscenario, escenarioConDatoSimulado: conDato, fueraDeLaVentana: fallos });
      await page.screenshot({ path: rutaCaptura(info, `4-avisos-sin-bajar-escenario-con-dato-simulado-${nombre}`) });
      expect(fallos, "se ven sin bajar (top >= 0 y bottom <= 667)").toEqual([]);
    });
  });
}

// ---------------------------------------------------------------------------------------------------------------------------------------------------------------------
// 3 · la marca «escrito por Jelk» frente al precio PRELLENADO por Yahoo (al final: inserta una barra de Yahoo de FICTG, que las pruebas de arriba no deben ver)
// ---------------------------------------------------------------------------------------------------------------------------------------------------------------------
test.describe("E3b (a) · D1 · la marca «precio de trii escrito por Jelk»", () => {
  test.use({ viewport: VENTANA });
  const PRECIO_YAHOO = "455.5";
  const ROTULO = /^Yahoo, \d{2}:\d{2}; escriba el de trii si lo tiene$/;
  const diaBogota = (x: Date): string => new Date(x.getTime() - 5 * 3_600_000).toISOString().slice(0, 10);

  test.beforeEach(async () => {
    const ahora = new Date();
    // La barra de Yahoo cae en un minuto exacto (el puntero del pedido es «el instante UTC al minuto»).
    const instante = new Date(Math.floor((ahora.getTime() - 60_000) / 60_000) * 60_000);
    test.skip(diaBogota(instante) !== diaBogota(ahora), "justo pasada la medianoche de Bogotá: la barra sería de ayer");
    const db = baseE2E();
    const { id } = await db.instrumento.findFirstOrThrow({ where: { nemotecnico: NEMO_HISTORIA }, select: { id: true } });
    // La tabla es de solo inserción: la base e2e se siembra de cero en cada corrida.
    // El instante es único por especie y fuente: dos pruebas dentro del mismo minuto comparten la barra (skipDuplicates).
    await db.precioIntradia.createMany({ data: [{ instrumentoId: id, instante, precio: PRECIO_YAHOO, fuente: "yahoo", conRetraso: true, traidoEn: ahora }], skipDuplicates: true });
  });

  /** Elige FICTG y abre «Datos de trii»; devuelve el campo del precio actual. */
  async function prepararConYahoo(page: Page): Promise<Locator> {
    await page.goto("/operar");
    const s = seccion(page);
    await expect(s.getByRole("heading", { level: 2, name: "¿Y si…?" })).toBeVisible();
    const especie = s.getByLabel("Especie", { exact: true });
    await especie.selectOption({ label: await especie.locator("option").filter({ hasText: new RegExp(NEMO_HISTORIA) }).first().innerText() });
    await s.getByLabel("Cantidad de acciones", { exact: true }).fill("10");
    await s.getByLabel("Precio por acción ($)", { exact: true }).fill(PRECIO_TRII);
    await s.locator("details.op-sim-mas-datos > summary").click();
    return s.getByLabel(CAMPO_PRECIO_ACTUAL, { exact: true });
  }
  async function llenarPuntasYSimular(page: Page, compra: string, venta: string): Promise<{ pedido: Record<string, unknown>; respuesta: Record<string, unknown> }> {
    const s = seccion(page);
    await s.getByLabel("Punta de compra en trii ($, opcional)", { exact: true }).fill(compra);
    await s.getByLabel("Punta de venta en trii ($, opcional)", { exact: true }).fill(venta);
    await s.getByLabel("Hora de la punta (opcional, como 10:35)", { exact: true }).fill("10:35");
    const enviado = page.waitForRequest(esPedido);
    const recibida = page.waitForResponse(esSimularRespuesta);
    await simularSiguiendoElAviso(s);
    const pedido = JSON.parse((await enviado).postData() ?? "{}") as Record<string, unknown>;
    const r = await recibida;
    expect(r.status()).toBe(200);
    await expect(resultado(page).getByRole("heading", { level: 3, name: "Resultado de la simulación" })).toBeVisible();
    return { pedido, respuesta: (await r.json()) as Record<string, unknown> };
  }

  test("el precio PRELLENADO por Yahoo NO envía la marca (y sí el puntero de Yahoo): una punta sobre el límite de ese precio no da «límites de la banda» y la línea dice «sin precio de trii»", async ({ page }, info) => {
    const cuenta = await iniciarSesion(page, info, "e3b-marca-yahoo");
    const campo = await prepararConYahoo(page);
    await expect(campo, "el campo nace con el precio de Yahoo").toHaveValue("455,50");
    await expect(seccion(page).locator("#sim-yahoo")).toHaveText(ROTULO);
    // El límite de arriba del precio de Yahoo es 455,5 × 1,10 = 501,05: la punta de venta en 501 caería en él si el servidor tomara el precio prellenado por escrito.
    const { pedido } = await llenarPuntasYSimular(page, "490", "501");
    expect(pedido, "el prellenado no lleva la marca").not.toHaveProperty(MARCA);
    expect(pedido).toMatchObject({ precioActual: "455,50" });
    expect(pedido["instanteYahoo"], "el puntero a la barra de Yahoo sí viaja").toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:00\.000Z$/);
    const puntas = linea(await abrirDetalle(resultado(page)), "puntas");
    await expect(puntas).not.toHaveAttribute("data-estado", "SIN_DATO");
    expect(await texto(puntas)).toMatch(/ · sin precio de trii: no se revisó la banda$/);
    const fila = await filaDe(cuenta.email);
    expect(senalDeFila(fila, "puntas").valor).toMatchObject({ banda: "SIN_PRECIO_TRII" });
    expect(fila.entradas.recibidas).not.toHaveProperty(MARCA);
  });

  test("el precio ESCRITO por el dueño (aunque sea sobre el de Yahoo) envía la marca «SI» y NO el puntero de Yahoo: la misma punta ($ 495) sí cae en el límite del precio escrito", async ({ page }, info) => {
    const cuenta = await iniciarSesion(page, info, "e3b-marca-escrito");
    const campo = await prepararConYahoo(page);
    await expect(campo).toHaveValue("455,50");
    await campo.fill(PRECIO_TRII);
    await expect(seccion(page).locator("#sim-yahoo"), "al escribir, el rótulo de Yahoo sale").toHaveCount(0);
    const { pedido } = await llenarPuntasYSimular(page, "490", "495");
    expect(pedido).toMatchObject({ precioActual: PRECIO_TRII, [MARCA]: "SI" });
    expect(pedido, "lo escrito manda y no lleva puntero de Yahoo").not.toHaveProperty("instanteYahoo");
    const detalle = await abrirDetalle(resultado(page));
    await expect(linea(detalle, "puntas")).toHaveAttribute("data-estado", "SIN_DATO");
    expect(await texto(detalle.locator("[data-sin-dato]"))).toContain(`puntas, ${LIMITES}`);
    expect(senalDeFila(await filaDe(cuenta.email), "puntas")).toMatchObject({ estado: "SIN_DATO", motivoSinDato: "LIMITES_DE_BANDA" });
  });

  test("control (respaldo descartado): el precio llega escrito pero SIN la marca (se la quita la red) y la banda no se revisa; la regla «hay precio y no hay puntero de Yahoo» no cuenta", async ({ page }, info) => {
    const cuenta = await iniciarSesion(page, info, "e3b-marca-quitada");
    const campo = await prepararConYahoo(page);
    await campo.fill(PRECIO_TRII);
    await page.route("**/api/operar/simular", async (ruta) => {
      const cuerpo = JSON.parse(ruta.request().postData() ?? "{}") as Record<string, unknown>;
      delete cuerpo[MARCA];
      await ruta.continue({ postData: JSON.stringify(cuerpo) });
    });
    // Lo que sale del navegador lleva la marca; la ruta la quita antes de llegar al servidor: lo que cuenta es lo que recibe el servidor (la fila guarda `recibidas`).
    const { respuesta } = await llenarPuntasYSimular(page, "490", "495");
    expect((respuesta["senales"] as { lista: { clave: string; estado: string }[] }).lista.find((x) => x.clave === "puntas")?.estado, "sin marca, la punta en el límite NO se descarta").not.toBe("SIN_DATO");
    const puntas = linea(await abrirDetalle(resultado(page)), "puntas");
    expect(await texto(puntas)).toMatch(/ · sin precio de trii: no se revisó la banda$/);
    const fila = await filaDe(cuenta.email);
    expect(fila.entradas.recibidas, "el servidor guardó lo que recibió: precio sí, marca no").toMatchObject({ precioActual: PRECIO_TRII });
    expect(fila.entradas.recibidas).not.toHaveProperty(MARCA);
    expect(senalDeFila(fila, "puntas").valor).toMatchObject({ banda: "SIN_PRECIO_TRII" });
  });

  test("control (la marca con el puntero de Yahoo no cuenta): el precio PRELLENADO por Yahoo llega con la marca «SI» inyectada por la red y el servidor la ignora: el pedido sigue válido, una punta en $ 501 (sobre el límite del precio de Yahoo) no da «límites de la banda» y la banda sale sin precio de trii", async ({ page }, info) => {
    const cuenta = await iniciarSesion(page, info, "e3b-marca-con-yahoo");
    const campo = await prepararConYahoo(page);
    await expect(campo, "el campo nace con el precio de Yahoo").toHaveValue("455,50");
    let llego: Record<string, unknown> = {};
    await page.route("**/api/operar/simular", async (ruta) => {
      const cuerpo = JSON.parse(ruta.request().postData() ?? "{}") as Record<string, unknown>;
      cuerpo[MARCA] = "SI";
      llego = cuerpo;
      await ruta.continue({ postData: JSON.stringify(cuerpo) });
    });
    // El límite de arriba del precio de Yahoo es 455,5 × 1,10 = 501,05: la punta de venta en 501 caería en él si el servidor contara la marca junto con el puntero de Yahoo.
    const { respuesta } = await llenarPuntasYSimular(page, "490", "501");
    expect(llego, "lo que recibió el servidor trae a la vez la marca y el puntero de Yahoo").toMatchObject({ precioActual: "455,50", [MARCA]: "SI" });
    expect(llego["instanteYahoo"]).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:00\.000Z$/);
    expect((respuesta["senales"] as { lista: { clave: string; estado: string }[] }).lista.find((x) => x.clave === "puntas")?.estado, "el pedido sigue válido y la banda no descarta la punta").not.toBe("SIN_DATO");
    const puntas = linea(await abrirDetalle(resultado(page)), "puntas");
    await expect(puntas).not.toHaveAttribute("data-estado", "SIN_DATO");
    expect(await texto(puntas)).toMatch(/ · sin precio de trii: no se revisó la banda$/);
    expect(await texto(resultado(page))).not.toContain(LIMITES);
    const fila = await filaDe(cuenta.email);
    expect(senalDeFila(fila, "puntas").valor).toMatchObject({ banda: "SIN_PRECIO_TRII" });
    expect(fila.entradas.recibidas, "la fila no guarda la marca cuando llegó el puntero de Yahoo").not.toHaveProperty(MARCA);
  });
});
