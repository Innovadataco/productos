// El simulador de /operar muestra el costo promedio y la ganancia sin vender CON la comisión de compra (cuadran con «Costo de los lotes (con
// comisión de compra)» de la decisión); la hoja y el tablero siguen sin ella en su modelo. Caso ficticio: 250 acciones, costoTotal 337.500,
// comisión 2.025 → promedio sin comisión 1.350 y con comisión 1.358,1; con el precio 1.500 el % sin vender es 11,1111 % sin comisión y 10,4484 % con ella.
// Dobles de la base. Datos inventados (FICTICIA-*, .ficticio.).
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Prisma } from "@prisma/client";
import { reiniciarTurnoParaPruebas } from "@/app/proyecciones/turno";
import { aVistaPractica } from "@/app/operar/practico/vista";
import { bloqueHistoria } from "@/app/operar/practico/historia";
import type { DatosEspecie } from "@/operar/practico/especie";
import { diasHabiles, portafolio, retornosRepetidos, serieDeRetornos } from "../../analisis/fixtures/portafolio.ficticio";
import { entradaCompleta } from "./apoyo/entrada-vista";

const D = (v: Prisma.Decimal.Value) => new Prisma.Decimal(v);
const DIAS = diasHabiles("2019-01-02", 300);
const ENTRADAS = portafolio([{ id: "FICTICIA-B", cantidad: 11, cierres: serieDeRetornos(DIAS, 4613.27, retornosRepetidos(DIAS.length - 1, 2.3)) }]);
// La fila del tablero de la especie ficticia: 250 acciones, costo vivo SIN comisión 337.500; con comisión (campo nuevo) 339.525.
const FILA = { ...ENTRADAS.tablero.filas[0]!, cantidad: 250n, costoVivo: D("337500"), costoConComision: D("339525") };
const TABLERO = { ...ENTRADAS.tablero, filas: [FILA] };

const obtenerResumen = vi.hoisted(() => vi.fn());
const leerEntradas = vi.hoisted(() => vi.fn());
vi.mock("@/tablero/datos", () => ({ obtenerResumen }));
vi.mock("@/proyecciones/leer", () => ({ leerEntradas }));

const { analizarSimulacion } = await import("@/operar/pantalla/analisis");
const { leerPosiciones } = await import("@/operar/pantalla/leer");
const DB = {} as never;
const PEDIDO = {
  hoy: ENTRADAS.hoy, ahora: new Date(ENTRADAS.hoy.getTime() + 15 * 3_600_000), usuarioId: "usuario-ficticio", instrumentoId: FILA.instrumentoId, cantidadDespues: 500n, reglas: [],
  caja: { antes: D("806456.41"), despues: D("812743") }, precioLimite: D(1500), precioActual: D(1500), conEspecie: true,
};

beforeEach(() => {
  reiniciarTurnoParaPruebas();
  obtenerResumen.mockResolvedValue({ tablero: TABLERO });
  leerEntradas.mockResolvedValue(ENTRADAS.historia);
});

describe("lo que lee el simulador: el costo de la especie CON comisión", () => {
  it("el costo promedio de los datos de la especie es 1.358,1, no 1.350", async () => {
    const a = await analizarSimulacion(DB, PEDIDO);
    const d = a.especie!.datos;
    if (d.estado !== "OK" && d.estado !== "CON_EVENTO") throw new Error("se esperaba historia");
    expect(d.costoPromedio!.toString()).toBe("1358.1");
  });
  it("la ganancia o pérdida sin vender (%) es la del costo con comisión: 10,4484 %, no 11,1111 %", async () => {
    const d = (await analizarSimulacion(DB, PEDIDO)).especie!.datos;
    if (d.estado !== "OK" && d.estado !== "CON_EVENTO") throw new Error("se esperaba historia");
    expect(d.sinVenderPct!.toFixed(4)).toBe("10.4484");
  });
  it("las posiciones del simulador traen el costo vivo con comisión (lo lee el «frente a su costo promedio» del límite)", async () => {
    obtenerResumen.mockResolvedValue({ tablero: TABLERO });
    const p = (await leerPosiciones(DB)).find((x) => x.instrumentoId === FILA.instrumentoId)!;
    expect(p.costoVivoConComision!.toString()).toBe("339525");
  });
});

describe("lo que dice el simulador: el rótulo aclara que va con comisión", () => {
  const datos: DatosEspecie = { estado: "OK", hasta: "2027-03-25", ventanas: [], rango: null, volatilidadAnual: null, costoPromedio: D("1358.1"), sinVenderPct: D("10.4484"), hueco: null };
  it("la línea de la historia: «Costo promedio (con comisión de compra): $ 1.358,1»", () => {
    const l = bloqueHistoria("FICTICIA-B", datos, "con el cierre del 25-mar-2027").lineas.join(" | ");
    expect(l).toContain("Costo promedio (con comisión de compra): $ 1.358,1");
    expect(l).toContain("ganancia o pérdida sin vender: +10,45 %");
  });
  it("la línea del límite también lo dice", () => {
    const lineas = aVistaPractica(entradaCompleta()).limite.lineas.join(" | ");
    expect(lineas).toMatch(/frente a su costo promedio con comisión de compra \(\$ /);
  });
});
