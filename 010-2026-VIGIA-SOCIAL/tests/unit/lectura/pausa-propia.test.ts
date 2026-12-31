/** Lo propio tiene su propia pausa: si falla con las menciones bien, ellas siguen a su ritmo. */
import { describe, expect, test } from "vitest";
import type { Almacen } from "@/lectura/almacen";
import { leerCliente } from "@/lectura/leer-cliente";
import { estadoDeLoPropio } from "@/lectura/pausa-propia";
import { montarCliente } from "./apoyo/montaje-cliente";

type Montado = ReturnType<typeof montarCliente>;

/** La hora de reinicio solo importa en el 429: una hora después del inicio. */
const responde = (estado: number) =>
  new Response("{}", { status: estado, headers: { "x-rate-limit-reset": String(Date.parse("2030-01-02T01:00:00Z") / 1_000) } });
const fallaEn = (m: Montado, fin: string, estado = 400) =>
  m.x.desviar((_n, u) => (u.pathname.endsWith(fin) ? responde(estado) : undefined));
const pedidas = (m: Montado, fin: string, desde = 0) =>
  m.x.peticiones.slice(desde).filter((u) => u.pathname.endsWith(fin)).length;
const propio = async (m: Montado) => m.memoria.almacen.leerRelectura();
const comun = (m: Montado) => m.ciclo.estado().pausa;
const PAUSA = { fallas: 3, inicialMin: 30, maximaMin: 360 };

async function correr(m: Montado, ciclos: number, min = 15) {
  for (let i = 0; i < ciclos; i += 1) {
    await m.leer().catch(() => {});
    m.ciclo.avanzar(min);
  }
}

describe("lo propio falla siempre", () => {
  test.each([400, 500])("con %s las menciones conservan su ritmo un día entero", async (estado) => {
    const m = montarCliente();
    fallaEn(m, "tweets", estado);
    await correr(m, 96);
    expect(pedidas(m, "mentions")).toBe(96);
    expect(comun(m).fallas).toBe(0);
    expect(pedidas(m, "me")).toBe(0);
  });

  test("lo propio espera con los mismos tiempos: de 30 a 360 minutos", async () => {
    const m = montarCliente();
    fallaEn(m, "tweets");
    const esperas: number[] = [];
    for (let i = 0; i < 9; i += 1) {
      await m.leer();
      const hasta = (await propio(m)).propioHasta;
      if (hasta === null) {
        m.ciclo.avanzar(1);
        continue;
      }
      const min = (hasta.getTime() - m.ciclo.ahora().getTime()) / 60_000;
      esperas.push(min);
      // Antes de que acabe no se pide.
      const antes = m.x.peticiones.length;
      m.ciclo.avanzar(min - 1);
      await m.leer();
      expect(pedidas(m, "tweets", antes)).toBe(0);
      m.ciclo.avanzar(1);
    }
    expect(esperas).toEqual([30, 60, 120, 240, 360, 360, 360]);
  });

  test("una lectura propia buena lo vuelve a cero", async () => {
    const m = montarCliente();
    fallaEn(m, "tweets");
    await correr(m, 2);
    const durante = await propio(m);
    expect([durante.propioFallas, durante.propioSinLeerDesde?.toISOString()]).toEqual([2, "2030-01-02T00:00:00.000Z"]);
    m.x.desviar(() => undefined);
    await m.leer();
    const despues = await propio(m);
    expect([despues.propioFallas, despues.propioHasta, despues.propioMotivo, despues.propioSinLeerDesde]).toEqual([0, null, null, null]);
  });

  test("lo que quizá se cobró queda dudoso y cuenta para el freno común", async () => {
    const m = montarCliente();
    m.x.desviar((_n, u) => {
      if (u.pathname.endsWith("tweets")) throw new Error("se cortó");
      return undefined;
    });
    await m.leer();
    expect(await m.ciclo.deps.contador.dudosoDelDia(m.ciclo.ahora())).toBeGreaterThan(0);
  });

  test("la pantalla sabe que está en espera, por qué y desde cuándo", async () => {
    const m = montarCliente();
    fallaEn(m, "tweets");
    await correr(m, 3, 1);
    const visto = estadoDeLoPropio(await propio(m), PAUSA, m.ciclo.ahora());
    expect(visto).toMatchObject({ enEspera: true, motivo: "rechazo" });
    expect(visto.sinLeerDesde?.toISOString()).toBe("2030-01-02T00:00:00.000Z");
    expect(visto.hasta?.toISOString()).toBe("2030-01-02T00:32:00.000Z");
    expect(visto.mensaje).toContain("Lo propio en X está en espera");
    const despues = estadoDeLoPropio(await propio(m), PAUSA, new Date("2030-01-03T00:00:00.000Z"));
    expect([despues.enEspera, despues.mensaje]).toEqual([false, null]);
  });
});

describe("lo que es de toda la cuenta frena todo, venga de donde venga", () => {
  test.each([
    [429, "limite"],
    [402, "sin_creditos"],
    [403, "sin_permiso"],
  ])("un %s en lo propio", async (estado, motivo) => {
    const m = montarCliente();
    fallaEn(m, "tweets", estado);
    await m.leer();
    expect(comun(m).motivo).toBe(motivo);
    expect((await propio(m)).propioFallas).toBe(0);
    m.ciclo.avanzar(5);
    const antes = m.x.peticiones.length;
    await m.leer();
    expect(m.x.peticiones.length).toBe(antes);
  });
});

describe("al revés no se separa", () => {
  test("si fallan las menciones se detiene todo y cuenta para la común", async () => {
    const m = montarCliente();
    fallaEn(m, "mentions");
    await m.leer().catch(() => {});
    expect([comun(m).fallas, pedidas(m, "tweets"), (await propio(m)).propioFallas]).toEqual([1, 0, 0]);
  });

  test("menciones sin leer bien (cursor tirado) y lo propio falla: cuenta para la común", async () => {
    const m = montarCliente();
    await m.memoria.reponerEstado({
      fuente: "menciones", marca: null, marcaEn: null, vueltas: 0, descartadas: 0,
        apartadas: 0, posibleHueco: false, dudosoHasta: null,
      historiaParcial: false,
      recorrido: { desde: { tipo: "id", id: "1" }, porPagina: 20, cursor: "p9", candidata: null, recibidas: 0, iniciadoEn: m.ciclo.ahora() },
    });
    // X rechaza el cursor de las menciones (se tira y no se leen) y también las propias.
    m.x.desviar(() => responde(400));
    await m.leer().catch(() => {});
    expect([comun(m).fallas, (await propio(m)).propioFallas]).toEqual([1, 0]);
  });
});

/** El proceso muere al pedir lo propio: desde ahí nada más se escribe. */
function queMuere(m: Montado) {
  let muerto = false;
  m.x.desviar((_n, u) => (u.pathname.endsWith("tweets") ? ((muerto = true), responde(400)) : undefined));
  const si = <A extends unknown[], R>(fn: (...a: A) => Promise<R>) => (...a: A): Promise<R> =>
    muerto ? Promise.reject(new Error("muerto")) : fn(...a);
  const base = m.memoria.almacen;
  const almacen: Almacen = {
    ...base,
    guardarPagina: si(base.guardarPagina),
    guardarRelectura: si(base.guardarRelectura),
    soltarTurno: si(base.soltarTurno),
    estadoDeCiclo: (turno) => {
      const e = base.estadoDeCiclo(turno);
      return { leer: e.leer, guardar: si(e.guardar) };
    },
  };
  const leer = async () => {
    muerto = false;
    await leerCliente(m.deps(almacen)).catch(() => {});
  };
  return leer;
}

describe("el proceso muere en lo propio", () => {
  test("queda contado antes de llamar: llega a la pausa propia y las menciones no la pagan", async () => {
    const m = montarCliente();
    const leer = queMuere(m);
    for (let i = 0; i < 10; i += 1) {
      await leer();
      m.ciclo.avanzar(6);
    }
    expect(pedidas(m, "mentions")).toBe(10);
    // Tres intentos abren la espera de 30 minutos; después, uno a los 30 y otro a los 60.
    expect(pedidas(m, "tweets")).toBeLessThanOrEqual(4);
    expect(comun(m).fallas).toBe(0);
    expect((await propio(m)).propioFallas).toBeGreaterThanOrEqual(3);
  });
});
