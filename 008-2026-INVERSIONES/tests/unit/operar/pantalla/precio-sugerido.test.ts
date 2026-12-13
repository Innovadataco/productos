// El precio que prellena «Precio por acción» en el simulador de /operar, por prioridad y SIN fuentes nuevas: 1) el de trii que el usuario escribió en «Precio actual»,
// 2) si no, el de Yahoo del día, 3) si no, el último cierre guardado; sin ninguno, nada. Con él, la línea de ayuda: «Último precio: <fuente>, <hora>». Puro. Datos inventados.
import { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { PRECIO_ACTUAL_MAX } from "@/operar/pantalla/entrada";
import { aYahooVista, precioPrellenable, precioYahooDelDia } from "@/operar/pantalla/precio-yahoo";
import { precioSugerido } from "@/operar/pantalla/precio-sugerido";

const YAHOO = { precio: "2.345,50", rotulo: "Yahoo, 14:32; escriba el de trii si lo tiene", hora: "14:32", viejo: false };
const CIERRE = { precio: "2.300", fecha: "12-mar-2027" };

describe("precioSugerido · el orden de prioridad", () => {
  it("1 · el de trii escrito en «Precio actual» manda sobre Yahoo y sobre el cierre", () => {
    expect(precioSugerido({ escritoActual: "2.400", yahoo: YAHOO, cierre: CIERRE })).toEqual({ valor: "2.400", fuente: "trii", linea: "Último precio: trii Pro" });
  });
  it("2 · sin el de trii, el de Yahoo del día, con su hora", () => {
    for (const escrito of [null, "", "   ", "abc"]) {
      expect(precioSugerido({ escritoActual: escrito, yahoo: YAHOO, cierre: CIERRE }), JSON.stringify(escrito)).toEqual({ valor: "2.345,50", fuente: "yahoo", linea: "Último precio: Yahoo, 14:32" });
    }
  });
  it("el de trii solo cuenta con hasta 2 decimales y hasta un millón, como el pedido: si no, sigue Yahoo", () => {
    for (const escrito of ["2.345,567", "2.345,001", "1.000.000,01", "0", "0,00"]) {
      expect(precioSugerido({ escritoActual: escrito, yahoo: YAHOO, cierre: CIERRE })?.valor, escrito).toBe("2.345,50");
    }
    for (const escrito of ["2.345,5", "2.345,55", "1.000.000", "2345", "0,01"]) {
      expect(precioSugerido({ escritoActual: escrito, yahoo: YAHOO, cierre: CIERRE })?.valor, escrito).toBe(escrito);
    }
  });
  it("2 · un dato viejo de Yahoo lo dice en la misma línea", () => {
    expect(precioSugerido({ escritoActual: null, yahoo: { ...YAHOO, viejo: true }, cierre: null })?.linea).toBe("Último precio: Yahoo, 14:32 (dato viejo)");
  });
  it("3 · sin los dos, el último cierre, con su fecha", () => {
    expect(precioSugerido({ escritoActual: null, yahoo: null, cierre: CIERRE })).toEqual({ valor: "2.300", fuente: "cierre", linea: "Último precio: cierre del 12-mar-2027", calificador: "12-mar-2027" });
    expect(precioSugerido({ escritoActual: null, yahoo: undefined, cierre: { precio: "2.300", fecha: null } })?.linea).toBe("Último precio: último cierre");
  });
  it("el calificador que cita el aviso sale del mismo dato que la línea: «dato viejo» de Yahoo, la fecha del cierre; trii y lo vigente no llevan", () => {
    expect(precioSugerido({ escritoActual: null, yahoo: { ...YAHOO, viejo: true }, cierre: CIERRE })?.calificador).toBe("dato viejo");
    expect(precioSugerido({ escritoActual: null, yahoo: YAHOO, cierre: CIERRE })).not.toHaveProperty("calificador");
    expect(precioSugerido({ escritoActual: "2.400", yahoo: { ...YAHOO, viejo: true }, cierre: CIERRE })).not.toHaveProperty("calificador");
    expect(precioSugerido({ escritoActual: null, yahoo: null, cierre: { precio: "2.300", fecha: null } })).not.toHaveProperty("calificador");
  });
  it("sin ningún precio no hay sugerencia", () => {
    expect(precioSugerido({ escritoActual: null, yahoo: null, cierre: null })).toBeNull();
    expect(precioSugerido({ escritoActual: "", yahoo: undefined, cierre: undefined })).toBeNull();
  });
  it("la línea es corta (una sola línea a la vista)", () => {
    for (const e of [precioSugerido({ escritoActual: "1", yahoo: null, cierre: null }), precioSugerido({ escritoActual: null, yahoo: { ...YAHOO, viejo: true }, cierre: null }), precioSugerido({ escritoActual: null, yahoo: null, cierre: CIERRE })]) {
      expect(e!.linea.length).toBeLessThanOrEqual(48);
    }
  });
});

describe("las fuentes que ya existen traen lo que la línea necesita", () => {
  it("el precio de Yahoo del día lleva su hora y si es viejo, además del rótulo de siempre", () => {
    const p = precioYahooDelDia([{ id: "b", instante: new Date("2027-03-12T15:42:00Z"), precio: new Prisma.Decimal("2345.5"), secuencia: 0 }], new Date("2027-03-12T15:50:00Z"))!;
    expect(aYahooVista(p)).toEqual({ precio: "2.345,50", rotulo: "Yahoo, 10:42; escriba el de trii si lo tiene", hora: "10:42", viejo: false, instante: "2027-03-12T15:42:00.000Z" }); // D-038 R3: suma el puntero `instante`
  });
  it("precioPrellenable da el cierre con el formato de la ficha y no prellena lo que el pedido rechazaría (≤ 0 o sobre un millón)", () => {
    expect(precioPrellenable(new Prisma.Decimal("2345.5"))).toBe("2.345,50");
    expect(precioPrellenable(new Prisma.Decimal("11.714"))).toBe("11,71");
    for (const malo of [new Prisma.Decimal(0), new Prisma.Decimal(-3), new Prisma.Decimal("0.004"), PRECIO_ACTUAL_MAX.plus("0.01")]) expect(precioPrellenable(malo), malo.toString()).toBeNull();
    // El tope mismo sí se ofrece (el pedido lo acepta): el tope sale de la constante del código, no de un literal.
    expect(precioPrellenable(PRECIO_ACTUAL_MAX)).toBe(`${PRECIO_ACTUAL_MAX.toFixed(0).replace(/\B(?=(\d{3})+(?!\d))/g, ".")},00`);
  });
});
