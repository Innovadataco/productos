import { inspect } from "node:util";
import { describe, expect, test } from "vitest";
import * as errores from "@/x/errores";
import { montarLector } from "./apoyo/leer-montaje";
import { leerConGasto, type Lector, type PeticionLectura } from "@/x/lectura";
import { Secreto } from "@/x/secreto";
import type { DependenciasX } from "@/x/transporte";
import { crearContador, type OpcionesContador } from "./apoyo/contador-simulado";
import { crearXSimulado, dependencias, type Paso } from "./apoyo/x-simulado";

const TOKEN = new Secreto("token-inventado");
const bien: Paso = { cuerpo: { data: [1, 2], extra: "crudo" } };

interface Montaje {
  readonly contador?: OpcionesContador;
  readonly dependencias?: Partial<DependenciasX>;
  readonly ajustes?: Lector["ajustes"];
}

function montar(guion: readonly Paso[], m: Montaje = {}) {
  const x = crearXSimulado(guion);
  const gasto = crearContador(m.contador);
  const { d, esperas } = dependencias(x.fetch, m.dependencias);
  const lector: Lector = { token: TOKEN, contador: gasto.contador, dependencias: d, ajustes: m.ajustes };
  const leer = (cambios: Partial<PeticionLectura> = {}) =>
    leerConGasto(lector, {
      ruta: "/2/users/1/mentions",
      consulta: new URLSearchParams({ max_results: "100" }),
      peorCasoMicroUsd: 1_500_000,
      clase: "menciones",
      costoMicroUsd: (cuerpo) => (cuerpo as { data: unknown[] }).data.length * 5_000,
      ...cambios,
    });
  return { ...x, ...gasto, esperas, leer };
}

describe("leerConGasto: gasto", () => {
  test("reserva el peor caso, envía y confirma lo recibido en crudo", async () => {
    const vistos: unknown[] = [];
    const x = montar([bien]);
    const cuerpo = await x.leer({ costoMicroUsd: (c) => (vistos.push(c), 10_000) });
    expect(cuerpo).toEqual({ data: [1, 2], extra: "crudo" });
    expect(vistos).toEqual([cuerpo]);
    expect(x.apuntes).toEqual([{ peorCaso: 1_500_000, clase: "menciones", estado: "confirmada", costo: 10_000 }]);
    expect(x.peticiones[0]?.url.search).toBe("?max_results=100");
  });

  test("sin saldo no se envía nada", async () => {
    const x = montar([bien], { contador: { reservasConSaldo: 0 } });
    await expect(x.leer()).rejects.toThrow(errores.ErrorXSinSaldo);
    expect(x.peticiones).toEqual([]);
  });

  test.each([400, 401, 402, 403, 404])("un %s libera la reserva y no se reintenta", async (estado) => {
    const x = montar([{ estado, cuerpo: { title: "x" } }]);
    await expect(x.leer()).rejects.toThrow(errores.ErrorX);
    expect(x.resumen()).toEqual(["liberada"]);
    expect(x.peticiones).toHaveLength(1);
    expect(x.esperas).toEqual([]);
  });

  test.each([301, 302, 307])("un %s libera, se envía una vez y es petición rechazada", async (estado) => {
    const x = montar([{ estado, cabeceras: { location: "https://otro.example/" } }, bien, bien]);
    await expect(x.leer()).rejects.toThrow(errores.ErrorXPeticionRechazada);
    expect(x.resumen()).toEqual(["liberada"]);
    expect([x.peticiones.length, x.rechazadas, x.esperas]).toEqual([1, [], []]);
  });

  test("un estado 0 nunca es éxito: se da por gastado lo más caro", async () => {
    const x = montar([], { dependencias: { fetch: async () => Response.error() } });
    await expect(x.leer()).rejects.toThrow(errores.ErrorXNoDisponible);
    expect(x.apuntes.length).toBeGreaterThan(0);
    for (const a of x.apuntes) expect([a.estado, a.costo]).toEqual(["dudosa", undefined]);
  });

  test("un token que no vale libera la reserva y no envía", async () => {
    const x = crearXSimulado([bien]);
    const gasto = crearContador();
    const lector: Lector = { token: new Secreto("a b"), contador: gasto.contador, dependencias: dependencias(x.fetch).d };
    const peticion = { ruta: "/2/users/me", consulta: new URLSearchParams(), peorCasoMicroUsd: 1, clase: "menciones" } as const;
    await expect(leerConGasto(lector, { ...peticion, costoMicroUsd: () => 1 })).rejects.toThrow(errores.ErrorXConfiguracion);
    expect([gasto.resumen(), x.peticiones]).toEqual([["liberada"], []]);
  });

  test("el tope de uso libera y no se reintenta", async () => {
    const x = montar([{ estado: 429, cuerpo: { type: "https://api.x.com/2/problems/usage-capped" } }]);
    await expect(x.leer()).rejects.toThrow(errores.ErrorXSinCreditos);
    expect(x.resumen()).toEqual(["liberada"]);
  });

  test.each<[string, Paso, unknown]>([
    ["un 503", { estado: 503 }, "liberada"],
    ["un 429", { estado: 429 }, "liberada"],
    ["sin salir", { corte: "ECONNREFUSED" }, "liberada"],
    ["un corte", { corte: "ECONNRESET" }, "dudosa:1500000"],
    ["el plazo vencido", { cuelga: true }, "dudosa:1500000"],
  ])("con %s se cierra como corresponde y se reintenta", async (_nombre, paso, cierre) => {
    const x = montar([paso, bien], { ajustes: { plazoMs: 20 } });
    await x.leer();
    expect(x.resumen()).toEqual([cierre, 10_000]);
  });

  test.each<[string, Paso]>([
    ["200 ilegible", { texto: "<html>" }],
    ["200 demasiado grande", { texto: JSON.stringify({ relleno: "a".repeat(200) }) }],
  ])("un %s se da por gastado y no se reintenta", async (_nombre, paso) => {
    const x = montar([paso], { ajustes: { respuestaMaximaBytes: 100 } });
    await expect(x.leer()).rejects.toThrow(errores.ErrorXRespuestaInvalida);
    expect(x.resumen()).toEqual(["dudosa:1500000"]);
  });

  test.each<[string, () => number]>([
    ["lanza", () => { throw new Error("cuerpo inesperado"); }],
    ["da NaN", () => Number.NaN],
    ["da un negativo", () => -1],
    ["da un decimal", () => 1.5],
  ])("si el cálculo del costo %s, se da por gastado el peor caso", async (_nombre, costoMicroUsd) => {
    const x = montar([bien]);
    await x.leer({ costoMicroUsd });
    expect(x.resumen()).toEqual(["dudosa:1500000"]);
  });

  test("si no se puede confirmar, no se entrega la página", async () => {
    const falla = new Error("contador caído");
    const x = montar([bien], { contador: { fallaAlConfirmar: falla } });
    await expect(x.leer()).rejects.toBe(falla);
    expect(x.peticiones).toHaveLength(1);
  });

  test.each([-1, 1.5, Number.NaN])("un peor caso %s no reserva ni envía", async (peorCasoMicroUsd) => {
    const x = montar([bien]);
    await expect(x.leer({ peorCasoMicroUsd })).rejects.toThrow(errores.ErrorXConfiguracion);
    expect([x.apuntes, x.peticiones]).toEqual([[], []]);
  });

  test("una ruta fuera de lista libera la reserva y no envía", async () => {
    const x = montar([bien]);
    await expect(x.leer({ ruta: "/2/users/1/likes" as PeticionLectura["ruta"] })).rejects.toThrow(
      errores.ErrorXConfiguracion,
    );
    expect(x.resumen()).toEqual(["liberada"]);
    expect(x.peticiones).toEqual([]);
  });

  // Ni éxito, ni error de HTTP, ni «no salió»: lo que nadie decidió no se libera.
  test.each([600, 999])("un estado %i, que no es de HTTP, se da por gastado", async (status) => {
    const rara = { status, ok: false, headers: new Headers(), body: null } as unknown as Response;
    const x = montar([], { dependencias: { fetch: async () => rara }, ajustes: { intentos: 1 } });
    await expect(x.leer()).rejects.toThrow(errores.ErrorXNoDisponible);
    expect(x.resumen()).toEqual(["dudosa:1500000"]);
  });

  test("un fallo no previsto al preparar el envío se da por gastado", async () => {
    const falla = new Error("fallo inventado");
    const consulta = { toString: () => { throw falla; } } as unknown as URLSearchParams;
    const x = montar([bien]);
    await expect(x.leer({ consulta })).rejects.toBe(falla);
    expect([x.resumen(), x.peticiones]).toEqual([["dudosa:1500000"], []]);
  });

  test("el contador es obligatorio", () => {
    // @ts-expect-error sin contador no hay lector
    const sin: Lector = { token: TOKEN, dependencias: dependencias(crearXSimulado([]).fetch).d };
    expect(sin).toBeDefined();
  });
});

describe("leerConGasto: reintentos y cancelación", () => {
  const limite: Paso = { estado: 429, cabeceras: { "retry-after": "7" } };

  test("cada intento reserva de nuevo y libera antes de esperar", async () => {
    const alEsperar: unknown[] = [];
    let ver = (): unknown => null;
    const x = montar([limite, limite, limite], {
      dependencias: { esperar: async (ms) => void alEsperar.push([ms, ver()]) },
    });
    ver = x.resumen;
    await expect(x.leer()).rejects.toThrow(errores.ErrorXLimite);
    expect(x.resumen()).toEqual(["liberada", "liberada", "liberada"]);
    expect(alEsperar).toEqual([
      [7_000, ["liberada"]],
      [7_000, ["liberada", "liberada"]],
    ]);
  });

  test("si el saldo se acaba entre intentos, se detiene", async () => {
    const x = montar([{ estado: 500 }, bien], { contador: { reservasConSaldo: 1 } });
    await expect(x.leer()).rejects.toThrow(errores.ErrorXSinSaldo);
    expect(x.peticiones).toHaveLength(1);
  });

  test("por encima del tope no espera", async () => {
    const x = montar([{ estado: 429, cabeceras: { "retry-after": "900" } }]);
    await expect(x.leer()).rejects.toThrow(errores.ErrorXLimite);
    expect(x.esperas).toEqual([]);
  });

  test("ya cancelada: ni reserva ni envío", async () => {
    const x = montar([bien]);
    await expect(x.leer({ senal: AbortSignal.abort() })).rejects.toThrow(errores.ErrorXCancelado);
    expect([x.apuntes, x.peticiones]).toEqual([[], []]);
  });

  test("cancelada mientras se reserva: se libera y no se envía", async () => {
    const control = new AbortController();
    const x = montar([bien], { contador: { alReservar: () => control.abort() } });
    await expect(x.leer({ senal: control.signal })).rejects.toThrow(errores.ErrorXCancelado);
    expect(x.resumen()).toEqual(["liberada"]);
    expect(x.peticiones).toEqual([]);
  });

  test("cancelada en vuelo: se da por gastada y no se reintenta", async () => {
    const control = new AbortController();
    const x = montar([{ cuelga: true }], { contador: { alReservar: () => setTimeout(() => control.abort(), 5) } });
    await expect(x.leer({ senal: control.signal })).rejects.toThrow(errores.ErrorXCancelado);
    expect(x.resumen()).toEqual(["dudosa:1500000"]);
    expect([x.peticiones.length, x.esperas]).toEqual([1, []]);
  });

  test("cancelada en vuelo en el último intento: sale como cancelada, no como X caído", async () => {
    const control = new AbortController();
    const contador = { alReservar: () => setTimeout(() => control.abort(), 5) };
    const x = montar([{ cuelga: true }], { contador, ajustes: { intentos: 1 } });
    await expect(x.leer({ senal: control.signal })).rejects.toThrow(errores.ErrorXCancelado);
  });

  test.each([["la espera atiende la señal", true], ["la espera la ignora", false]])(
    "cancelada durante la espera (%s): ni envío ni reserva",
    async (_nombre, atiende) => {
      const control = new AbortController();
      const senales: unknown[] = [];
      const esperar = async (_ms: number, senal?: AbortSignal) => {
        senales.push(senal);
        control.abort();
        if (atiende) throw new Error("abortada");
      };
      const x = montar([limite, bien], { dependencias: { esperar } });
      await expect(x.leer({ senal: control.signal })).rejects.toThrow(errores.ErrorXCancelado);
      expect(senales).toEqual([control.signal]);
      expect(x.peticiones).toHaveLength(1);
      expect(x.apuntes).toHaveLength(1);
    },
  );

  test("ningún error lleva el token ni el cuerpo de X", async () => {
    const x = montar([{ estado: 400, cuerpo: { detail: "centinela" } }]);
    const error = await x.leer().catch((e: unknown) => e);
    expect(error).toBeInstanceOf(errores.ErrorXPeticionRechazada);
    expect(inspect(error)).not.toMatch(/centinela|token-inventado/);
  });
});

describe("L6 · si liberar falla, manda el error de X", () => {
  test.each([429, 400])("un %s se sigue viendo como lo que es, y del otro se anota solo la clase", async (estado) => {
    const anotado: unknown[] = [];
    const registro = { error: (msg: string, datos?: object) => void anotado.push([msg, datos]) };
    const x = montarLector([{ estado, cabeceras: { "retry-after": "9999" } }]);
    const contador = {
      reservar: async () => ({
        confirmar: async () => {},
        liberar: async () => Promise.reject(new TypeError("dato que no debe salir")),
        darPorGastado: async () => {},
      }),
    };
    const peticion = { ruta: "/2/users/me", consulta: new URLSearchParams(), peorCasoMicroUsd: 1 } as const;
    const leida = leerConGasto(
      { ...x.lector, contador, registro },
      { ...peticion, clase: "propio", costoMicroUsd: () => 1 },
    );
    await expect(leida).rejects.toThrow(estado === 429 ? errores.ErrorXLimite : errores.ErrorXPeticionRechazada);
    expect(anotado).toEqual([["no se pudo cerrar la reserva", { error: "TypeError" }]]);
  });
});
