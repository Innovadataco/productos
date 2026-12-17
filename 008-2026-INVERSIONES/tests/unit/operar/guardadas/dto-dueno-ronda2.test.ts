// D-039 fase 2 · ronda de arreglos del núcleo de E1 (revisores: type-design, typescript, security, code). Rojo primero. Datos inventados.
// 1 H1/M-1 el escritor exige el DTO · 2 `recortadas` cruzada con `recibidas` · 4/5 tipos de entradas y recibidas · 6 `copiarPrecioDueno` · 7 `versionesDeDueno` · 8 controles Unicode · 9 `saldoComisionista` en blanco.
import { describe, expect, it } from "vitest";
import { armarFila, armarFilaDueno, ErrorFilaSimulacion, type CodigoErrorFila } from "@/operar/guardadas/fila";
import { copiarEntradasDueno, copiarPrecioDueno, copiarResultadoDueno, copiarVistaDueno, CLAVES_RECIBIDAS, type PartesDeLaFilaDueno } from "@/operar/guardadas/dto-dueno";
import { versionesDeDueno } from "@/operar/guardadas/versiones";
import { sinControles } from "@/operar/guardadas/json";
import { CLAVES_PUNTA, CLAVES_SIMULACION, CLAVES_YAHOO } from "@/operar/pantalla/entrada";
import type { EntradasGuardadas, PrecioUsado, ResultadoGuardado, VersionesGuardadas } from "@/operar/guardadas/tipos";
import { entradasFicticias, MOTOR, precioFicticio, senalesDuenoFicticias } from "./apoyo/fila.ficticio";
import { CLAVES_PRECIO_ESCRITO } from "@/operar/pantalla/marca-precio-escrito";

const codigoDe = (f: () => unknown): CodigoErrorFila | "NO_LANZO" => {
  try {
    f();
    return "NO_LANZO";
  } catch (e) {
    if (!(e instanceof ErrorFilaSimulacion)) throw e;
    return e.code;
  }
};

/** Partes de la fila del dueño armadas A MANO (literales, sin pasar por `copiar*`): lo que un escritor ancho aceptaba. */
const entradasDueno = (): EntradasGuardadas => ({ ...entradasFicticias(null), recibidas: { instrumentoId: "ficticia-a", cantidad: "100", saldoComisionista: "" } });
const versionesDueno = (): VersionesGuardadas => ({
  instanteCalculo: "2027-03-02T15:26:40.000Z", hoy: "2027-03-02", cierre: null, tarifaCompra: null, tarifaVenta: null, plan: null, veredicto: "veredicto-v4", puntos: "puntos-v1", motor: MOTOR,
  reproduccion: { semilla: 1, trayectorias: 2 }, fuenteCaja: "NO_APLICA",
});
const tecnicaDueno = () => ({ especies: [{ nemotecnico: "FICTICIA-A", cantidadAntes: "1", cantidadDespues: "2" }], valorOrden: "$ 1", comision: { fuente: "TARIFA", valor: null, texto: "t" }, notas: [], decision: { sinCifras: "NO_CALCULADA" }, condiciones: "c" });
const resultadoDueno = (tecnica: object = tecnicaDueno(), cambios: object = {}): ResultadoGuardado => ({ practica: null, tecnica, decisionEnviada: true, decisionNoEnviada: null, degradadas: [], ...cambios }) as unknown as ResultadoGuardado;
const partesManuales = (cambios: Record<string, unknown> = {}) => ({ entradas: entradasDueno(), precio: precioFicticio() as PrecioUsado, versiones: versionesDueno(), resultado: resultadoDueno(), ...cambios });
const INSTANTE = { instanteCalculo: new Date("2027-03-02T15:26:40.000Z"), hoy: new Date("2027-03-02T00:00:00Z"), cierre: null, tarifas: {}, semilla: 1, trayectorias: 2 };
/** Las cuatro partes COPIADAS (lo único que acepta `armarFilaDueno`). */
const partes = (cambios: Partial<PartesDeLaFilaDueno> = {}): PartesDeLaFilaDueno => ({
  entradas: copiarEntradasDueno(entradasDueno(), null),
  precio: copiarPrecioDueno(precioFicticio()),
  versiones: versionesDeDueno(INSTANTE, null),
  resultado: copiarResultadoDueno({ tecnica: copiarVistaDueno(tecnicaDueno() as never), decisionEnviada: true, decisionNoEnviada: null, degradadas: [], senales: senalesDuenoFicticias() }),
  ...cambios,
});
/** Pone claves de más sobre el MISMO objeto marcado (sigue registrado): así se prueba la segunda barrera, el esquema, y no la marca. */
const con = <T extends object>(objeto: T, extra: object): T => Object.assign(objeto, extra);

describe("H1 / M-1 · el escritor exige el DTO del dueño cuando la caja es NO_APLICA", () => {
  it("control: una fila del dueño con la forma exacta se arma", () => {
    expect(armarFilaDueno(partes()).versiones.fuenteCaja).toBe("NO_APLICA");
  });
  it("una `tecnica` con `cajaAntes` da FORMA (hoy se aceptaba)", () => {
    const p = partes();
    con(p.resultado.tecnica, { cajaAntes: "$ 1" });
    expect(codigoDe(() => armarFilaDueno(p))).toBe("FORMA");
  });
  it("una clave de más en lo ANIDADO (decision, especie, comisión) da FORMA", () => {
    const conCifra = partes();
    con(conCifra.resultado.tecnica, { decision: { cifras: [{ clave: "paga", texto: "Paga", cajaDespues: 1 }], secciones: [], tick: null } });
    expect(codigoDe(() => armarFilaDueno(conCifra))).toBe("FORMA");
    const conEspecie = partes();
    con(conEspecie.resultado.tecnica.especies[0]!, { peso: "0,4" });
    expect(codigoDe(() => armarFilaDueno(conEspecie))).toBe("FORMA");
    const conComision = partes();
    con(conComision.resultado.tecnica.comision, { saldo: "1" });
    expect(codigoDe(() => armarFilaDueno(conComision))).toBe("FORMA");
  });
  it("una `decisionNoEnviada` con clave de más da FORMA (y el marcador de tamaño sigue valiendo)", () => {
    const sucia = partes();
    con(sucia.resultado, { decisionEnviada: false, decisionNoEnviada: { cifras: [], secciones: [], tick: null, cajaDespues: 1 } });
    expect(codigoDe(() => armarFilaDueno(sucia))).toBe("FORMA");
    const resultado = copiarResultadoDueno({ tecnica: copiarVistaDueno(tecnicaDueno() as never), decisionEnviada: false, decisionNoEnviada: { omitida: "TAMANO", bytes: 40000 }, degradadas: [], senales: senalesDuenoFicticias() });
    expect(codigoDe(() => armarFilaDueno(partes({ resultado })))).toBe("NO_LANZO");
  });
  it("una `practica` que no es null da FORMA", () => {
    const p = partes();
    con(p.resultado, { practica: { titulo: "x" } });
    expect(codigoDe(() => armarFilaDueno(p))).toBe("FORMA");
  });
  it("entradas, precio y versiones con una clave de más dan FORMA", () => {
    const e = partes();
    con(e.entradas, { saldoDelPortafolio: "9" });
    expect(codigoDe(() => armarFilaDueno(e))).toBe("FORMA");
    const pr = partes();
    con(pr.precio, { caja: "9" });
    expect(codigoDe(() => armarFilaDueno(pr))).toBe("FORMA");
    const v = partes();
    con(v.versiones, { certificacionId: "c" });
    expect(codigoDe(() => armarFilaDueno(v))).toBe("FORMA");
  });
  it("las filas viejas (ESCRITA, AV, SIN_CERTIFICACION) siguen con la validación de hoy: con `cajaAntes` en la técnica se aceptan", () => {
    const vieja = partesManuales({ versiones: { ...versionesDueno(), fuenteCaja: "SIN_CERTIFICACION" }, resultado: resultadoDueno({ ...tecnicaDueno(), cajaAntes: "$ 1" }) });
    expect(codigoDe(() => armarFila(vieja))).toBe("NO_LANZO");
  });
});

describe("H1 · tipos: `armarFilaDueno` solo acepta partes marcadas (producto de `copiar*`)", () => {
  it("un literal sin marca no compila; las partes copiadas sí (la prueba es de tipos: la comprueba `tsc`)", () => {
    // @ts-expect-error un literal sin marca no es PartesDeLaFilaDueno
    void (() => armarFilaDueno({ entradas: entradasDueno(), precio: precioFicticio(), versiones: versionesDueno(), resultado: resultadoDueno() }));
    const vista = copiarVistaDueno(tecnicaDueno() as never);
    const ok = partes({ resultado: copiarResultadoDueno({ tecnica: vista, decisionEnviada: true, decisionNoEnviada: null, degradadas: [], senales: senalesDuenoFicticias() }) });
    expect(armarFilaDueno(ok).versiones.fuenteCaja).toBe("NO_APLICA");
  });
});

describe("2 · `recortadas` se cruza con lo que queda en `recibidas`", () => {
  const base = (recibidas: Record<string, string>, recortadas?: readonly string[]): EntradasGuardadas => ({ ...entradasFicticias(null), recibidas, ...(recortadas === undefined ? {} : { recortadas }) });
  it("una clave que no está en `recibidas` no queda en la marca; las repetidas salen una vez", () => {
    const salida = copiarEntradasDueno(base({ puntaHora: "x".repeat(32), cantidad: "1" }, ["puntaHora", "puntaCompra", "puntaHora", "claveAjena"]), null);
    expect(salida.recortadas).toStrictEqual(["puntaHora"]);
  });
  it("si no queda ninguna, la marca se omite", () => {
    const salida = copiarEntradasDueno(base({ cantidad: "1" }, ["puntaHora"]), null);
    expect(salida).not.toHaveProperty("recortadas");
  });
});

describe("4 / 5 · `recibidas` sale de las claves del pedido", () => {
  it("CLAVES_RECIBIDAS es la unión de las cuatro listas del pedido (la cuarta, la marca del precio de trii escrito por el dueño), en ese orden", () => {
    expect([...CLAVES_RECIBIDAS]).toStrictEqual([...CLAVES_SIMULACION, ...CLAVES_PUNTA, ...CLAVES_YAHOO, ...CLAVES_PRECIO_ESCRITO]);
  });
  it("`saldo` sale siempre null en la copia del dueño", () => {
    expect(copiarEntradasDueno({ ...entradasFicticias("5"), recibidas: { cantidad: "1" } }, null).saldo).toBeNull();
  });
});

describe("9 · `saldoComisionista` de solo espacios se guarda vacío", () => {
  it.each(["   ", "\t", "   "])("«%s» pasa a «»", (blanco) => {
    expect(copiarEntradasDueno({ ...entradasFicticias(null), recibidas: { saldoComisionista: blanco, cantidad: "1" } }, null).recibidas.saldoComisionista).toBe("");
  });
  it("un valor con contenido no se toca", () => {
    expect(copiarEntradasDueno({ ...entradasFicticias(null), recibidas: { saldoComisionista: "7", cantidad: "1" } }, null).recibidas.saldoComisionista).toBe("7");
  });
});

describe("6 · `copiarPrecioDueno` campo por campo", () => {
  it("una clave de más en el precio no sale, y el resto se copia igual", () => {
    const salida = copiarPrecioDueno({ ...precioFicticio(), caja: "9" } as PrecioUsado);
    expect(Object.keys(salida).sort()).toStrictEqual(Object.keys(precioFicticio()).sort());
    expect(salida).toMatchObject(precioFicticio());
    expect(salida).not.toBe(precioFicticio());
  });
});

describe("7 · `versionesDeDueno` (sin la bandera booleana)", () => {
  it("siempre NO_APLICA, sin id ni corte, y el plan en null", () => {
    const v = versionesDeDueno({ instanteCalculo: new Date("2027-03-02T15:26:40.000Z"), hoy: new Date("2027-03-02T00:00:00Z"), cierre: null, tarifas: {}, semilla: 1, trayectorias: 2 }, null);
    expect(v.fuenteCaja).toBe("NO_APLICA");
    expect(v.plan).toBeNull();
    expect(Object.keys(v)).not.toEqual(expect.arrayContaining(["certificacionId"]));
    expect(Object.keys(v)).not.toEqual(expect.arrayContaining(["fechaCorte"]));
  });
});

describe("8 · controles Unicode: `sinControles` y el escritor usan la misma lista", () => {
  // \p{Cf} (formato) y los rellenos invisibles que no son Cf: U+034F, U+115F, U+1160, U+3164, U+180E.
  const CARACTERES = ["͏", "ᅟ", "ᅠ", "ㅤ", "᠎", "⁣", "⁤", "⁪", "؜", "￹", "\u{E0041}", "\u{110BD}", "\u{1D173}", "­", "‍", "﻿"];
  it.each(CARACTERES.map((c) => [c.codePointAt(0)!.toString(16).toUpperCase(), c] as const))("U+%s: `sinControles` lo quita y `armarFilaDueno` lo rechaza con CONTROL", (_cp, c) => {
    expect(sinControles(`a${c}b`)).toBe("ab");
    const p = partes({ entradas: copiarEntradasDueno({ ...entradasDueno(), recibidas: { cantidad: `1${c}` } }, null) });
    expect(codigoDe(() => armarFilaDueno(p))).toBe("CONTROL");
  });
  it("el texto normal (acentos, ñ, emoji, ZWJ no) no se toca", () => {
    expect(sinControles("canción ñandú 😀 10,5")).toBe("canción ñandú 😀 10,5");
  });
});

describe("vista y resultado: la copia sigue sin compartir referencias", () => {
  it("copiarResultadoDueno entrega `practica` null y copia la técnica", () => {
    const vista = copiarVistaDueno(tecnicaDueno() as never);
    const r = copiarResultadoDueno({ tecnica: vista, decisionEnviada: true, decisionNoEnviada: null, degradadas: [], senales: senalesDuenoFicticias() });
    expect(r.practica).toBeNull();
    expect(r.tecnica).not.toBe(vista);
  });
});
