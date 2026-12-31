/** Seguidores y relecturas dentro del ciclo: qué pasa con la pausa, el gasto y las menciones cuando fallan. */
import { describe, expect, test } from "vitest";
import { CON_RELECTURAS, entradas, montarCliente, type Opciones } from "./apoyo/montaje-cliente";

const AHORA = new Date("2030-01-02T00:00:00.000Z");
const json = (c: unknown, s = 200) => new Response(JSON.stringify(c), { status: s });
const PASO_MIN = 5;
const esPerfil = (u: URL) => u.pathname.endsWith("me");
const esALaHora = (u: URL) => u.searchParams.has("end_time");
/** Propias recién publicadas: se leen a tiempo y cumplen la hora una hora después. */
const propias = () => entradas(2, 2_000, new Date(AHORA.getTime() + 3_299_000), "7");

function montar(o: Opciones = {}) {
  const m = montarCliente({
    lectura: CON_RELECTURAS,
    ...o,
    datos: { propias: propias(), ...o.datos },
  });
  /** `n` ciclos cada 5 minutos. */
  async function ciclos(n: number) {
    const resultados: string[] = [];
    for (let i = 0; i < n; i += 1) {
      const r = await m.leer();
      resultados.push(r.resultado === "ciclo" ? r.ciclo.resultado : r.resultado);
      m.ciclo.avanzar(PASO_MIN);
    }
    return resultados;
  }
  return { ...m, ciclos };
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

describe("una falla aquí no es una falla del ciclo", () => {
  test.each<[string, (u: URL) => boolean]>([
    ["seguidores", esPerfil],
    ["la relectura", (u) => u.searchParams.get("max_results") === "80"],
  ])("falla %s: menciones y propias quedan y el ciclo sale leído", async (_caso, cual) => {
    const m = montar();
    m.x.desviar((_n, u) => (cual(u) ? json({}, 500) : undefined));
    expect(await m.ciclos(2)).toEqual(["leido", "leido"]);
    expect(await m.ids()).toEqual(["1001", "1002", "1003", "2001", "2002"]);
    expect(m.ciclo.estado().pausa.fallas).toBe(0);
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
