/** El contador de la base contra una base falsa: la batería común y lo propio de su lógica. Datos inventados. */
import { describe, expect, test } from "vitest";
import { crearContador, ErrorReservaNoAbierta } from "@/gasto/contador";
import { leerAjustesDeContador } from "@/gasto/ajustes";
import { ErrorDiaDeCicloInvalido } from "@/gasto/ciclo-cobro";
import { ErrorX } from "@/x/errores";
import { crearBaseFalsa } from "./apoyo/base-falsa";
import { contratoDelContador, type AjustesDelContrato, type Cuenta } from "./apoyo/contrato-contador";

function cuenta(base: ReturnType<typeof crearBaseFalsa>, cliente: string, a: AjustesDelContrato): Cuenta {
  const contador = crearContador({
    clienteId: "inventado",
    enTransaccion: base.para(cliente),
    ahora: a.ahora,
    leerAjustes: async () => ({
      topeMicroUsd: a.topeMicroUsd,
      topePropioMicroUsd: a.topePropioMicroUsd(),
      limiteDudosoMicroUsd: a.limiteDudosoMicroUsd,
      diaDeCiclo: a.diaDeCiclo(),
    }),
  });
  const registrarPrevio = async (micro: number) => {
    await contador.cicloDeCobro(a.ahora());
    base.registrarPrevio(cliente, micro);
  };
  return { contador, registrarPrevio };
}

contratoDelContador("sobre una base falsa", async (ajustes) => {
  const base = crearBaseFalsa();
  return { ...cuenta(base, "a", ajustes), otra: cuenta(base, "b", ajustes) };
});

const AHORA = new Date("2030-01-02T10:00:00.000Z");

/** Con los parámetros de la base falsa, como en producción. */
function montar(dia: number | null = 7) {
  const base = crearBaseFalsa();
  const entorno = dia === null ? {} : { VIGIA_CICLO_X_DIA: String(dia) };
  const contador = crearContador({
    clienteId: "inventado",
    enTransaccion: base.para("a"),
    ahora: () => AHORA,
    leerAjustes: (tx) => leerAjustesDeContador(tx, entorno),
  });
  const registrar = async (micro = 0) => {
    await contador.cicloDeCobro(AHORA);
    base.registrarPrevio("a", micro);
  };
  return { base, contador, registrar };
}

describe("lo propio del contador de la base", () => {
  test("reservar, cerrar y abrir ciclo toman el candado antes de leer", async () => {
    const m = montar();
    await m.registrar();
    expect(m.base.sentencias[0]).toBe("BLOQUEO");
    m.base.sentencias.length = 0;
    const reserva = await m.contador.para("normal").reservar(10, "menciones");
    expect(m.base.sentencias[0]).toBe("BLOQUEO");
    m.base.sentencias.length = 0;
    await reserva!.liberar();
    expect(m.base.sentencias[0]).toBe("BLOQUEO");
  });

  test.each([
    ["confirmar", 904],
    ["liberar", 900],
    ["darPorGastado", 910],
  ] as const)("«%s» deja el total del ciclo en %i", async (cierre, total) => {
    const m = montar();
    await m.registrar(900);
    const reserva = await m.contador.para("normal").reservar(10, "menciones");
    expect(m.base.ciclos()[0]!.total_micro).toBe(910n);
    await reserva![cierre](4);
    expect(m.base.ciclos()[0]!.total_micro).toBe(BigInt(total));
  });

  test("cerrar dos veces es un error propio que no toca el total", async () => {
    const m = montar();
    await m.registrar();
    const reserva = await m.contador.para("normal").reservar(10, "menciones");
    await reserva!.confirmar(3);
    const error = await reserva!.liberar().then(() => null, (e: unknown) => e);
    expect(error).toBeInstanceOf(ErrorReservaNoAbierta);
    expect(error).not.toBeInstanceOf(ErrorX);
    expect(m.base.ciclos()[0]!.total_micro).toBe(3n);
  });

  test("bajar el tope en los parámetros rige desde la siguiente reserva", async () => {
    const m = montar();
    await m.registrar();
    expect(await m.contador.para("normal").reservar(10, "menciones")).not.toBeNull();
    m.base.parametros.set("tope_x_ciclo_microusd", 10);
    const de = m.contador.para("normal");
    expect(await de.reservar(1, "menciones")).toBeNull();
    expect(de.negadaPor()).toBe("tope");
  });

  test("sin día de ciclo no abre nada ni reserva", async () => {
    const m = montar(null);
    await expect(m.contador.para("normal").reservar(10, "menciones")).rejects.toBeInstanceOf(ErrorDiaDeCicloInvalido);
    await expect(m.contador.cicloDeCobro(AHORA)).rejects.toBeInstanceOf(ErrorDiaDeCicloInvalido);
    expect(m.base.ciclos()).toEqual([]);
  });

  test("quien reserva tiene que decir si es propio o de menciones", async () => {
    const m = montar();
    await m.registrar();
    // @ts-expect-error sin la clase no compila
    await expect(m.contador.para("normal").reservar(10)).rejects.toThrow(RangeError);
  });

  test("la reserva queda marcada como propia o no", async () => {
    const m = montar();
    await m.registrar();
    await m.contador.para("normal").reservar(10, "propio");
    await m.contador.para("normal").reservar(10, "menciones");
    expect(m.base.reservas().map((r) => r.propio)).toEqual([true, false]);
  });

  test("un día de ciclo guardado en la base no vale: solo la variable de entorno", async () => {
    const m = montar(null);
    m.base.parametros.set("ciclo_x_dia", 7);
    await expect(m.contador.para("normal").reservar(10, "menciones")).rejects.toBeInstanceOf(ErrorDiaDeCicloInvalido);
  });

  test.each([0, -1, 1.5, Number.NaN, Number.MAX_SAFE_INTEGER + 1])("no reserva un peor caso de %d", async (monto) => {
    const m = montar();
    await expect(m.contador.para("normal").reservar(monto, "menciones")).rejects.toThrow(RangeError);
    expect(m.base.sentencias).toEqual([]);
  });

  test.each([-1, 1.5, Number.NaN])("no confirma un costo de %d: la reserva sigue abierta", async (costo) => {
    const m = montar();
    await m.registrar();
    const reserva = await m.contador.para("normal").reservar(10, "menciones");
    await expect(reserva!.confirmar(costo)).rejects.toThrow(RangeError);
    expect(m.base.reservas()[0]!.estado).toBe("abierta");
  });
});
