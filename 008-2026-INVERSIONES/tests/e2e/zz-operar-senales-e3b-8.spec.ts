/**
 * E2E de B5 · la señal 8 «escenarios» EN PANTALLA (D-039, spec §1b punto 5 y señal 8), con datos inventados y SIN tocar las especies de los otros specs.
 * Siembra: `sembrarSenalesE3b8` (tests/e2e/sembrar-senales-e2.ts) con días HÁBILES reales (lunes a viernes sin los festivos del calendario de la base e2e):
 *  - FICTW · 330 hábiles: pasa el mínimo de 1, 3 y 6 meses y NO el de 12 (el plazo de 12 meses sale INSUFICIENTE); 4 avisos como FICTG; 0 acciones.
 *  - FICTY · 530 hábiles: los 4 plazos con dato; 0 acciones.
 *  - FICTQ · la de E3b, 2 cierres: la 8 sale SIN_DATO.
 * Lo que se mira (todo desde la pantalla y desde la respuesta del servidor):
 *  1. FICTW: la línea principal sale de la 8 (el % y el $ son los del plazo de 3 meses del detalle, y el $ es el «Para no perder» de la señal 3); el detalle trae UNA línea con los plazos 1, 3, 6 y 12 en ese orden,
 *     «· Informativa» al final y el 12 con «historia insuficiente (N de 500 cierres)» (N sale del dato, en rango); la sección «Probabilidad» dice lo mismo que el detalle y no inventa mediana a 12 meses.
 *  2. FICTY: los 4 plazos con dato y la sección con una fila por plazo; con un precio muy por debajo del de hoy, el «más de 99 %» real.
 *  3. FICTQ: «sin dato» a la vista, «Escenarios: sin dato» en el detalle y el motivo al final.
 *  4. A 375 × 667, claro y oscuro: 4 avisos + el escenario con dato real, cada línea dentro de 375, sin cortes, sin bajar; contraste AA con el medidor existente, cerrado y con el detalle abierto; el «más de 99 %» real.
 * Va antes que zz-operar-senales-e3b (orden alfabético: «-» antes que «.»). Evita FICTX, FICTZ y FICTR (las de otros frentes).
 */
import { expect, type Locator, type Page, type TestInfo } from "@playwright/test";
import { MINIMO_CIERRES_ESCENARIOS } from "../../src/operar/senales/minimo-cierres";
import { bajoAA } from "./contraste-aa";
import { baseE2E, cerrarBaseE2E } from "./cuentas";
import { abrirDetalle, aviso, caja, cortes, desborde, guardarMedida, linea, type Orden, principal, PROHIBIDAS, rutaCaptura, simular, texto, VENTANA } from "./apoyo/senales-e3b";
import { llevarAlTope } from "./primera-pantalla";
import {
  HABILES_FICTW, HABILES_FICTY, NEMO_OCHO_12_INSUFICIENTE, NEMO_OCHO_COMPLETA, NEMO_POCA_HISTORIA, sembrarSenalesE2, sembrarSenalesE3b, sembrarSenalesE3b8,
} from "./sembrar-senales-e2";
import { iniciarSesion, test } from "./sesion";
import { sembrarTarifaAV } from "./tarifa-av";
import { sembrarTarifaTrii } from "./tarifa-trii";

const PUNTAS = { compra: "480", venta: "495" } as const;
const CLAVES_AVISOS = ["dividendo", "comision", "historia", "puntas"] as const;
const PCT = String.raw`(?:\d{1,2}|más de 99|menos de 1) %`;
const MONTO = String.raw`\$ [\d.,]+`;
const MIN_12 = MINIMO_CIERRES_ESCENARIOS[12];
const MIN_3 = MINIMO_CIERRES_ESCENARIOS[3];
/** FICTW a $ 488 con puntas: 4 avisos a la vez y la 8 con dato a 1, 3 y 6 meses. */
const FICTW_4_AVISOS: Orden = { especie: new RegExp(NEMO_OCHO_12_INSUFICIENTE), lado: "COMPRAR", cantidad: "1", precio: "488", punta: PUNTAS };
const FICTY_CARA: Orden = { especie: new RegExp(NEMO_OCHO_COMPLETA), lado: "COMPRAR", cantidad: "1", precio: "488" };
/** FICTY a $ 300 (muy por debajo de sus cierres de $ 400 a $ 500): el equilibrio queda tan abajo que la probabilidad de estar sobre él pasa de 99 %. */
const FICTY_BARATA: Orden = { especie: new RegExp(NEMO_OCHO_COMPLETA), lado: "COMPRAR", cantidad: "1", precio: "300" };
const FICTQ_POCA: Orden = { especie: new RegExp(NEMO_POCA_HISTORIA), lado: "COMPRAR", cantidad: "1", precio: "400" };

test.beforeAll(async () => {
  const db = baseE2E();
  await sembrarTarifaTrii();
  await sembrarTarifaAV();
  await sembrarSenalesE2(db);
  await sembrarSenalesE3b(db);
  await sembrarSenalesE3b8(db);
});
test.afterAll(async () => { await cerrarBaseE2E(); });

interface PlazoDeRespuesta { readonly meses: number; readonly estado: string; readonly probabilidadPct?: string; readonly p5?: string; readonly cierres?: number; readonly minimo?: number; readonly motivo?: string }
interface OchoDeRespuesta { readonly clave: string; readonly estado: string; readonly motivoSinDato: string | null; readonly umbral: unknown; readonly valor: { readonly lado: string; readonly referencia: string; readonly plazos: readonly PlazoDeRespuesta[] } | null }

/** La 8 tal como la devuelve el servidor (`senales.lista`, la última). */
function ochoDe(respuesta: Record<string, unknown>): OchoDeRespuesta {
  const lista = (respuesta["senales"] as { lista: OchoDeRespuesta[] }).lista;
  expect(lista.at(-1)?.clave, "la 8 va al final de la lista").toBe("escenarios");
  return lista.at(-1)!;
}
const textoDe = async (l: Locator): Promise<string> => (await l.innerText()).replace(/\s+/g, " ").trim();
/** Las partes de la línea de la 8 en el detalle, separadas por « · » (la primera lleva el título y la referencia; la última, «Informativa»). */
const partesDe = (t: string): string[] => t.split(" · ");
const filasDeProbabilidad = async (r: Locator): Promise<string[]> => r.locator('[data-seccion="probabilidad"] li').evaluateAll((l) => l.map((x) => (x.textContent ?? "").replace(/\s+/g, " ").trim()));

test.describe("B5 · la señal 8 «escenarios» en pantalla (funcional)", () => {
  test.use({ viewport: VENTANA });

  test("FICTW (330 hábiles): la línea principal sale de la 8; el detalle trae los plazos 1, 3, 6 y 12 en orden con el 12 INSUFICIENTE y «Informativa»; la sección dice lo mismo", async ({ page }, info) => {
    await iniciarSesion(page, info, "e3b-8-fictw");
    const { r, respuesta } = await simular(page, FICTW_4_AVISOS);
    const d = r.locator("[data-decision]");

    // La respuesta: la 8 informativa, sin umbral, con los 4 plazos en orden y el último insuficiente con sus cierres y su mínimo (de los datos).
    const ocho = ochoDe(respuesta);
    expect(ocho.estado).toBe("INFORMATIVA");
    expect(ocho.umbral, "la 8 no trae umbral").toBeNull();
    expect(ocho.valor?.lado).toBe("COMPRA");
    const plazos = ocho.valor!.plazos;
    expect(plazos.map((p) => p.meses), "plazos en el orden 1, 3, 6, 12").toEqual([1, 3, 6, 12]);
    expect(plazos.map((p) => p.estado)).toEqual(["OK", "OK", "OK", "INSUFICIENTE"]);
    const doce = plazos[3]!;
    expect(doce.minimo, "el mínimo de 12 meses viene del módulo hoja").toBe(MIN_12);
    expect(doce.cierres!, `los cierres de FICTW (${HABILES_FICTW} hábiles sembrados)`).toBeGreaterThanOrEqual(HABILES_FICTW - 12);
    expect(doce.cierres!).toBeLessThanOrEqual(HABILES_FICTW);
    expect(doce.cierres!).toBeLessThan(MIN_12);

    // La línea principal: viene de la 8 (3 meses).
    const principalOcho = await textoDe(d.locator('[data-cifra="escenario"]'));
    const m = new RegExp(`^Con la historia: (${PCT}) de estar sobre (${MONTO}) en 3 meses$`).exec(principalOcho);
    expect(m, `la línea principal de la compra: «${principalOcho}»`).not.toBeNull();
    const [, pctPrincipal, montoPrincipal] = m!;
    expect(await textoDe(d.locator('[data-cifra="no-perder"]')), "el $ de la 8 es el «Para no perder» de la señal 3").toContain(montoPrincipal!);

    // El detalle: UNA línea, los plazos en orden, el 12 insuficiente con N salido del dato y «Informativa» al final.
    const detalle = await abrirDetalle(r);
    const ochoDetalle = linea(detalle, "escenarios");
    await expect(ochoDetalle).toHaveAttribute("data-estado", "INFORMATIVA");
    await expect(detalle.locator('li[data-senal="escenarios"]')).toHaveCount(1);
    const t = await texto(ochoDetalle);
    const SIGNO = String.raw`en el 5 % de los casos más bajos, (?:pérdida de ${MONTO}|ganancia de ${MONTO}|sin ganancia ni pérdida)`;
    expect(t, "el detalle de la 8, una línea con sus cuatro plazos").toMatch(new RegExp(
      `^Escenarios: probabilidad de estar sobre ${MONTO} · 1 mes: ${PCT}; ${SIGNO} · 3 meses: ${PCT}; ${SIGNO} · 6 meses: ${PCT}; ${SIGNO} · 12 meses: historia insuficiente \\((\\d+) de ${MIN_12} cierres\\) · Informativa$`,
    ));
    const partes = partesDe(t);
    expect(partes.map((p) => /^(\d+) mes/.exec(p)?.[1] ?? null).filter((x) => x !== null), "orden de los plazos en el texto").toEqual(["1", "3", "6", "12"]);
    expect(partes.at(-1)).toBe("Informativa");
    const nDetalle = Number(/historia insuficiente \((\d+) de/.exec(t)![1]);
    expect(nDetalle, "el N del texto es el de la respuesta").toBe(doce.cierres);
    // El signo en palabras de cada «5 % de los casos más bajos» es el del p5 de la respuesta (negativo = pérdida, positivo = ganancia, cero = «sin ganancia ni pérdida»).
    for (const p of plazos.filter((x) => x.estado === "OK")) {
      const parte = partes.find((x) => x.startsWith(p.meses === 1 ? "1 mes:" : `${p.meses} meses:`))!;
      const p5 = Number(p.p5);
      const dice = p5 < 0 ? "pérdida de" : p5 > 0 ? "ganancia de" : "sin ganancia ni pérdida";
      expect(parte, `${p.meses} meses: p5 ${p.p5} se dice «${dice}»`).toContain(`casos más bajos, ${dice}`);
    }
    // El 3 meses del detalle repite la línea principal.
    const tres = partes.find((p) => p.startsWith("3 meses:"))!;
    expect(tres.startsWith(`3 meses: ${pctPrincipal}`), "el 3 meses del detalle es el % de la línea principal").toBe(true);
    expect(partes[0], "la referencia del detalle es la de la línea principal").toContain(montoPrincipal!);
    expect(t, "sin juicio sobre el resultado").not.toMatch(/\b(peor|mejor)\b/i);
    expect(t).not.toMatch(PROHIBIDAS);
    // Con la 8 con dato y las otras señales con dato, la línea «Sin dato» a la vista no sale.
    await expect(principal(r), "con la 8 con dato no sale «Sin dato» a la vista").toHaveCount(0);

    // La sección «Probabilidad» toma el % de la 8 con el mismo formato y en el plazo insuficiente dice lo mismo que el detalle (sin mediana ni rango inventados).
    const filas = await filasDeProbabilidad(r);
    guardarMedida(info, "8-textos-fictw", { principal: principalOcho, detalle: t, filasDeProbabilidad: filas.join(" || ") });
    const fila = (meses: string) => filas.find((f) => f.startsWith(`${meses}:`) || f.startsWith(`${meses} `));
    expect(filas.length, `filas de la sección: ${JSON.stringify(filas)}`).toBeGreaterThanOrEqual(4);
    expect(fila("3 meses"), "el % de la fila de 3 meses es el de la 8").toContain(pctPrincipal!);
    expect(fila("12 meses"), "12 meses insuficiente en la sección").toContain(`historia insuficiente (${nDetalle} de ${MIN_12} cierres)`);
    expect(fila("12 meses"), "sin mediana a 12 meses").not.toMatch(/mediana|rango/);
    expect(fila("3 meses"), "con mediana a 3 meses").toMatch(/mediana/);
    expect(filas.find((f) => f.startsWith("Escenario malo, 12 meses")), "sin «Escenario malo» en el plazo insuficiente").toBeUndefined();
    expect(filas.find((f) => f.startsWith("Escenario malo, 3 meses")), "con «Escenario malo» a 3 meses").toBeDefined();
  });

  test("FICTY (530 hábiles): los 4 plazos con dato, la sección con una fila por plazo y el mismo % que la 8 en cada una", async ({ page }, info) => {
    await iniciarSesion(page, info, "e3b-8-ficty");
    const { r, respuesta } = await simular(page, FICTY_CARA);
    const ocho = ochoDe(respuesta);
    expect(ocho.estado).toBe("INFORMATIVA");
    const plazos = ocho.valor!.plazos;
    expect(plazos.map((p) => `${p.meses}:${p.estado}`), "con 530 hábiles los 4 plazos con dato").toEqual(["1:OK", "3:OK", "6:OK", "12:OK"]);

    const detalle = await abrirDetalle(r);
    const t = await texto(linea(detalle, "escenarios"));
    expect(t).not.toMatch(/historia insuficiente/);
    expect(t.match(/en el 5 % de los casos más bajos/g)?.length, "un 5 % por cada plazo").toBe(4);
    expect(partesDe(t).filter((p) => /^\d+ mes/.test(p)).map((p) => p.split(":")[0]), "los plazos, en orden").toEqual(["1 mes", "3 meses", "6 meses", "12 meses"]);

    const principalOcho = await textoDe(r.locator('[data-decision] [data-cifra="escenario"]'));
    const pct3 = new RegExp(`^Con la historia: (${PCT}) de estar sobre`).exec(principalOcho)?.[1];
    expect(pct3, `principal: «${principalOcho}»`).toBeTruthy();
    const filas = await filasDeProbabilidad(r);
    expect(filas.filter((f) => /^(1 mes|3 meses|6 meses|12 meses)/.test(f)), `filas: ${JSON.stringify(filas)}`).toHaveLength(4);
    for (const f of filas.filter((x) => /^(1 mes|3 meses|6 meses|12 meses)/.test(x))) expect(f, "cada fila de la sección con mediana y rango").toMatch(/mediana/);
    expect(filas.find((f) => f.startsWith("3 meses")), "la fila de 3 meses y la principal dicen lo mismo").toContain(pct3!);
  });

  test("FICTY a $ 300: la línea principal dice «más de 99 %» (real, sin simular el texto) y la sección y el detalle dicen lo mismo", async ({ page }, info) => {
    await iniciarSesion(page, info, "e3b-8-mas-de-99");
    const { r, respuesta } = await simular(page, FICTY_BARATA);
    const principalOcho = await textoDe(r.locator('[data-decision] [data-cifra="escenario"]'));
    expect(principalOcho, "con el equilibrio muy abajo, más de 99 %").toMatch(new RegExp(`^Con la historia: más de 99 % de estar sobre ${MONTO} en 3 meses$`));
    const probabilidad = ochoDe(respuesta).valor!.plazos.find((p) => p.meses === 3)!.probabilidadPct!;
    expect(Number(probabilidad), "el valor crudo pasa de 99,5").toBeGreaterThanOrEqual(99.5);
    const detalle = await abrirDetalle(r);
    expect(await texto(linea(detalle, "escenarios")), "el detalle repite «más de 99 %» a 3 meses").toContain("3 meses: más de 99 %");
    expect((await filasDeProbabilidad(r)).find((f) => f.startsWith("3 meses")), "la sección, también").toContain("más de 99 %");
  });

  test("FICTQ (2 cierres): «sin dato» a la vista, «Escenarios: sin dato» en el detalle y el motivo propio al final", async ({ page }, info) => {
    await iniciarSesion(page, info, "e3b-8-fictq");
    const { r, respuesta } = await simular(page, FICTQ_POCA);
    const ocho = ochoDe(respuesta);
    expect(ocho.estado).toBe("SIN_DATO");
    expect(ocho.valor, "una señal sin dato no trae valor").toBeNull();
    expect(["HISTORIA_INSUFICIENTE", "SIN_CIERRES"], "con 2 cierres, un motivo de historia").toContain(ocho.motivoSinDato);
    expect(await textoDe(r.locator('[data-decision] [data-cifra="escenario"]')), "la línea principal NO vuelve al motor: sin dato").toBe("Con la historia, a 3 meses: sin dato");
    expect(await textoDe(principal(r)), "el nombre, en la línea «Sin dato» de la vista").toMatch(/(^|, )escenarios(,|$)/);
    expect((await textoDe(principal(r))).includes("historia insuficiente"), "a la vista solo los nombres").toBe(false);

    const detalle = await abrirDetalle(r);
    await expect(linea(detalle, "escenarios")).toHaveAttribute("data-estado", "SIN_DATO");
    expect(await texto(linea(detalle, "escenarios"))).toBe("Escenarios: sin dato");
    const final = await texto(detalle.locator("[data-sin-dato]"));
    guardarMedida(info, "8-textos-fictq", { visible: await textoDe(principal(r)), final, filasDeProbabilidad: (await filasDeProbabilidad(r)).join(" || ") });
    const motivo = ocho.motivoSinDato === "SIN_CIERRES" ? "la especie no tiene cierres guardados" : `historia insuficiente para 3 meses: menos de ${MIN_3} cierres`;
    expect(final, "el final del detalle trae el motivo de la 8 en palabras").toContain(`escenarios, ${motivo}`);
    expect(await texto(r.locator('[data-seccion="probabilidad"]')), "la sección: una sola fila con su motivo, sin cifras inventadas").not.toMatch(/mediana/);
    expect(await r.innerText()).not.toMatch(PROHIBIDAS);
  });
});

for (const tema of ["light", "dark"] as const) {
  const nombre = tema === "light" ? "claro" : "oscuro";

  test.describe(`B5 · 375 × 667 · ${nombre}`, () => {
    test.use({ viewport: VENTANA, colorScheme: tema });

    test("4 avisos y el escenario con dato real, sin bajar y dentro de 375; el detalle abierto con la 8 sin cortes; contraste AA cerrado y abierto", async ({ page }, info) => {
      await iniciarSesion(page, info, `e3b-8-375-${tema}`);
      const { r } = await simular(page, FICTW_4_AVISOS);
      const d = r.locator("[data-decision]");
      expect(await d.locator("[data-avisos] > [data-aviso]").evaluateAll((l) => l.map((x) => x.getAttribute("data-aviso"))), "los 4 avisos").toEqual([...CLAVES_AVISOS]);
      const reservado = await llevarAlTope(page, r);
      const cifras = await d.locator("[data-cifra]").evaluateAll((l) => l.map((x) => x.getAttribute("data-cifra") ?? ""));
      expect(cifras).toEqual(["paga", "desglose", "no-perder", "escenario"]);
      const escenario = await textoDe(d.locator('[data-cifra="escenario"]'));
      expect(escenario, "el escenario con dato real").toMatch(new RegExp(`^Con la historia: ${PCT} de estar sobre ${MONTO} en 3 meses$`));
      await medirSinBajar(page, info, `8-4-avisos-con-dato-real-${nombre}`, r, cifras, reservado, { escenario });

      // La zona cerrada: contraste AA. Luego el detalle abierto: las 8 líneas dentro de 375, la 8 (la más larga) sin cortes, y otra vez AA y sin desborde.
      const cerrado = await bajoAA(d);
      expect(cerrado.fallos, `contraste AA, cerrado (${nombre})`).toEqual([]);
      const detalle = await abrirDetalle(r);
      const ocho = linea(detalle, "escenarios");
      await expect(ocho).toBeVisible();
      const c = await caja(ocho);
      expect(c.left >= 0 && c.right <= VENTANA.width, `la 8 dentro de 375 (left ${c.left}, right ${c.right})`).toBe(true);
      expect(await cortes(ocho), "la línea de la 8, sin cortes").toEqual([]);
      expect(await desborde(page), "sin desborde horizontal con el detalle abierto").toBe(0);
      const abierto = await bajoAA(d);
      guardarMedida(info, `8-4-avisos-detalle-${nombre}`, { caja8: c, contrasteCerrado: cerrado.revisados, contrasteAbierto: abierto.revisados });
      expect(abierto.revisados, "abierto se revisan más textos que cerrado").toBeGreaterThan(cerrado.revisados);
      expect(abierto.fallos, `contraste AA, con el detalle abierto (${nombre})`).toEqual([]);
      await page.screenshot({ path: rutaCaptura(info, `8-4-avisos-detalle-${nombre}`), fullPage: true });
    });

    test("«más de 99 %» real (FICTY a $ 300): la línea cabe sin bajar, sin cortes y con contraste AA", async ({ page }, info) => {
      await iniciarSesion(page, info, `e3b-8-mas99-375-${tema}`);
      const { r } = await simular(page, FICTY_BARATA);
      const d = r.locator("[data-decision]");
      const reservado = await llevarAlTope(page, r);
      const escenario = await textoDe(d.locator('[data-cifra="escenario"]'));
      expect(escenario).toMatch(new RegExp(`^Con la historia: más de 99 % de estar sobre ${MONTO} en 3 meses$`));
      const cifras = await d.locator("[data-cifra]").evaluateAll((l) => l.map((x) => x.getAttribute("data-cifra") ?? ""));
      const fallos: string[] = [];
      for (const [clave, el] of [["sim", r.locator("[data-numero-simulacion]")], ...cifras.map((x) => [`cifra-${x}`, d.locator(`[data-cifra="${x}"]`)] as const)] as const) {
        await expect(el.first()).toBeVisible();
        const b = await caja(el.first());
        if (!(b.top >= 0 && b.bottom <= VENTANA.height && b.left >= 0 && b.right <= VENTANA.width)) fallos.push(`${clave}: top ${b.top}, bottom ${b.bottom}, left ${b.left}, right ${b.right}`);
        expect(await cortes(el.first()), `${clave} sin cortes`).toEqual([]);
      }
      guardarMedida(info, `8-mas-de-99-${nombre}`, { barrasFijas: reservado, escenario, fueraDeLaVentana: fallos });
      expect(fallos, "se ven sin bajar y dentro de 375").toEqual([]);
      expect(await desborde(page)).toBe(0);
      expect((await bajoAA(d)).fallos, `contraste AA (${nombre})`).toEqual([]);
      await page.screenshot({ path: rutaCaptura(info, `8-mas-de-99-${nombre}`) });
    });
  });
}

/** Con la vista principal ya al tope: la caja de cada línea (número de SIM, cifras y avisos) dentro de la ventana, sin cortes. */
async function medirSinBajar(page: Page, info: TestInfo, nombre: string, r: Locator, cifras: readonly string[], reservado: number, extra: Record<string, string>): Promise<void> {
  const d = r.locator("[data-decision]");
  const medidas: Record<string, { top: number; bottom: number; alto: number; left: number; right: number }> = {};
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
    const malos = await cortes(el.first());
    if (malos.length > 0) fallos.push(`${clave} cortado: ${malos.join("; ")}`);
  }
  await page.screenshot({ path: rutaCaptura(info, nombre) });
  guardarMedida(info, nombre, { barrasFijas: reservado, cifras, medidas, ...extra, fueraDeLaVentana: fallos });
  expect(fallos, "se ven sin bajar (top >= 0, bottom <= 667, dentro de 375) y sin cortes").toEqual([]);
}
