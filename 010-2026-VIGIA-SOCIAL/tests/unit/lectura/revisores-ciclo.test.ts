/** Errores de cuenta en los extras, cursor sin salida, pausa común tras unas menciones buenas y el registro. */
import { describe, expect, test } from "vitest";
import { leerCliente } from "@/lectura/leer-cliente";
import { datosDePantalla } from "@/lectura/para-pantalla";
import { AJUSTES } from "./apoyo/ajustes";
import { CON_RELECTURAS, entradas, montarCliente, type Opciones } from "./apoyo/montaje-cliente";

const INICIO = new Date("2030-01-02T00:00:00.000Z");
const json = (c: unknown, s = 200) => new Response(JSON.stringify(c), { status: s });
const limite = (segundos: number) => new Response("{}", { status: 429, headers: { "retry-after": String(segundos) } });
const esPerfil = (u: URL) => u.pathname.endsWith("me");
const esALaHora = (u: URL) => u.searchParams.has("end_time");
const esDiaria = (u: URL) => u.searchParams.get("max_results") === "80";
const esPropia = (u: URL) => u.pathname.endsWith("tweets");

type Montado = ReturnType<typeof montarCliente>;
/**
 * Una primera lectura `antes` minutos antes de medianoche, con propias recién publicadas: una hora después les toca
 * la cifra de la hora.
 */
async function preparado(antes: number, o: Opciones = {}) {
  const publicadas = new Date(INICIO.getTime() + (24 * 60 - antes) * 60_000 + 3_299_000);
  const propias = entradas(2, 2_000, publicadas, "7");
  const m = montarCliente({ lectura: CON_RELECTURAS, ...o, datos: { propias } });
  m.ciclo.avanzar(24 * 60 - antes);
  await m.leer();
  m.ciclo.avanzar(60);
  return m;
}
const pedidas = (m: Montado, cual: (u: URL) => boolean) => m.x.peticiones.filter(cual).length;
async function cada15(m: Montado, veces: number) {
  for (let i = 0; i < veces; i += 1) {
    await m.leer().catch(() => {});
    m.ciclo.avanzar(15);
  }
}

describe("C1 · un error de cuenta corta los demás extras", () => {
  const menciones = (u: URL) => u.pathname.endsWith("mentions");

  test("429 en seguidores: ni cifras en este ciclo ni ningún extra hasta volver", async () => {
    // Medianoche: toca de nuevo el perfil y ya toca la cifra de la hora.
    const m = await preparado(60, { dueno: false });
    m.x.desviar((_n, u) => (esPerfil(u) ? limite(2 * 3_600) : undefined));
    await cada15(m, 8);
    expect([pedidas(m, esPerfil), pedidas(m, esALaHora)]).toEqual([2, 0]);
    // La pausa común no se entera: las menciones siguen.
    expect([pedidas(m, menciones), m.ciclo.estado().pausa.fallas]).toEqual([9, 0]);
    await cada15(m, 1);
    expect(pedidas(m, esALaHora)).toBeGreaterThan(0);
  });

  test.each<[string, () => Response]>([
    ["sin créditos", () => json({}, 402)],
    ["sin permiso", () => json({}, 403)],
  ])("%s en seguidores: se corta el ciclo y el siguiente vuelve a lo que toque", async (_caso, mala) => {
    const m = await preparado(60, { dueno: false });
    m.x.desviar((_n, u) => (esPerfil(u) ? mala() : undefined));
    await cada15(m, 1);
    expect([pedidas(m, esPerfil), pedidas(m, esALaHora)]).toEqual([2, 0]);
    await cada15(m, 1);
    expect(pedidas(m, esALaHora)).toBeGreaterThan(0);
  });

  test("429 en la diaria: la de la hora no se pide", async () => {
    const m = await preparado(60);
    m.x.desviar((_n, u) => (esDiaria(u) ? limite(3_600) : undefined));
    const antes = pedidas(m, esDiaria);
    await cada15(m, 3);
    expect([pedidas(m, esDiaria) - antes, pedidas(m, esALaHora)]).toEqual([1, 0]);
  });

  test("429 en la de la hora: los seguidores del día siguiente esperan a que vuelva", async () => {
    // Las 23:00: la de la hora topa con el límite hasta las 02:00.
    const m = await preparado(120, { dueno: false });
    m.x.desviar((_n, u) => (esALaHora(u) ? limite(3 * 3_600) : undefined));
    await cada15(m, 1);
    expect([pedidas(m, esPerfil), pedidas(m, esALaHora)]).toEqual([1, 1]);
    await cada15(m, 11);
    expect(pedidas(m, esPerfil)).toBe(1);
    await cada15(m, 1);
    expect(pedidas(m, esPerfil)).toBe(2);
  });
});

describe("C2 · una página que no se entiende tras un cursor, ya en la de 5", () => {
  const menciones = entradas(120, 0, INICIO);
  const conToken = (u: URL) => u.pathname.endsWith("mentions") && u.searchParams.has("pagination_token");
  const roto = async (veces: number) => {
    const m = montarCliente({ datos: { menciones, propias: [] } });
    m.x.desviar((_n, u) => (conToken(u) ? json({}) : undefined));
    await cada15(m, veces);
    return { m, fuente: await m.memoria.almacen.leerEstado("menciones") };
  };

  test("una sola respuesta rara no tira el cursor: se achica", async () => {
    const { fuente } = await roto(1);
    expect(fuente.recorrido).toMatchObject({ porPagina: 5, cursor: expect.any(String) });
    expect(fuente.posibleHueco).toBe(false);
  });

  test("si vuelve a salir inválida, se tira el cursor, se avisa el hueco y cuenta como falla", async () => {
    const { m, fuente } = await roto(2);
    expect(fuente.recorrido?.cursor ?? null).toBeNull();
    expect([fuente.posibleHueco, fuente.vueltas, m.ciclo.estado().pausa.fallas]).toEqual([true, 1, 2]);
  });
});

describe("C3 · con las menciones buenas, las fallas previas de la común no vuelven", () => {
  const previo = { pausa: { fallas: 2, hasta: null, motivo: null }, freno: null };

  test("un 429 en lo propio deja su espera, sin las fallas de antes", async () => {
    const m = montarCliente({ estado: previo });
    m.x.desviar((_n, u) => (esPropia(u) ? limite(3_600) : undefined));
    await m.leer();
    expect(m.ciclo.estado().pausa).toMatchObject({ fallas: 0, motivo: "limite" });
  });

  test("tampoco si lo propio se cancela", async () => {
    const m = montarCliente({ estado: previo });
    const corte = new AbortController();
    m.x.desviar((_n, u) => {
      if (esPropia(u)) corte.abort();
      return undefined;
    });
    const d = m.deps();
    await expect(leerCliente({ ...d, x: { ...d.x, senal: corte.signal } })).rejects.toThrow();
    expect(m.ciclo.estado().pausa).toEqual({ fallas: 0, hasta: null, motivo: null });
  });

  test("ni si a lo propio no le alcanza el tope", async () => {
    // Alcanza para las 20 menciones reservadas y no para las 50 propias de la historia.
    const m = montarCliente({ estado: previo, topeMicroUsd: 260_000, dueno: false });
    const r = await m.leer();
    expect(r.resultado === "ciclo" && r.ciclo.resultado).toBe("tope_de_gasto");
    expect(m.ciclo.estado().pausa.fallas).toBe(0);
  });
});

describe("C4 · la pantalla cuenta con la página achicada", () => {
  test("la menor de las propias es la del sondeo", () => {
    const datos = datosDePantalla({ ajustes: AJUSTES, cuenta: { id: "7", esDuenoDeLaApp: false } });
    expect(datos.lecturaPropia.porPagina).toBe(AJUSTES.porPaginaSondeo);
  });
});

describe("C5 · el registro dice la fuente y un código cerrado, nunca el mensaje", () => {
  const fallo = (codigo: object) => Object.assign(new Error("secreto inventado"), codigo);
  const conBaseRota = async (error: Error) => {
    const m = montarCliente({ datos: { menciones: entradas(1, 0, INICIO), propias: [] } });
    const almacen = { ...m.memoria.almacen, guardarPagina: () => Promise.reject(error) };
    const lanzado = await m.leer(almacen).catch((e: unknown) => e as Error);
    return { registro: m.lineas.join(""), lanzado: String((lanzado as Error).message) };
  };

  test.each<[string, object, string]>([
    ["el SQLSTATE", { code: "P2010", meta: { code: "23514" } }, "23514"],
    ["el código", { code: "P2028" }, "P2028"],
  ])("%s", async (_caso, extra, codigo) => {
    const { registro, lanzado } = await conBaseRota(fallo(extra));
    expect(registro).toContain(codigo);
    expect(registro).toContain("menciones");
    expect(lanzado).toContain(codigo);
    expect(registro + lanzado).not.toContain("secreto");
  });

  test("un código que no tiene forma de código no se escribe", async () => {
    const { registro, lanzado } = await conBaseRota(fallo({ code: "secreto inventado" }));
    expect(registro + lanzado).not.toContain("secreto");
  });

  test("las apartadas dicen de qué fuente", async () => {
    const mala = entradas(1, 0, INICIO).map((e) => ({ ...e, creadaEn: new Date("9999-12-31T00:00:00Z") }));
    const m = montarCliente({ datos: { menciones: mala, propias: [] } });
    await m.leer();
    const linea = m.lineas.find((l) => l.includes("apartadas"));
    expect(linea).toContain("menciones");
  });
});
