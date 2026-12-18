// D-038 R2 · armarFila: columnas tipadas IGUALES al jsonb, topes de tamaño con código propio, forma validada ANTES de insertar
// (un CHECK de Postgres nunca debe mandar la fila al registro), sin controles ni U+0000, y la regla del saldo (v1.81).
import { describe, expect, it } from "vitest";
import { jsonCanonico, sha256Hex } from "@/ia/hash";
import { copiarEntradasDueno, copiarPrecioDueno, copiarResultadoDueno, copiarVistaDueno } from "@/operar/guardadas/dto-dueno";
import { versionesDeDueno } from "@/operar/guardadas/versiones";
import { armarFila, armarFilaDueno, ErrorFilaSimulacion, FORMATO_SIMULACION, octetosJsonb, textoJsonb, TOPES_JSONB, verificarTopes, type CodigoErrorFila } from "@/operar/guardadas/fila";
import type { JsonObjeto } from "@/operar/guardadas/tipos";
import { partesFicticias, senalesDuenoFicticias } from "./apoyo/fila.ficticio";

type Partes = ReturnType<typeof partesFicticias>;

function codigoDe(f: () => unknown): CodigoErrorFila | "NO_LANZO" {
  try {
    f();
    return "NO_LANZO";
  } catch (e) {
    if (!(e instanceof ErrorFilaSimulacion)) throw e;
    return e.code;
  }
}

describe("armarFila · columnas = jsonb", () => {
  it("cada columna tipada es igual a su valor dentro del jsonb", () => {
    const p = partesFicticias();
    const f = armarFila(p);
    expect(f.instrumentoId).toBe(f.entradas.instrumentoId);
    expect(f.nemotecnico).toBe(f.entradas.nemotecnico);
    expect(f.lado).toBe(f.entradas.lado);
    expect(f.cantidad).toBe(BigInt(f.entradas.cantidad));
    expect(f.cantidad).toBe(100n);
    expect(f.precioLimite).toBe(f.entradas.precioLimite);
    expect(f.comisionista).toBe(f.entradas.comisionista);
    expect(f.saldo).toBe(f.entradas.saldo);
    expect(f.fuentePrecio).toBe(f.precio.fuente);
    expect(f.precioUsado).toBe(f.precio.precio);
    expect(f.semilla).toBe(f.versiones.reproduccion.semilla);
    expect(f.trayectorias).toBe(f.versiones.reproduccion.trayectorias);
    expect(f.formato).toBe(FORMATO_SIMULACION);
    expect(f.formato).toMatch(/^simulacion-guardada-v[1-9][0-9]{0,2}$/);
  });
  it("la huella es la de las tres partes guardadas, recalculable desde la fila", () => {
    const f = armarFila(partesFicticias());
    const { entradas, precio, versiones, formato } = f;
    expect(f.huella).toBe(sha256Hex(jsonCanonico({ formato, entradas, precio, versiones })));
  });
  it("lo guardado es una copia canónica: no comparte objetos con lo recibido", () => {
    const p = partesFicticias();
    const f = armarFila(p);
    expect(f.entradas).toEqual(p.entradas);
    expect(f.entradas).not.toBe(p.entradas);
    expect(f.entradas.recibidas).not.toBe(p.entradas.recibidas);
  });
  it("sin precio (SIN_CIERRE) la columna del precio es null", () => {
    const p = partesFicticias();
    const f = armarFila({ ...p, precio: { ...p.precio, fuente: "SIN_CIERRE", precio: null } });
    expect(f.precioUsado).toBeNull();
    expect(f.fuentePrecio).toBe("SIN_CIERRE");
  });
  it("no trae id, numero, creadaEn ni usuarioId: los pone la base y el escritor", () => {
    const claves = Object.keys(armarFila(partesFicticias()));
    for (const k of ["id", "numero", "creadaEn", "usuarioId"]) expect(claves).not.toContain(k);
  });
  it("las cuatro columnas jsonb son objetos y no llevan bigint ni undefined", () => {
    const f = armarFila(partesFicticias());
    for (const j of [f.entradas, f.precio, f.versiones, f.resultado]) expect(() => jsonCanonico(j)).not.toThrow();
  });
});

describe("armarFila · la regla del saldo (v1.81)", () => {
  it("saldo nulo: la columna y las entradas llevan null", () => {
    const f = armarFila(partesFicticias(null));
    expect(f.saldo).toBeNull();
    expect(f.entradas.saldo).toBeNull();
    expect(f.versiones.fuenteCaja).toBe("AV");
  });
  it("con saldo: la columna y las entradas llevan el valor", () => {
    const f = armarFila(partesFicticias("7777770.000000"));
    expect(f.saldo).toBe("7777770.000000");
    expect(f.entradas.saldo).toBe("7777770.000000");
    expect(f.versiones.fuenteCaja).toBe("ESCRITA");
  });
  it("el saldo no altera nada más: solo cambian el saldo, las entradas.saldo, la caja de las versiones y la huella", () => {
    const sin = armarFila(partesFicticias(null));
    const con = armarFila(partesFicticias("7777770.000000"));
    const distintas = (Object.keys(sin) as Array<keyof typeof sin>).filter((k) => jsonCanonico(JSON.parse(JSON.stringify(sin[k], (_, v) => (typeof v === "bigint" ? v.toString() : v)))) !== jsonCanonico(JSON.parse(JSON.stringify(con[k], (_, v) => (typeof v === "bigint" ? v.toString() : v)))));
    expect(distintas.sort()).toEqual(["entradas", "huella", "saldo", "versiones"]);
    // Lo escrito tal cual por el dueño (recibidas.saldoComisionista) cambia con el saldo: es el mismo dato.
    const { saldo: _a, recibidas: { saldoComisionista: _c, ...recibidasSin }, ...entSin } = sin.entradas;
    const { saldo: _b, recibidas: { saldoComisionista: _d, ...recibidasCon }, ...entCon } = con.entradas;
    expect(entCon).toEqual(entSin);
    expect(recibidasCon).toEqual(recibidasSin);
    expect(con.precio).toEqual(sin.precio);
    expect(con.resultado).toEqual(sin.resultado);
    expect(con.cantidad).toBe(sin.cantidad);
    expect(con.precioLimite).toBe(sin.precioLimite);
  });
  it("saldo cero es un saldo escrito válido; negativo o con letras, no", () => {
    expect(armarFila(partesFicticias("0")).saldo).toBe("0");
    for (const malo of ["-1", "abc", "1e3", "", "1,5", "10000000000000"]) {
      const p = partesFicticias("7777770.000000");
      expect(codigoDe(() => armarFila({ ...p, entradas: { ...p.entradas, saldo: malo } })), malo).toBe("FORMA");
    }
  });
  it("la caja debe ser coherente con el saldo", () => {
    const con = partesFicticias("7777770.000000");
    expect(codigoDe(() => armarFila({ ...con, versiones: partesFicticias(null).versiones }))).toBe("FORMA");
    const sin = partesFicticias(null);
    expect(codigoDe(() => armarFila({ ...sin, versiones: partesFicticias("1").versiones }))).toBe("FORMA");
    const { certificacionId: _i, fechaCorte: _f, ...sinCorte } = sin.versiones as Record<string, unknown>;
    expect(armarFila({ ...sin, versiones: { ...sinCorte, fuenteCaja: "SIN_CERTIFICACION" } as unknown as Partes["versiones"] }).versiones.fuenteCaja).toBe("SIN_CERTIFICACION");
  });
  it("el id y la fecha de corte existen SOLO con AV", () => {
    const sin = partesFicticias(null);
    const sinCert = { ...sin.versiones, fuenteCaja: "SIN_CERTIFICACION" } as unknown as Partes["versiones"];
    expect(codigoDe(() => armarFila({ ...sin, versiones: sinCert }))).toBe("FORMA"); // arrastra certificacionId y fechaCorte
    const { certificacionId: _i, fechaCorte: _f, ...limpia } = sin.versiones as Record<string, unknown>;
    expect(codigoDe(() => armarFila({ ...sin, versiones: limpia as unknown as Partes["versiones"] }))).toBe("FORMA"); // AV sin id ni corte
    const escrita = partesFicticias("1");
    expect(codigoDe(() => armarFila({ ...escrita, versiones: { ...escrita.versiones, certificacionId: "x" } as unknown as Partes["versiones"] }))).toBe("FORMA");
  });
  it("nunca fondos, carga ni nombre de archivo en las versiones", () => {
    const p = partesFicticias(null);
    for (const k of ["fondos", "carga", "nombreArchivo"]) expect(codigoDe(() => armarFila({ ...p, versiones: { ...p.versiones, [k]: "x" } as unknown as Partes["versiones"] }))).toBe("FORMA");
  });
});

describe("armarFila · forma validada antes de insertar", () => {
  const malo = (nombre: string, mutar: (p: Partes) => Partes) => it(`rechaza ${nombre} con FORMA`, () => expect(codigoDe(() => armarFila(mutar(partesFicticias())))).toBe("FORMA"));
  malo("un instrumentoId con mayúsculas", (p) => ({ ...p, entradas: { ...p.entradas, instrumentoId: "Ficticia" } }));
  malo("un instrumentoId vacío", (p) => ({ ...p, entradas: { ...p.entradas, instrumentoId: "" } }));
  malo("un instrumentoId de 65", (p) => ({ ...p, entradas: { ...p.entradas, instrumentoId: "a".repeat(65) } }));
  malo("un lado desconocido", (p) => ({ ...p, entradas: { ...p.entradas, lado: "MANTENER" as "COMPRAR" } }));
  malo("un comisionista desconocido", (p) => ({ ...p, entradas: { ...p.entradas, comisionista: "XX" as "TRII" } }));
  malo("una cantidad cero", (p) => ({ ...p, entradas: { ...p.entradas, cantidad: "0" } }));
  malo("una cantidad con ceros a la izquierda", (p) => ({ ...p, entradas: { ...p.entradas, cantidad: "010" } }));
  malo("una cantidad decimal", (p) => ({ ...p, entradas: { ...p.entradas, cantidad: "1.5" } }));
  malo("una cantidad de 10^13", (p) => ({ ...p, entradas: { ...p.entradas, cantidad: "10000000000000" } }));
  malo("un precio límite cero", (p) => ({ ...p, entradas: { ...p.entradas, precioLimite: "0.000000" } }));
  malo("un precio límite de 10^13", (p) => ({ ...p, entradas: { ...p.entradas, precioLimite: "10000000000000" } }));
  malo("un precio límite con 7 decimales", (p) => ({ ...p, entradas: { ...p.entradas, precioLimite: "1.0000001" } }));
  malo("una fuente fuera de la lista", (p) => ({ ...p, precio: { ...p.precio, fuente: "OTRA" as "YAHOO" } }));
  malo("SIN_CIERRE con precio", (p) => ({ ...p, precio: { ...p.precio, fuente: "SIN_CIERRE" } }));
  malo("una fuente con precio nulo", (p) => ({ ...p, precio: { ...p.precio, precio: null } }));
  malo("un nemotécnico vacío", (p) => ({ ...p, entradas: { ...p.entradas, nemotecnico: "" } }));
  malo("una semilla no entera", (p) => ({ ...p, versiones: { ...p.versiones, reproduccion: { semilla: 1.5, trayectorias: 10 } } }));
  malo("trayectorias cero", (p) => ({ ...p, versiones: { ...p.versiones, reproduccion: { semilla: 1, trayectorias: 0 } } }));
  malo("una semilla fuera de Int4", (p) => ({ ...p, versiones: { ...p.versiones, reproduccion: { semilla: 2 ** 31, trayectorias: 10 } } }));
  malo("un motor que no es sha de 40 hex ni «local»", (p) => ({ ...p, versiones: { ...p.versiones, motor: "Local" } }));
  malo("una parte degradada con un error que no es un nombre", (p) => ({ ...p, resultado: { ...p.resultado, degradadas: [{ parte: "ANALISIS", error: "falló con la cuenta 123 de Jelk" }] } }));
  malo("una parte degradada con error de más de 64", (p) => ({ ...p, resultado: { ...p.resultado, degradadas: [{ parte: "ANALISIS", error: "E".repeat(65) }] } }));
  malo("una parte degradable desconocida", (p) => ({ ...p, resultado: { ...p.resultado, degradadas: [{ parte: "OTRA" as "ANALISIS", error: "RangeError" }] } }));
  malo("decisionEnviada true con decisión no enviada", (p) => ({ ...p, resultado: { ...p.resultado, decisionEnviada: true, decisionNoEnviada: { x: "1" } } }));
  malo("decisionEnviada false sin la decisión calculada", (p) => ({ ...p, resultado: { ...p.resultado, decisionEnviada: false, decisionNoEnviada: null } }));
  malo("una clave recibida de más de 32", (p) => ({ ...p, entradas: { ...p.entradas, recibidas: { ["k".repeat(33)]: "1" } } }));
  malo("un valor recibido de más de 256", (p) => ({ ...p, entradas: { ...p.entradas, recibidas: { cantidad: "1".repeat(257) } } }));
  malo("más de 16 claves recibidas", (p) => ({ ...p, entradas: { ...p.entradas, recibidas: Object.fromEntries(Array.from({ length: 17 }, (_, i) => [`k${i}`, "1"])) } }));
  malo("una punta ignorada con algo más que el motivo", (p) => ({ ...p, entradas: { ...p.entradas, punta: { estado: "IGNORADA", motivo: "NO_VALIDA", compra: "1" } as unknown as null } }));
  malo("una punta ignorada con un motivo libre", (p) => ({ ...p, entradas: { ...p.entradas, punta: { estado: "IGNORADA", motivo: "texto libre" as "NO_VALIDA" } } }));
  malo("un resultado que no es objeto", (p) => ({ ...p, resultado: null as unknown as Partes["resultado"] }));

  it("acepta una decisión no enviada marcada, con la decisión calculada", () => {
    const p = partesFicticias();
    const f = armarFila({ ...p, resultado: { ...p.resultado, decisionEnviada: false, decisionNoEnviada: { sintesis: "x" } } });
    expect(f.resultado.decisionEnviada).toBe(false);
    expect(f.resultado.decisionNoEnviada).toEqual({ sintesis: "x" });
  });
  it("acepta las partes degradadas con solo el nombre del error", () => {
    const p = partesFicticias();
    const f = armarFila({ ...p, resultado: { ...p.resultado, degradadas: [{ parte: "CALENDARIO", error: "PrismaClientKnownRequestError" }, { parte: "ANALISIS", error: "P2034" }] } });
    expect(f.resultado.degradadas).toHaveLength(2);
  });
  it("acepta el origen y el aviso de Yahoo", () => {
    const p = partesFicticias();
    const f = armarFila({ ...p, precio: { fuente: "YAHOO", precio: "1500.000000", instanteBarra: "2027-03-02T15:20:00.000Z", fechaCierre: null, traidoEn: "2027-03-02T15:21:00.000Z", origenYahoo: "NEGOCIO", avisoYahoo: null } });
    expect(f.precio.origenYahoo).toBe("NEGOCIO");
  });
  it("el origen de Yahoo solo con fuente YAHOO, y el aviso solo con ESCRITO_TRII", () => {
    const p = partesFicticias();
    expect(codigoDe(() => armarFila({ ...p, precio: { ...p.precio, origenYahoo: "BARRA" } }))).toBe("FORMA");
    expect(codigoDe(() => armarFila({ ...p, precio: { ...p.precio, fuente: "YAHOO", precio: "1.000000", instanteBarra: "2027-03-02T15:20:00.000Z", avisoYahoo: "YAHOO_NO_COINCIDE", origenYahoo: "BARRA" } }))).toBe("FORMA");
  });
  it("el error de forma no repite el valor recibido", () => {
    const p = partesFicticias();
    try {
      armarFila({ ...p, entradas: { ...p.entradas, cantidad: "9999-secreto-ficticio" } });
      expect.unreachable();
    } catch (e) {
      expect((e as Error).message).not.toContain("secreto-ficticio");
      expect((e as Error).name).toBe("ErrorFilaSimulacion");
    }
  });
});

describe("armarFila · controles y U+0000", () => {
  const conTexto = (p: Partes, t: string): Array<[string, Partes]> => [
    ["entradas.nemotecnico", { ...p, entradas: { ...p.entradas, nemotecnico: t } }],
    ["entradas.recibidas valor", { ...p, entradas: { ...p.entradas, recibidas: { ...p.entradas.recibidas, cantidad: t } } }],
    ["entradas.recibidas clave", { ...p, entradas: { ...p.entradas, recibidas: { [`k${t}`]: "1" } } }],
    ["precio.traidoEn", { ...p, precio: { ...p.precio, traidoEn: t } }],
    ["versiones.plan.id", { ...p, versiones: { ...p.versiones, plan: { id: t, version: 1, vigenteDesde: "2027-01-01" } } }],
    ["resultado.practica", { ...p, resultado: { ...p.resultado, practica: { titulo: t } } }],
    ["resultado.tecnica clave", { ...p, resultado: { ...p.resultado, tecnica: { [t]: "x" } } }],
    ["resultado.tecnica anidado", { ...p, resultado: { ...p.resultado, tecnica: { a: [{ b: t }] } } }],
  ];
  it.each([
    ["U+0000", "a\u0000b"],
    ["salto de línea", "a\nb"],
    ["tabulación", "a\tb"],
    ["DEL", "a\u007Fb"],
    ["control C1", "a\u0085b"],
    ["espacio de ancho cero", "a​b"],
    ["marca de dirección", "a‮b"],
    ["BOM", "a﻿b"],
    ["guion blando", "a­b"],
  ])("rechaza %s en cualquier texto de la fila", (_n, t) => {
    for (const [donde, p] of conTexto(partesFicticias(), t)) expect(codigoDe(() => armarFila(p)), `${donde}`).toBe("CONTROL");
  });
  it("rechaza un sustituto suelto (Postgres no lo guarda)", () => {
    for (const [donde, p] of conTexto(partesFicticias(), "a\uD800b")) expect(codigoDe(() => armarFila(p)), donde).toBe("CONTROL");
  });
  it("control positivo: texto con tildes, ñ, emoji y signos pasa", () => {
    const p = partesFicticias();
    const f = armarFila({ ...p, resultado: { ...p.resultado, practica: { titulo: "Año 2027 · ¿y si…? ñandú 😀 'comilla' \"doble\" \\ ; DROP TABLE x;--" } } });
    expect(f.resultado.practica).toEqual({ titulo: "Año 2027 · ¿y si…? ñandú 😀 'comilla' \"doble\" \\ ; DROP TABLE x;--" });
  });
});

describe("armarFila · topes de tamaño (octet_length del texto del jsonb)", () => {
  it("los topes son los de la spec", () => {
    expect(TOPES_JSONB).toEqual({ entradas: 8 * 1024, precio: 4 * 1024, versiones: 8 * 1024, resultado: 64 * 1024 });
  });
  it("octetosJsonb cuenta como Postgres: «: » y «, » con un espacio, y UTF-8", () => {
    expect(octetosJsonb({})).toBe(2);
    expect(octetosJsonb({ a: 1 })).toBe('{"a": 1}'.length);
    expect(octetosJsonb({ a: [1, 2], b: "ñ😀" })).toBe(Buffer.byteLength('{"a": [1, 2], "b": "ñ😀"}', "utf8"));
    expect(octetosJsonb({ a: null, b: true, c: "x\"y" })).toBe(Buffer.byteLength('{"a": null, "b": true, "c": "x\\"y"}', "utf8"));
  });
  const conRelleno = (relleno: number): JsonObjeto => ({ r: "x".repeat(relleno) });

  it("R8d · octetosJsonb cuenta los números como el numeric de Postgres: decimal, sin exponente (cifras medidas en Postgres)", () => {
    expect(octetosJsonb({ a: 1e-7 })).toBe(16); // {"a": 0.0000001}
    expect(octetosJsonb({ a: 1e21 })).toBe(29); // {"a": 1000000000000000000000}
    expect(octetosJsonb({ a: 5e-7, b: "ñ" })).toBe(27); // {"a": 0.0000005, "b": "ñ"}
    expect(octetosJsonb({ a: 0.1 })).toBe(10);
  });
  it("R8d/R8e · el texto de un número es el EXACTO que escribe Postgres: decimal, sin exponente, sin redondear (los dígitos, no solo el largo)", () => {
    const t = (v: number) => textoJsonb([v]).slice(1, -1);
    expect(t(1.2345e-7)).toBe("0.00000012345");
    expect(t(-1e-7)).toBe("-0.0000001");
    expect(t(1.5e21)).toBe("1500000000000000000000");
    expect(t(-1.5e21)).toBe("-1500000000000000000000");
    expect(t(-1e21)).toBe("-1000000000000000000000");
    expect(t(9007199254740991)).toBe("9007199254740991");
    expect(t(0.30000000000000004)).toBe("0.30000000000000004");
    expect(t(-0)).toBe("0");
  });
  it("R8e · los extremos: 1e-6 va sin exponente en JS y 1e-7 con él, y los dos salen iguales de decimales; 5e-324, MAX_VALUE y 1.2345678901234568e25", () => {
    const t = (v: number) => textoJsonb([v]).slice(1, -1);
    expect(t(1e-6)).toBe("0.000001");
    expect(t(1e-7)).toBe("0.0000001");
    expect(t(5e-324)).toBe(`0.${"0".repeat(323)}5`);
    expect(t(Number.MAX_VALUE)).toBe(`17976931348623157${"0".repeat(292)}`);
    expect(t(1.2345678901234568e25)).toBe("12345678901234568000000000");
  });
  it("R8d · los no finitos se cuentan como JSON.stringify (null), que es lo que manda Prisma", () => {
    expect(octetosJsonb([Number.NaN, Number.POSITIVE_INFINITY])).toBe(octetosJsonb([null, null]));
  });
  it("B2-bis · el error de TOPE_RESULTADO lleva SOLO tamaños numéricos (resultado, técnica, práctica y decisión), medidos con octetosJsonb, y un mensaje fijo", () => {
    const p = partesFicticias();
    const tecnica = { relleno: "ñ".repeat(TOPES_JSONB.resultado) };
    const resultado = { ...p.resultado, tecnica, decisionEnviada: false, decisionNoEnviada: { omitida: "TAMANO" as const, bytes: 40000 } };
    let error: unknown;
    try { armarFila({ ...p, resultado }); } catch (e) { error = e; }
    expect(error).toBeInstanceOf(ErrorFilaSimulacion);
    const e = error as ErrorFilaSimulacion;
    expect(e.code).toBe("TOPE_RESULTADO");
    expect(e.tamanos).toEqual({ resultado: octetosJsonb(resultado), tecnica: octetosJsonb(tecnica), practica: octetosJsonb(resultado.practica), decision: octetosJsonb(resultado.decisionNoEnviada) });
    expect(Object.values(e.tamanos!).every(Number.isInteger)).toBe(true);
    expect(e.message).toBe("Simulación guardada inválida (TOPE_RESULTADO en resultado).");
  });
  it("B2-bis · los otros errores de la fila no llevan tamaños", () => {
    const p = partesFicticias();
    try { armarFila({ ...p, entradas: { ...p.entradas, nemotecnico: "" } }); } catch (e) { expect((e as ErrorFilaSimulacion).tamanos).toBeUndefined(); return; }
    throw new Error("no lanzó");
  });
  it("el resultado: justo en el tope pasa y un octeto más falla con TOPE_RESULTADO", () => {
    const p = partesFicticias();
    const talla = (k: number) => octetosJsonb({ ...p.resultado, practica: null, tecnica: conRelleno(k) });
    const n = TOPES_JSONB.resultado - talla(0);
    expect(talla(n)).toBe(TOPES_JSONB.resultado);
    expect(armarFila({ ...p, resultado: { ...p.resultado, practica: null, tecnica: conRelleno(n) } }).resultado.tecnica).toEqual(conRelleno(n));
    expect(codigoDe(() => armarFila({ ...p, resultado: { ...p.resultado, practica: null, tecnica: conRelleno(n + 1) } }))).toBe("TOPE_RESULTADO");
  });
  it("el precio: un octeto más del tope falla con TOPE_PRECIO", () => {
    const p = partesFicticias();
    const talla = (k: number) => octetosJsonb({ ...p.precio, traidoEn: "x".repeat(k) });
    const n = TOPES_JSONB.precio - talla(0);
    expect(talla(n)).toBe(TOPES_JSONB.precio);
    expect(armarFila({ ...p, precio: { ...p.precio, traidoEn: "x".repeat(n) } }).precio.traidoEn).toHaveLength(n);
    expect(codigoDe(() => armarFila({ ...p, precio: { ...p.precio, traidoEn: "x".repeat(n + 1) } }))).toBe("TOPE_PRECIO");
  });
  it("las versiones: un octeto más del tope falla con TOPE_VERSIONES", () => {
    const p = partesFicticias();
    const con = (k: number) => ({ ...p.versiones, plan: { id: "x".repeat(k), version: 1, vigenteDesde: "2027-01-01" } });
    const n = TOPES_JSONB.versiones - octetosJsonb(con(0));
    expect(octetosJsonb(con(n))).toBe(TOPES_JSONB.versiones);
    expect(armarFila({ ...p, versiones: con(n) }).versiones.plan?.id).toHaveLength(n);
    expect(codigoDe(() => armarFila({ ...p, versiones: con(n + 1) }))).toBe("TOPE_VERSIONES");
  });
  it("las entradas: verificarTopes lanza TOPE_ENTRADAS pasado el tope (la forma ya las acota antes)", () => {
    const p = partesFicticias();
    const grande = { ...p.entradas, nemotecnico: "x".repeat(TOPES_JSONB.entradas) };
    expect(codigoDe(() => verificarTopes({ ...p, entradas: grande }))).toBe("TOPE_ENTRADAS");
    expect(codigoDe(() => verificarTopes(p))).toBe("NO_LANZO");
    expect(codigoDe(() => armarFila({ ...p, entradas: grande }))).toBe("FORMA");
  });
  it("los octetos son de UTF-8, no de caracteres: 😀 pesa 4", () => {
    const p = partesFicticias();
    const talla = (txt: string) => octetosJsonb({ ...p.precio, traidoEn: txt });
    const n = Math.floor((TOPES_JSONB.precio - talla("")) / 4);
    expect(codigoDe(() => armarFila({ ...p, precio: { ...p.precio, traidoEn: "😀".repeat(n) } }))).toBe("NO_LANZO");
    expect(codigoDe(() => armarFila({ ...p, precio: { ...p.precio, traidoEn: "😀".repeat(n + 1) } }))).toBe("TOPE_PRECIO");
  });
  it("una fila grande falla por tamaño con un mensaje fijo: sin valores", () => {
    const p = partesFicticias();
    try {
      armarFila({ ...p, resultado: { ...p.resultado, tecnica: { r: "dato-ficticio-".repeat(10_000) } } });
      expect.unreachable();
    } catch (e) {
      expect((e as Error).message).not.toContain("dato-ficticio");
    }
  });
  it("10 mil elementos dentro del tope no son un problema de rendimiento", () => {
    const p = partesFicticias();
    const t0 = Date.now();
    const f = armarFila({ ...p, resultado: { ...p.resultado, tecnica: { v: Array.from({ length: 10_000 }, (_, i) => i % 10) } } });
    expect(f.resultado.tecnica.v).toHaveLength(10_000);
    expect(Date.now() - t0).toBeLessThan(2000);
  });
});

describe("armarFila · lo crudo de más lanza (cierra en fallo)", () => {
  it("un Decimal, un Date o un bigint dentro del resultado lanzan antes de insertar", () => {
    const p = partesFicticias();
    for (const raro of [new Date("2027-03-02T00:00:00Z"), 5n, 1.5, Number.NaN]) {
      expect(() => armarFila({ ...p, resultado: { ...p.resultado, tecnica: { x: raro as unknown as string } } })).toThrow();
    }
  });
});

describe("armarFila · bordes de los CHECK (D-038 R2b)", () => {
  const conNemo = (n: number) => {
    const p = partesFicticias();
    return { ...p, entradas: { ...p.entradas, nemotecnico: "N".repeat(n) } };
  };
  const conTray = (t: number) => {
    const p = partesFicticias();
    return { ...p, versiones: { ...p.versiones, reproduccion: { semilla: 1, trayectorias: t } } };
  };
  const falloDe = (f: () => unknown): ErrorFilaSimulacion => {
    try {
      f();
    } catch (e) {
      if (e instanceof ErrorFilaSimulacion) return e;
      throw e;
    }
    throw new Error("no lanzó");
  };
  it("un nemotécnico de 40 pasa", () => {
    expect(armarFila(conNemo(40) as never).nemotecnico).toHaveLength(40);
  });
  it("un nemotécnico de 41 da FORMA en entradas.nemotecnico", () => {
    const e = falloDe(() => armarFila(conNemo(41) as never));
    expect([e.code, e.campo]).toEqual(["FORMA", "entradas.nemotecnico"]);
  });
  it("100000 trayectorias pasan", () => {
    expect(armarFila(conTray(100000) as never).trayectorias).toBe(100000);
  });
  it("100001 trayectorias dan FORMA en versiones.reproduccion", () => {
    const e = falloDe(() => armarFila(conTray(100001) as never));
    expect([e.code, e.campo]).toEqual(["FORMA", "versiones.reproduccion"]);
  });
});

describe("D-039 fase 2 (G2) · versiones.fuenteCaja NO_APLICA", () => {
  /** La fila del dueño (NO_APLICA) solo se arma con partes COPIADAS y `armarFilaDueno`; `retoque` pone claves de más sobre el MISMO objeto marcado (segunda barrera: el esquema). */
  const copiadas = () => {
    const tecnica = copiarVistaDueno({ tipo: "DUENO", especies: [{ nemotecnico: "FICTICIA-A", cantidadAntes: "1", cantidadDespues: "2" }], valorOrden: "$ 1", comision: { fuente: "TARIFA", valor: null, texto: "t" }, notas: [], decision: { sinCifras: "NO_CALCULADA" }, condiciones: "c" });
    return {
      entradas: copiarEntradasDueno(partesFicticias().entradas, null),
      precio: copiarPrecioDueno(partesFicticias().precio),
      versiones: versionesDeDueno({ instanteCalculo: new Date("2027-03-02T15:26:40.000Z"), hoy: new Date("2027-03-02T00:00:00Z"), cierre: null, tarifas: {}, semilla: 1, trayectorias: 2 }, null),
      resultado: copiarResultadoDueno({ tecnica, decisionEnviada: true, decisionNoEnviada: null, degradadas: [], senales: senalesDuenoFicticias() }),
    };
  };
  it("se acepta sin certificacionId ni fechaCorte", () => {
    expect(armarFilaDueno(copiadas()).versiones.fuenteCaja).toBe("NO_APLICA");
  });
  it.each([["certificacionId", "cert-ficticia-1"], ["fechaCorte", "2027-02-27"], ["certificacionId", null], ["fechaCorte", null]])("con `%s` = %j (aunque sea null) da FORMA en versiones", (clave, valor) => {
    const p = copiadas();
    Object.assign(p.versiones, { [clave]: valor });
    expect(codigoDe(() => armarFilaDueno(p))).toBe("FORMA");
  });
  it("con un saldo escrito, NO_APLICA da FORMA (el saldo fija ESCRITA)", () => {
    const p = copiadas();
    Object.assign(p.entradas, { saldo: "7777770" });
    expect(codigoDe(() => armarFilaDueno(p))).toBe("FORMA");
  });
  it("la ancha `armarFila` no arma la fila del dueño: NO_APLICA da FORMA en versiones.fuenteCaja", () => {
    try {
      armarFila(copiadas() as never);
      expect.unreachable();
    } catch (e) {
      expect([(e as ErrorFilaSimulacion).code, (e as ErrorFilaSimulacion).campo]).toEqual(["FORMA", "versiones.fuenteCaja"]);
    }
  });
  it("las otras tres fuentes de caja siguen aceptadas (las filas v2 y v3 viejas)", () => {
    expect(armarFila(partesFicticias()).versiones.fuenteCaja).toBe("AV");
    const p = partesFicticias();
    const { certificacionId: _c, fechaCorte: _f, ...resto } = p.versiones as unknown as Record<string, unknown>;
    expect(armarFila({ ...p, versiones: { ...resto, fuenteCaja: "SIN_CERTIFICACION" } as unknown as Partes["versiones"] }).versiones.fuenteCaja).toBe("SIN_CERTIFICACION");
  });
});
