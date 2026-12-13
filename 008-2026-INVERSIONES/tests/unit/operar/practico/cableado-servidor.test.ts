// R7 · `simularEnServidor`: el reloj se inyecta (`ahora`), la sensibilidad y la especie solo se piden para la ruta de simular (la de
// «Explicar con IA» sigue como estaba) y no hay lecturas nuevas. Dobles. Datos inventados.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { A, CONTEXTO, D, ESTADO, idDe, operacion } from "../simulador/apoyo/estado.ficticio";
import { tarifaSimple } from "../tarifa/apoyo/tarifa.ficticio";

const leerEntradasSimulador = vi.hoisted(() => vi.fn());
const analizarSimulacion = vi.hoisted(() => vi.fn());
vi.mock("@/operar/pantalla/leer", () => ({ leerEntradasSimulador }));
vi.mock("@/operar/pantalla/analisis", () => ({ analizarSimulacion }));

import { simularEnServidor } from "@/operar/pantalla/simular-servidor";

const ANALISIS = {
  comparacion: { concentracion: { antes: null, despues: null }, volatilidad: { antes: null, despues: null }, pesoOperada: { antes: 0.2, despues: 0.1 }, contribucionOperada: { antes: null, despues: null }, puntos: { aparecen: [], desaparecen: [] } },
  escenarios: null, nombres: new Map([[idDe(A), A]]), cambios: [], versionPuntos: "puntos-v1", especie: null,
};
const PEDIDO = { operacion: operacion(A, "VENDER", 100n, "4613.27"), comisionista: "TRII", saldo: null, precioActual: null } as never;
const AHORA = new Date("2027-03-17T03:00:00.000Z"); // 22:00 del 16 de marzo en Colombia

beforeEach(() => {
  leerEntradasSimulador.mockReset();
  analizarSimulacion.mockReset();
  leerEntradasSimulador.mockResolvedValue({ estado: ESTADO, contexto: { ...CONTEXTO, tarifas: { VENTA: tarifaSimple("VENTA") } }, caja: { fechaCorte: null } });
  analizarSimulacion.mockResolvedValue(ANALISIS);
});

describe("simularEnServidor · reloj y práctico", () => {
  it("usa el `ahora` inyectado: el día de Colombia de las lecturas y el instante para el análisis", async () => {
    const r = await simularEnServidor({} as never, "u1", PEDIDO, { ahora: AHORA });
    expect(leerEntradasSimulador).toHaveBeenCalledWith({}, new Date(Date.UTC(2027, 2, 16)), "TRII");
    expect(r.ahora).toBe(AHORA);
  });

  it("sin `ahora` usa el reloj (el de hoy en Colombia) y lo devuelve", async () => {
    const antes = Date.now();
    const r = await simularEnServidor({} as never, "u1", PEDIDO);
    expect(r.ahora.getTime()).toBeGreaterThanOrEqual(antes);
  });

  it("con `practico`: la sensibilidad de cinco precios y se le pide la especie al análisis", async () => {
    const r = await simularEnServidor({} as never, "u1", PEDIDO, { ahora: AHORA, practico: true });
    expect(r.sensibilidad.map((f) => f.pct)).toEqual([-2, -1, 0, 1, 2]);
    expect(analizarSimulacion.mock.calls[0]![1]).toMatchObject({ conEspecie: true, ahora: AHORA });
  });

  it("sin `practico` (la ruta de «Explicar con IA»): sin sensibilidad y sin pedir la especie", async () => {
    const r = await simularEnServidor({} as never, "u1", PEDIDO, { ahora: AHORA });
    expect(r.sensibilidad).toEqual([]);
    expect(analizarSimulacion.mock.calls[0]![1].conEspecie).toBeFalsy();
  });

  it("una simulación con errores del dueño no tiene sensibilidad ni análisis", async () => {
    const mala = { operacion: operacion(A, "VENDER", 99999999n, "4613.27"), comisionista: "TRII", saldo: null, precioActual: null } as never;
    const r = await simularEnServidor({} as never, "u1", mala, { practico: true });
    expect(r.resultado.ok).toBe(false);
    expect(r.sensibilidad).toEqual([]);
    expect(analizarSimulacion).not.toHaveBeenCalled();
  });

  it("no hace lecturas nuevas: una de entradas y una de análisis", async () => {
    await simularEnServidor({} as never, "u1", PEDIDO, { practico: true });
    expect(leerEntradasSimulador).toHaveBeenCalledTimes(1);
    expect(analizarSimulacion).toHaveBeenCalledTimes(1);
  });
});
void D;
