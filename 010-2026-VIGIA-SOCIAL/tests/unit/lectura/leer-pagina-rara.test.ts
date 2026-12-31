/** Una respuesta que no se entiende gasta el máximo reservado: no se vuelve a pedir del mismo tamaño. */
import { describe, expect, test } from "vitest";
import { AJUSTES } from "./apoyo/ajustes";
import { leerCliente } from "@/lectura/leer-cliente";
import { montarCliente } from "./apoyo/montaje-cliente";

const FRENO = 500_000;
/** Sin `meta` no es una página: no se puede leer ni saber cuánto costó. */
const rara = () => new Response("{}", { status: 200 });

type Montado = ReturnType<typeof montarCliente>;

async function unDia(m: Montado) {
  const antes = m.x.peticiones.length;
  for (let c = 0; c < 96; c += 1) {
    await m.leer().catch(() => {});
    m.ciclo.avanzar(15);
  }
  return m.x.peticiones.slice(antes);
}

const de = (urls: readonly URL[], fin: string) => urls.filter((u) => u.pathname.endsWith(fin));
const dudosas = (m: Montado) => m.ciclo.apuntes.filter((a) => a.estado !== "confirmada");

describe("una página rara", () => {
  test.each(["tweets", "mentions"])("en %s, una vez: al otro intento se pide pequeña y se sigue", async (fin) => {
    const m = montarCliente({ dueno: false });
    let dadas = 0;
    m.x.desviar((_n, u) => (u.pathname.endsWith(fin) && dadas++ === 0 ? rara() : undefined));
    await unDia(m);
    const segundo = await unDia(m);
    expect(de(segundo, "mentions")).toHaveLength(96);
    expect(dudosas(m)).toHaveLength(1);
    expect((await m.ids()).length).toBe(5);
    const [primera, otra] = de(m.x.peticiones, fin).map((u) => u.searchParams.get("max_results"));
    expect([primera, otra]).not.toEqual([otra, otra]);
    expect(otra).toBe(String(AJUSTES.porPaginaSondeo));
  });

  test("en las propias, siempre: tras el primer día el freno no vuelve a ponerse", async () => {
    const m = montarCliente({ dueno: false });
    m.x.desviar((_n, u) => (u.pathname.endsWith("tweets") ? rara() : undefined));
    await unDia(m);
    for (let dia = 2; dia <= 4; dia += 1) {
      const antes = dudosas(m).length;
      const hoy = await unDia(m);
      const nuevas = dudosas(m).slice(antes);
      expect(nuevas.reduce((t, a) => t + a.peorCaso, 0)).toBeLessThan(FRENO);
      expect(de(hoy, "tweets").every((u) => u.searchParams.get("max_results") === "5")).toBe(true);
    }
  });
});

describe("lo que el gasto de 5a pide a quien lee", () => {
  test("las reservas van de una en una", async () => {
    const m = montarCliente();
    let abiertas = 0;
    let juntas = 0;
    const para = m.ciclo.deps.contador.para;
    const contador = {
      ...m.deps().ciclo.contador,
      para: (modo: Parameters<typeof para>[0]) => {
        const c = para(modo);
        return {
          ...c,
          reservar: async (...a: Parameters<typeof c.reservar>) => {
            juntas = Math.max(juntas, ++abiertas);
            await new Promise((seguir) => setImmediate(seguir));
            abiertas -= 1;
            return c.reservar(...a);
          },
        };
      },
    };
    const deps = m.deps();
    await leerCliente({ ...deps, ciclo: { ...deps.ciclo, contador } });
    expect([juntas, m.ciclo.apuntes.length > 2]).toEqual([1, true]);
  });

  test("con el reloj antes del ciclo guardado no se llama a X y el estado lo dice", async () => {
    const m = montarCliente();
    await m.leer();
    const antes = m.x.peticiones.length;
    m.ciclo.avanzar(-40 * 24 * 60);
    const r = await m.leer();
    expect(r.resultado === "ciclo" && [r.ciclo.resultado, r.ciclo.situacion.motivo]).toEqual([
      "reloj_atrasado",
      "reloj_atrasado",
    ]);
    expect(m.x.peticiones.length).toBe(antes);
  });

  test("lo que no se pudo cerrar se anota en el registro del agente", async () => {
    const m = montarCliente();
    m.x.desviar(() => new Response("{}", { status: 400 }));
    const para = m.ciclo.deps.contador.para;
    const contador = {
      ...m.deps().ciclo.contador,
      para: (modo: Parameters<typeof para>[0]) => {
        const c = para(modo);
        const romper = () => Promise.reject(new Error("sin base"));
        return {
          ...c,
          reservar: async (...a: Parameters<typeof c.reservar>) => {
            const r = await c.reservar(...a);
            return r && { ...r, confirmar: romper, liberar: romper, darPorGastado: romper };
          },
        };
      },
    };
    const deps = m.deps();
    await leerCliente({ ...deps, ciclo: { ...deps.ciclo, contador } }).catch(() => {});
    expect(m.lineas.join("")).toContain("no se pudo cerrar la reserva");
  });
});
