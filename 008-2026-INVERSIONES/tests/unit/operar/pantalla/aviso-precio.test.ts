// El aviso del precio por acción del simulador de /operar: si lo escrito se aleja más del 20 % del último precio que conoce el sistema (la referencia: trii
// escrito, Yahoo o último cierre, con su fuente; ya no el campo «precio actual»), se avisa antes de simular. Si además se parece a cantidad × precio, se dice que parece el total. Sin último precio (o con
// algo que no se lee), no hay aviso: la ruta valida lo demás. Puro, con datos inventados (.ficticio.).
import { describe, expect, it } from "vitest";
import { UMBRAL_AVISO_PRECIO, avisoDePrecio, textoAvisoPrecio, type FuenteReferencia } from "@/operar/pantalla/aviso-precio";

const ULTIMO = "1.000";
const aviso = (precio: string, cantidad = "10", ultimo: string | null = ULTIMO, fuente: FuenteReferencia = "cierre") =>
  avisoDePrecio({ precio, cantidad, referencia: ultimo === null ? null : { valor: ultimo, fuente } });

describe("avisoDePrecio · el umbral", () => {
  it("el umbral es una constante con nombre: el 20 %", () => {
    expect(UMBRAL_AVISO_PRECIO).toBe(0.2);
  });

  it("un valor dentro del 20 % del último precio no avisa (los bordes, 800 y 1.200, tampoco: es «más de» 20 %)", () => {
    for (const precio of ["1.000", "1.100", "900", "1.200", "800", "1.050,5"]) expect(aviso(precio), precio).toBeNull();
  });

  it("un valor que pasa del 20 % por arriba o por abajo, sin parecer un total, da el aviso general con el último precio", () => {
    for (const precio of ["1.201", "799,99", "5.000", "1"]) expect(aviso(precio), precio).toEqual({ tipo: "lejos", ultimo: ULTIMO, fuente: "cierre" });
  });
});

describe("avisoDePrecio · sin error de flotantes en el borde", () => {
  it("1,2 × el precio exacto no avisa (en flotantes, (3,6 − 3) / 3 da 0,20000000000000004)", () => {
    expect(aviso("3,6", "1", "3")).toBeNull();
    expect(aviso("1.200")).toBeNull();
    expect(aviso("0,36", "1", "0,3")).toBeNull();
    expect(aviso("2,4", "1", "2")).toBeNull();
  });
  it("0,8 × el precio exacto tampoco; un centavo más allá sí avisa", () => {
    expect(aviso("2,4", "1", "3")).toBeNull();
    expect(aviso("3,61", "1", "3")).toEqual({ tipo: "lejos", ultimo: "3", fuente: "cierre" });
  });
  it("el borde del total (1,2 × cantidad × precio) sigue siendo «total»", () => {
    expect(aviso("3,6", "3", "1")).toEqual({ tipo: "total", ultimo: "1", fuente: "cierre" });
    expect(aviso("2,4", "3", "1")).toEqual({ tipo: "total", ultimo: "1", fuente: "cierre" });
    expect(aviso("3,61", "3", "1")).toEqual({ tipo: "lejos", ultimo: "1", fuente: "cierre" });
    expect(aviso("2,39", "3", "1")).toEqual({ tipo: "lejos", ultimo: "1", fuente: "cierre" });
  });
});

describe("avisoDePrecio · el total de la operación", () => {
  it("un valor que se parece a cantidad × último precio avisa «total»", () => {
    expect(aviso("10.000")).toEqual({ tipo: "total", ultimo: ULTIMO, fuente: "cierre" });
    expect(aviso("9.500")).toEqual({ tipo: "total", ultimo: ULTIMO, fuente: "cierre" });
    expect(aviso("11.900")).toEqual({ tipo: "total", ultimo: ULTIMO, fuente: "cierre" });
    expect(aviso("3.172", "3.172", "1")).toEqual({ tipo: "total", ultimo: "1", fuente: "cierre" });
  });

  it("lejos del total (más del 20 %) y lejos del precio, es el aviso general", () => {
    expect(aviso("12.001")).toEqual({ tipo: "lejos", ultimo: ULTIMO, fuente: "cierre" });
    expect(aviso("7.999")).toEqual({ tipo: "lejos", ultimo: ULTIMO, fuente: "cierre" });
  });

  it("sin cantidad que se lea, no puede parecer un total: aviso general", () => {
    for (const cantidad of ["", "abc", "0", "2,5"]) expect(aviso("10.000", cantidad), cantidad).toEqual({ tipo: "lejos", ultimo: ULTIMO, fuente: "cierre" });
  });
});

describe("avisoDePrecio · sin último precio o sin precio que leer", () => {
  it("sin referencia (null) o con una que no se lee (vacío, espacios, ceros o algo que no es un precio) no hay aviso, por lejos que esté lo escrito", () => {
    expect(aviso("10.000", "10", null)).toBeNull();
    for (const ultimo of ["", "   ", "0", "0,00", "abc", "-5", "1e3"]) expect(aviso("10.000", "10", ultimo), JSON.stringify(ultimo)).toBeNull();
  });

  it("un precio vacío o que no se lee no avisa: de eso se ocupa el servidor", () => {
    for (const precio of ["", "  ", "abc", "-3", "0", "1.2.3"]) expect(aviso(precio), JSON.stringify(precio)).toBeNull();
  });

  it("lee el formato de la ficha (puntos de miles, coma decimal) y lo escrito con espacios alrededor", () => {
    expect(avisoDePrecio({ precio: " 1.913,25 ", cantidad: " 3 ", referencia: { valor: " 2.345,50 ", fuente: "cierre" } })).toBeNull();
    expect(avisoDePrecio({ precio: "7.036,5", cantidad: "3", referencia: { valor: "2.345,50", fuente: "cierre" } })).toEqual({ tipo: "total", ultimo: "2.345,50", fuente: "cierre" });
  });
});

describe("textoAvisoPrecio", () => {
  it("el total dice qué quiso decir, de qué fuente sale y qué escribió, con el último precio tal como se ve en el campo", () => {
    expect(textoAvisoPrecio({ tipo: "total", ultimo: "2.345,50", fuente: "cierre", calificador: "12-mar-2027" })).toBe("¿Quiso decir $ 2.345,50 por acción? (último cierre del 12-mar-2027). Escribió el total, no el precio por acción.");
    expect(textoAvisoPrecio({ tipo: "total", ultimo: "2.345,50", fuente: "cierre" })).toBe("¿Quiso decir $ 2.345,50 por acción? (último cierre). Escribió el total, no el precio por acción.");
  });

  it("el general dice el porcentaje del umbral, la referencia y su fuente: último cierre, con la fecha del cierre", () => {
    expect(textoAvisoPrecio({ tipo: "lejos", ultimo: "2.345,50", fuente: "cierre", calificador: "12-mar-2027" })).toBe("El precio está a más del 20 % del último cierre del 12-mar-2027 ($ 2.345,50). ¿Es correcto?");
    expect(textoAvisoPrecio({ tipo: "lejos", ultimo: "2.345,50", fuente: "cierre" })).toBe("El precio está a más del 20 % del último cierre ($ 2.345,50). ¿Es correcto?");
  });
  it("con la fuente Yahoo: «del precio de Yahoo» (y «(dato viejo)» si lo es); con la de trii: «del precio de trii Pro»", () => {
    expect(textoAvisoPrecio({ tipo: "lejos", ultimo: "2.345,50", fuente: "yahoo" })).toBe("El precio está a más del 20 % del precio de Yahoo ($ 2.345,50). ¿Es correcto?");
    expect(textoAvisoPrecio({ tipo: "lejos", ultimo: "2.345,50", fuente: "yahoo", calificador: "dato viejo" })).toBe("El precio está a más del 20 % del precio de Yahoo (dato viejo) ($ 2.345,50). ¿Es correcto?");
    expect(textoAvisoPrecio({ tipo: "lejos", ultimo: "2.345,50", fuente: "trii" })).toBe("El precio está a más del 20 % del precio de trii Pro ($ 2.345,50). ¿Es correcto?");
  });
  it("el aviso del total exige la fuente, con la misma forma en cada una", () => {
    const total = (fuente: FuenteReferencia, calificador?: string) => textoAvisoPrecio({ tipo: "total", ultimo: "1.000", fuente, ...(calificador === undefined ? {} : { calificador }) });
    const resto = " Escribió el total, no el precio por acción.";
    expect(total("trii")).toBe("¿Quiso decir $ 1.000 por acción? (precio de trii Pro)." + resto);
    expect(total("yahoo")).toBe("¿Quiso decir $ 1.000 por acción? (precio de Yahoo)." + resto);
    expect(total("yahoo", "dato viejo")).toBe("¿Quiso decir $ 1.000 por acción? (precio de Yahoo, dato viejo)." + resto);
    expect(total("cierre", "12-mar-2027")).toBe("¿Quiso decir $ 1.000 por acción? (último cierre del 12-mar-2027)." + resto);
  });
  it("la fuente y su calificador viajan en el aviso; trii no lleva calificador aunque se pase uno", () => {
    expect(aviso("5.000", "10", ULTIMO, "yahoo")).toEqual({ tipo: "lejos", ultimo: ULTIMO, fuente: "yahoo" });
    expect(aviso("5.000", "10", ULTIMO, "trii")).toEqual({ tipo: "lejos", ultimo: ULTIMO, fuente: "trii" });
    const con = (fuente: FuenteReferencia, calificador: string) => avisoDePrecio({ precio: "5.000", cantidad: "10", referencia: { valor: ULTIMO, fuente, calificador } });
    expect(con("yahoo", "dato viejo")).toEqual({ tipo: "lejos", ultimo: ULTIMO, fuente: "yahoo", calificador: "dato viejo" });
    expect(con("cierre", "12-mar-2027")).toEqual({ tipo: "lejos", ultimo: ULTIMO, fuente: "cierre", calificador: "12-mar-2027" });
  });
});
