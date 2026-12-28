/**
 * Vista serializada de la conciliación (PR-C, GATE 1 aprobada): una fila por especie (cantidad y valor juntos,
 * por nemotécnico), filas aparte para el total de acciones, cada fondo y el efectivo, el % de diferencia en
 * Decimal con 2 decimales, «calculada el …» en hora de Colombia y la lista de lo que está por liquidar.
 * Datos inventados (FICT…).
 */
import { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";
import type { ControlLeido, CorteDisponible, LecturaConciliacion } from "@/conciliacion/leer";
import { MOTIVOS } from "@/app/datos-oficiales/conciliacion/motivos";
import { aCortes, aVistaCorte } from "@/app/datos-oficiales/conciliacion/serializar";

const D = (v: string) => new Prisma.Decimal(v);
const dia = (s: string) => new Date(`${s}T00:00:00Z`);
const accion = (nemo: string) => ({ nemotecnico: nemo, nombre: `Acción ${nemo}`, tipo: "ACCION" as const });

function control(c: Partial<ControlLeido> & Pick<ControlLeido, "tipo">): ControlLeido {
  return { instrumentoId: null, esperado: null, real: null, diferencia: null, tolerancia: null, resultado: "CUADRA", codigoMotivo: null, detalle: null, instrumento: null, ...c };
}

const CONTROLES: ControlLeido[] = [
  control({ tipo: "VALOR", instrumentoId: "b", esperado: D("153040"), real: D("153040"), diferencia: D("0"), tolerancia: D("0.005"), instrumento: accion("FICTB") }),
  control({ tipo: "CANTIDAD", instrumentoId: "b", esperado: D("80"), real: D("80"), diferencia: D("0"), tolerancia: D("0"), instrumento: accion("FICTB") }),
  control({ tipo: "CANTIDAD", instrumentoId: "a", esperado: D("100"), real: D("100"), diferencia: D("0"), tolerancia: D("0"), instrumento: accion("FICTA") }),
  control({
    tipo: "VALOR", instrumentoId: "a", esperado: D("110000"), real: D("112000"), diferencia: D("2000"), tolerancia: D("0.005"), resultado: "NO_CUADRA", codigoMotivo: "precio_distinto",
    detalle: { precioValoracion: "1120", cierre: "1100" }, instrumento: accion("FICTA"),
  }),
  control({ tipo: "CANTIDAD", instrumentoId: "i", esperado: D("-10"), real: D("0"), diferencia: D("10"), tolerancia: D("0"), resultado: "NO_CUADRA", codigoMotivo: "no_certificada", instrumento: accion("FICTI") }),
  control({ tipo: "CANTIDAD", instrumentoId: "c", esperado: D("100"), real: D("80"), diferencia: D("-20"), tolerancia: D("0"), resultado: "PENDIENTE_LIQUIDACION", codigoMotivo: "t_mas_2", detalle: { operada: "80", pendientes: 1 }, instrumento: accion("FICTC") }),
  control({ tipo: "VALOR", instrumentoId: "c", real: D("4040"), tolerancia: D("0.005"), resultado: "NO_CUADRA", codigoMotivo: "sin_precio_al_corte", instrumento: accion("FICTC") }),
  control({ tipo: "VALOR", esperado: D("263040"), real: D("269080"), diferencia: D("6040"), tolerancia: D("0.005"), resultado: "NO_CUADRA", codigoMotivo: "por_especies", detalle: { alcance: "total_acciones" } }),
  control({ tipo: "FONDO", instrumentoId: "f", real: D("6250000"), tolerancia: D("0.005"), resultado: "NO_CUADRA", codigoMotivo: "fondo_sin_unidades", instrumento: { nemotecnico: null, nombre: "Fondo ficticio uno", tipo: "FIC" } }),
  control({ tipo: "EFECTIVO", esperado: D("250"), real: D("1000"), diferencia: D("750"), tolerancia: D("1"), resultado: "NO_CUADRA", codigoMotivo: "partida_sin_fuente", detalle: { sinExplicar: "750" } }),
];

const LECTURA: LecturaConciliacion = {
  fechaCorte: dia("2024-11-22"),
  conciliacion: { id: "k1", fechaCorte: dia("2024-11-22"), calculadaEn: new Date("2024-11-23T03:05:09Z"), versionCalculo: "conciliacion-v1", resultado: "NO_CUADRA", controles: CONTROLES },
  frescura: "DESACTUALIZADA",
  porLiquidar: [
    { nemotecnico: "FICTC", operacion: "VENTA", cantidad: 20n, fechaOperacion: dia("2024-11-21"), fechaLiquidacion: dia("2024-11-25") },
    { nemotecnico: "FICTE", operacion: "ESCISION", cantidad: 3n, fechaOperacion: dia("2024-11-22"), fechaLiquidacion: dia("2024-11-26") },
  ],
};

describe("aVistaCorte", () => {
  const v = aVistaCorte(LECTURA);
  const c = v.conciliacion!;

  it("una fila por especie, por nemotécnico, con cantidad y valor de A&V frente al sistema", () => {
    expect(c.especies.map((e) => e.nemo)).toEqual(["FICTA", "FICTB", "FICTC", "FICTI"]);
    expect(c.especies[1]).toEqual({
      id: "b", nemo: "FICTB", cantidadAv: "80", cantidadSistema: "80", diferenciaCantidad: "0", valorAv: "153040", valorSistema: "153040", diferenciaPct: "0.00", precios: null,
      estado: { texto: "Cuadra", tono: "cuadra" }, porque: [],
    });
  });

  it("el % es (A&V − sistema) / |A&V| × 100 con 2 decimales, y trae el cierre frente al precio de A&V si difiere el precio", () => {
    expect(c.especies[0]).toMatchObject({ diferenciaPct: "1.79", precios: { cierre: "1100", precioAv: "1120" }, estado: { texto: "No cuadra", tono: "no-cuadra" }, porque: [MOTIVOS.precio_distinto] });
  });

  it("la fila toma el peor estado de sus dos controles y junta sus porqués, cantidad primero", () => {
    expect(c.especies[2]).toMatchObject({ cantidadAv: "80", cantidadSistema: "100", diferenciaCantidad: "-20", valorAv: "4040", valorSistema: null, diferenciaPct: null });
    expect(c.especies[2]!.estado).toEqual({ texto: "No se pudo verificar", tono: "sin-verificar" });
    expect(c.especies[2]!.porque).toEqual([MOTIVOS.t_mas_2, MOTIVOS.sin_precio_al_corte]);
  });

  it("una especie solo del sistema no tiene valor; su porqué es que A&V no la trae", () => {
    expect(c.especies[3]).toMatchObject({ cantidadAv: "0", cantidadSistema: "-10", valorAv: null, valorSistema: null, estado: { tono: "no-cuadra" }, porque: [MOTIVOS.no_certificada] });
  });

  it("filas aparte para el total de acciones, cada fondo (por su nombre) y el efectivo", () => {
    expect(c.total).toMatchObject({ etiqueta: "Total de acciones", av: "269080", sistema: "263040", diferencia: "6040", diferenciaPct: "2.24", porque: [MOTIVOS.por_especies] });
    expect(c.fondos).toEqual([
      { id: "f", etiqueta: "Fondo ficticio uno", av: "6250000", sistema: null, diferencia: null, diferenciaPct: null, estado: { texto: "No se pudo verificar", tono: "sin-verificar" }, porque: [MOTIVOS.fondo_sin_unidades] },
    ]);
    expect(c.efectivo).toMatchObject({ etiqueta: "Efectivo", av: "1000", sistema: "250", diferencia: "750", diferenciaPct: "75.00", estado: { tono: "no-cuadra" }, porque: [MOTIVOS.partida_sin_fuente] });
  });

  it("arriba: el resultado global en palabras, «calculada el …» en hora de Colombia, la frescura y las cuentas", () => {
    expect(c.resultado).toEqual({ texto: "No cuadra", tono: "no-cuadra" });
    expect(c.calculadaEn).toBe("2024-11-22 22:05");
    expect(c.frescura).toBe("DESACTUALIZADA");
    expect(c.cuentas).toEqual({ cuadra: 3, noCuadra: 4, porLiquidar: 1, sinVerificar: 2 });
    expect(c.noReconocidos).toBe(0);
    expect(v.fechaCorte).toBe("2024-11-22");
  });

  it("lo que está por liquidar, con la operación en palabras y las fechas como día", () => {
    expect(v.porLiquidar).toEqual([
      { nemo: "FICTC", operacion: "Venta", cantidad: "20", fechaOperacion: "2024-11-21", fechaLiquidacion: "2024-11-25" },
      { nemo: "FICTE", operacion: "Escisión", cantidad: "3", fechaOperacion: "2024-11-22", fechaLiquidacion: "2024-11-26" },
    ]);
  });

  it("PARCIAL se dice «Cuadra, con operaciones por liquidar»; sin conciliación, la vista lo dice con null", () => {
    const parcial = aVistaCorte({ ...LECTURA, conciliacion: { ...LECTURA.conciliacion!, resultado: "PARCIAL" } });
    expect(parcial.conciliacion!.resultado).toEqual({ texto: "Cuadra, con operaciones por liquidar", tono: "por-liquidar" });
    expect(aVistaCorte({ ...LECTURA, conciliacion: null, frescura: null }).conciliacion).toBeNull();
  });

  it("un control de un tipo que la pantalla no conoce se cuenta aparte y no rompe nada", () => {
    const raro = control({ tipo: "PRECIO", instrumentoId: "a", resultado: "CUADRA", instrumento: accion("FICTA") });
    const conRaro = aVistaCorte({ ...LECTURA, conciliacion: { ...LECTURA.conciliacion!, controles: [...CONTROLES, raro] } });
    expect(conRaro.conciliacion!.noReconocidos).toBe(1);
    expect(conRaro.conciliacion!.especies).toHaveLength(4);
  });

  it("un detalle con otra forma no se pinta: sin precios ni excepción", () => {
    const valor = CONTROLES[3]!;
    for (const detalle of [null, ["1100"], { cierre: 1100, precioValoracion: "1120" }, { cierre: "<b>1</b>", precioValoracion: "1120" }] as Prisma.JsonValue[]) {
      const otra = aVistaCorte({ ...LECTURA, conciliacion: { ...LECTURA.conciliacion!, controles: CONTROLES.map((x) => (x === valor ? { ...x, detalle } : x)) } });
      expect(otra.conciliacion!.especies[0]!.precios).toBeNull();
    }
  });

  it("con «diferencia_valor» también trae los precios; con otro motivo de valor, no", () => {
    const valor = CONTROLES[3]!;
    const con = (codigoMotivo: string) => aVistaCorte({ ...LECTURA, conciliacion: { ...LECTURA.conciliacion!, controles: CONTROLES.map((x) => (x === valor ? { ...x, codigoMotivo } : x)) } });
    expect(con("diferencia_valor").conciliacion!.especies[0]!.precios).toEqual({ cierre: "1100", precioAv: "1120" });
    expect(con("por_cantidad").conciliacion!.especies[0]!.precios).toBeNull();
    const malPrecio = CONTROLES.map((x) => (x === valor ? { ...x, detalle: { cierre: "1100", precioValoracion: "1e3" } } : x));
    expect(aVistaCorte({ ...LECTURA, conciliacion: { ...LECTURA.conciliacion!, controles: malPrecio } }).conciliacion!.especies[0]!.precios).toBeNull();
  });

  it("sin total ni efectivo guardados quedan en null; un fondo sin instrumento se llama «Fondo»", () => {
    const solo = CONTROLES.filter((x) => x.tipo === "FONDO").map((x) => ({ ...x, instrumento: null }));
    const v2 = aVistaCorte({ ...LECTURA, conciliacion: { ...LECTURA.conciliacion!, controles: solo } }).conciliacion!;
    expect(v2).toMatchObject({ total: null, efectivo: null, especies: [] });
    expect(v2.fondos[0]!.etiqueta).toBe("Fondo");
  });

  it("A&V en cero (o sin cifra) deja el % sin calcular, nunca infinito", () => {
    const efectivoCero = CONTROLES.map((x) => (x.tipo === "EFECTIVO" ? { ...x, real: D("0"), diferencia: D("-250") } : x));
    expect(aVistaCorte({ ...LECTURA, conciliacion: { ...LECTURA.conciliacion!, controles: efectivoCero } }).conciliacion!.efectivo!.diferenciaPct).toBeNull();
  });
});

describe("aVistaCorte · el efectivo con los rendimientos del fondo (conciliacion-v3, code-reviewer MEDIO)", () => {
  const conEfectivo = (detalle: ControlLeido["detalle"]) => {
    const controles = CONTROLES.map((x) => (x.tipo === "EFECTIVO" ? { ...x, detalle } : x));
    return aVistaCorte({ ...LECTURA, conciliacion: { ...LECTURA.conciliacion!, controles } }).conciliacion!.efectivo!;
  };

  it("si la caja contó rendimientos del fondo, el porqué dice cuántos y el último día (así se ve si falta uno)", () => {
    expect(conEfectivo({ sinExplicar: "750", rendimientosFic: 2, ultimoRendimientoFic: "2027-05-19" }).porque).toEqual([
      MOTIVOS.partida_sin_fuente,
      "Rendimientos del fondo contados en la caja: 2; el último, del 2027-05-19.",
    ]);
  });

  it("un detalle sin esa forma no se pinta (solo el motivo)", () => {
    for (const detalle of [
      { sinExplicar: "750" },
      { sinExplicar: "750", rendimientosFic: "2", ultimoRendimientoFic: "2027-05-19" },
      { sinExplicar: "750", rendimientosFic: 0, ultimoRendimientoFic: "2027-05-19" },
      { sinExplicar: "750", rendimientosFic: 2.5, ultimoRendimientoFic: "2027-05-19" },
      { sinExplicar: "750", rendimientosFic: 2, ultimoRendimientoFic: "19/05/2027" },
      { sinExplicar: "750", rendimientosFic: 2, ultimoRendimientoFic: "2027-05-19<script>" },
      { sinExplicar: "750", rendimientosFic: 2 },
    ]) {
      expect(conEfectivo(detalle).porque, JSON.stringify(detalle)).toEqual([MOTIVOS.partida_sin_fuente]);
    }
  });
});

describe("aVistaCorte · el efectivo con comisiones de dividendo estimadas (conciliacion-v4, INV-SPEC-28)", () => {
  const LINEA = (n: number) =>
    `Incluye ${n === 1 ? "1 comisión" : `${n} comisiones`} de dividendo ${n === 1 ? "estimada" : "estimadas"} con la regla de Trii (sin un neto real distinto cargado).`;
  const conEfectivo = (detalle: ControlLeido["detalle"], cambios: Partial<ControlLeido> = {}) => {
    const controles = CONTROLES.map((x) => (x.tipo === "EFECTIVO" ? { ...x, ...cambios, detalle } : x));
    return aVistaCorte({ ...LECTURA, conciliacion: { ...LECTURA.conciliacion!, controles } }).conciliacion!.efectivo!;
  };

  it("con N = 2 el porqué del efectivo trae la línea, después del motivo", () => {
    expect(conEfectivo({ sinExplicar: "750", comisionesEstimadas: 2 }).porque).toEqual([MOTIVOS.partida_sin_fuente, LINEA(2)]);
  });

  it("con N = 1 la línea lleva el 1 (la cifra sale del detalle, no es un texto fijo)", () => {
    expect(conEfectivo({ comisionesEstimadas: 1 }).porque).toContain(LINEA(1));
  });

  it("sale también cuando el efectivo cuadra (sin motivo): solo la línea", () => {
    expect(conEfectivo({ comisionesEstimadas: 3 }, { resultado: "CUADRA", codigoMotivo: null }).porque).toEqual([LINEA(3)]);
  });

  it("convive con los rendimientos del fondo contados: ambas líneas", () => {
    expect(conEfectivo({ sinExplicar: "750", rendimientosFic: 2, ultimoRendimientoFic: "2027-05-19", comisionesEstimadas: 4 }).porque).toEqual([
      MOTIVOS.partida_sin_fuente,
      "Rendimientos del fondo contados en la caja: 2; el último, del 2027-05-19.",
      LINEA(4),
    ]);
  });

  it("con N = 0, sin la clave o con un valor que no es entero positivo no se pinta (solo el motivo)", () => {
    for (const detalle of [
      { sinExplicar: "750", comisionesEstimadas: 0 },
      { sinExplicar: "750" },
      { sinExplicar: "750", comisionesEstimadas: "2" },
      { sinExplicar: "750", comisionesEstimadas: 2.5 },
      { sinExplicar: "750", comisionesEstimadas: -1 },
      { sinExplicar: "750", comisionesEstimadas: null },
      { sinExplicar: "750", comisionesEstimadas: Number.NaN },
      { sinExplicar: "750", comisionesEstimadas: Number.POSITIVE_INFINITY },
    ] as ControlLeido["detalle"][]) {
      expect(conEfectivo(detalle).porque, JSON.stringify(detalle)).toEqual([MOTIVOS.partida_sin_fuente]);
    }
    expect(conEfectivo(null).porque).toEqual([MOTIVOS.partida_sin_fuente]);
    expect(conEfectivo(["x"] as ControlLeido["detalle"]).porque).toEqual([MOTIVOS.partida_sin_fuente]);
  });

  it("solo el efectivo la lleva: un fondo con la misma clave en su detalle no la pinta", () => {
    const controles = CONTROLES.map((x) => (x.tipo === "FONDO" ? { ...x, detalle: { comisionesEstimadas: 2 } } : x));
    const fondo = aVistaCorte({ ...LECTURA, conciliacion: { ...LECTURA.conciliacion!, controles } }).conciliacion!.fondos[0]!;
    expect(fondo.porque.join(" ")).not.toContain("comisiones");
  });

  it("el texto no lleva cifras del portafolio: solo el N, sin ninguna cifra del control", () => {
    const e = conEfectivo({ sinExplicar: "750", comisionesEstimadas: 2 });
    const linea = e.porque.find((f) => f.startsWith("Incluye"))!;
    expect(linea.replace("2", "")).not.toMatch(/\d/);
    for (const cifra of ["750", "250", "1000"]) expect(linea).not.toContain(cifra);
  });
});

describe("aCortes", () => {
  const cortes: CorteDisponible[] = [
    { fechaCorte: dia("2024-11-22"), resultado: "NO_CUADRA" },
    { fechaCorte: dia("2024-11-14"), resultado: "PARCIAL" },
    { fechaCorte: dia("2024-10-31"), resultado: null },
  ];

  it("cada corte con el resultado de su última conciliación en palabras, y cuál es el que se ve", () => {
    expect(aCortes(cortes, "2024-11-14")).toEqual([
      { fecha: "2024-11-22", texto: "No cuadra", actual: false },
      { fecha: "2024-11-14", texto: "Cuadra, con operaciones por liquidar", actual: true },
      { fecha: "2024-10-31", texto: "Sin conciliar", actual: false },
    ]);
  });

  it("sin corte elegido, ninguno está marcado", () => {
    expect(aCortes(cortes, null).some((x) => x.actual)).toBe(false);
  });
});
