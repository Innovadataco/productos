/** Casos de las revisiones, de punta a punta: cursores que no sirven, páginas ilegibles, turno y errores ajenos. */
import { describe, expect, test } from "vitest";
import { ErrorTurnoPerdido, type Almacen } from "@/lectura/almacen";
import { armarLote, type DepsLote } from "@/lectura/armar-lote";
import { filtrarPublicacion } from "@/lectura/filtrar";
import { ErrorDeLectura } from "@/lectura/leer-cliente";
import type { PublicacionX } from "@/x/esquema";
import { AHORA as HOY, AJUSTES, fuenteCon, hace } from "./apoyo/ajustes";
import { entradas, montarCliente } from "./apoyo/montaje-cliente";

type Montado = ReturnType<typeof montarCliente>;
const AHORA = new Date("2030-01-02T00:00:00.000Z");
const json = (c: unknown, s = 200) => new Response(JSON.stringify(c), { status: s });
const esMencion = (u: URL) => u.pathname.endsWith("mentions");

async function ciclos(m: Montado, n: number, antes: () => void = () => {}) {
  const resultados: string[] = [];
  for (let i = 0; i < n; i += 1) {
    antes();
    const r = await m.leer();
    resultados.push(r.resultado === "ciclo" ? r.ciclo.resultado : r.resultado);
    m.ciclo.avanzar();
  }
  return resultados;
}

describe("un cursor que solo sirve dentro de la misma lectura", () => {
  async function montar() {
    const m = montarCliente({ datos: { menciones: entradas(150, 0, AHORA), propias: [] } });
    await m.memoria.reponerEstado(fuenteCon("menciones", { marca: "0", marcaEn: AHORA }));
    let lectura = 0;
    const emitidos = new Map<string, number>();
    m.x.desviar((_n, u) => {
      const token = u.searchParams.get("pagination_token");
      if (!esMencion(u)) return undefined;
      if (token && emitidos.get(token) !== lectura) return json({}, 400);
      const hasta = Number(token?.slice(1) ?? 0) + Number(u.searchParams.get("max_results"));
      emitidos.set(`p${hasta}`, lectura);
      return undefined;
    });
    return { m, siguiente: () => void (lectura += 1) };
  }

  test("tras la primera vuelta termina en la misma llamada y la marca avanza", async () => {
    const { m, siguiente } = await montar();
    const resultados = await ciclos(m, 4, siguiente);
    expect(resultados).toEqual(["leido", "leido", "leido", "leido"]);
    const e = await m.memoria.almacen.leerEstado("menciones");
    expect([e.marca, e.vueltas, e.recorrido]).toEqual(["150", 0, null]);
    expect(await m.ids()).toHaveLength(150);
    const tamanos = m.x.peticiones.filter(esMencion).map((u) => u.searchParams.get("max_results"));
    expect(tamanos.slice(-3)).toContain("100");
  });

  test("si aun así no termina, cada ciclo falla seguido y llega la pausa", async () => {
    const m = montarCliente({ datos: { menciones: entradas(3_500, 0, AHORA), propias: [] } });
    await m.memoria.reponerEstado(fuenteCon("menciones", { marca: "0", marcaEn: AHORA, vueltas: 3 }));
    const resultados = await ciclos(m, 4);
    expect(resultados.slice(0, 3)).toEqual(["falla", "falla", "falla"]);
    expect(m.ciclo.estado().pausa.fallas).toBeGreaterThanOrEqual(3);
    // Lo leído quedó guardado antes de lanzar.
    expect((await m.ids()).length).toBeGreaterThanOrEqual(3_000);
  });
});

describe("página ilegible detrás de un cursor", () => {
  const mala = json.bind(null, { data: [{ id: "1" }, { id: "2" }], meta: { next_token: "p200" } });
  const datos = { menciones: entradas(250, 0, AHORA), propias: entradas(2, 2_000, AHORA, "7") };

  test("se avanza, se cuenta la falla y la fuente sigue", async () => {
    const m = montarCliente({ datos });
    m.x.desviar((_n, u) => (u.searchParams.get("pagination_token") === "p100" ? mala() : undefined));
    expect(await ciclos(m, 1)).toEqual(["falla"]);
    const e = await m.memoria.almacen.leerEstado("menciones");
    expect([e.recorrido?.cursor, e.descartadas, e.posibleHueco]).toEqual(["p200", 2, true]);
    expect(await ciclos(m, 1)).toEqual(["leido"]);
    const fin = await m.memoria.almacen.leerEstado("menciones");
    expect([fin.recorrido, fin.marca]).toEqual([null, "250"]);
    expect(await m.ids("propia")).toHaveLength(2);
  });
});

describe("sondeo con el token vencido", () => {
  test("renueva, y la lectura se recupera sola", async () => {
    const pausa = { fallas: 3, hasta: AHORA, motivo: "caida" as const };
    const m = montarCliente({ estado: { pausa, freno: null } });
    m.x.desviar((n) => (n === 1 ? json({}, 401) : undefined));
    await m.leer();
    m.ciclo.avanzar(31);
    expect(await ciclos(m, 1)).toEqual(["leido"]);
    expect(m.permiso.pedidos).toEqual(["1"]);
    expect(await m.ids()).toHaveLength(5);
  });
});

describe("quien perdió el turno no escribe la pausa", () => {
  const limite = () => new Response("{}", { status: 429, headers: { "retry-after": "7200" } });
  const datos = { menciones: entradas(150, 0, AHORA) };

  test("lo que anotó el nuevo dueño se conserva", async () => {
    const m = montarCliente({ datos });
    let pausaDeB: unknown;
    m.x.desviar(async (n) => {
      if (n !== 2) return n === 3 ? limite() : undefined;
      m.ciclo.avanzar(6);
      await m.leer();
      pausaDeB = m.ciclo.estado().pausa;
      return undefined;
    });
    expect(await m.leer()).toMatchObject({ resultado: "turno_perdido" });
    expect(pausaDeB).toMatchObject({ motivo: "limite" });
    expect(m.ciclo.estado().pausa).toEqual(pausaDeB);
  });

  test("también si lo pierde después de su último guardado", async () => {
    const m = montarCliente();
    const base = m.memoria.almacen;
    let guardados = 0;
    const almacen: Almacen = {
      ...base,
      async guardarPagina(t, lote) {
        await base.guardarPagina(t, lote);
        guardados += 1;
        if (guardados !== 2) return;
        m.ciclo.avanzar(6);
        await base.tomarTurno("otro");
      },
    };
    expect(await m.leer(almacen)).toMatchObject({ resultado: "turno_perdido" });
  });

  test("y si además X le falla", async () => {
    const m = montarCliente();
    m.x.desviar(async () => {
      m.ciclo.avanzar(6);
      await m.memoria.almacen.tomarTurno("otro");
      return limite();
    });
    expect(await m.leer()).toMatchObject({ resultado: "turno_perdido" });
    expect(m.ciclo.estado().pausa).toMatchObject({ fallas: 1, motivo: null });
  });

  test("el error no se confunde con uno de fuera", async () => {
    const m = montarCliente();
    await expect(m.memoria.almacen.estadoDeCiclo("nadie").guardar(m.ciclo.estado())).rejects.toThrow(ErrorTurnoPerdido);
  });
});

describe("un error que no es nuestro", () => {
  class ErrorDeBase extends Error {}
  const ajeno = () => new ErrorDeBase("valor señuelo en la consulta", { cause: new Error("más señuelo") });

  test.each<[string, (base: Almacen) => Partial<Almacen>]>([
    ["al guardar", () => ({ guardarPagina: async () => Promise.reject(ajeno()) })],
    ["al tomar el turno", () => ({ tomarTurno: async () => Promise.reject(ajeno()) })],
  ])("%s: sube solo su clase", async (_caso, roto) => {
    const m = montarCliente();
    const error = await m.leer({ ...m.memoria.almacen, ...roto(m.memoria.almacen) }).then(() => null, (e: unknown) => e);
    expect(error).toBeInstanceOf(ErrorDeLectura);
    expect((error as Error).message).toContain("ErrorDeBase");
    expect(`${(error as Error).message} ${(error as Error).stack}`).not.toContain("señuelo");
    expect((error as Error).cause).toBeUndefined();
  });

  test("sigue contando como falla interna", async () => {
    const m = montarCliente();
    await m.leer({ ...m.memoria.almacen, guardarPagina: async () => Promise.reject(ajeno()) }).catch(() => undefined);
    expect(m.ciclo.estado().pausa.fallas).toBe(1);
    expect(m.lineas.join("")).not.toContain("señuelo");
  });
});

describe("lo que se arma para guardar", () => {
  const publicacion = (cambios: Partial<PublicacionX> = {}): PublicacionX => ({
    id: "100",
    autorId: "7",
    autor: null,
    conversacionId: "100",
    creadaEn: hace(1_000),
    tipo: "original",
    respondeA: null,
    texto: "texto inventado",
    textoSinDestinatarios: "texto inventado",
    destinatarios: [],
    cifras: { vistas: 1, meGusta: 1, reposts: 1, citas: 1, respuestas: 1 },
    ...cambios,
  });
  const contexto = { fuente: "propias" as const, cuentaId: "7", ahora: HOY };

  function deps() {
    const m = montarCliente();
    const d: DepsLote = { almacen: m.memoria.almacen, cifrador: m.cifrador, ajustes: AJUSTES, nuevoId: () => "33333333-3333-4333-8333-333333333333" };
    return d;
  }

  test("un id repetido en la página va una sola vez", async () => {
    const lote = await armarLote(deps(), contexto, [publicacion(), publicacion()]);
    expect([lote.nuevas.length, lote.cifras.length]).toEqual([1, 1]);
  });

  test("las cifras solo son de lo propio", async () => {
    const lote = await armarLote(deps(), contexto, [publicacion({ autorId: "200" })]);
    expect(lote.cifras).toEqual([]);
  });

  test("quien lee no puede descifrar", () => {
    // @ts-expect-error: el cifrador de la lectura no trae `descifrarTexto`.
    expect(() => deps().cifrador.descifrarTexto).not.toThrow();
  });

  const filtrar = (p: PublicacionX) => {
    const f = filtrarPublicacion(p, { ...contexto, primeraLecturaEn: null, ajustes: AJUSTES });
    if (!f.guardar) throw new Error("se omitió");
    return f.fila;
  };

  test("una propia que empieza por «RT @usuario:» no lleva texto, aunque no se reconociera", () => {
    const texto = "RT @cuenta_ejemplo: texto de otro";
    expect(filtrar(publicacion({ texto }))).toMatchObject({ tipo: "republicacion", texto: null });
  });

  test("citarlo a mitad del texto no la vuelve republicación", () => {
    const texto = "Sobre RT @cuenta_ejemplo: opino";
    expect(filtrar(publicacion({ texto }))).toMatchObject({ tipo: "original", texto });
  });

  test("una respuesta propia guarda el texto sin los @usuarios del comienzo", () => {
    const p = publicacion({ tipo: "respuesta", respondeA: "95", texto: "@cuenta_ejemplo gracias", textoSinDestinatarios: "gracias" });
    expect(filtrar(p).texto).toBe("gracias");
  });

  test("lo que no es respuesta se guarda como vino", () => {
    const p = publicacion({ texto: "@cuenta_ejemplo hola", textoSinDestinatarios: "hola" });
    expect(filtrar(p).texto).toBe("@cuenta_ejemplo hola");
  });
});
