/** Cómo va la lectura, dicho para la pantalla: un solo motivo, el que más arriba esté en la lista del contrato. */
import { describe, expect, test } from "vitest";
import { lecturaDe, type DatosDeLecturaAhora } from "@/ahora/lectura-de";
import type { GastoParaPantalla } from "@/gasto/pantalla";
import { hora, ZONA } from "./apoyo";

const AHORA = hora("15:21");
const min = (n: number) => new Date(AHORA.getTime() + n * 60_000);

type Gasto = DatosDeLecturaAhora["gasto"];
const LIBRE: Gasto = {
  detenido: null,
  ciclo: null,
  frenoPuesto: false,
  pausa: { fallas: 0, hasta: null, motivo: null },
  modo: { modo: "normal", motivo: null, hasta: null, proximoSondeo: null },
};
const pausa = (motivo: NonNullable<Gasto["pausa"]["motivo"]>, hasta = min(14)): Gasto => ({
  ...LIBRE, pausa: { fallas: 3, hasta, motivo }, modo: { modo: "esperar", motivo, hasta, proximoSondeo: null },
});
const leer = (cambios: Partial<DatosDeLecturaAhora> = {}) =>
  lecturaDe({ ahora: AHORA, zona: ZONA, conectada: true, ultimaEn: min(-1), intervaloMin: 5, ventanaMin: 60, gasto: LIBRE, ...cambios });
const ULTIMA = { iso: min(-1).toISOString(), etiqueta: "15:20" };

describe("sin pausa", () => {
  test("al día, con la hora de la última en la zona del cliente", () => {
    expect(leer()).toEqual({ tipo: "al_dia", ultima: ULTIMA });
  });

  test("atrasada solo si pasan más de tres intervalos", () => {
    expect(leer({ ultimaEn: min(-15) }).tipo).toBe("al_dia");
    expect(leer({ ultimaEn: new Date(min(-15).getTime() - 1) }).tipo).toBe("atrasada");
    expect(leer({ ultimaEn: min(-29), intervaloMin: 10 }).tipo).toBe("al_dia");
  });

  test("con un intervalo largo, atrasada a los 30 minutos o en cuanto la última cae fuera de la ventana de alerta", () => {
    expect(leer({ ultimaEn: min(-30), intervaloMin: 60 }).tipo).toBe("al_dia");
    expect(leer({ ultimaEn: min(-31), intervaloMin: 60 }).tipo).toBe("atrasada");
    expect(leer({ ultimaEn: min(-16), intervaloMin: 60, ventanaMin: 15 }).tipo).toBe("atrasada");
  });

  test("sin terminar ninguna, es la primera lectura", () => {
    expect(leer({ ultimaEn: null })).toEqual({ tipo: "primera_lectura" });
  });
});

describe("sin conectar", () => {
  test("manda sobre todo lo demás y conserva la última", () => {
    expect(leer({ conectada: false, gasto: pausa("sin_permiso") })).toEqual({ tipo: "sin_conectar", ultima: ULTIMA });
    expect(leer({ conectada: false, ultimaEn: null })).toEqual({ tipo: "sin_conectar", ultima: null });
  });
});

describe("en pausa", () => {
  test.each([
    ["limite", "x_pide_esperar"], ["caida", "x_no_responde"], ["respuesta_invalida", "x_no_responde"],
    ["rechazo", "x_no_responde"], ["interno", "x_no_responde"],
  ] as const)("%s se dice «%s», con su hora de volver", (motivo, dicho) => {
    expect(leer({ gasto: pausa(motivo) })).toEqual({
      tipo: "en_pausa", motivo: dicho, ultima: ULTIMA, hasta: { iso: min(14).toISOString(), etiqueta: "15:35" },
    });
  });

  test.each([["sin_permiso", "x_sin_permiso"], ["sin_creditos", "x_sin_creditos"]] as const)(
    "%s no promete hora: depende de una persona", (motivo, dicho) => {
      expect(leer({ gasto: pausa(motivo) })).toMatchObject({ tipo: "en_pausa", motivo: dicho, hasta: null });
    },
  );

  test("vencida la espera por fallas, sigue en pausa hasta que una prueba salga bien", () => {
    const vencida = pausa("caida", min(-1));
    const gasto: Gasto = { ...vencida, modo: { modo: "sondeo", motivo: "caida", hasta: null, proximoSondeo: null } };
    expect(leer({ gasto })).toMatchObject({ tipo: "en_pausa", motivo: "x_no_responde", hasta: null });
  });

  test("una espera ya cumplida no cuenta", () => {
    expect(leer({ gasto: { ...LIBRE, pausa: { fallas: 0, hasta: min(0), motivo: "limite" } } }).tipo).toBe("al_dia");
  });

  test.each([
    ["sin_dia_de_ciclo", "falta_configurar"], ["sin_gasto_previo", "falta_configurar"], ["reloj_atrasado", "x_no_responde"],
  ] as const)("%s se dice «%s»", (detenido, motivo) => {
    expect(leer({ gasto: { ...LIBRE, detenido } })).toEqual({ tipo: "en_pausa", motivo, ultima: ULTIMA, hasta: null });
  });

  test("el tope dura hasta el fin del ciclo, y el freno hasta la medianoche UTC", () => {
    const ciclo = { fin: new Date("2027-02-01T00:00:00Z") } as GastoParaPantalla["ciclo"];
    expect(leer({ gasto: { ...LIBRE, detenido: "tope", ciclo } })).toMatchObject({
      motivo: "tope_de_gasto", hasta: { iso: "2027-02-01T00:00:00.000Z", etiqueta: "31 de enero" },
    });
    expect(leer({ gasto: { ...LIBRE, frenoPuesto: true } })).toMatchObject({
      motivo: "tope_de_gasto", hasta: { iso: "2027-01-16T00:00:00.000Z", etiqueta: "19:00" },
    });
  });

  test("si coinciden varios, manda el de más arriba", () => {
    expect(leer({ gasto: { ...pausa("sin_permiso"), detenido: "sin_gasto_previo" } })).toMatchObject({ motivo: "x_sin_permiso" });
    expect(leer({ gasto: { ...pausa("sin_creditos"), detenido: "tope" } })).toMatchObject({ motivo: "x_sin_creditos" });
    expect(leer({ gasto: { ...pausa("limite"), detenido: "sin_dia_de_ciclo" } })).toMatchObject({ motivo: "falta_configurar" });
    expect(leer({ gasto: { ...pausa("limite"), frenoPuesto: true } })).toMatchObject({ motivo: "tope_de_gasto" });
  });

  test("también sin haber leído nunca", () => {
    expect(leer({ ultimaEn: null, gasto: pausa("caida") })).toMatchObject({ tipo: "en_pausa", ultima: null });
  });
});

/** Lo que se guarda y no se corrige solo: cómo se ve cada caso. */
describe("valores válidos que dejan de leer", () => {
  const conTope: Gasto = { ...LIBRE, detenido: "tope", ciclo: { fin: min(60) } as Gasto["ciclo"] };

  test("con el tope del ciclo gastado, dice hasta cuándo", () => {
    expect(leer({ gasto: conTope })).toMatchObject({ motivo: "tope_de_gasto", hasta: { iso: min(60).toISOString() } });
  });

  test("con un tope en el que no cabe ninguna lectura no promete hora: en el ciclo siguiente tampoco alcanza", () => {
    expect(leer({ gasto: conTope, topeSinRemedio: true })).toMatchObject({ motivo: "tope_de_gasto", hasta: null });
    const conFreno = { ...conTope, frenoPuesto: true };
    expect(leer({ gasto: conFreno, topeSinRemedio: true })).toMatchObject({ motivo: "tope_de_gasto", hasta: null });
  });

  test("leyendo cada 24 h va atrasada desde los 30 minutos sin leer", () => {
    expect(leer({ intervaloMin: 1_440, ultimaEn: min(-31) }).tipo).toBe("atrasada");
    expect(leer({ intervaloMin: 1_440, ultimaEn: min(-16), ventanaMin: 30 }).tipo).toBe("atrasada");
  });
});
