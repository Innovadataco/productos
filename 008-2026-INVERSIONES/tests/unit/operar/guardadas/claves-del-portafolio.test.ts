// D-039 fase 2 (E1, Rojo 2, vuelta 3) · el detector del portafolio es la SEGUNDA capa (la primera es el DTO cerrado que arma A): (1) un comparador genérico de claves profundas contra un
// esquema dado, (2) el barrido de palabras prohibidas sobre TODAS las hojas de texto, (3) el control positivo con la v3 y con la respuesta de la familia, más los 16 nombres de siempre.
// Mientras A no exporte su esquema, el comparador se prueba con esquemas ficticios (los de abajo, con la forma real de la decisión de src/app/operar/decision/vista.ts). Datos inventados (.ficticio.).
import { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { aVistaDecision } from "@/app/operar/decision/vista";
import { TEXTOS_SENALES } from "@/app/operar/decision/textos-senales";
import { NOTA_ESCENARIOS_CON_PRECIO, NOTA_VALORACION_CON_PRECIO, textoPrecioEscrito } from "@/app/operar/serializar-simulacion";
import { armarFila, FORMATO_SIMULACION } from "@/operar/guardadas/fila";
import * as detector from "@/operar/guardadas/claves-del-portafolio";
import { CLAVES_DEL_PORTAFOLIO, MAX_ELEMENTOS, MAX_NODOS, PALABRAS_DE_CAJA, clavesDelDueno, clavesDelPortafolioEn, type ClaveDelPortafolio } from "@/operar/guardadas/claves-del-portafolio";
import { huellaSimulacion } from "@/operar/guardadas/huella";
import type { EntradasGuardadas, PrecioUsado, ResultadoGuardado, VersionesGuardadas } from "@/operar/guardadas/tipos";
import { NOTA_CAJA_SIN_COMISION, NOTA_VALORACION, textoError, textoErrorDueno } from "@/operar/simulador/textos";
import { compra, venta } from "../decision/apoyo/calculos.ficticio";
import { LISTA_COMPRA, LISTA_VENTA, senalesDueno } from "../decision/apoyo/senales.ficticio";
import { FORMATO_V3, HUELLA_V3, VERSION_VEREDICTO_V3, simulacionV3Ficticia } from "../../../e2e/apoyo/simulacion-v3.ficticio";

const v3 = simulacionV3Ficticia("u-ficticio");
const partes = () => ({
  entradas: JSON.parse(JSON.stringify(v3.entradas)) as EntradasGuardadas,
  precio: JSON.parse(JSON.stringify(v3.precio)) as PrecioUsado,
  versiones: JSON.parse(JSON.stringify(v3.versiones)) as VersionesGuardadas,
  resultado: JSON.parse(JSON.stringify(v3.resultado)) as ResultadoGuardado,
});

const TODAS: readonly ClaveDelPortafolio[] = [
  "practica",
  "tecnica.analisis",
  "tecnica.cajaAntes",
  "tecnica.cajaDespues",
  "tecnica.cajaFuente",
  "tecnica.valorAccionesAntes",
  "tecnica.valorAccionesDespues",
  "tecnica.avisos",
  "tecnica.notas[NOTA_VALORACION_CON_PRECIO]",
  "tecnica.notas[NOTA_VALORACION]",
  "tecnica.notas[NOTA_CAJA_SIN_COMISION]",
  "tecnica.especies[otras]",
  "tecnica.especies[peso]",
  "versiones.fuenteCaja",
  "versiones.certificacionId",
  "versiones.fechaCorte",
];
const ordenadas = (l: readonly string[]) => [...l].sort();

// ── La vista del dueño de la fase 2 (aVistaDueno, plan E1 §1) ──
const especieDueno = { nemotecnico: "FICTICIA-V3A", cantidadAntes: "100", cantidadDespues: "150" };
const CONDICIONES = "FICTICIA-V3A · Comprar 50 acciones · precio límite $ 2.200,25 · precio usado $ 2.199 (escrito por usted en trii Pro)";
const vistaDueno = () => ({
  especies: [{ ...especieDueno }],
  valorOrden: "$ 110.013",
  comision: { fuente: "TARIFA", valor: "$ 330", texto: "Comisión de la tarifa vigente" },
  notas: [textoPrecioEscrito(new Prisma.Decimal("2199"), null), NOTA_ESCENARIOS_CON_PRECIO],
  decision: aVistaDecision(compra(), senalesDueno(LISTA_COMPRA)) as unknown as Record<string, unknown>,
  condiciones: CONDICIONES,
});
type VistaDueno = ReturnType<typeof vistaDueno>;
const entradasDueno = () => ({ ...partes().entradas, recibidas: { ...partes().entradas.recibidas, saldoComisionista: "" } });
const versionesDueno = () => {
  const { certificacionId: _c, fechaCorte: _f, ...resto } = partes().versiones as VersionesGuardadas & { certificacionId?: string; fechaCorte?: string };
  return { ...resto, plan: null, veredicto: "veredicto-v4", fuenteCaja: "NO_APLICA" };
};
const filaDueno = (cambios: Partial<VistaDueno> & Record<string, unknown> = {}) => ({
  resultado: { practica: null, tecnica: { ...vistaDueno(), ...cambios }, decisionEnviada: true, decisionNoEnviada: null, degradadas: [] },
  versiones: versionesDueno(),
  entradas: entradasDueno(),
  precio: partes().precio,
});
const cuerpoDueno = (vista: Record<string, unknown> = vistaDueno()) => ({ ok: true, vista, guardada: { numero: "SIM-000001", fecha: "07-dic-2026 16:00 COT", fechaHora: "2026-12-07T16:00:00-05:00" } });

const cuerpoFamilia = () => ({
  ok: true,
  vista: {
    especies: [
      { nemotecnico: "FICTICIA-V3A", operada: true, cantidadAntes: "100", cantidadDespues: "150", pesoAntes: "40,00 %", pesoDespues: "52,10 %" },
      { nemotecnico: "FICTICIA-V3B", operada: false, cantidadAntes: "80", cantidadDespues: "80", pesoAntes: "60,00 %", pesoDespues: "47,90 %" },
    ],
    valorOrden: "$ 110.013",
    comision: { fuente: "TARIFA", valor: "$ 330", texto: "Comisión de la tarifa vigente" },
    cajaAntes: "$ 900.000",
    cajaDespues: "$ 789.657",
    cajaFuente: "Caja certificada al 2-abr-2027",
    valorAccionesAntes: "$ 1.500.000",
    valorAccionesDespues: "$ 1.610.013",
    reglas: [],
    avisos: [],
    notas: ["Precio escrito ficticio por el dueño.", NOTA_VALORACION_CON_PRECIO, "Nota de escenarios ficticia."],
    analisis: null,
    practico: null,
  },
});


// Las dos funciones nuevas, llamadas por su nombre del módulo (si no existen, la prueba falla por su causa).
type Esquema = true | readonly [Esquema] | { readonly [clave: string]: Esquema };
const clavesSobrantes = (valor: unknown, esquema: Esquema, obligatorias?: readonly string[]): readonly string[] =>
  (detector as unknown as { clavesSobrantes: (v: unknown, e: Esquema, o?: readonly string[]) => readonly string[] }).clavesSobrantes(valor, esquema, obligatorias);
const palabrasProhibidasEn = (valor: unknown, ...sobrantes: readonly unknown[]): readonly string[] =>
  (detector as unknown as { palabrasProhibidasEn: (v: unknown, ...r: readonly unknown[]) => readonly string[] }).palabrasProhibidasEn(valor, ...sobrantes);

// ── Esquemas FICTICIOS con la forma real del dueño (los de A salen de su DTO) ──
const ESQ_FILA_DECISION: Esquema = { rotulo: true, texto: true };
const ESQ_DECISION: Esquema = {
  cifras: [{ clave: true, texto: true, grande: true }],
  secciones: [{ clave: true, titulo: true, filas: [ESQ_FILA_DECISION] }],
  tick: { rotulo: true, enBorde: true },
  punta: { titulo: true, filas: [ESQ_FILA_DECISION] },
  sinCifras: true,
  omitida: true,
  bytes: true,
};
const ESQ_VISTA: Esquema = {
  especies: [{ nemotecnico: true, cantidadAntes: true, cantidadDespues: true }],
  valorOrden: true,
  comision: { fuente: true, valor: true, texto: true },
  notas: [true],
  decision: ESQ_DECISION,
  avisoPunta: true,
  condiciones: true,
};
const ESQ_SOBRE: Esquema = { ok: true, vista: ESQ_VISTA, guardada: { numero: true, fecha: true, fechaHora: true }, errores: [true] };
const ESQ_FILA: Esquema = {
  resultado: { practica: true, tecnica: ESQ_VISTA, decisionEnviada: true, decisionNoEnviada: ESQ_DECISION, degradadas: [{ parte: true, error: true }] },
  versiones: {
    instanteCalculo: true, hoy: true, cierre: { fecha: true, fuente: true, traidoEn: true }, tarifaCompra: { version: true, comisionista: true, vigenteDesde: true },
    tarifaVenta: { version: true, comisionista: true, vigenteDesde: true }, plan: true, veredicto: true, puntos: true, motor: true, reproduccion: { semilla: true, trayectorias: true }, fuenteCaja: true,
  },
  entradas: {
    instrumentoId: true, nemotecnico: true, lado: true, cantidad: true, precioLimite: true, comisionista: true, saldo: true, precioActual: true, punta: { estado: true, motivo: true, compra: true, venta: true, hora: true },
    recibidas: { instrumentoId: true, lado: true, cantidad: true, precioLimite: true, comisionista: true, saldoComisionista: true, precioActual: true, puntaCompra: true, puntaVenta: true, puntaHora: true },
    recortadas: [true],
  },
  precio: { fuente: true, precio: true, instanteBarra: true, fechaCierre: true, traidoEn: true, origenYahoo: true, avisoYahoo: true },
};
const ERRORES_REALES = [
  textoError({ codigo: "LADO_INVALIDO" }), textoError({ codigo: "CANTIDAD_NO_POSITIVA" }), textoError({ codigo: "CANTIDAD_FUERA_DE_RANGO" }), textoError({ codigo: "PRECIO_NO_POSITIVO" }),
  textoError({ codigo: "PRECIO_FUERA_DE_ESCALA" }), textoError({ codigo: "ESPECIE_DESCONOCIDA" }), textoError({ codigo: "VENTA_SUPERA_TENENCIA", pide: 5000n, tiene: 120n }), textoError({ codigo: "ORDEN_FUERA_DE_RANGO" }),
];
/** Los de hoy de la FAMILIA que citan «portafolio» y «posición»: se marcan (el dueño tendrá textos neutros, que prueba A). */
const ERRORES_DE_LA_FAMILIA = [textoError({ codigo: "ESPECIE_DESCONOCIDA" }), textoError({ codigo: "ORDEN_FUERA_DE_RANGO" })];
/** Los errores reales de src que no citan nada de la cartera. */
const ERRORES_QUE_PASAN = ERRORES_REALES.filter((t) => !ERRORES_DE_LA_FAMILIA.includes(t));
const op = { esquema: ESQ_SOBRE };
const opFila = { esquema: ESQ_FILA };
const detectar = (x: unknown, o: Record<string, unknown> = op) => (clavesDelPortafolioEn as unknown as (x: unknown, v?: unknown, o?: Record<string, unknown>) => readonly string[])(x, undefined, o);
const con = (cambios: Record<string, unknown>) => cuerpoDueno({ ...vistaDueno(), ...cambios });
const conDecision = (d: unknown) => cuerpoDueno({ ...vistaDueno(), decision: d as Record<string, unknown> });
const decisionReal = () => aVistaDecision(compra(), senalesDueno(LISTA_COMPRA)) as unknown as { cifras: Record<string, unknown>[]; secciones: Record<string, unknown>[]; tick: unknown };
const filaCon = (resultado: Record<string, unknown>) => { const f = filaDueno(); return { ...f, resultado: { ...f.resultado, ...resultado } }; };
class ConGetter { get caja(): string { return "$ 900.000"; } }

describe("los nombres de siempre", () => {
  it("los 16 nombres se quedan, estables, y las notas con nombre son las de src", () => {
    expect([...CLAVES_DEL_PORTAFOLIO]).toEqual([...TODAS]);
    expect(clavesDelPortafolioEn({ tecnica: { notas: [NOTA_VALORACION_CON_PRECIO] } })).toContain("tecnica.notas[NOTA_VALORACION_CON_PRECIO]");
    expect(clavesDelPortafolioEn({ tecnica: { notas: [NOTA_VALORACION] } })).toContain("tecnica.notas[NOTA_VALORACION]");
    expect(clavesDelPortafolioEn({ tecnica: { notas: [NOTA_CAJA_SIN_COMISION] } })).toContain("tecnica.notas[NOTA_CAJA_SIN_COMISION]");
  });
});

describe("la fila v3 del fixture e2e y la respuesta de la familia: control positivo", () => {
  it("la v3 pasa armarFila y conserva su huella", () => {
    const p = partes();
    expect(armarFila(p).formato).toBe(FORMATO_SIMULACION);
    expect(armarFila(p).versiones.veredicto).toBe(VERSION_VEREDICTO_V3);
    expect(FORMATO_V3).toBe(FORMATO_SIMULACION);
    expect(huellaSimulacion({ formato: FORMATO_SIMULACION, entradas: p.entradas, precio: p.precio, versiones: p.versiones })).toBe(HUELLA_V3);
    expect(armarFila(p).huella).toBe(HUELLA_V3);
  });
  it("el detector marca en la v3 los 16 nombres, con la fila entera y con el resultado y las versiones por separado (puede marcar más)", () => {
    expect(clavesDelPortafolioEn({ ...v3 })).toEqual(expect.arrayContaining([...TODAS]));
    expect(clavesDelPortafolioEn(v3.resultado, v3.versiones)).toEqual(expect.arrayContaining([...TODAS]));
  });
  it("la familia (2 especies, precio escrito) marca la práctica, la caja, el análisis, los avisos, el peso, las otras especies y la nota con precio", () => {
    expect(clavesDelPortafolioEn(cuerpoFamilia())).toEqual(
      expect.arrayContaining([
        "practica", "tecnica.analisis", "tecnica.cajaAntes", "tecnica.cajaDespues", "tecnica.cajaFuente", "tecnica.valorAccionesAntes", "tecnica.valorAccionesDespues", "tecnica.avisos",
        "tecnica.notas[NOTA_VALORACION_CON_PRECIO]", "tecnica.especies[otras]", "tecnica.especies[peso]",
      ]),
    );
  });
  it("con el esquema del dueño, la familia además trae claves que sobran (reglas, peso, operada, caja…) y la v3 también", () => {
    const f = detectar(cuerpoFamilia());
    for (const r of ["clave nueva: vista.reglas", "clave nueva: vista.cajaAntes", "clave nueva: vista.especies[0].pesoAntes", "clave nueva: vista.especies[0].operada", "clave nueva: vista.practico"]) expect(f).toContain(r);
    expect(detectar({ ...v3 }, opFila)).toEqual(expect.arrayContaining(["clave nueva: resultado.tecnica.cajaAntes", "clave nueva: resultado.tecnica.especies[0].pesoAntes", "clave nueva: versiones.certificacionId"]));
  });
});

describe("la vista del dueño sale limpia", () => {
  it("la fila y la respuesta del dueño, sin y con esquema; los errores del formulario reales de src que no citan la cartera", () => {
    expect(clavesDelPortafolioEn(filaDueno())).toEqual([]);
    expect(detectar(filaDueno(), opFila)).toEqual([]);
    expect(clavesDelPortafolioEn(cuerpoDueno())).toEqual([]);
    expect(detectar(cuerpoDueno())).toEqual([]);
    const { guardada: _g, ...sinGuardada } = cuerpoDueno();
    expect(detectar(sinGuardada)).toEqual([]);
    expect(detectar({ ok: false, errores: ERRORES_QUE_PASAN })).toEqual([]);
    const f = filaDueno();
    expect(clavesDelPortafolioEn(f.resultado, f.versiones)).toEqual([]);
  });
  it("la decisión real de una compra y de una venta, el marcador de decisión omitida, y la punta del dueño, con esquema", () => {
    for (const d of [aVistaDecision(compra(), senalesDueno(LISTA_COMPRA)), aVistaDecision(venta("1000"), senalesDueno(LISTA_VENTA)), { sinCifras: "NO_CALCULADA" }]) expect(detectar(conDecision(d))).toEqual([]);
    expect(detectar(filaCon({ decisionEnviada: false, decisionNoEnviada: { omitida: "TAMANO", bytes: 40000 } }), opFila)).toEqual([]);
    const f = filaDueno();
    const conPunta = { ...f, entradas: { ...f.entradas, punta: { estado: "IGNORADA", motivo: "NO_VALIDA" }, recibidas: { ...f.entradas.recibidas, puntaCompra: "x".repeat(32), puntaVenta: "1.305", puntaHora: "10:35" }, recortadas: ["puntaCompra"] } };
    expect(detectar(conPunta, opFila)).toEqual([]);
  });
  it("las notas permitidas reales (con y sin cierre, escrito y Yahoo) y el texto real «en efectivo» no se marcan por el barrido", () => {
    const notas = [textoPrecioEscrito(new Prisma.Decimal("2199"), null), textoPrecioEscrito(new Prisma.Decimal("2199"), new Date("2027-03-12T12:00:00-05:00")), NOTA_ESCENARIOS_CON_PRECIO];
    expect(detectar(con({ notas }))).toEqual([]);
    expect(TEXTOS_SENALES.PROXIMA_EX_SIN_EFECTIVO).toBeTruthy();
    expect(palabrasProhibidasEn({ texto: TEXTOS_SENALES.PROXIMA_EX_SIN_EFECTIVO })).toEqual([]);
  });
});

describe("una forma desconocida o una fila incompleta lanza TypeError, nunca []", () => {
  const f = filaDueno();
  const { entradas: _e, ...sinEntradas } = f;
  const { versiones: _v, ...sinVersiones } = f;
  it.each([
    ["data.vista", { ok: true, data: { vista: { cajaAntes: "1" } } }],
    ["ok sin vista", { ok: true }],
    ["ok con vista null", { ok: true, vista: null }],
    ["ok:false sin errores", { ok: false }],
    ["la vista suelta (sin sobre)", vistaDueno()],
    ["null", null], ["undefined", undefined], ["número", 7], ["texto", "texto"], ["arreglo", []], ["objeto vacío", {}],
    ["un Map", new Map([["ok", true]])],
    ["un error HTTP", { error: "La simulación no se guardó." }],
    ["resultado null", { resultado: null }],
    ["vista null", { vista: null }],
    ["resultado sin tecnica", { resultado: { practica: null }, entradas: f.entradas, versiones: f.versiones }],
    ["fila solo con resultado y versiones", { resultado: f.resultado, versiones: f.versiones }],
    ["fila sin entradas", sinEntradas],
    ["fila sin versiones", sinVersiones],
    ["fila con entradas null", { ...f, entradas: null }],
    ["fila con versiones null", { ...f, versiones: null }],
    ["fila con resultado null", { ...f, resultado: null }],
  ])("%s", (_n, x) => {
    expect(() => clavesDelPortafolioEn(x)).toThrow(TypeError);
  });
  it("la fila real es una instancia de clase (armarFila): como raíz se acepta por sus claves propias; una clase con getter o un Map como raíz no traen forma", () => {
    class FilaDeClase { readonly entradas = f.entradas; readonly versiones = f.versiones; readonly resultado = f.resultado; get caja(): string { return "$ 900.000"; } }
    expect(clavesDelPortafolioEn(new FilaDeClase())).toEqual([]);
    expect(clavesDelPortafolioEn(Object.freeze(new FilaDeClase()))).toEqual([]);
    expect(armarFila(partes()).constructor).not.toBe(Object);
    expect(clavesDelPortafolioEn(armarFila(partes()))).toEqual(expect.arrayContaining([...TODAS]));
  });
  it("entradas.saldo debe estar y ser null; el saldo escrito y la columna `saldo`, también", () => {
    const { saldo: _s, ...sinSaldo } = f.entradas;
    expect(clavesDelPortafolioEn({ ...f, entradas: sinSaldo })).toContain("entradas.saldo");
    expect(clavesDelPortafolioEn({ ...f, entradas: { ...f.entradas, saldo: "5000" } })).toContain("entradas.saldo");
    expect(clavesDelPortafolioEn({ ...f, entradas: { ...f.entradas, recibidas: { ...f.entradas.recibidas, saldoComisionista: "5000" } } })).toContain("entradas.recibidas.saldoComisionista");
    expect(clavesDelPortafolioEn({ ...f, saldo: "5000" })).toContain("saldo");
    expect(clavesDelPortafolioEn(f)).toEqual([]);
  });
});

describe("el comparador de claves profundas (clavesSobrantes)", () => {
  const E: Esquema = { a: true, lista: [{ x: true, y: { z: true } }], nodo: { k: true } };
  it("devuelve las rutas que sobran, en objetos y en elementos de arreglos, a cualquier profundidad", () => {
    const v = { a: 1, b: 2, lista: [{ x: 1 }, { x: 2, y: { z: 3, w: 4 }, extra: 5 }], nodo: { k: 1, caja: "$ 5" } };
    expect([...clavesSobrantes(v, E)].sort()).toEqual(["b", "lista[1].extra", "lista[1].y.w", "nodo.caja"]);
  });
  it("lo que está en el esquema, con null en cualquier lugar, no sobra", () => {
    expect(clavesSobrantes({ a: null, lista: [], nodo: null }, E)).toEqual([]);
    expect(clavesSobrantes({ lista: [{ x: null, y: null }] }, E)).toEqual([]);
  });
  it("la forma que no es la del esquema sobra: un objeto donde va una hoja, un arreglo donde va un nodo, un texto donde va un arreglo", () => {
    expect(clavesSobrantes({ a: { dentro: 1 } }, E)).toEqual(["a"]);
    expect(clavesSobrantes({ nodo: [1] }, E)).toEqual(["nodo"]);
    expect(clavesSobrantes({ lista: "no es arreglo" }, E)).toEqual(["lista"]);
    expect(clavesSobrantes({ lista: [7] }, E)).toEqual(["lista[0]"]);
    expect(clavesSobrantes({ a: [1] }, E)).toEqual(["a"]);
  });
  it("un Map, una clase con getter o una fecha donde va un objeto o una hoja sobran, sin invocar el getter", () => {
    expect(clavesSobrantes({ nodo: new Map([["k", 1]]) }, E)).toEqual(["nodo"]);
    expect(clavesSobrantes({ nodo: new ConGetter() }, E)).toEqual(["nodo"]);
    expect(clavesSobrantes({ a: new Date(0) }, E)).toEqual(["a"]);
    expect(clavesSobrantes({ a: () => 1 }, E)).toEqual(["a"]);
    expect(clavesSobrantes({ a: Symbol("x") }, E)).toEqual(["a"]);
    // la columna `cantidad` de la fila (armarFila) es un bigint: es un escalar válido
    expect(clavesSobrantes({ a: 10n }, E)).toEqual([]);
    expect(palabrasProhibidasEn({ cantidad: 50n })).toEqual([]);
    expect(palabrasProhibidasEn({ s: Symbol("x"), f: () => 1 })).toEqual(["valor no JSON: s", "valor no JSON: f"]);
  });
  it("las claves heredadas no cuentan como del esquema: «constructor», «toString» y «__proto__» (JSON.parse) sobran como texto", () => {
    const r = clavesSobrantes(JSON.parse(`{"a":1,"constructor":1,"toString":2,"__proto__":3}`), E);
    expect(r.every((x) => typeof x === "string")).toBe(true);
    expect([...r].sort()).toEqual(["__proto__", "constructor", "toString"]);
    expect(clavesSobrantes({ a: 1 }, Object.create({ heredada: true }) as Esquema)).toEqual(["a"]);
    // con valor null el único aviso es que la clave no es del esquema (con `in` pasaría por heredada)
    expect([...clavesSobrantes(JSON.parse(`{"a":1,"constructor":null,"toString":null}`), E)].sort()).toEqual(["constructor", "toString"]);
  });
  it("lanza TypeError si la raíz no es un objeto plano, y si falta una clave obligatoria (o es null)", () => {
    for (const x of [null, undefined, 7, "t", [], new Map(), new ConGetter()]) expect(() => clavesSobrantes(x, E)).toThrow(TypeError);
    expect(() => clavesSobrantes({ a: 1 }, E, ["entradas"])).toThrow(TypeError);
    expect(() => clavesSobrantes({ a: 1, entradas: null }, { a: true, entradas: { s: true } }, ["entradas"])).toThrow(TypeError);
    expect(clavesSobrantes({ a: 1, entradas: { s: 1 } }, { a: true, entradas: { s: true } }, ["entradas"])).toEqual([]);
  });
  it("topes: un arreglo disperso enorme, demasiados elementos, demasiada profundidad o demasiados nodos lanzan RangeError", () => {
    const t0 = Date.now();
    expect(() => clavesSobrantes({ lista: new Array(1_000_000_000) }, E)).toThrow(RangeError);
    expect(Date.now() - t0).toBeLessThan(2000);
    expect(() => clavesSobrantes({ lista: Array.from({ length: MAX_ELEMENTOS + 1 }, () => ({ x: 1 })) }, E)).toThrow(RangeError);
    expect(clavesSobrantes({ lista: Array.from({ length: MAX_ELEMENTOS }, () => ({ x: 1 })) }, E)).toEqual([]);
    let hondo: Record<string, unknown> = { k: 1 };
    for (let i = 0; i < 40; i++) hondo = { n: hondo };
    let esqHondo: Esquema = { k: true };
    for (let i = 0; i < 40; i++) esqHondo = { n: esqHondo };
    expect(() => clavesSobrantes(hondo, esqHondo)).toThrow(RangeError);
    const filas = Array.from({ length: MAX_ELEMENTOS }, () => ({ rotulo: null, texto: "a" }));
    const secciones = Array.from({ length: MAX_ELEMENTOS }, () => ({ clave: "equilibrio", titulo: "t", filas }));
    expect(() => clavesSobrantes({ secciones }, { secciones: [{ clave: true, titulo: true, filas: [ESQ_FILA_DECISION] }] })).toThrow(RangeError);
    expect(MAX_NODOS).toBeLessThan(MAX_ELEMENTOS * MAX_ELEMENTOS);
  });
});

describe("las rutas de escape de code y security, contra el comparador (con el esquema de la respuesta y de la fila)", () => {
  it("H1: una clave de caja o de cartera con otro nombre, en la vista, la especie, la fila, el sobre, versiones y entradas", () => {
    const r = detectar(cuerpoDueno({ ...vistaDueno(), caja: "$1", cajaInicial: "$1", portafolio: [1], valorTotal: "$9", saldo: "$5", especies: [{ ...especieDueno, pesoPct: "5", peso: "5" }] }));
    for (const k of ["caja", "cajaInicial", "portafolio", "valorTotal", "saldo", "especies[0].pesoPct", "especies[0].peso"]) expect(r).toContain(`clave nueva: vista.${k}`);
    expect(detectar({ ...cuerpoDueno(), data: 1 })).toContain("clave nueva: data");
    const f = filaDueno();
    expect(detectar({ ...f, versiones: { ...f.versiones, cajaCorte: "x" }, entradas: { ...f.entradas, caja: "x", recibidas: { ...f.entradas.recibidas, cajaInicial: "5" } } }, opFila)).toEqual(
      expect.arrayContaining(["clave nueva: versiones.cajaCorte", "clave nueva: entradas.caja", "clave nueva: entradas.recibidas.cajaInicial"]),
    );
    expect(detectar({ ...f, caja: 1 }, opFila)).toContain("clave nueva: caja");
  });
  it("la decisión anidada: una cifra con un número, una sección con un objeto, la punta con efectivo, el tick", () => {
    const d = decisionReal();
    expect(detectar(conDecision({ ...d, cifras: [{ ...d.cifras[0], disponible: 900000 }] }))).toContain("clave nueva: vista.decision.cifras[0].disponible");
    expect(detectar(conDecision({ ...d, secciones: [{ clave: "x", titulo: "t", filas: [], extra: { a: 1 } }] }))).toContain("clave nueva: vista.decision.secciones[0].extra");
    expect(detectar(conDecision({ ...d, secciones: [{ clave: "x", titulo: "t", filas: [{ rotulo: null, texto: "a", monto: 1 }] }] }))).toContain("clave nueva: vista.decision.secciones[0].filas[0].monto");
    expect(detectar(conDecision({ ...d, punta: { efectivo: "$ 900.000" } }))).toContain("clave nueva: vista.decision.punta.efectivo");
    expect(detectar(conDecision({ ...d, tick: { rotulo: "r", enBorde: false, caja: 1 } }))).toContain("clave nueva: vista.decision.tick.caja");
    expect(detectar(conDecision({ ...d, cifras: "no es un arreglo" }))).toContain("clave nueva: vista.decision.cifras");
  });
  it("decisionNoEnviada y degradadas", () => {
    const r = detectar(filaCon({ decisionEnviada: false, decisionNoEnviada: { cajaDespues: 789657, cifras: [{ valor: "$ 789.657" }] } }), opFila);
    expect(r).toContain("clave nueva: resultado.decisionNoEnviada.cajaDespues");
    expect(r).toContain("clave nueva: resultado.decisionNoEnviada.cifras[0].valor");
    const d = detectar(filaCon({ degradadas: ["la caja es $ 5", { saldo: 5 }] }), opFila);
    expect(d).toContain("clave nueva: resultado.degradadas[0]");
    expect(d).toContain("clave nueva: resultado.degradadas[1].saldo");
    expect(d).toContain("texto: resultado.degradadas[0] menciona «caja»");
    expect(detectar(filaCon({ degradadas: [{ parte: "DECISION", error: "Error.CODIGO" }] }), opFila)).toEqual([]);
  });
  it("un Map o una clase con getter dentro de la decisión, de condiciones o de la comisión se marcan, con y sin esquema", () => {
    const m = conDecision({ cifras: [new Map([["caja", "x"]])], secciones: [], tick: null });
    expect(detectar(m)).toContain("clave nueva: vista.decision.cifras[0]");
    expect(clavesDelPortafolioEn(m)).toContain("valor no JSON: vista.decision.cifras[0]");
    expect(detectar(con({ condiciones: new ConGetter() }))).toContain("clave nueva: vista.condiciones");
    expect(clavesDelPortafolioEn(con({ comision: new ConGetter() }))).toContain("valor no JSON: vista.comision");
    expect(clavesDelPortafolioEn(con({ avisoPunta: new Date(0) }))).toContain("valor no JSON: vista.avisoPunta");
  });
  it("una clave propia «constructor» o «toString» en la vista (JSON.parse) sale como texto, no como función", () => {
    const vista = JSON.parse(`{"constructor":1,"toString":2,"valueOf":4}`) as Record<string, unknown>;
    const r = clavesDelPortafolioEn(cuerpoDueno({ ...vistaDueno(), ...vista }));
    expect(r.every((h) => typeof h === "string")).toBe(true);
    expect(detectar(cuerpoDueno({ ...vistaDueno(), ...vista }))).toEqual(expect.arrayContaining(["clave nueva: vista.constructor", "clave nueva: vista.toString", "clave nueva: vista.valueOf"]));
  });
});

describe("el barrido de palabras prohibidas sobre TODAS las hojas de texto (palabrasProhibidasEn)", () => {
  it("las hojas de texto de cada rama: comisión, errores, cantidades, valorOrden, guardada, versiones, precio, comisionista, avisoPunta, notas, condiciones y decisión", () => {
    expect(clavesDelPortafolioEn(con({ comision: { fuente: "TARIFA", valor: "$ 330", texto: "su caja es $ 900.000" } }))).toContain("texto: vista.comision.texto menciona «caja»");
    expect(clavesDelPortafolioEn({ ok: false, errores: ["No alcanza la caja: tiene $ 900.000"] })).toContain("texto: errores[0] menciona «caja»");
    expect(clavesDelPortafolioEn(con({ especies: [{ ...especieDueno, cantidadAntes: "40 % del portafolio" }] }))).toContain("texto: vista.especies[0].cantidadAntes menciona «portafolio»");
    expect(clavesDelPortafolioEn(con({ valorOrden: "$ 5 de su cartera" }))).toContain("texto: vista.valorOrden menciona «cartera»");
    expect(clavesDelPortafolioEn({ ...cuerpoDueno(), guardada: { numero: "SIM-000001", fecha: "su saldo", fechaHora: "y" } })).toContain("texto: guardada.fecha menciona «saldo»");
    const f = filaDueno();
    expect(clavesDelPortafolioEn({ ...f, versiones: { ...f.versiones, puntos: "su caja" } })).toContain("texto: versiones.puntos menciona «caja»");
    expect(clavesDelPortafolioEn({ ...f, versiones: { ...f.versiones, cierre: { fecha: "x", fuente: "su portafolio", traidoEn: null } } })).toContain("texto: versiones.cierre.fuente menciona «portafolio»");
    expect(clavesDelPortafolioEn({ ...f, precio: { ...f.precio, fuente: "saldo" } })).toContain("texto: precio.fuente menciona «saldo»");
    expect(clavesDelPortafolioEn({ ...f, comisionista: "mi cartera" })).toContain("texto: comisionista menciona «cartera»");
    expect(clavesDelPortafolioEn(con({ avisoPunta: "su caja" }))).toContain("texto: vista.avisoPunta menciona «caja»");
    expect(clavesDelPortafolioEn(con({ notas: ["Su caja es $ 900.000"] }))).toContain("texto: vista.notas[0] menciona «caja»");
    expect(clavesDelPortafolioEn(con({ condiciones: "caja $ 5" }))).toContain("texto: vista.condiciones menciona «caja»");
    expect(clavesDelPortafolioEn(conDecision({ cifras: [{ clave: "paga", texto: "saldo $5" }], secciones: [], tick: null }))).toContain("texto: vista.decision.cifras[0].texto menciona «saldo»");
    expect(clavesDelPortafolioEn(filaCon({ decisionEnviada: false, decisionNoEnviada: { cifras: [{ clave: "paga", texto: "su portafolio" }] } }))).toContain("texto: resultado.decisionNoEnviada.cifras[0].texto menciona «portafolio»");
    expect(clavesDelPortafolioEn(filaCon({ degradadas: [{ parte: "DECISION", error: "su saldo es 5" }] }))).toContain("texto: resultado.degradadas[0].error menciona «saldo»");
  });
  it("las notas permitidas también se barren: no hay plantilla que las salte", () => {
    expect(clavesDelPortafolioEn(con({ notas: [`Valorado con el precio escrito: $ 2.199 (trii Pro), no con el cierre del 25-caja-2027.`] }))).toContain("texto: vista.notas[0] menciona «caja»");
  });
  it("los errores de hoy de la familia (ESPECIE_DESCONOCIDA «portafolio», ORDEN_FUERA_DE_RANGO «posición») se marcan, y un texto de caja pegado también", () => {
    const e = [textoError({ codigo: "ESPECIE_DESCONOCIDA" }), textoError({ codigo: "ORDEN_FUERA_DE_RANGO" })];
    expect(palabrasProhibidasEn({ ok: false, errores: e })).toEqual(["texto: errores[0] menciona «portafolio»", "texto: errores[1] menciona «posición»"]);
    expect(palabrasProhibidasEn({ ok: false, errores: [`${e[0]} Y su caja.`] })).toHaveLength(2);
  });
  it.each(["Disponible $ 5", "su efectivo", "mi efectivo", "la liquidez", "el patrimonio", "sus tenencias", "su tenencia", "su posición", "sus posiciones", "participación del 40 %", "participaciones", "el balance", "valor de sus acciones", "valor de la acciones", "valor de las acciones", "Para revisar", "concentración alta", "ponderación", "el peso", "cajas", "SALDOS", "su cartera", "del portafolio"])(
    "«%s» se marca",
    (texto) => {
      expect(palabrasProhibidasEn({ t: texto }).length, texto).toBe(1);
    },
  );
  it("la forma descompuesta (NFD) también se marca", () => {
    for (const t of ["concentración", "posición", "participación", "ponderación"]) {
      expect(t).not.toBe(t.normalize("NFC"));
      expect(palabrasProhibidasEn({ t }).length, t).toBe(1);
    }
  });
  it("sin falsos positivos: «en efectivo» del dividendo (texto real), «pesos», «balanceado», «cajón», «descargas», una cifra sola", () => {
    expect(TEXTOS_SENALES.PROXIMA_EX_SIN_EFECTIVO).toBeTruthy();
    for (const t of [TEXTOS_SENALES.PROXIMA_EX_SIN_EFECTIVO, "$ 1.000 pesos", "balanceado", "cajón", "descargas", "$ 900.000", "FICTICIA-V3A · Comprar 50 acciones · precio límite $ 2.200,25"]) {
      expect(palabrasProhibidasEn({ t }), t).toEqual([]);
    }
  });
  it("las decisiones reales de src (compra, venta) no se marcan", () => {
    expect(palabrasProhibidasEn(aVistaDecision(compra(), senalesDueno(LISTA_COMPRA)))).toEqual([]);
    expect(palabrasProhibidasEn(aVistaDecision(venta("1000"), senalesDueno(LISTA_VENTA)))).toEqual([]);
  });
  it("PALABRAS_DE_CAJA sigue siendo el regex de la lista, y los valores que no son texto (números, null) no se barren", () => {
    expect(PALABRAS_DE_CAJA.test("la caja")).toBe(true);
    expect(palabrasProhibidasEn({ a: 5, b: null, c: true, d: undefined, e: ["x"] })).toEqual([]);
  });
  it("topes: un arreglo disperso enorme lanza RangeError al instante; justo en el tope pasa", () => {
    const t0 = Date.now();
    expect(() => palabrasProhibidasEn({ notas: new Array(1_000_000_000) })).toThrow(RangeError);
    expect(Date.now() - t0).toBeLessThan(2000);
    expect(() => palabrasProhibidasEn({ notas: Array.from({ length: MAX_ELEMENTOS }, () => "a") })).not.toThrow();
    expect(() => palabrasProhibidasEn({ notas: Array.from({ length: MAX_ELEMENTOS + 1 }, () => "a") })).toThrow(RangeError);
    let hondo: unknown = "x";
    for (let i = 0; i < 40; i++) hondo = { n: [hondo] };
    expect(() => palabrasProhibidasEn(hondo)).toThrow(RangeError);
  });
});

/** Una por una: lo MÍNIMO que hay que agregar a la fila del dueño para que cuente cada uno de los 16 nombres. */
type FilaDueno = ReturnType<typeof filaDueno>;
const conTecnica = (f: FilaDueno, cambios: Record<string, unknown>) => ({ ...f, resultado: { ...f.resultado, tecnica: { ...f.resultado.tecnica, ...cambios } } });
const SOLA: Readonly<Record<ClaveDelPortafolio, (f: FilaDueno) => unknown>> = {
  practica: (f) => ({ ...f, resultado: { ...f.resultado, practica: { titulo: "x" } } }),
  "tecnica.analisis": (f) => conTecnica(f, { analisis: null }),
  "tecnica.cajaAntes": (f) => conTecnica(f, { cajaAntes: "$ 1" }),
  "tecnica.cajaDespues": (f) => conTecnica(f, { cajaDespues: "$ 1" }),
  "tecnica.cajaFuente": (f) => conTecnica(f, { cajaFuente: "AV" }),
  "tecnica.valorAccionesAntes": (f) => conTecnica(f, { valorAccionesAntes: "$ 1" }),
  "tecnica.valorAccionesDespues": (f) => conTecnica(f, { valorAccionesDespues: "$ 1" }),
  "tecnica.avisos": (f) => conTecnica(f, { avisos: [] }),
  "tecnica.notas[NOTA_VALORACION_CON_PRECIO]": (f) => conTecnica(f, { notas: [...f.resultado.tecnica.notas, NOTA_VALORACION_CON_PRECIO] }),
  "tecnica.notas[NOTA_VALORACION]": (f) => conTecnica(f, { notas: [...f.resultado.tecnica.notas, NOTA_VALORACION] }),
  "tecnica.notas[NOTA_CAJA_SIN_COMISION]": (f) => conTecnica(f, { notas: [...f.resultado.tecnica.notas, NOTA_CAJA_SIN_COMISION] }),
  "tecnica.especies[otras]": (f) => conTecnica(f, { especies: [...f.resultado.tecnica.especies, { ...especieDueno, nemotecnico: "FICTICIA-V3B" }] }),
  "tecnica.especies[peso]": (f) => conTecnica(f, { especies: [{ ...especieDueno, pesoAntes: "1,00 %" }] }),
  "versiones.fuenteCaja": (f) => ({ ...f, versiones: { ...f.versiones, fuenteCaja: "SIN_CERTIFICACION" } }),
  "versiones.certificacionId": (f) => ({ ...f, versiones: { ...f.versiones, certificacionId: null } }),
  "versiones.fechaCorte": (f) => ({ ...f, versiones: { ...f.versiones, fechaCorte: null } }),
};
describe("los 16 nombres, uno por uno: cada uno se marca con su nombre y con nada más que su texto (sin esquema)", () => {
  it("la tabla de casos cubre exactamente la lista exportada", () => {
    expect(ordenadas(Object.keys(SOLA))).toEqual(ordenadas(CLAVES_DEL_PORTAFOLIO));
  });
  it.each(TODAS.map((c) => [c] as const))("%s", (clave) => {
    // Las notas de caja traen además su texto (el barrido las ve por sus palabras): lo único que no es «texto:» es el nombre.
    const r = clavesDelPortafolioEn(SOLA[clave](filaDueno()));
    expect(r.filter((x) => !x.startsWith("texto:"))).toEqual([clave]);
  });
  it("las versiones: NO_APLICA limpia; sin `fuenteCaja` se marca; AV, ESCRITA y SIN_CERTIFICACION se marcan", () => {
    const f = filaDueno();
    const { fuenteCaja: _x, ...sinCaja } = f.versiones;
    expect(clavesDelPortafolioEn({ ...f, versiones: sinCaja })).toEqual(["versiones.fuenteCaja"]);
    for (const caja of ["AV", "ESCRITA", "SIN_CERTIFICACION"]) expect(clavesDelPortafolioEn({ ...f, versiones: { ...f.versiones, fuenteCaja: caja } })).toEqual(["versiones.fuenteCaja"]);
  });
});

// ═══════════════════════ VUELTA 3b · cierre de los MEDIOS de code y security ═══════════════════════
describe("V3b-1 · clavesDelDueno: el esquema es OBLIGATORIO", () => {
  it("sin esquema no compila y en ejecución lanza TypeError que nombra el esquema (también con opciones vacías, con esquema undefined o null)", () => {
    // @ts-expect-error el esquema es obligatorio: sin el segundo argumento no compila
    expect(() => clavesDelDueno(cuerpoDueno())).toThrow(/esquema/);
    // @ts-expect-error el esquema es obligatorio: sin `esquema` no compila
    expect(() => clavesDelDueno(cuerpoDueno(), {})).toThrow(/esquema/);
    // @ts-expect-error el esquema es obligatorio: undefined no compila
    expect(() => clavesDelDueno(cuerpoDueno(), { esquema: undefined })).toThrow(/esquema/);
    // @ts-expect-error el esquema es obligatorio: null no compila
    expect(() => clavesDelDueno(cuerpoDueno(), { esquema: null })).toThrow(/esquema/);
  });
  it("con esquema: limpio con el dueño, y marca la clave que sobra (una cifra sin palabra de caja: cajaInicial: 900000)", () => {
    expect(clavesDelDueno(cuerpoDueno(), { esquema: ESQ_SOBRE })).toEqual([]);
    expect(clavesDelDueno(filaDueno(), { esquema: ESQ_FILA })).toEqual([]);
    expect(clavesDelDueno(cuerpoDueno({ ...vistaDueno(), cajaInicial: 900000 }), { esquema: ESQ_SOBRE })).toContain("clave nueva: vista.cajaInicial");
  });
  it("clavesDelPortafolioEn (el control de la familia) sigue sin exigir el esquema", () => {
    expect(clavesDelPortafolioEn(cuerpoFamilia())).toEqual(expect.arrayContaining(["practica"]));
  });
});

describe("V3b-2 · no hay excepciones de texto: el barrido marca todo", () => {
  const e = ERRORES_DE_LA_FAMILIA;
  it("los textos de hoy de la familia («…su portafolio…», «…la posición que deja…») SÍ se marcan, en errores, notas y decisión", () => {
    expect(palabrasProhibidasEn({ errores: e })).toEqual(["texto: errores[0] menciona «portafolio»", "texto: errores[1] menciona «posición»"]);
    expect(clavesDelPortafolioEn({ ok: false, errores: e })).toEqual(["texto: errores[0] menciona «portafolio»", "texto: errores[1] menciona «posición»"]);
    expect(clavesDelPortafolioEn(con({ notas: [e[0]!] }))).toContain("texto: vista.notas[0] menciona «portafolio»");
    expect(clavesDelPortafolioEn(conDecision({ cifras: [{ clave: "paga", texto: e[1]! }], secciones: [], tick: null }))).toContain("texto: vista.decision.cifras[0].texto menciona «posición»");
  });
  it("la opción `excepciones` ya no existe: aunque se pase (en cualquiera de las tres funciones), el texto se marca", () => {
    expect(palabrasProhibidasEn({ errores: e }, e)).toHaveLength(2);
    expect(clavesDelPortafolioEn({ ok: false, errores: e }, undefined, { excepciones: e } as never)).toHaveLength(2);
    expect(clavesDelDueno({ ok: false, errores: e }, { esquema: ESQ_SOBRE, excepciones: e } as never)).toHaveLength(2);
  });
  it("de los 8 errores reales de src, solo los dos de la familia chocan con el barrido; los otros 6 pasan", () => {
    expect(ERRORES_REALES.filter((t) => palabrasProhibidasEn({ ok: false, errores: [t] }).length > 0)).toEqual(ERRORES_DE_LA_FAMILIA);
    expect(ERRORES_QUE_PASAN).toHaveLength(6);
    expect(clavesDelPortafolioEn({ ok: false, errores: ERRORES_QUE_PASAN })).toEqual([]);
  });
});

describe("V3b-3 · toJSON: propio, enumerable o no, o heredado, también en la raíz", () => {
  class ConToJSON { toJSON(): unknown { return { cajaAntes: 1 }; } }
  const propioNoEnumerable = () => { const o: Record<string, unknown> = { a: 1 }; Object.defineProperty(o, "toJSON", { value: () => ({ cajaAntes: 1 }), enumerable: false }); return o; };
  const E2: Esquema = { a: true, nodo: { k: true } };
  it("comparador: anidado propio enumerable, propio no enumerable y heredado se marcan; la raíz lanza TypeError", () => {
    expect(clavesSobrantes({ nodo: { k: 1, toJSON: () => 1 } }, E2)).toEqual(["nodo"]);
    expect(clavesSobrantes({ nodo: propioNoEnumerable() }, E2)).toEqual(["nodo"]);
    expect(clavesSobrantes({ nodo: new ConToJSON() }, E2)).toEqual(["nodo"]);
    expect(clavesSobrantes({ a: propioNoEnumerable() }, E2)).toEqual(["a"]);
    expect(() => clavesSobrantes(propioNoEnumerable(), E2)).toThrow(TypeError);
    expect(() => clavesSobrantes(new ConToJSON(), E2)).toThrow(TypeError);
    expect(() => clavesSobrantes({ a: 1, toJSON: () => 1 }, E2)).toThrow(TypeError);
  });
  it("barrido: anidado propio no enumerable y heredado se marcan «valor no JSON»; la raíz lanza TypeError", () => {
    expect(palabrasProhibidasEn({ nodo: propioNoEnumerable() })).toEqual(["valor no JSON: nodo"]);
    expect(palabrasProhibidasEn({ nodo: new ConToJSON() })).toEqual(["valor no JSON: nodo"]);
    expect(palabrasProhibidasEn({ lista: [propioNoEnumerable()] })).toEqual(["valor no JSON: lista[0]"]);
    expect(() => palabrasProhibidasEn(propioNoEnumerable())).toThrow(TypeError);
    expect(() => palabrasProhibidasEn(new ConToJSON())).toThrow(TypeError);
  });
  it("clavesDelPortafolioEn: la raíz con toJSON (propio, no enumerable o de prototipo) lanza TypeError; anidado se marca", () => {
    const f = filaDueno();
    class FilaConToJSON { readonly entradas = f.entradas; readonly versiones = f.versiones; readonly resultado = f.resultado; toJSON(): unknown { return { cajaAntes: 1 }; } }
    expect(() => clavesDelPortafolioEn(new FilaConToJSON())).toThrow(TypeError);
    const raiz = { ...f }; Object.defineProperty(raiz, "toJSON", { value: () => 1, enumerable: false });
    expect(() => clavesDelPortafolioEn(raiz)).toThrow(TypeError);
    expect(() => clavesDelPortafolioEn({ ...f, toJSON: () => 1 })).toThrow(TypeError);
    expect(clavesDelPortafolioEn(con({ comision: propioNoEnumerable() }))).toContain("valor no JSON: vista.comision");
    expect(detectar(con({ comision: new ConToJSON() }))).toContain("clave nueva: vista.comision");
  });
});

describe("V3b-4 · identificadores y códigos: se separan `_` y camelCase antes del barrido", () => {
  it.each(["COMPRA_SUPERA_CAJA", "CAJA_ATRASADA", "SALDO_NEGATIVO", "cajaAntes", "cajaDespues", "valorAccionesAntes", "valorAccionesDespues", "fuenteCaja", "saldoComisionista", "CAJA_AV", "pesoPct"])("«%s» se marca", (t) => {
    expect(palabrasProhibidasEn({ t }).length, t).toBeGreaterThan(0);
  });
  it("códigos de src que NO hablan de caja no se marcan: ESCRITO_TRII, YAHOO_NO_ENCONTRADO, ULTIMO_CIERRE, NO_APLICA, puntos-v1, veredicto-v4, TimeoutError, Error.CODIGO", () => {
    for (const t of ["ESCRITO_TRII", "YAHOO_NO_ENCONTRADO", "ULTIMO_CIERRE", "NO_APLICA", "puntos-v1", "veredicto-v4", "TimeoutError", "Error.CODIGO", "SIN_CIERRE", "NO_CALCULADA", "PASA_DEL_TOPE"]) expect(palabrasProhibidasEn({ t }), t).toEqual([]);
  });
  it("un código de caja en `degradadas` o en la decisión no enviada de la fila se marca", () => {
    expect(clavesDelPortafolioEn(filaCon({ degradadas: [{ parte: "CAJA_AV", error: "X" }] }))).toContain("texto: resultado.degradadas[0].parte menciona «caja»");
    expect(clavesDelPortafolioEn(filaCon({ decisionEnviada: false, decisionNoEnviada: { sinCifras: "COMPRA_SUPERA_CAJA" } }))).toContain("texto: resultado.decisionNoEnviada.sinCifras menciona «caja»");
  });
});

describe("V3b-5 · los espacios en blanco no evaden las frases de varias palabras", () => {
  it.each(["valor de las  acciones", "valor\nde las acciones", "valor\tde  las acciones", "para  revisar", "para\nrevisar", "valor de  sus   acciones"])("«%j» se marca", (t) => {
    expect(palabrasProhibidasEn({ t }).length, JSON.stringify(t)).toBe(1);
  });
  it("«dividendo  en  efectivo» (espacios de más) ya no es falso positivo: el texto real normaliza igual", () => {
    expect(palabrasProhibidasEn({ t: "no es un dividendo  en efectivo" })).toEqual([]);
  });
});

describe("V3b-6 · bajos baratos", () => {
  it("«disponibles» en plural, y NFKC (ancho completo)", () => {
    expect(palabrasProhibidasEn({ t: "fondos disponibles" }).length).toBe(1);
    expect(palabrasProhibidasEn({ t: "ｃａｊａ" }).length).toBe(1);
    expect(palabrasProhibidasEn({ t: "ＳＡＬＤＯ" }).length).toBe(1);
  });
  it("un getter PROPIO no se invoca: en un objeto anidado se marca; en la raíz (instancia de clase o plana) lanza TypeError", () => {
    let veces = 0;
    const conGetter = (): Record<string, unknown> => { const o: Record<string, unknown> = {}; Object.defineProperty(o, "caja", { enumerable: true, get: () => { veces++; return "$ 900.000"; } }); return o; };
    expect(palabrasProhibidasEn({ nodo: conGetter() })).toEqual(["valor no JSON: nodo"]);
    expect(clavesSobrantes({ nodo: conGetter() }, { nodo: { caja: true } })).toEqual(["nodo"]);
    expect(veces).toBe(0);
    class ConGetterPropio { constructor() { Object.defineProperty(this, "caja", { enumerable: true, get: () => { veces++; return "x"; } }); } }
    expect(() => clavesDelPortafolioEn(new ConGetterPropio())).toThrow(TypeError);
    expect(() => clavesDelPortafolioEn(conGetter())).toThrow(TypeError);
    // una fila con forma válida pero con un accesor propio: sin la guarda, la copia lo dejaría pasar con la forma bien
    const fila = filaDueno();
    class FilaConAccesor { readonly entradas = fila.entradas; readonly versiones = fila.versiones; readonly resultado = fila.resultado; constructor() { Object.defineProperty(this, "caja", { enumerable: true, get: () => { veces++; return "$ 900.000"; } }); } }
    expect(() => clavesDelPortafolioEn(new FilaConAccesor())).toThrow(/accesor/);
    expect(() => palabrasProhibidasEn(conGetter())).toThrow(TypeError);
    expect(veces).toBe(0);
  });
  it("una fila real de armarFila (clase, bigint, sin getters propios) sigue pasando como raíz", () => {
    expect(clavesDelPortafolioEn(armarFila(partes()))).toEqual(expect.arrayContaining([...TODAS]));
  });
});

// ═══════════════════════ V6 · «usted tiene» y la ÚNICA excepción: VENTA_SUPERA_TENENCIA bajo errores[i] ═══════════════════════
const venderDe = (tiene: bigint) => textoErrorDueno({ codigo: "VENTA_SUPERA_TENENCIA", pide: 5000n, tiene });
const TENENCIAS = [0n, 1n, 999n, 1000n, 1234567n] as const;
const marca = (r: readonly string[]) => r.filter((h) => h.includes("«usted tiene»"));

describe("V6-1 · el barrido suma «usted tiene» (borde de palabra, NFKC, sin distinguir mayúsculas)", () => {
  it("el barrido crudo del texto real de la venta marca «usted tiene»", () => {
    expect(marca(palabrasProhibidasEn({ t: venderDe(120n) }))).toEqual(["texto: t menciona «usted tiene»"]);
    expect(marca(palabrasProhibidasEn(venderDe(120n)))).toHaveLength(1);
  });
  it.each(["usted tiene 5", "USTED TIENE 5", "Usted Tiene 5", "usted  tiene", "usted\ntiene", "usted tiene", "ｕｓｔｅｄ ｔｉｅｎｅ", "¿usted tiene?"])("«%j» se marca", (t) => {
    expect(marca(palabrasProhibidasEn({ t })), JSON.stringify(t)).toHaveLength(1);
  });
  it("la expresión exportada tampoco distingue mayúsculas (la misma que usa el barrido)", () => {
    expect(PALABRAS_DE_CAJA.flags).toContain("i");
    expect(PALABRAS_DE_CAJA.test("USTED TIENE")).toBe(true);
    expect(PALABRAS_DE_CAJA.test("Usted tiene")).toBe(true);
    expect(PALABRAS_DE_CAJA.test("usted tiene")).toBe(true);
  });
  it.each(["ustedes tienen", "usted tienen", "xusted tiene", "usted tienes", "usted tienex"])("«%s» no se marca por esta frase (borde de palabra)", (t) => {
    expect(marca(palabrasProhibidasEn({ t })), t).toEqual([]);
  });
});

describe("V6-2 · EXCEPCION_VENTA_SUPERA_TENENCIA: una sola, con nombre, y solo bajo errores[i] de la respuesta de error del dueño", () => {
  it("es una constante del detector (no un parámetro)", () => {
    expect((detector as unknown as Record<string, unknown>).EXCEPCION_VENTA_SUPERA_TENENCIA).toBeInstanceOf(RegExp);
    expect(palabrasProhibidasEn.length).toBeLessThanOrEqual(2);
  });
  it.each(TENENCIAS.map((t) => [t] as const))("el texto real con tenencia %s: la respuesta de error del dueño pasa el barrido y clavesDelDueno", (tiene) => {
    const texto = venderDe(tiene);
    expect(texto).toMatch(/usted tiene/);
    expect(palabrasProhibidasEn({ ok: false, errores: [texto] })).toEqual([]);
    expect(clavesDelDueno({ ok: false, errores: [texto] }, { esquema: ESQ_SOBRE })).toEqual([]);
    expect(clavesDelPortafolioEn({ ok: false, errores: [venderDe(tiene), venderDe(7n)] })).toEqual([]);
    // sin la excepción (cualquier otra raíz o ruta) el mismo texto falla el barrido
    expect(marca(palabrasProhibidasEn({ t: texto }))).toHaveLength(1);
  });
  it("la plantilla es anclada: cantidades con puntos de miles; cualquier otra cosa no calza", () => {
    const ok = (t: string) => palabrasProhibidasEn({ ok: false, errores: [t] });
    expect(ok("La venta es de 1.234.567 acciones y usted tiene 0.")).toEqual([]);
    for (const t of [
      "La venta es de abc acciones y usted tiene 120.", "La venta es de 5.000 acciones y usted tiene abc.", "La venta es de 5.000 acciones y usted tiene 1,5.", "La venta es de 5,5 acciones y usted tiene 120.",
      "La venta es de 5.000 acciones y usted tiene 1.5.", "La venta es de 5.000 acciones y usted tiene 1234.", "La venta es de 5000 acciones y usted tiene 12.0.", "La venta es de 5.000 acciones y usted tiene .", "La venta es de  acciones y usted tiene 5.",
      "La venta es de 5.000 acciones y usted tiene -1.", "La venta es de 5.000 acciones y usted tiene 120", "La venta es de 5.000 acciones, y usted tiene 120.", "la venta es de 5.000 acciones y usted tiene 120.",
    ]) expect(marca(ok(t)), t).toHaveLength(1);
  });
});

describe("V6-3 · controles negativos: lo que NO está exceptuado sigue marcado", () => {
  const t = venderDe(120n);
  it("el mismo texto en vista, en la fila o en cualquier otra ruta se marca", () => {
    expect(marca(clavesDelPortafolioEn(con({ notas: [t] })))).toHaveLength(1);
    expect(marca(clavesDelPortafolioEn(con({ condiciones: t })))).toHaveLength(1);
    expect(marca(clavesDelPortafolioEn(con({ avisoPunta: t })))).toHaveLength(1);
    expect(marca(clavesDelPortafolioEn(conDecision({ cifras: [{ clave: "paga", texto: t }], secciones: [], tick: null })))).toHaveLength(1);
    expect(marca(clavesDelPortafolioEn(filaCon({ degradadas: [{ parte: "DECISION", error: t }] })))).toHaveLength(1);
    expect(marca(clavesDelPortafolioEn(filaDueno({ notas: [t] })))).toHaveLength(1);
    expect(marca(palabrasProhibidasEn({ resultado: { errores: [t] } }))).toHaveLength(1);
    expect(marca(palabrasProhibidasEn({ ok: false, errores: [], otros: [t] }))).toHaveLength(1);
    expect(marca(palabrasProhibidasEn({ ok: false, errores: { a: t } }))).toHaveLength(1);
    expect(marca(palabrasProhibidasEn({ ok: false, errores: [[t]] }))).toHaveLength(1);
  });
  it("la raíz tiene que ser exactamente { ok: false, errores }: con ok:true, con claves de más o sin ok se marca", () => {
    expect(marca(palabrasProhibidasEn({ ok: true, errores: [t] }))).toHaveLength(1);
    expect(marca(palabrasProhibidasEn({ ok: false, errores: [t], vista: {} }))).toHaveLength(1);
    expect(marca(palabrasProhibidasEn({ errores: [t] }))).toHaveLength(1);
    expect(marca(palabrasProhibidasEn({ ok: "false", errores: [t] }))).toHaveLength(1);
    expect(marca(palabrasProhibidasEn([t]))).toHaveLength(1);
  });
  it("el texto con cola o con cabeza se marca, y otros errores con «usted tiene» también", () => {
    for (const x of [`${t} Su cartera…`, `${t} Y su caja.`, `Aviso. ${t}`, `${t}\n`, ` ${t}`, "Usted tiene 5 acciones.", "Esta especie no se puede simular. Usted tiene 5."]) {
      expect(marca(palabrasProhibidasEn({ ok: false, errores: [x] })), x).toHaveLength(1);
    }
    expect(palabrasProhibidasEn({ ok: false, errores: [`${t} Su cartera.`] }).some((h) => h.includes("«cartera»"))).toBe(true);
  });
  it("un error exceptuado junto a uno que no lo es: solo marca el segundo", () => {
    expect(palabrasProhibidasEn({ ok: false, errores: [t, "Usted tiene un saldo."] })).toEqual(["texto: errores[1] menciona «usted tiene»", "texto: errores[1] menciona «saldo»"]);
  });
});

describe("V6-4 · atada al texto real de textoErrorDueno(VENTA_SUPERA_TENENCIA)", () => {
  it.each(TENENCIAS.map((x) => [x] as const))("tenencia %s: el texto real calza (y dice «usted tiene»)", (tiene) => {
    const texto = textoErrorDueno({ codigo: "VENTA_SUPERA_TENENCIA", pide: 5000n, tiene });
    expect(texto).toMatch(/^La venta es de [\d.]+ acciones y usted tiene [\d.]+\.$/);
    expect(palabrasProhibidasEn({ ok: false, errores: [texto] })).toEqual([]);
  });
  it("si el texto cambia (otra redacción que siga diciendo «usted tiene»), la excepción deja de calzar y el barrido lo marca", () => {
    const real = venderDe(120n);
    for (const cambiado of [real.replace("La venta es de", "Su venta es de"), real.replace("acciones y", "acciones, y"), real.replace(".", ". "), real.replace("usted tiene", "usted tiene hoy")]) {
      expect(cambiado).not.toBe(real);
      expect(marca(palabrasProhibidasEn({ ok: false, errores: [cambiado] })), cambiado).toHaveLength(1);
    }
  });
});

// ═══════════════════════ V7 · módulo puro, Proxy, getters en arreglos, saldoComisionista con solo espacios ═══════════════════════
describe("V7-1 · esquema-claves.ts es puro y el detector lo re-exporta con la misma API", () => {
  it("el módulo puro no importa nada de app/, de textos ni de otros módulos del repo (solo node:util)", async () => {
    const { readFileSync } = await import("node:fs");
    const fuente = readFileSync(new URL("../../../../src/operar/guardadas/esquema-claves.ts", import.meta.url), "utf8");
        expect(fuente).not.toMatch(/from\s+["'](?:@\/|\.)/);
  });
  it("clavesSobrantes y los topes son los mismos objetos en ambos módulos", async () => {
    const puro = await import("@/operar/guardadas/esquema-claves");
    expect(puro.clavesSobrantes).toBe(detector.clavesSobrantes);
    expect(puro.MAX_ELEMENTOS).toBe(MAX_ELEMENTOS);
    expect(puro.MAX_NODOS).toBe(MAX_NODOS);
    expect(puro.clavesSobrantes({ a: 1, b: 2 }, { a: true })).toEqual(["b"]);
  });
});

describe("V7-2 · un Proxy no es un objeto plano y un getter de arreglo no se invoca", () => {
  const trampa = () => {
    const llamadas: string[] = [];
    const sonda = new Proxy({ a: 1 }, { get: (o, k) => (llamadas.push(String(k)), Reflect.get(o, k)), getPrototypeOf: (o) => (llamadas.push("proto"), Reflect.getPrototypeOf(o)), ownKeys: (o) => (llamadas.push("ownKeys"), Reflect.ownKeys(o)), getOwnPropertyDescriptor: (o, k) => (llamadas.push("gopd"), Reflect.getOwnPropertyDescriptor(o, k)) });
    return { sonda, llamadas };
  };
  it("un Proxy de objeto en una hoja sobra en el comparador y se marca en el barrido, sin tocar sus trampas", () => {
    const { sonda, llamadas } = trampa();
    expect(clavesSobrantes({ x: sonda }, { x: { a: true } })).toEqual(["x"]);
    expect(palabrasProhibidasEn({ x: sonda })).toEqual(["valor no JSON: x"]);
    expect(llamadas).toEqual([]);
  });
  it("un Proxy de arreglo se rechaza igual; en la raíz lanza TypeError", () => {
    const p = new Proxy(["a"], {});
    expect(clavesSobrantes({ x: p }, { x: [true] })).toEqual(["x"]);
    expect(palabrasProhibidasEn({ x: p })).toEqual(["valor no JSON: x"]);
    expect(() => palabrasProhibidasEn(new Proxy({}, {}))).toThrow(TypeError);
    expect(() => clavesSobrantes(new Proxy({}, {}), true)).toThrow(TypeError);
  });
  it("un elemento de arreglo con getter no se invoca: el comparador lo marca por su ruta y el barrido lo marca como no JSON", () => {
    let invocado = 0;
    const arr: unknown[] = ["ok", "dos"];
    Object.defineProperty(arr, 1, { get: () => (invocado++, "caja"), enumerable: true });
    expect(clavesSobrantes({ x: arr }, { x: [true] })).toEqual(["x[1]"]);
    expect(palabrasProhibidasEn({ x: arr })).toEqual(["valor no JSON: x[1]"]);
    expect(invocado).toBe(0);
  });
  it("también en las notas y las especies de la técnica: el control no invoca el getter", () => {
    let invocado = 0;
    const notas: unknown[] = ["a"];
    Object.defineProperty(notas, 0, { get: () => (invocado++, NOTA_VALORACION), enumerable: true });
    const especies: unknown[] = [{}];
    Object.defineProperty(especies, 0, { get: () => (invocado++, { pesoAntes: 1 }), enumerable: true });
    const r = clavesDelPortafolioEn({ tecnica: { notas, especies } });
    expect(invocado).toBe(0);
    expect(r).toContain("valor no JSON: tecnica.notas[0]");
    expect(r).not.toContain("tecnica.notas[NOTA_VALORACION]");
    expect(r).not.toContain("tecnica.especies[peso]");
  });
});

describe("V7-3 · saldoComisionista con solo espacios no da falso positivo", () => {
  const conSaldo = (v: unknown) => { const f = filaDueno(); return clavesDelPortafolioEn({ ...f, entradas: { ...f.entradas, recibidas: { ...f.entradas.recibidas, saldoComisionista: v } } }); };
  it.each(["", " ", "   ", "\t", "\n ", " "])("%j no se marca", (v) => {
    expect(conSaldo(v)).not.toContain("entradas.recibidas.saldoComisionista");
  });
  it.each(["1", " 1 ", "0", "caja", null, 5])("%j se marca", (v) => {
    expect(conSaldo(v)).toContain("entradas.recibidas.saldoComisionista");
  });
});
