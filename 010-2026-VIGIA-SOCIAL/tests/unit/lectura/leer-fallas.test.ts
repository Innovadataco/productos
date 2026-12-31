/** Un día con las cifras o los seguidores rotos: las menciones no se enteran y lo dudoso queda corto. */
import { describe, expect, test } from "vitest";
import type { Almacen } from "@/lectura/almacen";
import { PASO_MIN, esALaHora, unDia, type OpcionesDia } from "./apoyo/dia";

const json = (c: unknown, s = 200) => new Response(JSON.stringify(c), { status: s });
const limite = (segundos: number) => new Response("{}", { status: 429, headers: { "retry-after": String(segundos) } });
const cortar = (): never => {
  throw Object.assign(new TypeError("fetch failed"), { cause: { code: "ECONNRESET" } });
};
const esDiaria = (u: URL) => u.searchParams.get("max_results") === "80";
const esPerfil = (u: URL) => u.pathname.endsWith("me");
const esCifra = (u: URL) => esALaHora(u) || esDiaria(u);
const solo = (cual: (u: URL) => boolean, mala: () => Response) => (_n: number, u: URL) => (cual(u) ? mala() : undefined);
const sinCifras = (a: Almacen): Almacen => ({
  ...a,
  guardarRelectura: async (turno, lote) => {
    if (lote.cifras) throw new Error("no entra");
    return a.guardarRelectura(turno, lote);
  },
});
/** Una cada 6 horas. */
const INTENTOS_AL_DIA = 4;

const FALLAS: readonly [string, Partial<OpcionesDia>][] = [
  ["un corte de red", { desvio: solo(esCifra, cortar) }],
  ["un 429 de 6 horas", { desvio: solo(esCifra, () => limite(6 * 3_600)) }],
  ["un 429 de 24 horas", { desvio: solo(esCifra, () => limite(24 * 3_600)) }],
  ["un 403", { desvio: solo(esCifra, () => json({}, 403)) }],
  ["una respuesta ilegible", { desvio: solo(esCifra, () => json({})) }],
  ["una página repetida", { desvio: solo(esALaHora, () => json({ data: [], meta: { result_count: 0, next_token: "q" } })) }],
  ["una base que no guarda cifras", { envolver: sinCifras }],
];
const CUENTAS = [5, 15].flatMap((cadaMin) => [true, false].map((dueno) => ({ cadaMin, dueno })));

describe.each(FALLAS)("un día con %s en las cifras", (_caso, falla) => {
  test.each(CUENTAS)("publicando cada $cadaMin min, dueña $dueno", async (cuenta) => {
    const d = await unDia({ ...cuenta, ...falla });
    expect([d.lecturasDeMenciones, d.mayorHueco]).toEqual([(24 * 60) / PASO_MIN, PASO_MIN]);
    expect(d.mayorDudoso).toBeLessThan(d.ciclo.deps.ajustes.limiteDudosoMicroUsd);
    expect([d.ciclo.estado().pausa.fallas, d.ciclo.estado().freno]).toEqual([0, null]);
    const intentos = d.x.peticiones.filter(esALaHora).length;
    // La página repetida pide dos en el mismo intento.
    expect(intentos).toBeLessThanOrEqual(2 * INTENTOS_AL_DIA);
  });
});

describe.each<[string, (u: URL) => boolean]>([
  ["los seguidores", esPerfil],
  ["la diaria", esDiaria],
])("un día con %s rotos", (_caso, cual) => {
  test.each<[string, () => Response]>([
    ["429 de 24 horas", () => limite(24 * 3_600)],
    ["403", () => json({}, 403)],
    ["500", () => json({}, 500)],
    ["corte de red", cortar],
  ])("con %s: un intento y las menciones a su ritmo", async (_c, mala) => {
    const d = await unDia({ cadaMin: 15, desvio: solo(cual, mala) });
    expect([d.lecturasDeMenciones, d.mayorHueco]).toEqual([(24 * 60) / PASO_MIN, PASO_MIN]);
    expect(d.x.peticiones.filter(cual)).toHaveLength(1);
  });
});

describe("la hora paga cada publicación una vez", () => {
  test.each([5, 15, 60].flatMap((cadaMin) => [true, false].map((dueno) => ({ cadaMin, dueno }))))(
    "publicando cada $cadaMin min, dueña $dueno",
    async (cuenta) => {
      const d = await unDia(cuenta);
      expect(d.cumplidas).toBeGreaterThan(20);
      expect(d.pagadasALaHora).toBeGreaterThanOrEqual(d.cumplidas);
      expect(d.pagadasALaHora).toBeLessThanOrEqual(d.cumplidas + 2);
    },
  );
});
