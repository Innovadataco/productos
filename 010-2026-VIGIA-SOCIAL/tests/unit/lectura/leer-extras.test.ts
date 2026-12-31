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

const esCronologiaPropia = (u: URL) => u.pathname.endsWith("tweets");
/** Propias recién publicadas: se leen a tiempo y cumplen la hora una hora después. */
const propias = () => entradas(2, 2_000, new Date(AHORA.getTime() + 3_299_000), "7");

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
    const rutas = () => m.x.peticiones.map((u) => u.pathname.split("/").at(-1));
    expect(await m.ciclos(1)).toEqual(["leido"]);
    expect(rutas()).toEqual(["mentions", "tweets", "me", "tweets"]);
    const v = await m.memoria.volcar();
    expect([v.seguidores.length, v.cifras.length]).toEqual([1, 4]);
    // A la hora de publicadas entra la relectura a la hora.
    await m.ciclos(12);
    expect(m.x.peticiones.filter(esALaHora)).toHaveLength(1);
    expect((await m.memoria.volcar()).cifras).toHaveLength(6);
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

  /** Un día de ciclos; la cuenta publica una vez cada `cada` ciclos. */
  async function unDiaPublicando(mala: () => Response, cada: number) {
    const lista = propias();
    const m = montar({ datos: { propias: lista } });
    m.x.desviar((_n, u) => (esALaHora(u) ? mala() : undefined));
    let publicadas = lista.length;
    for (let i = 0; i < (24 * 60) / PASO_MIN; i += 1) {
      if (i % cada === 0) {
        lista.push(...entradas(1, 3_000 + i, new Date(m.ciclo.ahora().getTime() + 3_600_000), "7"));
        publicadas += 1;
      }
      await m.ciclos(1);
    }
    return { ...m, publicadas };
  }

  // Las que se pagan como dudosas van más espaciadas: con más, actúa el freno diario, que es otra regla.
  test.each<[string, () => Response, number]>([
    ["un rechazo, publicando cada 5 minutos", () => json({}, 400), 1],
    ["una caída, publicando cada 5 minutos", () => json({}, 500), 1],
    ["una respuesta ilegible que se paga", () => json({}), 24],
    ["una página que se repite", () => json({ data: [], meta: { result_count: 0, next_token: "q1" } }), 24],
  ])("de la relectura a la hora, %s: las menciones siguen a su ritmo", async (_caso, mala, cada) => {
    const m = await unDiaPublicando(mala, cada);
    expect(m.mayorHueco()).toBe(PASO_MIN);
    expect(m.ciclo.estado().pausa.fallas).toBe(0);
    // Cada publicación provoca como mucho un intento, con sus reintentos y sus páginas.
    const pedidas = m.x.peticiones.filter(esALaHora).length;
    expect(pedidas).toBeGreaterThan(0);
    expect(pedidas).toBeLessThanOrEqual(3 * m.publicadas);
  });

  test("si las cifras no se pueden guardar, falla ese ciclo y no se vuelve a pagar", async () => {
    const m = montar();
    const roto: Almacen = {
      ...m.memoria.almacen,
      guardarRelectura: async (t, lote) => {
        if (lote.cifras) throw new Error("no entra");
        return m.memoria.almacen.guardarRelectura(t, lote);
      },
    };
    for (let i = 0; i < 30; i += 1) {
      await m.leer(roto).catch(() => undefined);
      m.ciclo.avanzar(PASO_MIN);
    }
    // La diaria y la de la hora, una vez cada una.
    expect(m.x.peticiones.filter((u) => u.searchParams.has("start_time") && esCronologiaPropia(u))).toHaveLength(3);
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
  expect(await m.leer()).toMatchObject({ resultado: "turno_perdido" });
  expect((await m.memoria.volcar()).seguidores).toEqual([]);
});
