/**
 * E2E de E3b (a) · A5 · lo que el spec de 375 × 667 con 4 avisos (zz-operar-senales-e3b) dejó sin medir: la VENTA con los 4 avisos y el escenario a 3 meses con dato REAL.
 * Va al final del orden alfabético a propósito («zzzzz-»): su especie, FICTV, tiene 10 acciones vivas y valora el portafolio (tests/e2e/sembrar-senales-e2.ts, `sembrarSenalesE3bVenta`); las demás de E3b quedan en cero.
 * B3 (señal 8, un solo motor): el escenario a 3 meses ya no depende de las acciones vivas. Antes la causa del «Con la historia, a 3 meses: sin dato» de FICTG era que el motor del escenario leía la historia de las posiciones VIVAS
 * (`leerEntradas` + `sinCierres`, SIN_CIERRES en src/operar/decision/escenarios-especie.ts) y FICTG tiene cantidad 0. Ahora la corrida única lee la historia de la especie OPERADA (src/operar/senales-servidor/leer-escenarios.ts, cantidad 0 incluida):
 * FICTG (364 cierres) y FICTV (los mismos cierres y 10 acciones) dan el escenario con dato; la primera prueba cruza las dos.
 * Las medidas salen por consola («MEDIDA-375x667 …») y, con E2E_CAPTURAS_DIR, en esa carpeta junto con las capturas.
 */
import { expect, type Locator } from "@playwright/test";
import { fecha } from "../../src/app/tablero/formato";
import { sumarDias } from "../../src/plan/fechas";
import { hoyDelE2E } from "./base";
import { bajoAA } from "./contraste-aa";
import { baseE2E, cerrarBaseE2E } from "./cuentas";
import { abrirDetalle, aviso, caja, cortes, desborde, guardarMedida, linea, ORDEN_V3, type Orden, PROHIBIDAS, rutaCaptura, simular, VENTANA } from "./apoyo/senales-e3b";
import { llevarAlTope } from "./primera-pantalla";
import { DIAS_A_LA_EX, NEMO_HISTORIA, NEMO_VENTA, sembrarSenalesE2, sembrarSenalesE3b, sembrarSenalesE3bVenta } from "./sembrar-senales-e2";
import { iniciarSesion, test } from "./sesion";
import { sembrarTarifaAV } from "./tarifa-av";
import { sembrarTarifaTrii } from "./tarifa-trii";

const SIN_PRECIO_TRII = " · sin precio de trii: no se revisó la banda";
const PUNTAS = { compra: "480", venta: "495" } as const;
/** Una acción de FICTV (o de FICTG) a $ 488, como en los 4 avisos de la compra: la comisión mínima pasa del 1 %, la ex es a 8 días, el precio queda a 2,4 % del máximo y las puntas pasan del 2 %. */
const COMPRA: Orden = { especie: new RegExp(NEMO_VENTA), lado: "COMPRAR", cantidad: "1", precio: "488", punta: PUNTAS };
const VENTA: Orden = { especie: new RegExp(NEMO_VENTA), lado: "VENDER", cantidad: "1", precio: "488", punta: PUNTAS };
const CLAVES_AVISOS = ["dividendo", "comision", "historia", "puntas"] as const;

test.beforeAll(async () => {
  const db = baseE2E();
  await sembrarTarifaTrii();
  await sembrarTarifaAV();
  await sembrarSenalesE2(db);
  await sembrarSenalesE3b(db);
  await sembrarSenalesE3bVenta(db);
});
test.afterAll(async () => { await cerrarBaseE2E(); });

type Caja = { top: number; bottom: number; left: number; right: number; alto: number; ancho: number };
const textoDe = async (l: Locator): Promise<string> => (await l.innerText()).replace(/\s+/g, " ").trim();

test.describe("E3b (a) · el escenario a 3 meses y la posición viva", () => {
  test.use({ viewport: VENTANA });

  test("B3 · el escenario a 3 meses con dato NO depende de las acciones vivas: FICTG (cantidad 0) y FICTV (10 acciones, los mismos cierres) lo dan con dato; en la venta de FICTV también", async ({ page }, info) => {
    await iniciarSesion(page, info, "e3b-causa-sin-dato");
    const sin = await simular(page, { ...COMPRA, especie: new RegExp(NEMO_HISTORIA) });
    expect(await textoDe(sin.r.locator('[data-decision] [data-cifra="escenario"]')), "FICTG: 364 cierres y cantidad 0: con dato desde B3").toMatch(/^Con la historia: (\d{1,2}|más de 99|menos de 1) % de estar sobre \$ [\d.,]+ en 3 meses$/);

    const con = await simular(page, COMPRA);
    expect(await textoDe(con.r.locator('[data-decision] [data-cifra="escenario"]')), "FICTV: los mismos cierres y 10 acciones vivas").toMatch(/^Con la historia: (\d{1,2}|más de 99|menos de 1) % de estar sobre \$ [\d.,]+ en 3 meses$/);

    const venta = await simular(page, VENTA);
    expect(await textoDe(venta.r.locator('[data-decision] [data-cifra="escenario"]'))).toMatch(/^Si espera 3 meses: (\d{1,2}|más de 99|menos de 1) % de recibir más que hoy \(\$ [\d.,]+\)$/);
  });
});

for (const tema of ["light", "dark"] as const) {
  const nombre = tema === "light" ? "claro" : "oscuro";

  test.describe(`E3b (a) · 375 × 667 · FICTV · ${nombre}`, () => {
    test.use({ viewport: VENTANA, colorScheme: tema });

    test("COMPRA con los 4 avisos y el escenario a 3 meses con dato REAL: todo se ve sin bajar, cada línea medida", async ({ page }, info) => {
      await iniciarSesion(page, info, `e3b-venta-compra-${tema}`);
      const { r } = await simular(page, COMPRA);
      const d = r.locator("[data-decision]");
      expect(await d.locator("[data-avisos] > [data-aviso]").evaluateAll((l) => l.map((x) => x.getAttribute("data-aviso")))).toEqual([...CLAVES_AVISOS]);
      const reservado = await llevarAlTope(page, r);
      const cifras = await d.locator("[data-cifra]").evaluateAll((l) => l.map((x) => x.getAttribute("data-cifra") ?? ""));
      expect(cifras).toEqual(["paga", "desglose", "no-perder", "escenario"]);
      const escenario = await textoDe(d.locator('[data-cifra="escenario"]'));
      expect(escenario, "el escenario con dato real").toMatch(/^Con la historia: (\d{1,2}|más de 99|menos de 1) % de estar sobre \$ [\d.,]+ en 3 meses$/);
      await medirSinBajar(page, info, `compra-4-avisos-con-dato-real-${nombre}`, r, cifras, reservado, { escenario });
    });

    test("VENTA con los 4 avisos a 375 × 667: textos, orden, cada línea sin bajar y dentro de 375, sin cortes, contraste AA y «Ver detalle»", async ({ page }, info) => {
      await iniciarSesion(page, info, `e3b-venta-venta-${tema}`);
      const { r } = await simular(page, VENTA);
      const d = r.locator("[data-decision]");

      // Los cuatro avisos de la venta, en el orden de las señales, con sus textos autorizados (el del dividendo trae «si vende antes, no lo recibe»).
      expect(await d.locator("[data-avisos] > [data-aviso]").evaluateAll((l) => l.map((x) => x.getAttribute("data-aviso"))), "los cuatro avisos, en el orden de las señales").toEqual([...CLAVES_AVISOS]);
      const ex = fecha(sumarDias(hoyDelE2E(), DIAS_A_LA_EX).toISOString().slice(0, 10));
      await expect(aviso(r, "dividendo")).toHaveText(`Dividendo: fecha ex en ${DIAS_A_LA_EX} días (${ex} · $ 6 por acción); si vende antes, no lo recibe`);
      await expect(aviso(r, "comision")).toHaveText(/^Comisión: \d,\d{2} % de la orden; desde \d+ acciones baja del 1 %$/);
      await expect(aviso(r, "historia")).toHaveText("Precio: a 2,4 % del máximo del año");
      await expect(aviso(r, "puntas")).toHaveText(`Puntas: compra $ 480, venta $ 495, diferencia $ 15 (3,08 %); pasa del 2 %${SIN_PRECIO_TRII}`);
      await expect(d.locator("[data-sin-avisos]"), "con avisos no sale «Sin avisos»").toHaveCount(0);

      // La vista principal: dentro de 375 a lo ancho y sin texto cortado.
      const cifras = await d.locator("[data-cifra]").evaluateAll((l) => l.map((x) => x.getAttribute("data-cifra") ?? ""));
      expect(cifras, "las cifras de una venta").toEqual(["recibe", "ganancia", "escenario"]);
      const escenario = await textoDe(d.locator('[data-cifra="escenario"]'));
      expect(escenario, "el escenario de la venta con dato real").toMatch(/^Si espera 3 meses: (\d{1,2}|más de 99|menos de 1) % de recibir más que hoy \(\$ [\d.,]+\)$/);
      // B5 · la referencia de la 8 y «Recibe» son la MISMA cifra (la venta con comisión de centavos: un acuerdo a centavos, no «sin dato»).
      const recibe = await textoDe(d.locator('[data-cifra="recibe"]'));
      const montoRecibe = /\$ ([\d.,]+)/.exec(recibe)?.[1];
      expect(montoRecibe, "«Recibe» trae su monto").toBeTruthy();
      expect(escenario, "B5: el $ del escenario es el de «Recibe»").toContain(`($ ${montoRecibe})`);
      const cortados: string[] = [];
      for (const [clave, el] of [
        ["sim", r.locator("[data-numero-simulacion]")],
        ...cifras.map((c) => [`cifra-${c}`, d.locator(`[data-cifra="${c}"]`)] as const),
        ...CLAVES_AVISOS.map((c) => [`aviso-${c}`, aviso(r, c)] as const),
      ] as const) {
        await expect(el.first()).toBeVisible();
        cortados.push(...(await cortes(el.first())).map((m) => `${clave} → ${m}`));
      }
      expect(cortados, "ningún texto cortado").toEqual([]);
      expect(await desborde(page), "sin desborde horizontal").toBe(0);

      // El criterio medible (spec §1b, l.70-75), sin bajar, con la venta: se miden todas las líneas con la ventana de 667.
      const reservado = await llevarAlTope(page, r);
      await medirSinBajar(page, info, `venta-4-avisos-${nombre}`, r, cifras, reservado, { escenario });

      // «Ver detalle»: las ocho (la 3 «Para no perder» y la 4 con su valor) dentro de 375, la de la 5 completa.
      const detalle = await abrirDetalle(r);
      const medidasDetalle: Record<string, Caja> = {};
      const fueraDetalle: string[] = [];
      const cortadosDetalle: string[] = [];
      for (const clave of ORDEN_V3) {
        await expect(linea(detalle, clave)).toBeVisible();
        const c = await caja(linea(detalle, clave));
        medidasDetalle[clave] = c;
        if (!(c.left >= 0 && c.right <= VENTANA.width)) fueraDetalle.push(`${clave}: left ${c.left}, right ${c.right}`);
        cortadosDetalle.push(...(await cortes(linea(detalle, clave))).map((m) => `${clave} → ${m}`));
      }
      guardarMedida(info, `venta-4-avisos-ver-detalle-${nombre}`, { medidas: medidasDetalle, desborde: await desborde(page), historia: await textoDe(linea(detalle, "historia")), dividendo: await textoDe(linea(detalle, "dividendo")), ganancia: await textoDe(linea(detalle, "ganancia-real")) });
      expect(fueraDetalle, "las ocho del detalle dentro de 375").toEqual([]);
      expect(cortadosDetalle, "ninguna línea del detalle cortada").toEqual([]);
      for (const clave of CLAVES_AVISOS) await expect(linea(detalle, clave)).toHaveAttribute("data-aviso", "");
      expect(await textoDe(linea(detalle, "dividendo")), "el detalle del dividendo de una venta").toContain("Si vende antes de la fecha ex, no lo recibe.");

      const zona = await bajoAA(d);
      const soloAvisos = await bajoAA(d.locator("[data-avisos]"));
      guardarMedida(info, `venta-4-avisos-contraste-AA-${nombre}`, { zona, avisos: soloAvisos });
      expect(soloAvisos.revisados).toBeGreaterThanOrEqual(4);
      expect(soloAvisos.fallos, `contraste AA de los avisos (${nombre})`).toEqual([]);
      expect(zona.fallos, `contraste AA de la zona de decisión con el detalle abierto (${nombre})`).toEqual([]);
      await page.screenshot({ path: rutaCaptura(info, `venta-4-avisos-pagina-completa-${nombre}`), fullPage: true });
      expect(await r.innerText()).not.toMatch(PROHIBIDAS);
    });
  });
}

/** Con la vista principal ya al tope: la caja de cada línea (número de SIM, cifras y avisos), la captura y la comprobación de que ninguna pasa de la altura de la ventana. */
async function medirSinBajar(
  page: import("@playwright/test").Page, info: import("@playwright/test").TestInfo, nombre: string, r: Locator, cifras: readonly string[], reservado: number, extra: Record<string, string>,
): Promise<void> {
  const d = r.locator("[data-decision]");
  const medidas: Record<string, Pick<Caja, "top" | "bottom" | "alto" | "left" | "right">> = {};
  const fallos: string[] = [];
  for (const [clave, el] of [
    ["sim", r.locator("[data-numero-simulacion]")],
    ...cifras.map((c) => [`cifra-${c}`, d.locator(`[data-cifra="${c}"]`)] as const),
    ...CLAVES_AVISOS.map((c) => [`aviso-${c}`, aviso(r, c)] as const),
  ] as const) {
    await expect(el.first()).toBeVisible();
    const c = await caja(el.first());
    medidas[clave] = { top: c.top, bottom: c.bottom, alto: c.alto, left: c.left, right: c.right };
    if (!(c.top >= 0 && c.bottom <= VENTANA.height)) fallos.push(`${clave}: top ${c.top}, bottom ${c.bottom} (la ventana mide ${VENTANA.height})`);
    if (!(c.left >= 0 && c.right <= VENTANA.width)) fallos.push(`${clave}: left ${c.left}, right ${c.right} (la ventana mide ${VENTANA.width})`);
  }
  await page.screenshot({ path: rutaCaptura(info, nombre) });
  guardarMedida(info, nombre, { barrasFijas: reservado, cifras, medidas, ...extra, fueraDeLaVentana: fallos });
  expect(fallos, "se ven sin bajar (top >= 0, bottom <= 667, dentro de 375)").toEqual([]);
}
