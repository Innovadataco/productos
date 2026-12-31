/**
 * Gasto de punta a punta: conector real, X simulado y un ciclo cada 5 minutos.
 *
 * Cota del dudoso en un día: la reserva normal solo sale con dudoso < límite, así que como mucho queda en
 * el límite más un intento; después solo salen sondeos (un intento de página 5). Cota = límite + un intento
 * normal + sondeos × intento de sondeo.
 */
import { describe, expect, test } from "vitest";
import { ejecutarCiclo, type DepsCiclo, type Leer } from "@/gasto/ciclo";
import { menciones } from "@/x/leer";
import { Secreto } from "@/x/secreto";
import { hoja } from "../x/apoyo/leer-montaje";
import { crearXSimulado, dependencias, type Paso } from "../x/apoyo/x-simulado";
import { INICIO, montarCiclo, SIN_FRENO, type OpcionesMontaje } from "./apoyo/montaje";

const CORTE: Paso = { corte: "ECONNRESET" };
const DIA = 288;
const LIMITE = 500_000;
const DUENA = { nombre: "dueña", esDueno: true, intento: 100_000, sondeo: 5_000 };
const ALTA = { nombre: "alta", esDueno: false, intento: 500_000, sondeo: 25_000 };

function montar(guion: readonly Paso[], esDueno: boolean, o: OpcionesMontaje = {}) {
  const m = montarCiclo(o);
  const x = crearXSimulado(guion);
  const d = dependencias(x.fetch, { ahora: m.ahora }).d;
  const cuentaPropia = { id: "200", esDuenoDeLaApp: esDueno };
  const leer: Leer<void> = async (modo, contador) => {
    const sondeo = modo === "sondeo";
    const ajustes = sondeo ? { intentos: 1 } : undefined;
    const lector = { token: new Secreto("token-inventado"), contador, dependencias: d, cuentaPropia, ajustes };
    for await (const pagina of menciones(lector, "200", { porPagina: sondeo ? 5 : 100, topePaginas: 1 })) void pagina;
  };
  const correr = async (ciclos: number, deps: DepsCiclo = m.deps) => {
    const resultados: string[] = [];
    for (let i = 0; i < ciclos; i += 1, m.avanzar()) resultados.push((await ejecutarCiclo(deps, leer)).resultado);
    return resultados;
  };
  const sondeos = () => m.apuntes.filter((a) => a.modo === "sondeo");
  return { ...m, x, leer, correr, sondeos };
}

const cortados = (n: number): Paso[] => Array.from({ length: n }, () => CORTE);
const dosFallanUnaPasa = (n: number): Paso[] =>
  Array.from({ length: n }, (_, i) => (i % 3 === 2 ? hoja(["1"]) : CORTE));

describe("100 ciclos cortados", () => {
  const sinFreno = { ajustes: { limiteDudosoMicroUsd: SIN_FRENO } };

  test.each([
    { ...DUENA, total: 920_000, maximo: 1_000_000 },
    { ...ALTA, total: 4_600_000, maximo: 5_000_000 },
  ])("la pausa con sondeo basta: tarifa $nombre", async ({ esDueno, total, maximo }) => {
    const m = montar(cortados(1_000), esDueno, sinFreno);
    await m.correr(100);
    expect(m.dudoso()).toBe(total);
    expect(m.dudoso()).toBeLessThanOrEqual(maximo);
    expect([m.x.peticiones.length, m.sondeos().length]).toEqual([13, 4]);
  });

  test.each([
    { ...DUENA, total: 520_000 },
    { ...ALTA, total: 600_000 },
  ])("con el freno: tarifa $nombre", async ({ esDueno, total, intento, sondeo }) => {
    const m = montar(cortados(1_000), esDueno);
    await m.correr(100);
    expect(m.dudoso()).toBe(total);
    expect(total).toBeLessThanOrEqual(LIMITE + intento + m.sondeos().length * sondeo);
  });
});

describe("un día de «dos fallan y una pasa»", () => {
  test.each([DUENA, ALTA])("sin el freno se pasa del límite: tarifa $nombre", async ({ esDueno }) => {
    const m = montar(dosFallanUnaPasa(2_000), esDueno, { ajustes: { limiteDudosoMicroUsd: SIN_FRENO } });
    await m.correr(DIA);
    expect(m.dudoso(INICIO)).toBeGreaterThan(20 * LIMITE);
  });

  test.each([DUENA, ALTA])("con el freno queda bajo la cota: tarifa $nombre", async ({ esDueno, intento, sondeo }) => {
    const m = montar(dosFallanUnaPasa(2_000), esDueno);
    const resultados = await m.correr(DIA);
    const dudososDeSondeo = m.sondeos().filter((a) => a.estado === "dudosa").length;
    expect(resultados).toContain("freno");
    expect(m.sondeos().length).toBeLessThanOrEqual(6);
    expect(m.dudoso(INICIO)).toBe(LIMITE + dudososDeSondeo * sondeo);
    expect(m.dudoso(INICIO)).toBeLessThanOrEqual(LIMITE + intento + m.sondeos().length * sondeo);
  });

  test("un límite que no es múltiplo se pasa en menos de un intento", async () => {
    const m = montar(cortados(1_000), true, { ajustes: { limiteDudosoMicroUsd: 450_000 } });
    await m.correr(3);
    expect(m.dudoso()).toBe(500_000);
  });
});

test("un día con mucho gasto confirmado no se frena", async () => {
  const ids = Array.from({ length: 100 }, (_, i) => String(i + 1));
  const m = montar(Array.from({ length: 150 }, () => hoja(ids)), true);
  const resultados = await m.correr(150);
  expect(new Set(resultados)).toEqual(new Set(["leido"]));
  expect(m.total()).toBe(15_000_000);
  expect(m.dudoso()).toBe(0);
});

/** El proceso muere al volver de cada llamada: la reserva queda abierta y nada más corre. */
async function correrMuriendo(m: ReturnType<typeof montar>, ciclos: number) {
  for (let i = 0; i < ciclos; i += 1, m.avanzar()) {
    let morir = () => {};
    const muerte = new Promise<void>((avisar) => (morir = avisar));
    const nunca = () => (morir(), new Promise<void>(() => {}));
    const contador: DepsCiclo["contador"] = {
      ...m.deps.contador,
      para: (modo) => ({
        reservar: async (peorCaso) => {
          const reserva = await m.deps.contador.para(modo).reservar(peorCaso);
          return reserva && { confirmar: nunca, liberar: nunca, darPorGastado: nunca };
        },
      }),
    };
    await Promise.race([ejecutarCiclo({ ...m.deps, contador }, m.leer), muerte]);
  }
}

describe("el proceso muere tras cada llamada", () => {
  const minutos = (m: ReturnType<typeof montar>) =>
    m.sondeos().map((a) => (a.cuando.getTime() - INICIO.getTime()) / 60_000);

  test.each([
    { ...DUENA, normales: 5, desde: [55, 115, 235, 475, 835, 1_195] },
    { ...ALTA, normales: 1, desde: [35, 95, 215, 455, 815, 1_175] },
  ])("el freno lo para, con sondeos espaciados: tarifa $nombre", async ({ esDueno, normales, desde, sondeo }) => {
    const m = montar(Array.from({ length: 400 }, () => hoja(["1"])), esDueno);
    await correrMuriendo(m, DIA);
    expect(m.apuntes.every((a) => a.estado === "abierta")).toBe(true);
    expect(m.x.peticiones).toHaveLength(normales + desde.length);
    expect(minutos(m)).toEqual(desde);
    expect(m.dudoso(INICIO)).toBe(LIMITE + desde.length * sondeo);
  });

  test("los sondeos de una pausa por fallas también quedan espaciados", async () => {
    const pausa = { fallas: 3, hasta: INICIO, motivo: "caida" as const };
    const m = montar(cortados(400), true, { estado: { pausa, freno: null } });
    await correrMuriendo(m, DIA);
    expect(m.x.peticiones).toHaveLength(6);
    expect(minutos(m)).toEqual([0, 60, 180, 420, 780, 1_140]);
  });
});

describe("el sondeo gasta una sola reserva aunque quien lee pida más", () => {
  const pausa = { fallas: 3, hasta: INICIO, motivo: "caida" as const };
  const estado = { pausa, freno: null };

  /** Lee con los 3 intentos y las 5 páginas de omisión, también en el sondeo. */
  function sinCuidado(guion: readonly Paso[], o: OpcionesMontaje = { estado }) {
    const m = montar(guion, true, o);
    const d = dependencias(m.x.fetch, { ahora: m.ahora }).d;
    const cuentaPropia = { id: "200", esDuenoDeLaApp: true };
    const leer: Leer<void> = async (_modo, contador) => {
      const lector = { token: new Secreto("token-inventado"), contador, dependencias: d, cuentaPropia };
      for await (const pagina of menciones(lector, "200", { porPagina: 5 })) void pagina;
    };
    return { ...m, leer };
  }

  test.each<[string, Paso]>([
    ["un corte", CORTE],
    ["un 503", { estado: 503 }],
  ])("con %s: una petición y falla «caida»", async (_nombre, paso) => {
    const m = sinCuidado([paso, paso, paso]);
    const r = await ejecutarCiclo(m.deps, m.leer);
    expect([r.resultado, m.x.peticiones.length, m.apuntes.length]).toEqual(["falla", 1, 1]);
    expect(m.estado().pausa).toMatchObject({ fallas: 4, motivo: "caida" });
  });

  test("una segunda página también se niega y es falla «caida»", async () => {
    const m = sinCuidado([hoja(["1"], "t2"), hoja(["2"])]);
    const r = await ejecutarCiclo(m.deps, m.leer);
    expect([r.resultado, m.x.peticiones.length]).toEqual(["falla", 1]);
    expect(m.estado().pausa.motivo).toBe("caida");
  });

  test("con freno no se dice «freno» ni «tope de gasto»", async () => {
    const freno = { dia: "2030-01-02", sondeos: 0, proximo: INICIO };
    const limpia = { fallas: 0, hasta: null, motivo: null };
    const m = sinCuidado([CORTE, CORTE], { estado: { pausa: limpia, freno }, ajustes: { limiteDudosoMicroUsd: 1 } });
    await (await m.contador.para("sondeo").reservar(1))?.darPorGastado();
    const r = await ejecutarCiclo(m.deps, m.leer);
    expect([r.resultado, m.x.peticiones.length]).toEqual(["falla", 1]);
  });

  test("si el tope negó la primera, es «tope de gasto»", async () => {
    const m = sinCuidado([CORTE], { estado, topeMicroUsd: 0 });
    const r = await ejecutarCiclo(m.deps, m.leer);
    expect([r.resultado, m.x.peticiones.length]).toEqual(["tope_de_gasto", 0]);
    expect(m.estado().pausa).toEqual(pausa);
  });
});

test("X responde bien y guardar falla: la pausa acota lo que se vuelve a pagar", async () => {
  const pagina = (n: number) => hoja(Array.from({ length: n }, (_, i) => String(i + 1)));
  const guion = [100, 100, 100, 5, 5, 5, 5].map(pagina).concat(Array.from({ length: 100 }, () => pagina(100)));
  const m = montar(guion, true);
  const leer: Leer<void> = async (modo, contador) => {
    await m.leer(modo, contador);
    throw new Error("la base no guarda la página");
  };
  for (let i = 0; i < 100; i += 1, m.avanzar()) await ejecutarCiclo(m.deps, leer).catch(() => {});
  expect([m.x.peticiones.length, m.total()]).toEqual([7, 320_000]);
  expect(m.estado().pausa.motivo).toBe("interno");
});
