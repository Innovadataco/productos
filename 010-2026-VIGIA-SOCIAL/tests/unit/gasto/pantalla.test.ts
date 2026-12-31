/** El estado del gasto para la pantalla: solo lee. Base falsa y datos inventados. */
import { describe, expect, test } from "vitest";
import { leerAjustesDeContador } from "@/gasto/ajustes";
import { crearContador } from "@/gasto/contador";
import { crearRepositorioEstado } from "@/gasto/estado";
import {
  AVISO_SOLO_GASTO_DE_VIGIA,
  MENSAJE_SIN_GASTO_PREVIO,
  MENSAJE_TOPE_PROPIO,
  MENSAJE_TOPE_PROPIO_MAL_PUESTO,
} from "@/gasto/mensajes";
import { leerGastoParaPantalla, type LecturaPropia } from "@/gasto/pantalla";
import { crearBaseFalsa } from "./apoyo/base-falsa";

const AHORA = new Date("2030-01-02T10:00:00.000Z");
const LUEGO = new Date("2030-03-02T10:00:00.000Z");

/** La página propia más pequeña de estas pruebas: 20 publicaciones a la tarifa alta, 100.000 de peor caso. */
const LECTURA_PROPIA: LecturaPropia = { porPagina: 20, cuentaPropia: undefined };

function montar(dia: number | null = 7) {
  const base = crearBaseFalsa();
  const entorno = dia === null ? {} : { VIGIA_CICLO_X_DIA: String(dia) };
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
  const ver = (ahora = AHORA, lecturaPropia = LECTURA_PROPIA, lecturaMinimaMicroUsd = 25_000) =>
    base.para("a")((tx) => leerGastoParaPantalla(tx, { ahora, entorno, lecturaPropia, lecturaMinimaMicroUsd }));
  return { base, contador, registrar, ver };
}

describe("estado para la pantalla", () => {
  test("sin nada guardado: ciclo calculado, previo sin registrar y el aviso", async () => {
    const m = montar();
    expect(await m.ver()).toEqual({
      topeMicroUsd: 22_000_000,
      ciclo: {
        inicio: new Date("2029-12-07T00:00:00.000Z"),
        fin: new Date("2030-01-07T00:00:00.000Z"),
        totalMicroUsd: 0,
        previoMicroUsd: null,
        topePropioMicroUsd: 12_000_000,
      },
      propio: { topeMicroUsd: 12_000_000, gastadoMicroUsd: 0, detenido: null, mensaje: null },
      pausa: { fallas: 0, hasta: null, motivo: null },
      frenoPuesto: false,
      // Sin previo no se lee nada: el modo no puede decir «normal».
      detenido: "sin_gasto_previo",
      mensaje: MENSAJE_SIN_GASTO_PREVIO,
      modo: { modo: "esperar", motivo: "sin_gasto_previo", hasta: null, proximoSondeo: null },
      aviso: MENSAJE_SIN_GASTO_PREVIO,
      limite: AVISO_SOLO_GASTO_DE_VIGIA,
    });
    expect(m.base.ciclos()).toEqual([]);
  });

  test("registrado en cero no se ve como sin registrar", async () => {
    const m = montar();
    await m.registrar(0);
    expect(await m.ver()).toMatchObject({ ciclo: { previoMicroUsd: 0 }, aviso: null });
  });

  test("con gasto y freno puesto dice total, previo y freno", async () => {
    const m = montar();
    await m.registrar(900);
    await (await m.contador.para("normal").reservar(500_000, "menciones"))!.darPorGastado();
    expect(await m.ver()).toMatchObject({
      ciclo: { totalMicroUsd: 500_900, previoMicroUsd: 900 },
      frenoPuesto: true,
      modo: { motivo: "freno" },
    });
  });

  test("con el ciclo guardado ya vencido, calcula el nuevo sin escribirlo", async () => {
    const m = montar();
    await m.registrar(900);
    expect((await m.ver(LUEGO)).ciclo).toMatchObject({
      fin: new Date("2030-03-07T00:00:00.000Z"),
      totalMicroUsd: 0,
      previoMicroUsd: 0,
    });
    expect(m.base.ciclos()).toHaveLength(1);
  });

  test("dice la pausa guardada", async () => {
    const m = montar();
    const hasta = new Date("2030-01-02T11:00:00.000Z");
    const pausa = { fallas: 3, hasta, motivo: "caida" as const };
    await m.registrar(0);
    await crearRepositorioEstado(m.base.para("a")).guardar({ pausa, freno: null });
    expect(await m.ver()).toMatchObject({ pausa, modo: { modo: "esperar", motivo: "caida", hasta } });
  });

  test("sin día de ciclo no hay ciclo que mostrar", async () => {
    expect(await montar(null).ver()).toMatchObject({ ciclo: null, aviso: null, limite: AVISO_SOLO_GASTO_DE_VIGIA });
  });

  test("dice que lo propio llegó a su tope", async () => {
    const m = montar();
    m.base.parametros.set("tope_x_propio_microusd", 100);
    await m.registrar(0);
    await m.contador.para("normal").reservar(100, "propio");
    expect((await m.ver()).propio).toEqual({
      topeMicroUsd: 100,
      gastadoMicroUsd: 100,
      detenido: "tope_propio",
      mensaje: MENSAJE_TOPE_PROPIO,
    });
  });

  test.each([1_000, 2_000])("un tope propio de %i sobre uno de ciclo de 1000 se ve como mal puesto", async (propio) => {
    const m = montar();
    m.base.parametros.set("tope_x_ciclo_microusd", 1_000);
    m.base.parametros.set("tope_x_propio_microusd", propio);
    await m.registrar(0);
    expect((await m.ver()).propio).toMatchObject({
      topeMicroUsd: propio,
      detenido: "tope_propio_mal_puesto",
      mensaje: MENSAJE_TOPE_PROPIO_MAL_PUESTO,
    });
  });

  // Tope propio de 12 millones: con 100.000 libres la página aún cabe; con uno menos, no.
  test.each([
    ["justo por debajo", 11_899_999, null],
    ["en el borde", 11_900_000, null],
    ["justo por encima", 11_900_001, "tope_propio"],
    ["con 11,91 de 12", 11_910_000, "tope_propio"],
  ])("lo propio %s (%i): la pantalla dice lo mismo que el contador", async (_caso, gastado, detenido) => {
    const m = montar();
    await m.registrar(0);
    await (await m.contador.para("normal").reservar(gastado, "propio"))!.confirmar(gastado);
    expect((await m.ver()).propio).toMatchObject({ gastadoMicroUsd: gastado, detenido });
    const pagina = await m.contador.para("normal").reservar(100_000, "propio");
    expect(pagina === null).toBe(detenido !== null);
  });

  test("con la tarifa propia la misma página cuesta menos y aún cabe", async () => {
    const m = montar();
    await m.registrar(0);
    await (await m.contador.para("normal").reservar(11_910_000, "propio"))!.confirmar(11_910_000);
    const cuentaPropia = { id: "200", esDuenoDeLaApp: true };
    expect((await m.ver(AHORA, { porPagina: 20, cuentaPropia })).propio.detenido).toBeNull();
  });

  test.each([4, 101, 20.5])("un tamaño de página de %s no es válido", async (porPagina) => {
    await expect(montar().ver(AHORA, { porPagina, cuentaPropia: undefined })).rejects.toThrow(RangeError);
  });

  test("los dos motivos de lo propio tienen mensajes distintos", () => {
    expect(MENSAJE_TOPE_PROPIO_MAL_PUESTO).not.toBe(MENSAJE_TOPE_PROPIO);
    expect(MENSAJE_TOPE_PROPIO_MAL_PUESTO).toMatch(/mal puesto/);
  });

  test("el texto del límite", () => {
    expect(AVISO_SOLO_GASTO_DE_VIGIA).toBe(
      "Solo cuenta lo que gasta Vigía; no incluye otros usos de la misma cuenta de X.",
    );
  });
});
