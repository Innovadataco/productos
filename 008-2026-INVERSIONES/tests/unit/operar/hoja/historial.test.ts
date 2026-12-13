import { describe, expect, it } from "vitest";
import { armarHistorial, TOPE_FILAS_HISTORIAL } from "@/operar/hoja/historial";
import { filaDeLaEspecie } from "@/operar/hoja/encabezado";
import { asignacion, D, dia, dividendo, especieViva, evento, lote, orden } from "./ficticio";
import type { Historial, Seccion } from "@/operar/hoja/tipos";

const ok = (s: Seccion<Historial>): Historial => {
  if (s.tipo !== "OK") throw new Error(`se esperaba OK y llegó ${s.tipo}`);
  return s.valor;
};

const iso = (d: Date) => d.toISOString().slice(0, 10);

describe("armarHistorial", () => {
  it("lista compras, ventas y dividendos con lo más reciente arriba", () => {
    const h = ok(armarHistorial(especieViva()));
    expect(h.filas.map((f) => [f.fecha.toISOString().slice(0, 10), f.tipo])).toEqual([
      ["2027-04-15", "DIVIDENDO"], ["2027-03-04", "VENTA"], ["2027-01-04", "COMPRA"],
    ]);
  });

  it("cada fila trae cantidad, precio, comisión y resultado de su tipo", () => {
    const [div, venta, compra] = ok(armarHistorial(especieViva())).filas;
    expect([compra!.cantidad, compra!.precio!.toString(), compra!.comision!.toString(), compra!.resultado]).toEqual([100n, "10", "7", null]);
    // 40 vendidas por 600 contra un costo FIFO de 400.
    expect([venta!.cantidad, venta!.precio!.toString(), venta!.comision!.toString(), venta!.resultado!.toString()]).toEqual([40n, "15", "7", "200"]);
    expect([div!.cantidad, div!.precio, div!.comision, div!.resultado!.toString()]).toEqual([null, null, null, "33"]);
  });

  it("una venta repartida en dos lotes muestra una sola fila con la suma de sus asignaciones", () => {
    const d = especieViva({
      ordenes: [
        orden({ id: "C1", fecha: dia("2027-01-04"), cantidad: 60n, totalInvertido: D(600) }),
        orden({ id: "C2", fecha: dia("2027-02-04"), cantidad: 40n, precio: D(12.5), totalInvertido: D(500) }),
        orden({ id: "V1", lado: "VENTA", fecha: dia("2027-03-04"), cantidad: 100n, precio: D(15), totalInvertido: D(1500) }),
      ],
      lotes: [lote({ id: "L1", ordenId: "C1", cantidad: 60n, costo: D(600) }), lote({ id: "L2", ordenId: "C2", cantidad: 40n, costo: D(500) })],
      asignaciones: [
        asignacion({ ordenVentaId: "V1", loteId: "L1", cantidad: 60n, costoBase: D(600) }),
        asignacion({ ordenVentaId: "V1", loteId: "L2", cantidad: 40n, costoBase: D(500) }),
      ],
      dividendos: [],
    });
    const ventas = ok(armarHistorial(d)).filas.filter((f) => f.tipo === "VENTA");
    expect(ventas).toHaveLength(1);
    expect(ventas[0]!.resultado!.toString()).toBe("400"); // 900 − 600 + 600 − 500
  });

  it("una escisión es una fila EVENTO con su fecha: como destino trae las acciones recibidas y, aparte, la fracción pagada", () => {
    const d = especieViva({
      ordenes: [],
      eventos: [evento({ id: "E1", origenId: "id-fict-x", origenNemotecnico: "FICTICIA-X", destinoId: "id-fict-a", destinoNemotecnico: "FICTICIA-A", fecha: dia("2027-02-26") })],
      lotes: [lote({ id: "LE", origen: "ESCISION", ordenId: null, eventoId: "E1", fecha: dia("2027-02-26"), cantidad: 25n, costo: D(0) })],
      asignaciones: [],
      dividendos: [dividendo({ id: "F1", tipo: "FRACCION_ESCISION", eventoId: "E1", fechaPago: dia("2027-03-08"), montoNeto: D(40) })],
      posicion: { cantidad: 25n, costoVivo: D(0), costoVivoConComision: D(0), lotesVivos: 1 },
    });
    const h = ok(armarHistorial(d));
    expect(h.filas.map((f) => [f.clave, f.tipo, iso(f.fecha)])).toEqual([["dividendo:F1", "EVENTO", "2027-03-08"], ["evento:E1", "EVENTO", "2027-02-26"]]);
    const [fraccion, escision] = h.filas;
    expect([fraccion!.cantidad, fraccion!.resultado!.toString()]).toEqual([null, "40"]);
    expect([escision!.cantidad, escision!.precio, escision!.comision, escision!.resultado]).toEqual([25n, null, null, null]);
    expect([escision!.evento!.rol, escision!.evento!.contraparte, escision!.evento!.razon!.toString()]).toEqual(["DESTINO", "FICTICIA-X", "0.25"]);
    expect(h.totales.realizado.toString()).toBe("40");
    expect(h.totales.dividendos.toString()).toBe("0"); // la fracción no es dividendo
  });

  it("como origen, la fila del evento no trae acciones recibidas y nombra al destino", () => {
    const d = especieViva({ eventos: [evento({ id: "E2" })] });
    const fila = ok(armarHistorial(d)).filas.find((f) => f.clave === "evento:E2")!;
    expect([fila.tipo, fila.cantidad, fila.evento!.rol, fila.evento!.contraparte, iso(fila.fecha)]).toEqual(["EVENTO", null, "ORIGEN", "FICTICIA-B", "2027-02-26"]);
  });

  it("un lote de escisión cuyo evento no se leyó sale como fila suelta, sin duplicar", () => {
    const d = especieViva({ ordenes: [], dividendos: [], lotes: [lote({ id: "LS", origen: "ESCISION", eventoId: "E9", fecha: dia("2027-02-26"), cantidad: 7n })], asignaciones: [], posicion: { cantidad: 7n, costoVivo: D(0), costoVivoConComision: D(0), lotesVivos: 1 } });
    const filas = ok(armarHistorial(d)).filas;
    expect(filas.map((f) => [f.clave, f.cantidad, f.evento?.rol ?? null])).toEqual([["lote:LS", 7n, null]]);
  });

  it("un evento y nada más: hay tabla (el evento), aunque no haya flujos ni resultado", () => {
    const d = especieViva({ ordenes: [], lotes: [], asignaciones: [], dividendos: [], eventos: [evento({ id: "E3" })], posicion: null });
    expect(ok(armarHistorial(d)).filas).toHaveLength(1);
  });

  it("los totales cuadran con el tablero: realizado, dividendos y comisiones", () => {
    const d = especieViva();
    const fila = filaDeLaEspecie(d)!;
    const t = ok(armarHistorial(d)).totales;
    expect(t.realizado.equals(fila.realizada)).toBe(true);
    expect(t.dividendos.equals(fila.dividendos)).toBe(true);
    expect(t.comisiones.equals(fila.comisiones)).toBe(true);
    expect([t.compras, t.ventas, t.accionesCompradas, t.accionesVendidas]).toEqual([1, 1, 100n, 40n]);
  });

  it("con muchas filas, recorta a TOPE_FILAS_HISTORIAL pero los totales cuentan todas", () => {
    const divs = Array.from({ length: TOPE_FILAS_HISTORIAL + 20 }, (_, i) => dividendo({ id: `D${i}`, fechaPago: dia("2027-04-01"), montoNeto: D(1) }));
    const h = ok(armarHistorial(especieViva({ dividendos: divs })));
    expect(h.filas).toHaveLength(TOPE_FILAS_HISTORIAL);
    expect(h.filasOmitidas).toBe(22); // 520 dividendos + compra + venta − 500
    expect(h.totales.dividendos.toString()).toBe("520");
  });

  it("el orden es estable cuando varias filas caen el mismo día", () => {
    const d = especieViva({ dividendos: [dividendo({ id: "Da", fechaPago: dia("2027-03-04") }), dividendo({ id: "Db", fechaPago: dia("2027-03-04") })] });
    const a = ok(armarHistorial(d)).filas.map((f) => f.clave);
    const b = ok(armarHistorial({ ...d, dividendos: [...d.dividendos].reverse() })).filas.map((f) => f.clave);
    expect(a).toEqual(b);
  });

  it("sin ningún movimiento: datos insuficientes con su motivo, no una tabla vacía", () => {
    const d = especieViva({ ordenes: [], lotes: [], asignaciones: [], dividendos: [], posicion: null });
    expect(armarHistorial(d)).toEqual({ tipo: "DATOS_INSUFICIENTES", motivo: "SIN_MOVIMIENTOS" });
  });

  it("una especie incompleta (ventas sin asignar): datos insuficientes, no un resultado inventado", () => {
    expect(armarHistorial(especieViva({ incompleta: true, posicion: null }))).toEqual({ tipo: "DATOS_INSUFICIENTES", motivo: "ESPECIE_INCOMPLETA" });
  });

  it("no muta la entrada", () => {
    const d = especieViva();
    const copia = JSON.stringify(d, (_k, v) => (typeof v === "bigint" ? `${v}n` : v));
    armarHistorial(d);
    expect(JSON.stringify(d, (_k, v) => (typeof v === "bigint" ? `${v}n` : v))).toBe(copia);
  });
});
