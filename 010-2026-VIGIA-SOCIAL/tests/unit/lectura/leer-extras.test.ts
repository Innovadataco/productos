/** Seguidores y relecturas dentro del ciclo: qué pasa con la pausa, el gasto y las menciones cuando fallan. */
import { describe, expect, test } from "vitest";
import type { Almacen } from "@/lectura/almacen";
import { CON_RELECTURAS, entradas, montarCliente, type Opciones } from "./apoyo/montaje-cliente";

const AHORA = new Date("2030-01-02T00:00:00.000Z");
const json = (c: unknown, s = 200) => new Response(JSON.stringify(c), { status: s });
const PASO_MIN = 5;
const esPerfil = (u: URL) => u.pathname.endsWith("me");
const esMencion = (u: URL) => u.pathname.endsWith("mentions");
/** La de la hora pide por fecha; la lectura normal de propias, ya con marca, por id. */
const esALaHora = (u: URL) =>
  u.pathname.endsWith("tweets") && u.searchParams.get("max_results") === "20" && u.searchParams.has("start_time");

/** Propias de hace dos horas: ya cumplieron la hora. */
const propias = () => entradas(2, 2_000, new Date(AHORA.getTime() - 3_600_000), "7");

function montar(o: Opciones = {}) {
  const m = montarCliente({
    lectura: CON_RELECTURAS,
    ...o,
    datos: { propias: propias(), ...o.datos },
  });
  const minutosDeMencion: number[] = [];
  /** `n` ciclos cada 5 minutos; anota en qué minuto se pidieron menciones. */
  async function ciclos(n: number) {
    const resultados: string[] = [];
    for (let i = 0; i < n; i += 1) {
      const antes = m.x.peticiones.filter(esMencion).length;
      const r = await m.leer();
      resultados.push(r.resultado === "ciclo" ? r.ciclo.resultado : r.resultado);
      if (m.x.peticiones.filter(esMencion).length > antes) minutosDeMencion.push(m.ciclo.minuto());
      m.ciclo.avanzar(PASO_MIN);
    }
    return resultados;
  }
  const mayorHueco = () => Math.max(...minutosDeMencion.slice(1).map((t, i) => t - minutosDeMencion[i]!));
  return { ...m, ciclos, mayorHueco };
}

describe("dentro del ciclo normal", () => {
  test("después de las dos fuentes: seguidores y relecturas", async () => {
    const m = montar();
    expect(await m.ciclos(1)).toEqual(["leido"]);
    expect(m.x.peticiones.map((u) => u.pathname.split("/").at(-1))).toEqual(["mentions", "tweets", "me", "tweets", "tweets"]);
    const v = await m.memoria.volcar();
    expect([v.seguidores.length, v.cifras.length]).toEqual([1, 6]);
  });

  test("el sondeo solo hace su reserva; lo demás va en el ciclo que le sigue", async () => {
    const estado = { pausa: { fallas: 3, hasta: AHORA, motivo: "caida" as const }, freno: null };
    const m = montar({ estado });
    m.x.desviar(() => json({}, 500));
    await m.ciclos(1);
    expect(m.x.peticiones.map((u) => u.pathname.split("/").at(-1))).toEqual(["mentions"]);
  });
});

describe("una falla aquí no pierde lo guardado", () => {
  test.each<[string, (u: URL) => boolean]>([
    ["seguidores", esPerfil],
    ["la relectura", (u) => u.searchParams.get("max_results") === "80"],
  ])("falla %s: menciones y propias quedan y el siguiente ciclo sigue", async (_caso, cual) => {
    const m = montar();
    m.x.desviar((_n, u) => (cual(u) ? json({}, 500) : undefined));
    expect(await m.ciclos(2)).toEqual(["falla", "leido"]);
    expect(await m.ids()).toEqual(["1001", "1002", "1003", "2001", "2002"]);
    expect((await m.memoria.almacen.leerEstado("propias")).marca).toBe("2002");
    expect(m.ciclo.estado().pausa.fallas).toBe(0);
  });
});

describe("fallas permanentes", () => {
  test("de seguidores y de la diaria: un intento al día cada una y las menciones a su ritmo", async () => {
    const m = montar();
    const rota = (u: URL) => esPerfil(u) || u.searchParams.get("max_results") === "80";
    m.x.desviar((_n, u) => (rota(u) ? json({}, 500) : undefined));
    await m.ciclos((3 * 24 * 60) / PASO_MIN);
    expect(m.x.peticiones.filter(esPerfil)).toHaveLength(3);
    expect(m.x.peticiones.filter((u) => u.searchParams.get("max_results") === "80")).toHaveLength(3);
    expect(m.mayorHueco()).toBe(PASO_MIN);
    expect(m.ciclo.estado().pausa.fallas).toBeLessThan(3);
  });

  test("si X niega el perfil, las menciones esperan una vez al día lo que dura la espera de la cuenta", async () => {
    const m = montar();
    m.x.desviar((_n, u) => (esPerfil(u) ? json({}, 403) : undefined));
    await m.ciclos((2 * 24 * 60) / PASO_MIN);
    expect(m.x.peticiones.filter(esPerfil)).toHaveLength(2);
    expect(m.mayorHueco()).toBe(m.ciclo.deps.ajustes.esperaCuentaMin);
  });

  const HORAS = 12;
  test.each<[string, () => Response]>([
    ["un rechazo", () => json({}, 400)],
    ["una respuesta ilegible que se paga", () => json({})],
    ["una página que se repite", () => json({ data: [], meta: { result_count: 0, next_token: "q1" } })],
  ])("de la relectura a la hora, %s: llega a la pausa y las menciones se siguen leyendo", async (_caso, mala) => {
    const m = montar();
    m.x.desviar((_n, u) => (esALaHora(u) ? mala() : undefined));
    await m.ciclos((HORAS * 60) / PASO_MIN);
    expect(m.ciclo.estado().pausa.fallas).toBeGreaterThanOrEqual(3);
    // 3 hasta la pausa y después una al vencer cada espera (30, 60, 120, 240 y 360 min).
    expect(m.x.peticiones.filter(esALaHora).length).toBeLessThanOrEqual(2 * 8);
    expect(m.mayorHueco()).toBeLessThanOrEqual(360 + PASO_MIN);
    // Las de una vez al día no se quedan sin turno.
    expect((await m.memoria.volcar()).seguidores).toHaveLength(1);
  });

  test("si las cifras no se pueden guardar, llega a la pausa", async () => {
    const m = montar();
    const roto: Almacen = {
      ...m.memoria.almacen,
      guardarRelectura: async (t, lote) => {
        if (lote.cifras) throw new Error("no entra");
        return m.memoria.almacen.guardarRelectura(t, lote);
      },
    };
    for (let i = 0; i < 100; i += 1) {
      await m.leer(roto).catch(() => undefined);
      m.ciclo.avanzar(PASO_MIN);
    }
    expect(m.ciclo.estado().pausa).toMatchObject({ motivo: "interno" });
    expect(m.ciclo.estado().pausa.fallas).toBeGreaterThanOrEqual(3);
    expect(m.x.peticiones.filter(esALaHora).length).toBeLessThanOrEqual(10);
  });
});

test("si el turno se pierde en la llamada de seguidores, no se guarda la cifra", async () => {
  const m = montar();
  m.x.desviar(async (_n, u) => {
    if (!esPerfil(u)) return undefined;
    m.ciclo.avanzar(6);
    await m.memoria.almacen.tomarTurno("otro");
    return undefined;
  });
  expect(await m.leer()).toEqual({ resultado: "turno_perdido" });
  expect((await m.memoria.volcar()).seguidores).toEqual([]);
});
