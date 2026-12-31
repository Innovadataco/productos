/** Lo que sacaron los revisores del 5a: cada caso falla sin su arreglo. Todo en memoria y datos inventados. */
import { describe, expect, test, vi } from "vitest";
import { leerAjustesDeContador } from "@/gasto/ajustes";
import { ejecutarCiclo, type Leer } from "@/gasto/ciclo";
import { crearContador } from "@/gasto/contador";
import { crearRepositorioEstado } from "@/gasto/estado";
import type { EstadoCiclo } from "@/gasto/freno";
import { leerGastoParaPantalla, type LecturaPropia } from "@/gasto/pantalla";
import { ErrorXSinSaldo } from "@/x/errores";
import { crearBaseFalsa } from "./apoyo/base-falsa";
import { montarCiclo } from "./apoyo/montaje";

const AHORA = new Date("2030-01-02T10:00:00.000Z");
const PAGINA: LecturaPropia = { porPagina: 20, cuentaPropia: undefined };
const ENTORNO = { VIGIA_CICLO_X_DIA: "7" };

function montar(entorno: Record<string, string> = ENTORNO) {
  const base = crearBaseFalsa();
  const contador = crearContador({
    clienteId: "inventado",
    enTransaccion: base.para("a"),
    ahora: () => AHORA,
    leerAjustes: (tx) => leerAjustesDeContador(tx, entorno),
  });
  const registrar = async (micro: number) => {
    await contador.cicloDeCobro(AHORA);
    base.registrarPrevio("a", micro);
  };
  const ver = (ahora = AHORA, lecturaPropia = PAGINA, lecturaMinimaMicroUsd = 100_000) =>
    base.para("a")((tx) => leerGastoParaPantalla(tx, { ahora, entorno, lecturaPropia, lecturaMinimaMicroUsd }));
  const guardar = (e: EstadoCiclo) => crearRepositorioEstado(base.para("a")).guardar(e);
  return { base, contador, registrar, ver, guardar };
}

const PAUSADO: EstadoCiclo = {
  pausa: { fallas: 3, hasta: new Date("2030-01-02T11:00:00.000Z"), motivo: "caida" },
  freno: null,
};

describe("H1 · la pantalla dice que no se lee nada", () => {
  test("sin día de ciclo", async () => {
    const v = await montar({}).ver();
    expect(v.detenido).toBe("sin_dia_de_ciclo");
    expect(v.mensaje).toMatch(/VIGIA_CICLO_X_DIA/);
    expect(v.modo).toEqual({ modo: "esperar", motivo: "sin_dia_de_ciclo", hasta: null, proximoSondeo: null });
  });

  test("sin gasto previo", async () => {
    const v = await montar().ver();
    expect(v).toMatchObject({ detenido: "sin_gasto_previo", modo: { modo: "esperar", motivo: "sin_gasto_previo" } });
    expect(v.mensaje).toBe(v.aviso);
  });

  test.each([
    [21_900_000, null],
    [21_900_001, "tope"],
  ])("gastados %i de 22 millones: detenido «%s»", async (previo, detenido) => {
    const m = montar();
    await m.registrar(previo);
    const v = await m.ver();
    expect(v.detenido).toBe(detenido);
    const fin = new Date("2030-01-07T00:00:00.000Z");
    const parado = { modo: "esperar", motivo: "tope_de_gasto", hasta: fin, proximoSondeo: null };
    expect(v.modo).toEqual(detenido ? parado : expect.objectContaining({ modo: "normal" }));
    expect(v.mensaje === null).toBe(detenido === null);
  });

  test("sin nada que lo impida, no hay detenido", async () => {
    const m = montar();
    await m.registrar(0);
    expect(await m.ver()).toMatchObject({ detenido: null, mensaje: null, modo: { modo: "normal" } });
  });
});

describe("M6 · el tope total usa la lectura más pequeña que se puede pedir", () => {
  test.each([
    [21_975_000, null],
    [21_975_001, "tope"],
  ])("gastados %i y una mínima de 25.000: detenido «%s», aunque la página propia no quepa", async (previo, detenido) => {
    const m = montar();
    await m.registrar(previo);
    const v = await m.ver(AHORA, PAGINA, 25_000);
    expect(v.detenido).toBe(detenido);
    const pedida = await m.contador.para("normal").reservar(25_000, "menciones");
    expect(pedida === null).toBe(detenido !== null);
  });

  test.each([0, -1, 1.5, Number.NaN])("una mínima de %s no vale", async (minima) => {
    await expect(montar().ver(AHORA, PAGINA, minima)).rejects.toThrow(RangeError);
  });
});

describe("M1 · reloj atrasado", () => {
  test("la pantalla lo dice en «detenido»", async () => {
    const m = montar();
    await m.registrar(0);
    const v = await m.ver(new Date("2029-12-06T23:59:59.000Z"));
    expect(v).toMatchObject({ detenido: "reloj_atrasado", modo: { modo: "esperar", motivo: "reloj_atrasado" } });
    expect(v.mensaje).toMatch(/reloj/);
  });

  test("el ciclo de lectura no llama a X ni toca el estado, y lo dice", async () => {
    const m = montarCiclo();
    await ejecutarCiclo(m.deps, async () => 1);
    const antes = m.estado();
    m.avanzar(-60 * 24 * 40);
    const leer = vi.fn<Leer<void>>(async () => {});
    const r = await ejecutarCiclo(m.deps, leer);
    expect(r).toMatchObject({ resultado: "reloj_atrasado", situacion: { modo: "esperar", motivo: "reloj_atrasado" } });
    expect(leer).not.toHaveBeenCalled();
    expect(m.estado()).toBe(antes);
  });
});

describe("M2 · un tope apretado por entorno no lo sube la base", () => {
  test.each([
    ["tope_x_ciclo_microusd", "VIGIA_TOPE_X_CICLO_MICROUSD", "topeMicroUsd"],
    ["tope_x_propio_microusd", "VIGIA_TOPE_X_PROPIO_MICROUSD", "topePropioMicroUsd"],
    ["dudoso_x_dia_microusd", "VIGIA_DUDOSO_X_DIA_MICROUSD", "limiteDudosoMicroUsd"],
  ] as const)("%s rige el menor de la base y el entorno", async (clave, variable, campo) => {
    const leido = async (enBase: number, enEntorno?: number) => {
      const m = montar();
      m.base.parametros.set(clave, enBase);
      const entorno = enEntorno === undefined ? {} : { [variable]: String(enEntorno) };
      return (await m.base.para("a")((tx) => leerAjustesDeContador(tx, entorno)))[campo];
    };
    expect(await leido(400_000, 1_000)).toBe(1_000);
    expect(await leido(1_000, 400_000)).toBe(1_000);
    expect(await leido(1_000)).toBe(1_000);
  });

  test("«mal puesto» se calcula con los valores ya resueltos", async () => {
    const m = montar({ ...ENTORNO, VIGIA_TOPE_X_CICLO_MICROUSD: "1000000" });
    m.base.parametros.set("tope_x_ciclo_microusd", 22_000_000);
    await m.registrar(0);
    expect((await m.ver()).propio.detenido).toBe("tope_propio_mal_puesto");
  });
});

describe("M4 · con el tope agotado, el motivo es el tope, también con pausa o freno", () => {
  test("primer ciclo con pausa", async () => {
    const m = montarCiclo({ estado: PAUSADO, gastoPrevio: 22_000_000 });
    const r = await ejecutarCiclo(m.deps, async () => 1);
    expect(r).toMatchObject({ resultado: "tope_de_gasto", situacion: { motivo: "tope_de_gasto" } });
  });

  test("primer ciclo con freno", async () => {
    const m = montarCiclo({ gastoPrevio: 21_999_990, ajustes: { limiteDudosoMicroUsd: 1 } });
    // Queda abierta: completa el tope y, por dudosa, pone el freno.
    await m.contador.para("sondeo").reservar(10, "menciones");
    const r = await ejecutarCiclo(m.deps, async () => 1);
    expect(r).toMatchObject({ resultado: "tope_de_gasto", situacion: { motivo: "tope_de_gasto" } });
  });
});

describe("M5 · lo propio negado y atrapado no es una falla", () => {
  test("siguen las menciones y las fallas quedan en cero", async () => {
    const m = montarCiclo({ topePropioMicroUsd: 1 });
    const r = await ejecutarCiclo(m.deps, async (_modo, contador) => {
      expect(await contador.reservar(10, "propio")).toBeNull();
      await (await contador.reservar(10, "menciones"))!.confirmar(10);
    });
    expect(r.resultado).toBe("leido");
    expect(m.estado().pausa.fallas).toBe(0);
  });
});

describe("L3 · lo propio en su tope y el freno a la vez", () => {
  test("manda el de lo propio", async () => {
    const m = montarCiclo({ topePropioMicroUsd: 1, ajustes: { limiteDudosoMicroUsd: 1 } });
    await m.contador.para("sondeo").reservar(1, "propio");
    const de = m.contador.para("normal");
    expect(await de.reservar(1, "propio")).toBeNull();
    expect(de.negadaPor()).toBe("tope_propio");
  });
});

describe("L5 · los mensajes dicen qué tocar", () => {
  test("día de ciclo, tope mal puesto", async () => {
    const { ErrorDiaDeCicloInvalido } = await import("@/gasto/ciclo-cobro");
    const { MENSAJE_TOPE_PROPIO_MAL_PUESTO } = await import("@/gasto/mensajes");
    expect(new ErrorDiaDeCicloInvalido().message).toMatch(/VIGIA_CICLO_X_DIA.*agente.*web/);
    expect(MENSAJE_TOPE_PROPIO_MAL_PUESTO).toMatch(/tope_x_propio_microusd.*tope_x_ciclo_microusd/);
  });
});

describe("L5 · el dato que no se entiende", () => {
  test("dice qué hacer", async () => {
    const { ErrorRespuestaDeGasto } = await import("@/gasto/transaccion");
    expect(new ErrorRespuestaDeGasto().message).toMatch(/migraciones/);
  });
});

describe("L8 y L9 · la pantalla", () => {
  test("L8 · con autores, la página propia cuesta más y ya no cabe", async () => {
    const m = montar();
    await m.registrar(0);
    await (await m.contador.para("normal").reservar(11_900_000, "propio"))!.confirmar(11_900_000);
    expect((await m.ver()).propio.detenido).toBeNull();
    expect((await m.ver(AHORA, { ...PAGINA, conAutor: true })).propio.detenido).toBe("tope_propio");
  });

  test("L9 · la pausa sale con el mismo recorte que el modo", async () => {
    const m = montar();
    await m.registrar(0);
    await m.guardar({ ...PAUSADO, pausa: { ...PAUSADO.pausa, hasta: new Date("2030-06-01T00:00:00.000Z") } });
    const v = await m.ver();
    expect(v.pausa.hasta).toEqual(v.modo.hasta);
  });
});
