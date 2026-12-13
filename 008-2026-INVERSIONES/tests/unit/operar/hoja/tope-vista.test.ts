// H10 · TOPE de la vista: lo que viaja al navegador (la vista serializada) no pasa de un tope de bytes, aunque la especie tenga una
// historia enorme, cientos de movimientos y decenas de decretos. Los topes de entrada (cierres de la gráfica, filas del historial) lo
// garantizan; esta prueba arma el peor caso y mide el JSON. Datos inventados.
import { describe, expect, it } from "vitest";
import { armarVistaHoja } from "@/app/operar/hoja/vista";
import { bytesDeLaVista, TOPE_BYTES_VISTA_HOJA, TOPE_CIERRES_VISTA, TOPE_FECHAS_EX_VISTA, TOPE_ORDENES_VISTA } from "@/app/operar/hoja/tope";
import { TOPE_FILAS_HISTORIAL } from "@/operar/hoja/historial";
import { accion, dia, diasHabiles, entradas, serieAleatoria, sumar } from "../../proyecciones/ficticio";
import { D, decretoHoja, dividendo, orden, proximo } from "./ficticio";
import { datosCompletos, HOY, ID, YAHOO } from "./apoyo-vista.ficticio";

const RECHAZADO = { tipo: "RECHAZADO", motivo: "OCUPADO", reintentarEnS: 1 } as const;

function peorCaso() {
  const dias = diasHabiles("2003-01-02", 6500, []);
  const cierres = serieAleatoria(dias, 100, 3);
  const ordenes = Array.from({ length: 700 }, (_, k) => orden({ id: `O${k}`, lado: k % 2 === 0 ? "COMPRA" : "VENTA", fecha: sumar(dia("2020-01-01"), k), cantidad: 10n, precio: D(100 + k) }));
  const dividendos = Array.from({ length: 120 }, (_, k) => dividendo({ id: `D${k}`, fechaPago: sumar(dia("2018-01-01"), k * 30), montoNeto: D(1000 + k) }));
  const decretos = Array.from({ length: 150 }, (_, k) => decretoHoja({ id: `dec-${k}`, fechaEx: sumar(dia("2018-01-01"), k * 30), fechaPago: sumar(dia("2018-01-10"), k * 30), nota: "n".repeat(500), referenciaOficial: "sfc:FICT-1" }));
  const proximos = Array.from({ length: 20 }, (_, k) => proximo({ id: `p-${k}`, fechaEx: sumar(HOY, 10 + k), fechaPago: sumar(HOY, 30 + k) }));
  return datosCompletos({ entradas: entradas([accion(ID, 60, cierres)], { hoy: HOY }), ordenes, dividendos, decretos, proximos });
}

describe("el tope de bytes de la vista", () => {
  it("el tope es un número razonable (menos de 1 MiB) y los topes de entrada existen", () => {
    expect(TOPE_BYTES_VISTA_HOJA).toBeLessThanOrEqual(1024 * 1024);
    expect(TOPE_CIERRES_VISTA).toBeGreaterThan(1000);
    expect(TOPE_FILAS_HISTORIAL).toBe(500);
  });

  it("el peor caso (6.500 cierres, 700 órdenes, 120 pagos, 150 decretos con nota de 500) cabe bajo el tope", () => {
    const v = armarVistaHoja({ datos: peorCaso(), yahoo: YAHOO, calculo: RECHAZADO });
    expect(bytesDeLaVista(v)).toBeLessThan(TOPE_BYTES_VISTA_HOJA);
  });

  it("la gráfica lleva a lo sumo TOPE_CIERRES_VISTA cierres y son los MÁS RECIENTES; el historial, a lo sumo 500 filas", () => {
    const datos = peorCaso();
    const v = armarVistaHoja({ datos, yahoo: YAHOO, calculo: RECHAZADO });
    const todos = (datos.entradas.posiciones[0] as unknown as { cierres: { dia: Date }[] }).cierres;
    expect(v.grafica!.cierres.dias).toHaveLength(TOPE_CIERRES_VISTA);
    expect(v.grafica!.cierres.dias.at(-1)).toBe(todos.at(-1)!.dia.toISOString().slice(0, 10));
    if (v.historial.tipo !== "OK") throw new Error("debía haber historial");
    expect(v.historial.filas.length).toBeLessThanOrEqual(500);
    expect(v.historial.omitidas).not.toBeNull();
  });

  it("una hoja normal pesa poco (menos de la cuarta parte del tope)", () => {
    expect(bytesDeLaVista(armarVistaHoja({ datos: datosCompletos(), yahoo: YAHOO, calculo: RECHAZADO }))).toBeLessThan(TOPE_BYTES_VISTA_HOJA / 4);
  });

  it("bytesDeLaVista cuenta bytes UTF-8, no letras (las tildes y el ▲ pesan más de uno)", () => {
    expect(bytesDeLaVista({ a: "▲ñ" } as never)).toBe(new TextEncoder().encode('{"a":"▲ñ"}').length);
  });
});

// H10-REV MEDIO-3 (seguridad B2) · cada lista de la gráfica tiene su tope en ejecución: las 2.000 órdenes más recientes y las 1.000 fechas ex más recientes;
// lo que se deja fuera se cuenta y la gráfica lo dice («se omiten N»).
describe("H10-REV MEDIO-3 · el tope por lista de la gráfica", () => {
  const ordenes = (n: number) => Array.from({ length: n }, (_, k) => orden({ id: `O${String(k).padStart(6, "0")}`, lado: k % 2 === 0 ? "COMPRA" : "VENTA", fecha: sumar(dia("2000-01-03"), k), cantidad: 1n, precio: D(100) }));
  const decretos = (n: number) => Array.from({ length: n }, (_, k) => decretoHoja({ id: `dec-${String(k).padStart(6, "0")}`, fechaEx: sumar(dia("1990-01-01"), k), fechaPago: sumar(dia("1990-01-15"), k) }));
  const grafica = (extra: Parameters<typeof datosCompletos>[0]) => armarVistaHoja({ datos: datosCompletos(extra), yahoo: YAHOO, calculo: RECHAZADO }).grafica;

  it("los topes son 2.000 órdenes y 1.000 fechas ex", () => {
    expect([TOPE_ORDENES_VISTA, TOPE_FECHAS_EX_VISTA]).toEqual([2000, 1000]);
  });

  it("3.000 órdenes: quedan las 2.000 MÁS RECIENTES, en orden cronológico, y se omiten 1.000", () => {
    const g = grafica({ ordenes: ordenes(3000) });
    expect(g.ordenes).toHaveLength(TOPE_ORDENES_VISTA);
    expect(g.ordenes[0]!.id).toBe("O001000");
    expect(g.ordenes.at(-1)!.id).toBe("O002999");
    expect(g.ordenes.map((o) => o.fecha)).toEqual([...g.ordenes.map((o) => o.fecha)].sort());
    expect(g.omitidas).toBe(1000);
  });

  it("1.500 decretos: quedan las 1.000 fechas ex más recientes y se omiten 500; juntas con las órdenes, se suman", () => {
    const g = grafica({ decretos: decretos(1500) });
    expect(g.fechasEx).toHaveLength(TOPE_FECHAS_EX_VISTA);
    expect(g.fechasEx[0]!.id).toBe("dec-000500");
    expect(g.fechasEx.at(-1)!.id).toBe("dec-001499");
    expect(g.omitidas).toBe(500);
    expect(grafica({ ordenes: ordenes(2100), decretos: decretos(1050) }).omitidas).toBe(150);
  });

  it("en el tope exacto no se omite nada, y una hoja normal no trae el aviso", () => {
    expect(grafica({ ordenes: ordenes(TOPE_ORDENES_VISTA), decretos: decretos(TOPE_FECHAS_EX_VISTA) }).omitidas ?? 0).toBe(0);
    expect(grafica({}).omitidas ?? 0).toBe(0);
  });

  it("50.000 decretos: la gráfica queda en 1.000, se omiten 49.000 y la vista cabe bajo el tope de bytes", () => {
    const v = armarVistaHoja({ datos: datosCompletos({ decretos: decretos(50_000) }), yahoo: YAHOO, calculo: RECHAZADO });
    expect(v.grafica.fechasEx).toHaveLength(TOPE_FECHAS_EX_VISTA);
    expect(v.grafica.omitidas).toBe(49_000);
    expect(bytesDeLaVista(v)).toBeLessThan(TOPE_BYTES_VISTA_HOJA);
    // Con 50.000 decretos la prueba tarda unos 2 s solos y más con toda la suite en paralelo (los controles de D2 de src/dividendos recorren los decretos): un tiempo propio, no el de 5 s.
  }, 60_000);
});
