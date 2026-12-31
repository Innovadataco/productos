/** La lectura de punta a punta: conector real contra un X de mentira, almacén y contador en memoria. */
import { AJUSTES } from "./apoyo/ajustes";
import { inspect } from "node:util";
import { describe, expect, test } from "vitest";
import { DURACION_TURNO_MS, type Almacen } from "@/lectura/almacen";
import { ErrorDeLectura } from "@/lectura/leer-cliente";
import { estadoInicial } from "@/lectura/recorrido";
import { ErrorXNoDisponible } from "@/x/errores";
import { AJUSTES_X } from "@/x/parametros";
import { entradas, montarCliente, SENUELO, TOKEN } from "./apoyo/montaje-cliente";

type Montado = ReturnType<typeof montarCliente>;
const json = (cuerpo: unknown, estado = 200) => new Response(JSON.stringify(cuerpo), { status: estado });
const ruta = (u: URL) => u.pathname.split("/").at(-1);

describe("un ciclo", () => {
  test("lee las dos fuentes, guarda cifrado y deja las marcas", async () => {
    const m = montarCliente();
    const r = await m.leer();
    expect(r.resultado).toBe("ciclo");
    expect(r.resultado === "ciclo" && r.ciclo.resultado).toBe("leido");
    expect(await m.ids()).toEqual(["1001", "1002", "1003", "2001", "2002"]);
    expect([(await m.memoria.almacen.leerEstado("menciones")).marca, (await m.memoria.almacen.leerEstado("propias")).marca])
      .toEqual(["1003", "2002"]);
    const volcado = await m.memoria.volcar();
    expect(volcado.cifras.map((c) => c.xId).sort()).toEqual(["2001", "2002"]);
    const fila = volcado.filas.find((f) => f.xId === "1001")!;
    expect(m.cifrador.descifrarTexto(fila.id, fila.textoSobre)).toBe(`${SENUELO} 1001`);
    expect(await m.memoria.almacen.tomarTurno("otro")).toBe(true);
  });

  test("una republicación propia se guarda sin texto", async () => {
    const [una] = entradas(1, 2_000, new Date("2030-01-02T00:00:00.000Z"), "7");
    const m = montarCliente({ datos: { propias: [{ ...una!, republica: "95" }] } });
    await m.leer();
    expect((await m.memoria.volcar()).filas.find((f) => f.xId === "2001")?.textoSobre).toBeNull();
  });

  test("sin permiso no se llama a X y lo dice", async () => {
    const m = montarCliente();
    m.permiso.quitar();
    expect(await m.leer()).toMatchObject({ resultado: "sin_permiso" });
    expect([m.x.peticiones, m.ciclo.total()]).toEqual([[], 0]);
    expect(await m.memoria.almacen.tomarTurno("otro")).toBe(true);
  });

  test("dos a la vez: solo uno lee", async () => {
    const m = montarCliente();
    const [a, b] = await Promise.all([m.leer(), m.leer()]);
    expect([a.resultado, b.resultado].sort()).toEqual(["ciclo", "ocupado"]);
    // Menciones, propias y seguidores de un solo lector.
    expect(m.x.peticiones).toHaveLength(3);
  });

  test("el turno dura más que el peor caso de una página", () => {
    const { intentos, plazoMs, esperaMaximaMs } = AJUSTES_X;
    expect(DURACION_TURNO_MS).toBeGreaterThan(intentos * plazoMs + (intentos - 1) * esperaMaximaMs);
  });

  test("la falla de una fuente no borra lo guardado de la otra", async () => {
    const m = montarCliente();
    m.x.desviar((_n, u) => (ruta(u) === "tweets" ? json({}) : undefined));
    const r = await m.leer();
    // Con las menciones bien, la falla queda en la pausa de lo propio y el ciclo termina leído.
    expect(r.resultado === "ciclo" && r.ciclo.resultado).toBe("leido");
    expect((await m.memoria.almacen.leerRelectura()).propioFallas).toBe(1);
    expect(await m.ids()).toEqual(["1001", "1002", "1003"]);
    expect((await m.memoria.almacen.leerEstado("menciones")).marca).toBe("1003");
  });

  test("turno vencido a mitad: quien lo perdió no guarda", async () => {
    const m = montarCliente({ datos: { menciones: entradas(150, 0, new Date("2030-01-02T00:00:00.000Z")) } });
    m.x.desviar(async (n) => {
      if (n !== 2) return undefined;
      m.ciclo.avanzar(6);
      await m.memoria.almacen.tomarTurno("otro");
      return undefined;
    });
    expect(await m.leer()).toMatchObject({ resultado: "turno_perdido" });
    expect(await m.ids()).toHaveLength(AJUSTES.porPaginaHistoria);
    expect((await m.memoria.almacen.leerEstado("menciones")).recorrido?.cursor).toBe("p50");
    // Tampoco escribe la pausa: queda la que anotó antes de perder el turno.
    expect(m.ciclo.estado().pausa).toMatchObject({ fallas: 1, motivo: null });
  });
});

/** Envuelve el almacén: cuando «muere», nada más responde, ni soltar el turno. */
function mortal(base: Almacen, cuando: { antesDe?: number; despuesDe?: number }) {
  let guardados = 0;
  let muerto = false;
  const vivo = () => {
    if (muerto) throw new Error("proceso muerto");
  };
  const almacen: Almacen = {
    clienteId: base.clienteId,
    turnoMs: base.turnoMs,
    tomarTurno: async (t) => (vivo(), base.tomarTurno(t)),
    soltarTurno: async (t) => (vivo(), base.soltarTurno(t)),
    estadoDeCiclo: (t) => {
      const repositorio = base.estadoDeCiclo(t);
      return { leer: async () => (vivo(), repositorio.leer()), guardar: async (e) => (vivo(), repositorio.guardar(e)) };
    },
    leerEstado: async (f) => (vivo(), base.leerEstado(f)),
    leerRelectura: async () => (vivo(), base.leerRelectura()),
    propiasDesde: async (d) => (vivo(), base.propiasDesde(d)),
    borrarVencido: async (n) => (vivo(), base.borrarVencido(n)),
    guardarRelectura: async (t, l) => (vivo(), base.guardarRelectura(t, l)),
    consultar: async (c) => (vivo(), base.consultar(c)),
    async guardarPagina(t, lote) {
      vivo();
      guardados += 1;
      muerto = guardados === cuando.antesDe;
      vivo();
      await base.guardarPagina(t, lote);
      muerto = guardados === cuando.despuesDe;
      vivo();
    },
  };
  return { almacen, matar: () => void (muerto = true) };
}

describe("morir a mitad", () => {
  const AHORA = new Date("2030-01-02T00:00:00.000Z");
  const datos = { menciones: entradas(250, 0, AHORA), propias: entradas(130, 5_000, AHORA, "7") };
  const TODAS = [...datos.menciones, ...datos.propias].map((e) => e.id).sort();

  async function terminarDeLeer(m: Montado) {
    // El turno del muerto vence y otro proceso sigue.
    for (let i = 0; i < 3; i += 1) {
      m.ciclo.avanzar(6);
      await m.leer();
    }
    expect(await m.ids()).toEqual(TODAS);
    const volcado = await m.memoria.volcar();
    expect(volcado.cifras).toHaveLength(130);
    for (const fuente of ["menciones", "propias"] as const) {
      expect((await m.memoria.almacen.leerEstado(fuente)).recorrido).toBeNull();
    }
  }

  // Tres páginas de menciones y dos de propias: cinco guardados.
  test.each([1, 2, 3, 4, 5])("antes del guardado %i", async (n) => {
    const m = montarCliente({ datos });
    await expect(m.leer(mortal(m.memoria.almacen, { antesDe: n }).almacen)).rejects.toThrow();
    await terminarDeLeer(m);
  });

  test.each([1, 2, 3, 4, 5])("después del guardado %i", async (n) => {
    const m = montarCliente({ datos });
    await expect(m.leer(mortal(m.memoria.almacen, { despuesDe: n }).almacen)).rejects.toThrow();
    await terminarDeLeer(m);
  });

  test.each([2, 3, 5])("entre páginas, al pedir la petición %i", async (n) => {
    const m = montarCliente({ datos });
    const envuelto = mortal(m.memoria.almacen, {});
    m.x.desviar((i) => {
      // Desde esa petición ya no llega nada, tampoco a los reintentos.
      if (i < n) return undefined;
      envuelto.matar();
      throw new Error("proceso muerto");
    });
    // El ciclo no logra anotar la falla y relanza la de X.
    await expect(m.leer(envuelto.almacen)).rejects.toThrow(ErrorXNoDisponible);
    // Quedó a medias y con el turno tomado.
    expect((await m.ids()).length).toBeLessThan(TODAS.length);
    expect(await m.memoria.almacen.tomarTurno("otro")).toBe(false);
    m.x.desviar(() => undefined);
    await terminarDeLeer(m);
  });
});

describe("historia en varios ciclos", () => {
  test("para en su tope de USD 5 y después solo lee lo nuevo", async () => {
    const AHORA = new Date("2030-01-02T00:00:00.000Z");
    const propias = entradas(1_500, 10_000, AHORA, "7");
    const m = montarCliente({ dueno: false, datos: { menciones: [], propias } });
    // Cuatro ciclos de historia, a 5 páginas de 50, y uno de lo nuevo.
    for (let i = 0; i < 5; i += 1) {
      await m.leer();
      m.ciclo.avanzar();
    }
    expect(await m.ids()).toHaveLength(1_000);
    const estado = await m.memoria.almacen.leerEstado("propias");
    expect([estado.marca, estado.historiaParcial, estado.recorrido]).toEqual(["11500", true, null]);
    // Aparte va la cifra de seguidores del día.
    expect(m.ciclo.total() - AJUSTES_X.tarifaUsuarioMicroUsd).toBeLessThanOrEqual(5_000_000);
    const ultima = m.x.peticiones.filter((u) => ruta(u) === "tweets").at(-1)!;
    expect(ultima.searchParams.get("since_id")).toBe("11500");
  });
});

test("al cerrar la historia no pide la página siguiente", async () => {
  const propias = entradas(500, 10_000, new Date("2030-01-02T00:00:00.000Z"), "7");
  const lectura = { primeraLecturaTopeMicroUsd: 1_000_000 };
  const m = montarCliente({ dueno: false, lectura, datos: { menciones: [], propias } });
  await m.leer();
  expect(await m.ids()).toHaveLength(200);
  expect(m.x.peticiones.filter((u) => ruta(u) === "tweets")).toHaveLength(200 / AJUSTES.porPaginaHistoria);
});

describe("releer", () => {
  async function releerPropias(m: Montado) {
    await m.memoria.reponerEstado(estadoInicial("propias"));
    await m.leer();
  }
  const respuesta = { ...entradas(1, 2_000, new Date("2030-01-02T00:00:00.000Z"), "7")[0]!, respondeA: "95", conversacionId: "90" };

  test("no alarga vencimientos ni recrea terceros ya borrados", async () => {
    const m = montarCliente({ datos: { propias: [respuesta] } });
    await m.leer();
    const antes = await m.memoria.volcar();
    expect(antes.terceros).toHaveLength(1);
    m.pasarDias(4);
    await releerPropias(m);
    const despues = await m.memoria.volcar();
    expect(despues.terceros).toEqual([]);
    // Las menciones vencieron a las 72 h: se borraron y releer no las trae de vuelta.
    expect(despues.filas.filter((f) => f.origen === "mencion")).toEqual([]);
  });

  test("una borrada por id con huella vigente no vuelve", async () => {
    const m = montarCliente();
    await m.leer();
    const huella = m.cifrador.huella("2001");
    await m.memoria.olvidar({ xId: "2001", huella }, new Date("2030-02-01T00:00:00.000Z"));
    m.pasarDias(1);
    await releerPropias(m);
    expect(await m.ids("propia")).toEqual(["2002"]);
    expect((await m.memoria.volcar()).cifras.filter((c) => c.xId === "2001")).toEqual([]);
  });
});

describe("cursor inservible", () => {
  const AHORA = new Date("2030-01-02T00:00:00.000Z");
  const datos = { menciones: entradas(150, 0, AHORA) };

  test("rechazado: se tira, se sigue con la otra fuente y a la tercera vuelta es falla", async () => {
    const m = montarCliente({ datos });
    m.x.desviar((_n, u) => (u.searchParams.has("pagination_token") ? json({}, 400) : undefined));
    const resultados: string[] = [];
    for (let i = 0; i < 3; i += 1) {
      const r = await m.leer();
      resultados.push(r.resultado === "ciclo" ? r.ciclo.resultado : r.resultado);
      m.ciclo.avanzar();
    }
    expect(resultados).toEqual(["leido", "leido", "falla"]);
    const estado = await m.memoria.almacen.leerEstado("menciones");
    expect([estado.vueltas, estado.recorrido, estado.marca]).toEqual([3, null, null]);
    expect(await m.ids("propia")).toHaveLength(2);
  });

  test("página repetida: la pagada se guarda y a la tercera vuelta es falla", async () => {
    const m = montarCliente({ datos });
    const repetida = { data: [], meta: { result_count: 0, next_token: "p100" } };
    m.x.desviar((_n, u) => (u.searchParams.get("pagination_token") === "p100" ? json(repetida) : undefined));
    const resultados: string[] = [];
    for (let i = 0; i < 3; i += 1) {
      const r = await m.leer();
      resultados.push(r.resultado === "ciclo" ? r.ciclo.resultado : r.resultado);
      m.ciclo.avanzar();
    }
    expect(resultados).toEqual(["leido", "leido", "falla"]);
    expect(await m.ids("mencion")).toHaveLength(100);
  });

  test("un rechazo sin cursor es falla de una vez", async () => {
    const m = montarCliente();
    m.x.desviar(() => json({}, 400));
    const r = await m.leer();
    expect(r.resultado === "ciclo" && r.ciclo.resultado).toBe("falla");
    expect([m.ciclo.estado().pausa.fallas, m.x.peticiones.length]).toEqual([1, 1]);
  });
});

describe("permiso rechazado", () => {
  test("renueva una vez y sigue", async () => {
    const m = montarCliente();
    m.x.desviar((n) => (n === 1 ? json({}, 401) : undefined));
    const r = await m.leer();
    expect(r.resultado === "ciclo" && r.ciclo.resultado).toBe("leido");
    expect(m.permiso.pedidos).toEqual(["1"]);
    expect(await m.ids()).toHaveLength(5);
  });

  test("si sigue rechazando, no renueva de nuevo y queda sin permiso", async () => {
    const m = montarCliente();
    m.x.desviar(() => json({}, 401));
    const r = await m.leer();
    expect(r.resultado === "ciclo" && r.ciclo.situacion.motivo).toBe("sin_permiso");
    expect([m.permiso.pedidos, m.x.peticiones.length]).toEqual([["1"], 2]);
  });
});

describe("renovación una vez por ciclo", () => {
  test("el 401 de la segunda fuente ya no renueva", async () => {
    const m = montarCliente();
    m.x.desviar((n) => (n === 1 || n === 3 ? json({}, 401) : undefined));
    const r = await m.leer();
    expect(r.resultado === "ciclo" && r.ciclo.situacion.motivo).toBe("sin_permiso");
    expect([m.permiso.pedidos, m.x.peticiones.length]).toEqual([["1"], 3]);
  });
});

describe("renovación sin permiso", () => {
  test("no reintenta y queda sin permiso", async () => {
    const m = montarCliente();
    m.permiso.noRenovar();
    m.x.desviar(() => json({}, 401));
    const r = await m.leer();
    expect(r.resultado === "ciclo" && r.ciclo.situacion.motivo).toBe("sin_permiso");
    expect(m.x.peticiones).toHaveLength(1);
  });
});

describe("sondeo", () => {
  const pausado = { pausa: { fallas: 3, hasta: new Date("2030-01-02T00:00:00.000Z"), motivo: "caida" as const }, freno: null };

  test("lee una sola fuente, 5 publicaciones con una reserva, y luego el ciclo sigue", async () => {
    const menciones = entradas(8, 0, new Date("2030-01-02T00:00:00.000Z"));
    const m = montarCliente({ estado: pausado, datos: { menciones } });
    const r = await m.leer();
    expect(r.resultado === "ciclo" && r.ciclo.resultado).toBe("leido");
    const cobradas = m.ciclo.apuntes.filter((a) => a.estado !== "liberada");
    expect(cobradas.map((a) => a.modo)).toEqual(["sondeo", "normal", "normal", "normal"]);
    expect(m.x.peticiones[0]!.searchParams.get("max_results")).toBe("5");
    // Con menciones: lo propio puede estar detenido por su tope y el sondeo no saldría nunca.
    expect(m.x.peticiones[0]!.pathname).toMatch(/mentions$/);
  });

  test.each<[string, number, string[]]>([
    ["una caída hace una sola petición y no renueva", 500, []],
    ["un 401 renueva el permiso y no reintenta", 401, ["1"]],
  ])("%s", async (_caso, estado, renovados) => {
    const m = montarCliente({ estado: pausado });
    m.x.desviar(() => json({}, estado));
    await m.leer();
    expect([m.x.peticiones.length, m.permiso.pedidos]).toEqual([1, renovados]);
  });

  test("un límite de X se trata como límite, no como caída", async () => {
    const m = montarCliente({ estado: pausado });
    m.x.desviar(() => new Response("{}", { status: 429, headers: { "retry-after": "5" } }));
    await m.leer();
    expect(m.ciclo.estado().pausa).toMatchObject({ fallas: 3 });
    expect(m.x.peticiones).toHaveLength(1);
    const r = await m.leer();
    expect(r.resultado === "ciclo" && r.ciclo.situacion.motivo).toBe("limite");
  });

  test("guarda lo que trae y no mueve el estado", async () => {
    const m = montarCliente({ estado: pausado, datos: { menciones: entradas(8, 0, new Date("2030-01-02T00:00:00.000Z")) } });
    // Muere tras guardar el sondeo: lo que se ve es solo lo que hizo él.
    await expect(m.leer(mortal(m.memoria.almacen, { despuesDe: 1 }).almacen)).rejects.toThrow(ErrorDeLectura);
    expect(await m.ids()).toHaveLength(5);
    expect(await m.memoria.almacen.leerEstado("menciones")).toEqual(estadoInicial("menciones"));
  });
});

describe("nada en claro y gasto acotado", () => {
  test("ni el texto ni el token salen en el almacén, los errores ni el registro", async () => {
    const m = montarCliente();
    const roto: Almacen = {
      ...m.memoria.almacen,
      guardarPagina: async () => Promise.reject(new TypeError("la base no respondió")),
      soltarTurno: async () => Promise.reject(new TypeError("tampoco suelta")),
    };
    const error = await m.leer(roto).then(() => null, (e: unknown) => e);
    expect(error).toBeInstanceOf(ErrorDeLectura);
    m.ciclo.avanzar(6);
    await m.leer();
    const todo = [JSON.stringify(await m.memoria.volcar()), inspect(error), m.lineas.join("")].join("\n");
    expect(m.lineas.join("")).toContain("turno");
    expect(todo).not.toContain(TOKEN);
    expect(todo).not.toContain("inventado ");
  });

  test("una página que siempre tumba el guardado llega a la pausa", async () => {
    const m = montarCliente({ datos: { menciones: entradas(100, 0, new Date("2030-01-02T00:00:00.000Z")) } });
    const roto: Almacen = { ...m.memoria.almacen, guardarPagina: async () => Promise.reject(new Error("no entra")) };
    for (let i = 0; i < 100; i += 1) {
      await m.leer(roto).catch(() => undefined);
      m.ciclo.avanzar();
    }
    expect(m.ciclo.estado().pausa.fallas).toBeGreaterThanOrEqual(3);
    // 3 lecturas de 100 y unos pocos sondeos de 5 en 8 horas, a 0,001 cada publicación.
    expect(m.x.peticiones.length).toBeLessThanOrEqual(10);
    expect(m.ciclo.total()).toBeLessThanOrEqual(3 * 100_000 + 7 * 5_000);
  });
});
