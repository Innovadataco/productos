// Comportamiento del rango elegido de la hoja de vida (HOJA-R): variación, máximo, mínimo, volatilidad y caída máxima en
// 1M · 3M · 6M · 1A · Todo, en precio ajustado. Puro. Datos inventados (FICTICIA-*, 2026 y 2027).
import { describe, expect, it } from "vitest";
import { analizar } from "@/analisis/analizar";
import { restarMeses } from "@/analisis/dias";
import { historiaPropia } from "@/analisis/historia-propia";
import { volatilidadAnual } from "@/analisis/volatilidad";
import { fecha } from "@/app/tablero/formato";
import { hayEvento } from "@/operar/practico/especie";
import {
  AVISO_EVENTO, comportamientoDeRangos, comportamientoEnHistoria, MINIMO_RUEDAS, NOTA_PRECIO_AJUSTADO, RANGOS, TEXTO_DATOS_INSUFICIENTES, textoNoAlcanza,
  type ComportamientoRango,
} from "@/operar/hoja/rangos";
import { accion, DIAS_300, diasHabiles, diasIso, entradasDe, FESTIVOS, historiaDe, iso, retornosRepetidos, serieDePrecios, serieDeRetornos } from "./apoyo.ficticio";
import { portafolio } from "../../analisis/fixtures/portafolio.ficticio";

const calculado = (r: ComportamientoRango) => {
  if (r.estado !== "CALCULADO") throw new Error(`debía estar calculado: ${JSON.stringify(r)}`);
  return r;
};

// Una serie plana en 1000 con un pico y dos hundimientos conocidos.
const PRECIOS = Array.from({ length: 300 }, (_, j) => (j === 285 ? 800 : j === 290 ? 1500 : j === 200 ? 600 : 1000));
const PLANA = accion("FICTICIA-P", 10, serieDePrecios(DIAS_300, PRECIOS));

describe("rangos · la variación es la de rendimientosEnVentanas", () => {
  const A = accion("FICTICIA-A", 37, serieDeRetornos(DIAS_300, 1237.4, retornosRepetidos(299, 1.3)));
  const e = entradasDe([A]);
  const rangos = comportamientoDeRangos(e, A);
  const propia = historiaPropia(e, A).historia;
  if (propia.estado !== "CON_HISTORIA") throw new Error("debía tener historia");

  it.each([[0, "1M"], [1, "3M"], [2, "6M"], [3, "1A"]] as const)("la ventana %i es %s: variación, desde, hasta y ruedas coinciden", (i, rango) => {
    const v = propia.ventanas[i];
    if (v.estado !== "CALCULADA") throw new Error("la ventana debía calcularse");
    const r = calculado(rangos[rango]);
    expect(r).toMatchObject({ rango, variacion: v.precio, desde: v.desde, hasta: v.hasta, ruedas: v.ruedas });
  });

  it("Todo: de la primera a la última rueda, sobre el cierre sin ajustar si no hubo eventos", () => {
    const r = calculado(rangos.TODO);
    expect(r).toMatchObject({ desde: iso(DIAS_300[0]!), hasta: iso(DIAS_300.at(-1)!), ruedas: 299 });
    expect(r.variacion).toBeCloseTo(A.cierres.at(-1)!.precio / A.cierres[0]!.precio - 1, 7);
  });

  it("los cinco rangos, en el orden del selector", () => {
    expect(RANGOS).toEqual(["1M", "3M", "6M", "1A", "TODO"]);
    expect(Object.keys(rangos)).toEqual(["1M", "3M", "6M", "1A", "TODO"]);
  });

  it("la nota rotula el precio ajustado y nunca se calcula con otra cosa", () => {
    for (const r of RANGOS) expect(calculado(rangos[r]).nota).toBe(NOTA_PRECIO_AJUSTADO);
    expect(NOTA_PRECIO_AJUSTADO).toMatch(/ajustado/);
  });
});

describe("rangos · máximo, mínimo y caída sobre un tramo conocido", () => {
  const rangos = comportamientoDeRangos(entradasDe([PLANA]), PLANA);

  it("1M: el pico de 1500 y el valle de 800 (el día de cada uno)", () => {
    const r = calculado(rangos["1M"]);
    expect(r.maximo).toEqual({ precio: 1500, dia: iso(DIAS_300[290]!) });
    expect(r.minimo).toEqual({ precio: 800, dia: iso(DIAS_300[285]!) });
  });

  it("la caída máxima del 1M es la de 1500 a 1000, con sus fechas", () => {
    expect(calculado(rangos["1M"]).caidaMaxima).toEqual({ estado: "CAIDA", fraccion: 0.33333333, pico: iso(DIAS_300[290]!), valle: iso(DIAS_300[291]!) });
  });

  it("3M no ve el hundimiento de la rueda 200; 6M sí: mínimo 600 y caída de 40 % desde su primer día (en un empate gana el primer pico)", () => {
    expect(calculado(rangos["3M"]).minimo.precio).toBe(800);
    const seis = calculado(rangos["6M"]);
    expect(seis.minimo).toEqual({ precio: 600, dia: iso(DIAS_300[200]!) });
    expect(seis.caidaMaxima).toEqual({ estado: "CAIDA", fraccion: 0.4, pico: seis.desde, valle: iso(DIAS_300[200]!) });
  });

  it("la caída de Todo es la caída máxima de historiaPropia (misma función)", () => {
    const e = entradasDe([PLANA]);
    const propia = historiaPropia(e, PLANA).historia;
    expect(propia.estado === "CON_HISTORIA" && propia.caidaMaxima).toEqual(calculado(rangos.TODO).caidaMaxima);
  });

  it("una serie que solo sube no tiene caída", () => {
    const sube = accion("FICTICIA-S", 5, serieDePrecios(DIAS_300, DIAS_300.map((_, j) => 1000 + j)));
    expect(calculado(comportamientoDeRangos(entradasDe([sube]), sube)["3M"]).caidaMaxima).toEqual({ estado: "SIN_CAIDA" });
  });

  it("el máximo es un cierre del tramo y el mínimo, otro: nunca fuera de él", () => {
    const r = calculado(rangos["1M"]);
    expect(r.maximo.dia >= r.desde && r.maximo.dia <= r.hasta).toBe(true);
    expect(r.minimo.dia >= r.desde && r.minimo.dia <= r.hasta).toBe(true);
  });
});

describe("rangos · la volatilidad es la del motor", () => {
  const A = accion("FICTICIA-A", 37, serieDeRetornos(DIAS_300, 1237.4, retornosRepetidos(299, 1.3)));
  const rangos = comportamientoDeRangos(entradasDe([A]), A);

  it("Todo da exactamente la volatilidad que calcula analizar() para esa especie", () => {
    const delMotor = analizar(portafolio([{ id: "FICTICIA-A", cantidad: 37, cierres: A.cierres }], { historia: { noHabiles: FESTIVOS } })).especies[0]!.riesgo;
    if (delMotor.estado !== "CUBIERTA") throw new Error("el motor debía cubrir la especie");
    expect(calculado(rangos.TODO).volatilidadAnual).toBe(delMotor.volatilidadAnual);
  });

  it("cada rango usa solo sus retornos: 1M sobre una serie que se calma al final difiere de Todo", () => {
    const retornos = [...retornosRepetidos(270, 2), ...retornosRepetidos(29, 0.1)];
    const calma = accion("FICTICIA-C", 3, serieDeRetornos(DIAS_300, 905.61, retornos));
    const r = comportamientoDeRangos(entradasDe([calma]), calma);
    expect(calculado(r["1M"]).volatilidadAnual).toBeLessThan(calculado(r.TODO).volatilidadAnual / 5);
  });
});

describe("rangos · núcleo sobre una historia dada", () => {
  const sinEventos = () => false;

  it("con menos de MINIMO_RUEDAS en el rango: «datos insuficientes», con las ruedas que hay", () => {
    const semanas = Array.from({ length: 31 }, (_, j) => iso(new Date(Date.UTC(2026, 2, 2 + 7 * j))));
    const h = historiaDe(semanas, Array(30).fill(1.01), 4.3);
    const r = comportamientoEnHistoria({ historia: h, precioFinal: 100, hayEvento: sinEventos }, "1M");
    expect(r).toMatchObject({ estado: "DATOS_INSUFICIENTES", rango: "1M", motivo: "POCAS_RUEDAS" });
    expect(r.estado === "DATOS_INSUFICIENTES" && r.ruedas).toBeLessThan(MINIMO_RUEDAS);
    expect(r.estado === "DATOS_INSUFICIENTES" && r.texto).toBe(TEXTO_DATOS_INSUFICIENTES);
  });

  it("el mínimo es 15 ruedas: un mes de la BVC puede tener 19 por festivos", () => {
    expect(MINIMO_RUEDAS).toBe(15);
  });

  it("justo en el borde: 14 ruedas no alcanzan y 15 sí", () => {
    const con = (n: number) => comportamientoEnHistoria({ historia: historiaDe(diasIso(DIAS_300.slice(0, n + 1)), retornosRepetidos(n, 1).map((r) => 1 + r)), precioFinal: 100, hayEvento: sinEventos }, "TODO");
    expect(con(14).estado).toBe("DATOS_INSUFICIENTES");
    expect(con(15).estado).toBe("CALCULADO");
  });

  it("si la historia empieza después del inicio del rango: «la historia empieza el <fecha>: no alcanza»", () => {
    const dias = diasIso(diasHabiles("2026-03-02", 100, FESTIVOS));
    const h = historiaDe(dias, retornosRepetidos(99, 1).map((r) => 1 + r));
    const r = comportamientoEnHistoria({ historia: h, precioFinal: 100, hayEvento: sinEventos }, "1A");
    expect(r).toEqual({ estado: "HISTORIA_NO_ALCANZA", rango: "1A", empiezaEl: dias[0], texto: `La historia empieza el ${fecha(dias[0]!)}: no alcanza.` });
    expect(textoNoAlcanza(dias[0]!)).toBe(`La historia empieza el ${fecha(dias[0]!)}: no alcanza.`);
    expect(restarMeses(dias.at(-1)!, 12) < dias[0]!).toBe(true);
    expect(comportamientoEnHistoria({ historia: h, precioFinal: 100, hayEvento: sinEventos }, "3M").estado).toBe("CALCULADO");
  });

  it("Todo nunca «no alcanza»", () => {
    const h = historiaDe(diasIso(DIAS_300.slice(0, 30)), retornosRepetidos(29, 1).map((r) => 1 + r));
    expect(comportamientoEnHistoria({ historia: h, precioFinal: 100, hayEvento: sinEventos }, "TODO").estado).toBe("CALCULADO");
  });

  it("el aviso de evento se pide al predicado con el tramo exacto", () => {
    const h = historiaDe(diasIso(DIAS_300.slice(0, 100)), retornosRepetidos(99, 1).map((r) => 1 + r));
    const llamadas: [string, string][] = [];
    const r = calculado(comportamientoEnHistoria({ historia: h, precioFinal: 100, hayEvento: (d, a) => (llamadas.push([d, a]), true) }, "TODO"));
    expect(llamadas).toEqual([[r.desde, r.hasta]]);
    expect(r).toMatchObject({ evento: true, avisoEvento: AVISO_EVENTO });
  });

  it("sin evento no hay aviso", () => {
    const h = historiaDe(diasIso(DIAS_300.slice(0, 100)), retornosRepetidos(99, 1).map((r) => 1 + r));
    expect(calculado(comportamientoEnHistoria({ historia: h, precioFinal: 100, hayEvento: sinEventos }, "TODO"))).toMatchObject({ evento: false, avisoEvento: null });
  });
});

describe("rangos · sin cierres o con historia corta", () => {
  it("sin cierres: «datos insuficientes» en los cinco rangos", () => {
    const vacia = accion("FICTICIA-V", 4, []);
    const otra = accion("FICTICIA-O", 4, PLANA.cierres);
    const r = comportamientoDeRangos(entradasDe([vacia, otra]), vacia);
    for (const k of RANGOS) expect(r[k]).toMatchObject({ estado: "DATOS_INSUFICIENTES", motivo: "SIN_CIERRES", texto: TEXTO_DATOS_INSUFICIENTES });
  });

  it("una acción que no está en las posiciones (cerrada) aunque tenga cierres: SIN_POSICION, nunca SIN_CIERRES", () => {
    const viva = accion("FICTICIA-W", 4, PLANA.cierres);
    const r = comportamientoDeRangos(entradasDe([viva]), undefined);
    for (const k of RANGOS) expect(r[k]).toEqual({ estado: "DATOS_INSUFICIENTES", rango: k, motivo: "SIN_POSICION", ruedas: 0, texto: "la especie ya no está en el portafolio" });
  });

  it("con 249 cierres (menos que MINIMO_DIAS): «datos insuficientes» por historia corta, con las ruedas en retornos (248), como POCAS_RUEDAS", () => {
    const corta = accion("FICTICIA-K", 4, serieDePrecios(DIAS_300.slice(0, 249), PRECIOS.slice(0, 249)));
    const r = comportamientoDeRangos(entradasDe([corta]), corta);
    for (const k of RANGOS) expect(r[k]).toMatchObject({ estado: "DATOS_INSUFICIENTES", motivo: "HISTORIA_CORTA", ruedas: 248 });
  });

  it("la misma unidad en los dos motivos: con n cierres, n − 1 ruedas (retornos)", () => {
    const con = (n: number) => {
      const a = accion("FICTICIA-K", 4, serieDePrecios(DIAS_300.slice(0, n), PRECIOS.slice(0, n)));
      return comportamientoDeRangos(entradasDe([a]), a).TODO;
    };
    const corta = con(100);
    expect(corta).toMatchObject({ motivo: "HISTORIA_CORTA", ruedas: 99 });
    const sinRetornos = con(1);
    expect(sinRetornos).toMatchObject({ motivo: "HISTORIA_CORTA", ruedas: 0 });
    const pocas = comportamientoEnHistoria({ historia: historiaDe(diasIso(DIAS_300.slice(0, 11)), retornosRepetidos(10, 1).map((r) => 1 + r)), precioFinal: 100, hayEvento: () => false }, "TODO");
    expect(pocas).toMatchObject({ motivo: "POCAS_RUEDAS", ruedas: 10 });
  });

  it("con 260 ruedas, el 1A no alcanza y dice desde cuándo empieza la historia", () => {
    const a = accion("FICTICIA-L", 4, serieDePrecios(DIAS_300.slice(0, 260), PRECIOS.slice(0, 260)));
    const r = comportamientoDeRangos(entradasDe([a]), a);
    expect(r["1A"]).toMatchObject({ estado: "HISTORIA_NO_ALCANZA", empiezaEl: iso(DIAS_300[0]!) });
    expect(r["6M"].estado).toBe("CALCULADO");
  });
});

describe("rangos · eventos dentro del rango", () => {
  // El origen cae de 1237,4 a 742,44 en la rueda 270 y recibe 0,5 acciones del destino a 742,44: vale 1113,66 (−10 %).
  const origen = accion("FICTICIA-O", 37, serieDePrecios(DIAS_300, DIAS_300.map((_, j) => (j < 270 ? 1237.4 : 742.44))));
  const destino = accion("FICTICIA-D", 19, serieDePrecios(DIAS_300.slice(270), Array(30).fill(742.44)));
  const e = entradasDe([origen, destino], { escisiones: [{ origenId: "FICTICIA-O", destinoId: "FICTICIA-D", fecha: DIAS_300[270]!, razon: 0.5 }] });
  const rangos = comportamientoDeRangos(e, origen);

  it("el 3M y más largos traen el aviso; el 1M, que empieza después, no", () => {
    expect(calculado(rangos["1M"])).toMatchObject({ evento: false, avisoEvento: null });
    for (const k of ["3M", "6M", "1A", "TODO"] as const) expect(calculado(rangos[k])).toMatchObject({ evento: true, avisoEvento: AVISO_EVENTO });
  });

  it("el máximo va en precio ajustado, no en el cierre crudo de 1237,4", () => {
    const tres = calculado(rangos["3M"]);
    expect(tres.maximo.precio).toBeCloseTo(824.9333, 3);
    expect(tres.maximo.precio).not.toBe(1237.4);
    expect(tres.minimo.precio).toBeCloseTo(742.44, 6);
  });

  it("un salto de precio sin evento registrado también avisa", () => {
    const precios = DIAS_300.map((_, j) => (j < 250 ? 1000 : 3000));
    const a = accion("FICTICIA-J", 2, serieDePrecios(DIAS_300, precios));
    const r = comportamientoDeRangos(entradasDe([a]), a);
    expect(calculado(r["3M"]).evento).toBe(true);
    expect(calculado(r["1M"]).evento).toBe(false);
  });
});

describe("hayEvento (exportada, aditiva)", () => {
  const avisos = [
    { codigo: "SALTO_SIN_EVENTO", instrumentoId: "FICTICIA-A", dia: "2026-09-10", dato: null },
    { codigo: "SALTO_SIN_EVENTO", instrumentoId: "FICTICIA-B", dia: "2026-10-10", dato: null },
    { codigo: "ANIO_SIN_CALENDARIO", instrumentoId: "FICTICIA-A", dia: "2026-10-12", dato: 2026 },
  ] as const;
  const base = { instrumentoId: "FICTICIA-A", avisos, escisiones: [] };

  it("un aviso de la especie dentro del tramo cuenta; de otra especie, de otro código o fuera del tramo, no", () => {
    expect(hayEvento(base, "2026-09-01", "2026-09-30")).toBe(true);
    expect(hayEvento(base, "2026-09-11", "2026-12-31")).toBe(false);
    expect(hayEvento(base, "2026-10-01", "2026-10-31")).toBe(false);
  });

  it("una escisión registrada con la especie de origen o de destino cuenta", () => {
    const esc = { origenId: "FICTICIA-X", destinoId: "FICTICIA-A", fecha: new Date("2026-11-02T00:00:00Z"), razon: 0.5 };
    expect(hayEvento({ ...base, avisos: [], escisiones: [esc] }, "2026-11-01", "2026-11-30")).toBe(true);
    expect(hayEvento({ ...base, avisos: [], escisiones: [esc] }, "2026-12-01", "2026-12-31")).toBe(false);
  });
});

describe("rangos · la volatilidad del núcleo es la de volatilidadAnual", () => {
  it("el valor del rango Todo es volatilidadAnual(h, 0, T)", () => {
    const dias = diasIso(DIAS_300.slice(0, 80));
    const h = historiaDe(dias, retornosRepetidos(79, 1).map((r) => 1 + r));
    const r = calculado(comportamientoEnHistoria({ historia: h, precioFinal: 100, hayEvento: () => false }, "TODO"));
    expect(r.volatilidadAnual).toBe(volatilidadAnual(h, 0, 79));
  });
});
