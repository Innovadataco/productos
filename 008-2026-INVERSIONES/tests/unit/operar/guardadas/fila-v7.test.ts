// E3b (a) A0 · la fila v7 («veredicto-v7» con «senales-v3»): una sola subida por despliegue. Las filas v5 y v6 se LEEN como hoy (solo lectura, byte a byte); la v7 trae `historia`, las puntas con el estado de la banda
// y, en las entradas, lo de la banda (precio de trii con su marca «escrito por Jelk», banda y tolerancia). ROJO primero: cada caso negativo lleva su control positivo. Datos inventados.
import { describe, expect, it } from "vitest";
import { VERSION_VEREDICTO } from "@/operar/decision/parametros";
import {
  CLAVES_RECIBIDAS,
  copiarEntradasDueno,
  copiarPrecioDueno,
  copiarResultadoDueno,
  copiarSenalesDueno,
  copiarVersionesDueno,
  copiarVistaDueno,
  ESQUEMA_ENTRADAS_DUENO,
  esClaveRecibida,
  motivosSinDatoDe,
  ORDEN_SENALES_DUENO,
} from "@/operar/guardadas/dto-dueno";
import { armarFilaDueno, ErrorFilaSimulacion } from "@/operar/guardadas/fila";
import { leerFilaGuardada } from "@/operar/guardadas/senales-guardadas";
import { versionesDeDueno } from "@/operar/guardadas/versiones";
import { SENALES_DE_VEREDICTO, senalesDeVeredicto, traeSenales, traeUmbrales, VEREDICTOS_CON_SENALES } from "@/operar/guardadas/versiones-con-senales";
import { CLAVE_PRECIO_ESCRITO, VALOR_PRECIO_ESCRITO } from "@/operar/pantalla/marca-precio-escrito";
import { ORDEN_SENALES, ORDEN_SENALES_VIGENTE, ORDEN_SENALES_V1, ORDEN_SENALES_V2, ORDEN_SENALES_V3, ordenDeSenales } from "@/operar/senales/orden-senales";
import { CLAVES_SENAL } from "@/operar/senales/tipos";
import { VERSION_SENALES, VERSION_SENALES_V1, VERSION_SENALES_V2, VERSION_SENALES_V3 } from "@/operar/senales/version";
import { filaDelLector } from "../senales/apoyo/lector-umbrales.ficticio";
import { entradasFicticias, precioFicticio } from "./apoyo/fila.ficticio";
import { filaConSenales } from "./apoyo/fila-v5.ficticio";
import { filaV6, LISTA_V6_FICTICIA, UMBRALES_FICTICIOS } from "./apoyo/fila-v6.ficticio";
import { AUSENTE, BANDA_CON_PRECIO, BANDA_SIN_PRECIO, CLAVE_MARCA, conBandaEnPuntas, filaV7, LISTA_V7_FICTICIA, VALOR_MARCA, VEREDICTO_V7 } from "./apoyo/fila-v7.ficticio";

/** El código y el campo del error de forma que lanza la lectura (o el texto de otro error, para que el fallo diga qué pasó). */
function falloDeLectura(fila: unknown): string {
  try {
    leerFilaGuardada(fila);
    return "NO_LANZA";
  } catch (e) {
    return e instanceof ErrorFilaSimulacion ? `${e.code}:${e.campo}` : `OTRO:${String(e)}`;
  }
}
const linea = (lista: readonly unknown[], clave: string): Record<string, unknown> => lista.find((l) => (l as { clave: string }).clave === clave) as Record<string, unknown>;
const conLinea = (lista: readonly unknown[], clave: string, cambios: object): readonly unknown[] => lista.map((l) => ((l as { clave: string }).clave === clave ? { ...(l as object), ...cambios } : l));
const sinClave = (lista: readonly unknown[], clave: string): readonly unknown[] => lista.filter((l) => (l as { clave: string }).clave !== clave);
const SIN_FILA = (clave: string) => ({ clave, estado: "SIN_DATO", valor: null, umbral: null, motivoSinDato: "SIN_UMBRALES" });
/** La lista v7 de una fila SIN fila de umbrales: las cuatro señales con umbral pasan a SIN_UMBRALES. */
const LISTA_V7_SIN_FILA = LISTA_V7_FICTICIA.map((l) => (l.umbral === null ? l : SIN_FILA(l.clave)));
/** T5b · la fila de umbrales que entrega el lector (la única marcada): bandaPct «1» y tolerancia «0.5» (los de la v1 ficticia). */
const FILA_MARCADA = await filaDelLector({ ...UMBRALES_FICTICIOS, puntasBandaPct: 1, puntasBandaToleranciaPct: 0.5 });
const BASE_VERSIONES_ESCRITOR = { instanteCalculo: new Date("2027-03-02T15:26:40.000Z"), hoy: new Date("2027-03-02T00:00:00Z"), cierre: null, tarifas: {}, semilla: 1, trayectorias: 2 };
const BANDA_SIN_FILA = { precioTrii: null, bandaPct: null, toleranciaPct: null };

// El resultado de leer las filas v5 y v6 ficticias con el código de ANTES de esta tanda (401bc723f, capturado antes de tocar nada): «byte a byte como hoy».
const DORADO_V5 = `{"veredicto":"veredicto-v5","huella":"994288cca5de715d9ed58875d72a3bc5b763bbe1ff042bb992fd27ae3e265f93","senales":{"tipo":"CON_SENALES","lista":[{"clave":"dividendo","estado":"SIN_DATO","valor":null,"umbral":null,"motivoSinDato":"SIN_DECRETO","color":"NEUTRO"},{"clave":"comision","estado":"INFORMATIVA","valor":{"total":"330.0000","pct":"0.3000"},"umbral":null,"motivoSinDato":null,"color":"NEUTRO"},{"clave":"no-perder","estado":"INFORMATIVA","valor":{"precio":"2207","distanciaPct":"0.3000"},"umbral":null,"motivoSinDato":null,"color":"NEUTRO"},{"clave":"ganancia-real","estado":"INFORMATIVA","valor":{"aplica":false,"nota":"NO_APLICA_EN_COMPRA"},"umbral":null,"motivoSinDato":null,"color":"NEUTRO"},{"clave":"tendencia","estado":"SIN_DATO","valor":null,"umbral":null,"motivoSinDato":"HISTORIA_INSUFICIENTE","color":"NEUTRO"},{"clave":"puntas","estado":"SIN_DATO","valor":null,"umbral":null,"motivoSinDato":"PUNTAS_NO_ESCRITAS","color":"NEUTRO"}],"historia":{"usados":3,"noVerificados":1}}}`;
const DORADO_V6 = `{"veredicto":"veredicto-v6","huella":"9c623fe466a85456b1f69b533636d1344e4cc6ba9583e278b5a9502fc8df9cd9","senales":{"tipo":"CON_SENALES","lista":[{"clave":"dividendo","estado":"AVISO","valor":{"fechaEx":"2027-06-17","dias":5,"fechaPago":"2027-06-24","valorPorAccion":"50","total":"500","acciones":"10","antesDeLaEx":"LO_RECIBE_SI_COMPRA_ANTES","moneda":"COP","cobra":"POR_VERIFICAR"},"umbral":{"valor":"7","unidad":"dias"},"motivoSinDato":null,"color":"ROJO"},{"clave":"comision","estado":"SIN_AVISO","valor":{"total":"330.0000","pct":"0.3000","cantidadDesde":{"tipo":"DESDE","cantidad":"1200"}},"umbral":{"valor":"1","unidad":"%"},"motivoSinDato":null,"color":"NEUTRO"},{"clave":"no-perder","estado":"INFORMATIVA","valor":{"precio":"2207","distanciaPct":"0.3000"},"umbral":null,"motivoSinDato":null,"color":"NEUTRO"},{"clave":"ganancia-real","estado":"INFORMATIVA","valor":{"aplica":false,"nota":"NO_APLICA_EN_COMPRA"},"umbral":null,"motivoSinDato":null,"color":"NEUTRO"},{"clave":"tendencia","estado":"SIN_DATO","valor":null,"umbral":null,"motivoSinDato":"HISTORIA_INSUFICIENTE","color":"NEUTRO"},{"clave":"puntas","estado":"AVISO","valor":{"compra":"2200","venta":"2210","diferencia":"10","medio":"2205","diferenciaPct":"0.4535","hora":"10:15"},"umbral":{"valor":"0.5","unidad":"%"},"motivoSinDato":null,"color":"ROJO"}],"historia":{"usados":3,"noVerificados":1}}}`;

describe("1 · las versiones: una sola subida, senales-v3 con veredicto-v7", () => {
  it("la versión vigente del veredicto es veredicto-v7 y la de las señales, senales-v3; la v1 y la v2 siguen como constantes de solo lectura", () => {
    expect(VERSION_VEREDICTO).toBe("veredicto-v7");
    expect(VERSION_SENALES_V3).toBe("senales-v3");
    expect(VERSION_SENALES).toBe(VERSION_SENALES_V3);
    expect(VERSION_SENALES_V2).toBe("senales-v2");
    expect(VERSION_SENALES_V1).toBe("senales-v1");
  });
  it("el mapa dice con qué versión de las señales va cada veredicto (v5 con v1, v6 con v2, v7 con v3) y los demás no traen señales", () => {
    expect({ ...SENALES_DE_VEREDICTO }).toEqual({ "veredicto-v5": "senales-v1", "veredicto-v6": "senales-v2", "veredicto-v7": "senales-v3" });
    expect([...VEREDICTOS_CON_SENALES]).toEqual(["veredicto-v5", "veredicto-v6", "veredicto-v7"]);
    expect(senalesDeVeredicto(VERSION_VEREDICTO)).toBe(VERSION_SENALES);
    for (const v of ["veredicto-v4", "veredicto-v8", "__proto__", "toString", undefined, null, 7]) expect(senalesDeVeredicto(v), String(v)).toBeUndefined();
    expect(traeSenales("veredicto-v7")).toBe(true);
  });
  it("`traeUmbrales` es por pertenencia: la v6 y la v7 traen umbrales; la v5, las viejas y los valores raros, no", () => {
    expect(traeUmbrales("veredicto-v7")).toBe(true);
    expect(traeUmbrales("veredicto-v6")).toBe(true);
    for (const v of ["veredicto-v5", "veredicto-v4", "veredicto-v3", "veredicto-v8", undefined, null, 7, {}]) expect(traeUmbrales(v), String(v)).toBe(false);
  });
});

describe("2 · el orden de las señales es por versión", () => {
  it("v1 y v2: las seis de siempre; v3: ocho, con `historia` entre la ganancia real y la tendencia y `escenarios` al final, como en CLAVES_SENAL", () => {
    expect([...ORDEN_SENALES_V1]).toEqual(["dividendo", "comision", "no-perder", "ganancia-real", "tendencia", "puntas"]);
    expect([...ORDEN_SENALES_V2]).toEqual([...ORDEN_SENALES_V1]);
    expect([...ORDEN_SENALES_V3]).toEqual(["dividendo", "comision", "no-perder", "ganancia-real", "historia", "tendencia", "puntas", "escenarios"]);
    expect([...ORDEN_SENALES_V3]).toEqual([...CLAVES_SENAL]);
  });
  it("`ordenDeSenales` da la lista de la versión y undefined para lo que no es versión; el orden vigente (el del escritor) es el de la v3", () => {
    expect(ordenDeSenales("senales-v1")).toBe(ORDEN_SENALES_V1);
    expect(ordenDeSenales("senales-v2")).toBe(ORDEN_SENALES_V2);
    expect(ordenDeSenales("senales-v3")).toBe(ORDEN_SENALES_V3);
    for (const v of ["senales-v4", "__proto__", "toString", undefined, null, 3]) expect(ordenDeSenales(v), String(v)).toBeUndefined();
    expect(ORDEN_SENALES_VIGENTE).toBe(ORDEN_SENALES_V3);
    // A5: la pantalla ya pinta por la versión de la fila, y `ORDEN_SENALES` dejó de ser el transitorio (las seis) y apunta a la vigente
    expect(ORDEN_SENALES).toBe(ORDEN_SENALES_V3);
    expect(ORDEN_SENALES_DUENO).toBe(ORDEN_SENALES_V3);
  });
});

describe("3 · las filas v5 y v6 ya guardadas se leen como hoy, byte a byte", () => {
  it("v5: el resultado de la lectura es idéntico al de antes de la tanda", () => {
    expect(JSON.stringify(leerFilaGuardada(filaConSenales()))).toBe(DORADO_V5);
  });
  it("v6: el resultado de la lectura es idéntico al de antes de la tanda", () => {
    expect(JSON.stringify(leerFilaGuardada(filaV6()))).toBe(DORADO_V6);
  });
  it("v6 sin fila de umbrales (las tres con umbral en SIN_UMBRALES) sigue válida", () => {
    const sinFila = LISTA_V6_FICTICIA.map((l) => (l.umbral === null ? l : SIN_FILA(l.clave)));
    expect(falloDeLectura(filaV6({ lista: sinFila, umbrales: null }))).toBe("NO_LANZA");
  });
});

describe("4 · la v6 no admite nada de la v7 (el motivo nuevo y la señal 5 solo existen en la lista v3)", () => {
  const lista6 = LISTA_V6_FICTICIA;
  it("CONTROL POSITIVO: la v6 sin lo nuevo se lee", () => {
    expect(falloDeLectura(filaV6())).toBe("NO_LANZA");
  });
  it("una v6 con una línea `historia` (siete líneas, o seis con la clave cambiada) se rechaza", () => {
    expect(falloDeLectura(filaV6({ lista: LISTA_V7_FICTICIA }))).toBe("FORMA:resultado.senales");
    expect(falloDeLectura(filaV6({ lista: conLinea(lista6, "tendencia", { clave: "historia" }) }))).toBe("FORMA:resultado.senales");
  });
  it("una v6 con el motivo LIMITES_DE_BANDA en las puntas se rechaza", () => {
    expect(falloDeLectura(filaV6({ lista: conLinea(lista6, "puntas", { estado: "SIN_DATO", valor: null, umbral: { valor: "0.5", unidad: "%" }, motivoSinDato: "LIMITES_DE_BANDA" }) }))).toBe("FORMA:resultado.senales");
  });
  it("una v6 con las puntas en la forma de la v7 (con `banda`) se rechaza", () => {
    const conBanda = conLinea(lista6, "puntas", { valor: { ...(linea(lista6, "puntas").valor as object), banda: "REVISADA" } });
    expect(falloDeLectura(filaV6({ lista: conBanda }))).toBe("FORMA:resultado.senales");
  });
  it("una v6 con `banda` en las entradas se rechaza; con el veredicto v6 y las señales v3 (o al revés), también", () => {
    const f = filaV6() as Record<string, any>;
    expect(falloDeLectura({ ...f, entradas: { ...f.entradas, banda: BANDA_SIN_PRECIO } })).toBe("FORMA:entradas");
    expect(falloDeLectura(filaV6({ senales: "senales-v3" }))).toBe("FORMA:versiones.senales");
    expect(falloDeLectura(filaV7({ senales: "senales-v2" }))).toBe("FORMA:versiones.senales");
    expect(falloDeLectura(filaV7({ veredicto: "veredicto-v6" }))).toBe("FORMA:entradas");
  });
  it("una v5 (senales-v1) con un motivo de la v3 o con la línea `historia` se rechaza", () => {
    const f = filaConSenales() as Record<string, any>;
    const con = (cambios: object) => ({ ...f, resultado: { ...f.resultado, senales: { ...f.resultado.senales, lista: f.resultado.senales.lista.map((l: { clave: string }) => (l.clave === "puntas" ? { ...l, ...cambios } : l)) } } });
    expect(falloDeLectura(con({ motivoSinDato: "LIMITES_DE_BANDA" }))).toBe("FORMA:resultado.senales");
    expect(falloDeLectura(con({ clave: "historia" }))).toBe("FORMA:resultado.senales");
  });
});

describe("5 · una fila v7 con senales-v3 se lee", () => {
  it("la fila v7 ficticia se lee: veredicto-v7, las 8 señales en su orden, con el estado y el color guardados y la historia", () => {
    const leida = leerFilaGuardada(filaV7());
    expect(leida.veredicto).toBe(VEREDICTO_V7);
    expect(leida.senales.tipo).toBe("CON_SENALES");
    if (leida.senales.tipo !== "CON_SENALES") return;
    expect(leida.senales.lista.map((s) => s.clave)).toEqual([...ORDEN_SENALES_V3]);
    expect(leida.senales.lista.map((s) => s.color)).toEqual(["ROJO", "NEUTRO", "NEUTRO", "NEUTRO", "ROJO", "NEUTRO", "ROJO", "NEUTRO"]);
    expect(leida.senales.lista[4]).toMatchObject({ clave: "historia", estado: "AVISO", umbral: { valor: "10", unidad: "%" } });
    expect(leida.senales.lista[6]).toMatchObject({ clave: "puntas", valor: { banda: "REVISADA" } });
    expect(leida.senales.historia).toEqual({ usados: 3, noVerificados: 1 });
  });
  it("las variantes nuevas se leen: puntas SIN_DATO LIMITES_DE_BANDA con su umbral, puntas SIN_PRECIO_TRII, historia SIN_DATO con su umbral y la fila sin umbrales (las cuatro SIN_UMBRALES)", () => {
    const limites = conLinea(LISTA_V7_FICTICIA, "puntas", { estado: "SIN_DATO", valor: null, umbral: { valor: "0.5", unidad: "%" }, motivoSinDato: "LIMITES_DE_BANDA" });
    expect(falloDeLectura(filaV7({ lista: limites }))).toBe("NO_LANZA");
    const sinPrecio = conLinea(LISTA_V7_FICTICIA, "puntas", { estado: "SIN_AVISO", valor: { ...(linea(LISTA_V7_FICTICIA, "puntas").valor as object), banda: "SIN_PRECIO_TRII" } });
    expect(falloDeLectura(filaV7({ lista: sinPrecio, banda: BANDA_SIN_PRECIO }))).toBe("NO_LANZA");
    const historiaSinDato = conLinea(LISTA_V7_FICTICIA, "historia", { estado: "SIN_DATO", valor: null, motivoSinDato: "HISTORIA_INSUFICIENTE" });
    expect(falloDeLectura(filaV7({ lista: historiaSinDato }))).toBe("NO_LANZA");
    expect(falloDeLectura(filaV7({ lista: LISTA_V7_SIN_FILA, umbrales: null, banda: BANDA_SIN_FILA }))).toBe("NO_LANZA");
  });
  it("lo que pide la v7 y no trae se rechaza: seis líneas, `historia` fuera de su sitio, puntas sin `banda`, una `banda` que no es del dominio", () => {
    expect(falloDeLectura(filaV7({ lista: sinClave(LISTA_V7_FICTICIA, "historia") }))).toBe("FORMA:resultado.senales");
    const alFinal = [...sinClave(LISTA_V7_FICTICIA, "historia"), linea(LISTA_V7_FICTICIA, "historia")];
    expect(falloDeLectura(filaV7({ lista: alFinal }))).toBe("FORMA:resultado.senales");
    const sinBanda = { ...(linea(LISTA_V7_FICTICIA, "puntas").valor as Record<string, unknown>) };
    delete sinBanda["banda"];
    expect(falloDeLectura(filaV7({ lista: conLinea(LISTA_V7_FICTICIA, "puntas", { valor: sinBanda }) }))).toBe("FORMA:resultado.senales");
    expect(falloDeLectura(filaV7({ lista: conLinea(LISTA_V7_FICTICIA, "puntas", { valor: { ...sinBanda, banda: "OTRA" } }) }))).toBe("FORMA:resultado.senales");
  });
  it("`historia` en la v7: con valor de otra forma, INFORMATIVA, AVISO sin umbral o SIN_UMBRALES con umbral se rechazan", () => {
    const valor = linea(LISTA_V7_FICTICIA, "historia").valor as Record<string, unknown>;
    const sinCierres = { ...valor };
    delete sinCierres["cierresEnVentana"];
    expect(falloDeLectura(filaV7({ lista: conLinea(LISTA_V7_FICTICIA, "historia", { valor: sinCierres }) }))).toBe("FORMA:resultado.senales");
    expect(falloDeLectura(filaV7({ lista: conLinea(LISTA_V7_FICTICIA, "historia", { valor: { ...valor, cierresEnVentana: "231" } }) }))).toBe("FORMA:resultado.senales");
    expect(falloDeLectura(filaV7({ lista: conLinea(LISTA_V7_FICTICIA, "historia", { valor: { ...valor, maximo52: { precio: "2250" } } }) }))).toBe("FORMA:resultado.senales");
    expect(falloDeLectura(filaV7({ lista: conLinea(LISTA_V7_FICTICIA, "historia", { estado: "INFORMATIVA", umbral: null }) }))).toBe("FORMA:resultado.senales");
    expect(falloDeLectura(filaV7({ lista: conLinea(LISTA_V7_FICTICIA, "historia", { umbral: null }) }))).toBe("FORMA:resultado.senales");
    expect(falloDeLectura(filaV7({ lista: conLinea(LISTA_V7_FICTICIA, "historia", { estado: "SIN_DATO", valor: null, umbral: { valor: "10", unidad: "%" }, motivoSinDato: "SIN_UMBRALES" }) }))).toBe("FORMA:resultado.senales");
  });
  it("la v7 con una fila de umbrales no mezcla: `historia` con umbral y las demás SIN_UMBRALES (o al revés) se rechaza", () => {
    const soloHistoria = LISTA_V7_SIN_FILA.map((l) => (l.clave === "historia" ? linea(LISTA_V7_FICTICIA, "historia") : l));
    expect(falloDeLectura(filaV7({ lista: soloHistoria }))).toBe("FORMA:versiones.umbrales");
    expect(falloDeLectura(filaV7({ lista: LISTA_V7_SIN_FILA }))).toBe("FORMA:versiones.umbrales");
  });
});

describe("6 · las entradas de la v7 guardan lo de la banda", () => {
  it("CONTROL POSITIVO: con la banda (con y sin precio de trii) la fila se lee; la fila v7 ficticia trae la marca en `recibidas`", () => {
    expect(falloDeLectura(filaV7())).toBe("NO_LANZA");
    expect(falloDeLectura(filaV7({ banda: BANDA_SIN_PRECIO }))).toBe("NO_LANZA");
    expect((filaV7() as Record<string, any>).entradas.recibidas[CLAVE_MARCA]).toBe(VALOR_MARCA);
    expect((filaV7({ banda: BANDA_SIN_PRECIO }) as Record<string, any>).entradas.recibidas[CLAVE_MARCA]).toBeUndefined();
  });
  it.each([
    ["sin la clave `banda`", { banda: AUSENTE }, "FORMA:entradas"],
    ["con una clave de más en la banda (la atrapa el DTO cerrado)", { banda: { ...BANDA_CON_PRECIO, extra: 1 } }, "FORMA:entradas"],
    ["sin una clave en la banda", { banda: { precioTrii: null, bandaPct: "10" } }, "FORMA:entradas.banda"],
    ["con la marca en false", { banda: { ...BANDA_CON_PRECIO, precioTrii: { precio: "2199.000000", escritoPorJelk: false } } }, "FORMA:entradas.banda"],
    ["con una clave de más en el precio de trii (la atrapa el DTO cerrado)", { banda: { ...BANDA_CON_PRECIO, precioTrii: { precio: "2199.000000", escritoPorJelk: true, otro: 1 } } }, "FORMA:entradas"],
    ["con el precio de trii distinto del precio actual de las entradas", { banda: { ...BANDA_CON_PRECIO, precioTrii: { precio: "2200.000000", escritoPorJelk: true } } }, "FORMA:entradas.banda"],
    ["con precio de trii y sin la marca en `recibidas`", { banda: BANDA_CON_PRECIO, recibidas: { [CLAVE_MARCA]: "NO" } }, "FORMA:entradas.banda"],
    ["con la marca en `recibidas` y el precio escrito, pero la banda sin precio de trii", { banda: BANDA_SIN_PRECIO, recibidas: { [CLAVE_MARCA]: VALOR_MARCA } }, "FORMA:entradas.banda"],
    ["con precio de trii y sin precio actual en las entradas", { banda: BANDA_CON_PRECIO, precioActual: null }, "FORMA:entradas.banda"],
    ["con una banda en notación científica", { banda: { ...BANDA_CON_PRECIO, bandaPct: "1e1" } }, "FORMA:entradas.banda"],
    ["con una tolerancia negativa", { banda: { ...BANDA_CON_PRECIO, toleranciaPct: "-0.5" } }, "FORMA:entradas.banda"],
    ["con la banda nula y la fila de umbrales citada", { banda: { ...BANDA_CON_PRECIO, bandaPct: null, toleranciaPct: null } }, "FORMA:entradas.banda"],
    ["con una sola de las dos nulas", { banda: { ...BANDA_CON_PRECIO, toleranciaPct: null } }, "FORMA:entradas.banda"],
    ["con banda y tolerancia sin fila de umbrales citada", { banda: BANDA_CON_PRECIO, umbrales: null, lista: LISTA_V7_SIN_FILA }, "FORMA:entradas.banda"],
    ["que no es objeto (la atrapa el DTO cerrado)", { banda: "SIN_PRECIO_TRII" }, "FORMA:entradas"],
  ] as const)("rechaza la banda %s", (_n, cambios, esperado) => {
    expect(falloDeLectura(filaV7(cambios as never))).toBe(esperado);
  });
});

describe("6b · la banda de las puntas y el precio de trii de las entradas dicen lo mismo (REVISADA <=> precioTrii no nulo)", () => {
  const SIN_PRECIO_CON_MARCA_FUERA = { banda: BANDA_SIN_PRECIO } as const;
  it("CONTROL POSITIVO: REVISADA con precio de trii y SIN_PRECIO_TRII sin él se leen (y la v7 ficticia por omisión sigue leyéndose)", () => {
    expect(falloDeLectura(filaV7())).toBe("NO_LANZA");
    expect(falloDeLectura(filaV7({ banda: BANDA_CON_PRECIO, lista: conBandaEnPuntas("REVISADA") }))).toBe("NO_LANZA");
    expect(falloDeLectura(filaV7({ banda: BANDA_SIN_PRECIO, lista: conBandaEnPuntas("SIN_PRECIO_TRII") }))).toBe("NO_LANZA");
  });
  it("REVISADA con precioTrii nulo se rechaza", () => {
    expect(falloDeLectura(filaV7({ ...SIN_PRECIO_CON_MARCA_FUERA, lista: conBandaEnPuntas("REVISADA") }))).toBe("FORMA:entradas.banda");
  });
  it("SIN_PRECIO_TRII con precioTrii no nulo se rechaza", () => {
    expect(falloDeLectura(filaV7({ banda: BANDA_CON_PRECIO, lista: conBandaEnPuntas("SIN_PRECIO_TRII") }))).toBe("FORMA:entradas.banda");
  });
  it("sin valor en las puntas (SIN_DATO: no escritas) no hay estado de banda que cruzar: se lee con o sin precio de trii", () => {
    const sinValor = LISTA_V7_FICTICIA.map((l) => (l.clave === "puntas" ? { clave: "puntas", estado: "SIN_DATO", valor: null, umbral: l.umbral, motivoSinDato: "PUNTAS_NO_ESCRITAS" } : l));
    expect(falloDeLectura(filaV7({ banda: BANDA_CON_PRECIO, lista: sinValor }))).toBe("NO_LANZA");
    expect(falloDeLectura(filaV7({ banda: BANDA_SIN_PRECIO, lista: sinValor }))).toBe("NO_LANZA");
  });
  it("el escritor también la exige: armar una fila con las puntas REVISADA y las entradas sin precio de trii lanza FORMA", () => {
    const lista = conBandaEnPuntas("REVISADA");
    const partes = (umbrales: typeof FILA_MARCADA) => ({
      entradas: copiarEntradasDueno(entradasFicticias(null), umbrales),
      precio: copiarPrecioDueno(precioFicticio()),
      versiones: copiarVersionesDueno({ ...versionesDeDueno(BASE_VERSIONES_ESCRITOR, null) }, umbrales),
      resultado: copiarResultadoDueno({
        tecnica: copiarVistaDueno({ tipo: "DUENO", especies: [{ nemotecnico: "FICTICIA-A", cantidadAntes: "1", cantidadDespues: "2" }], valorOrden: "$ 1", comision: { fuente: "TARIFA", valor: null, texto: "t" }, notas: [], decision: { sinCifras: "PASA_DEL_TOPE" }, condiciones: "c" } as never),
        decisionEnviada: true,
        decisionNoEnviada: null,
        degradadas: [],
        senales: copiarSenalesDueno({ lista: lista.map((l) => ({ ...l, color: "NEUTRO" })), historia: { usados: 3, noVerificados: 1 } } as never),
      }),
    });
    expect(() => armarFilaDueno(partes(FILA_MARCADA))).toThrow(ErrorFilaSimulacion);
    try {
      armarFilaDueno(partes(FILA_MARCADA));
    } catch (e) {
      expect((e as ErrorFilaSimulacion).campo).toBe("entradas.banda");
    }
  });
});

describe("6c · `escritoPorJelk` del precio de trii es true: cualquier otra cosa se rechaza con su FORMA", () => {
  const conMarca = (escrito: unknown) => ({ ...BANDA_CON_PRECIO, precioTrii: { precio: "2199.000000", ...(escrito === AUSENTE ? {} : { escritoPorJelk: escrito }) } });
  it.each([
    ["false", false],
    ["ausente", AUSENTE],
    ["el texto «true»", "true"],
    ["el número 1", 1],
    ["null", null],
    ["un objeto", {}],
  ] as const)("%s", (_n, valor) => {
    expect(falloDeLectura(filaV7({ banda: conMarca(valor) }))).toMatch(/^FORMA:entradas(\.banda)?$/);
  });
  it("CONTROL POSITIVO: true se lee", () => {
    expect(falloDeLectura(filaV7({ banda: conMarca(true) }))).toBe("NO_LANZA");
  });
});

describe("7 · la clave nueva del pedido: la marca «escrito por Jelk» es explícita y solo alcanza lo de la banda", () => {
  const entradas = (recibidas: Record<string, string> = {}, precioActual: string | null = "1499.000000") => {
    const base = entradasFicticias(null);
    return { ...base, precioActual, recibidas: { ...base.recibidas, ...recibidas } };
  };
  it("la clave y su valor son literales fijos, y la clave es una de las recibidas del pedido (lista blanca del DTO y esquema de `recibidas`)", () => {
    expect(CLAVE_PRECIO_ESCRITO).toBe(CLAVE_MARCA);
    expect(VALOR_PRECIO_ESCRITO).toBe(VALOR_MARCA);
    expect(esClaveRecibida(CLAVE_MARCA)).toBe(true);
    expect(CLAVES_RECIBIDAS).toContain(CLAVE_MARCA);
    expect(ESQUEMA_ENTRADAS_DUENO.recibidas).toHaveProperty(CLAVE_MARCA, true);
    expect(esClaveRecibida("otraClave")).toBe(false);
  });
  it("SIN la clave en el pedido, aunque el precio de trii esté escrito, la banda no trae la marca: «sin precio de trii»", () => {
    const e = copiarEntradasDueno(entradas(), FILA_MARCADA);
    expect(e.banda).toEqual({ precioTrii: null, bandaPct: "1", toleranciaPct: "0.5" });
    expect(Object.keys(e.recibidas)).not.toContain(CLAVE_MARCA);
  });
  it("CON la clave y el precio de trii escrito, la banda trae el precio con su marca, la banda y la tolerancia de la fila de umbrales", () => {
    const e = copiarEntradasDueno(entradas({ [CLAVE_MARCA]: VALOR_MARCA }), FILA_MARCADA);
    expect(e.banda).toEqual({ precioTrii: { precio: "1499.000000", escritoPorJelk: true }, bandaPct: "1", toleranciaPct: "0.5" });
    expect(e.recibidas[CLAVE_MARCA]).toBe(VALOR_MARCA);
  });
  it.each([["«no»", "NO"], ["vacío", ""], ["en minúscula", "si"], ["con espacios", " SI "], ["«true»", "true"], ["«1»", "1"]])("la clave con el valor %s no es la marca", (_n, valor) => {
    expect(copiarEntradasDueno(entradas({ [CLAVE_MARCA]: valor }), FILA_MARCADA).banda.precioTrii).toBeNull();
  });
  it("la clave sin precio de trii escrito (precio actual vacío) no marca nada: no hay precio que contar", () => {
    expect(copiarEntradasDueno(entradas({ [CLAVE_MARCA]: VALOR_MARCA }, null), FILA_MARCADA).banda.precioTrii).toBeNull();
  });
  it("sin fila de umbrales, la banda y la tolerancia van null (y la marca sigue como la puso el pedido)", () => {
    expect(copiarEntradasDueno(entradas({ [CLAVE_MARCA]: VALOR_MARCA }), null).banda).toEqual({ precioTrii: { precio: "1499.000000", escritoPorJelk: true }, bandaPct: null, toleranciaPct: null });
    expect(copiarEntradasDueno(entradas(), null).banda).toEqual({ precioTrii: null, bandaPct: null, toleranciaPct: null });
  });
  it("la clave no alcanza nada más: con y sin ella las entradas son iguales salvo la clave en `recibidas` y `banda.precioTrii`", () => {
    const sin = copiarEntradasDueno(entradas(), FILA_MARCADA) as unknown as Record<string, any>;
    const con = copiarEntradasDueno(entradas({ [CLAVE_MARCA]: VALOR_MARCA }), FILA_MARCADA) as unknown as Record<string, any>;
    const sinLoDeLaMarca = ({ banda, recibidas, ...resto }: Record<string, any>) => ({ ...resto, bandaPct: banda.bandaPct, toleranciaPct: banda.toleranciaPct, recibidas: Object.fromEntries(Object.entries(recibidas).filter(([k]) => k !== CLAVE_MARCA)) });
    expect(sinLoDeLaMarca(con)).toEqual(sinLoDeLaMarca(sin));
    // El precio actual, la punta y el resto de lo recibido no cambian con la marca.
    for (const k of ["precioActual", "punta", "precioLimite", "cantidad", "lado", "comisionista", "saldo"]) expect(con[k], k).toEqual(sin[k]);
  });
});

describe("8 · el escritor del dueño escribe la v7 y solo la v7", () => {
  const BASE_VERSIONES = { instanteCalculo: new Date("2027-03-02T15:26:40.000Z"), hoy: new Date("2027-03-02T00:00:00Z"), cierre: null, tarifas: {}, semilla: 1, trayectorias: 2 };
  const conColor = (l: { readonly estado: string }) => ({ ...l, color: l.estado === "AVISO" ? "ROJO" : "NEUTRO" });
  const origen = (lista: readonly unknown[] = LISTA_V7_FICTICIA) => ({ lista: lista.map((l) => conColor(l as { estado: string })), historia: { usados: 3, noVerificados: 1 } }) as never;
  const resultado = (lista: readonly unknown[] = LISTA_V7_FICTICIA) =>
    copiarResultadoDueno({
      tecnica: copiarVistaDueno({ tipo: "DUENO", especies: [{ nemotecnico: "FICTICIA-A", cantidadAntes: "1", cantidadDespues: "2" }], valorOrden: "$ 1", comision: { fuente: "TARIFA", valor: null, texto: "t" }, notas: [], decision: { sinCifras: "PASA_DEL_TOPE" }, condiciones: "c" } as never),
      decisionEnviada: true,
      decisionNoEnviada: null,
      degradadas: [],
      senales: copiarSenalesDueno(origen(lista)),
    });
  const entradasConMarca = () => {
    const base = entradasFicticias(null);
    return copiarEntradasDueno({ ...base, recibidas: { ...base.recibidas, [CLAVE_MARCA]: VALOR_MARCA } }, FILA_MARCADA);
  };
  const partes = (lista: readonly unknown[] = LISTA_V7_FICTICIA) => ({ entradas: entradasConMarca(), precio: copiarPrecioDueno(precioFicticio()), versiones: copiarVersionesDueno(versionesDeDueno(BASE_VERSIONES, null), FILA_MARCADA), resultado: resultado(lista) });

  it("`versionesDeDueno` da veredicto-v7 y senales-v3", () => {
    const v = versionesDeDueno(BASE_VERSIONES, null);
    expect(v.veredicto).toBe("veredicto-v7");
    expect(v.senales).toBe("senales-v3");
  });
  it("`copiarSenalesDueno` escribe senales-v3 con las ocho, `historia` en su sitio y la 8 al final; seis líneas, o `historia` al final, lanzan", () => {
    const s = copiarSenalesDueno(origen());
    expect(s.version).toBe("senales-v3");
    expect(s.lista.map((l) => l.clave)).toEqual([...ORDEN_SENALES_V3]);
    expect(() => copiarSenalesDueno(origen(sinClave(LISTA_V7_FICTICIA, "historia")))).toThrow(RangeError);
    expect(() => copiarSenalesDueno(origen([...sinClave(LISTA_V7_FICTICIA, "historia"), linea(LISTA_V7_FICTICIA, "historia")]))).toThrow(RangeError);
    expect(() => copiarSenalesDueno(origen(conLinea(LISTA_V7_FICTICIA, "puntas", { valor: { compra: "2200", venta: "2210", diferencia: "10", medio: "2205", diferenciaPct: "0.4535", hora: "10:15" } })))).toThrow(RangeError);
  });
  it("`copiarSenalesDueno` escribe LIMITES_DE_BANDA (puntas, con su umbral) y la historia SIN_UMBRALES (umbral null); un motivo que no es de la señal lanza", () => {
    const limites = conLinea(LISTA_V7_FICTICIA, "puntas", { estado: "SIN_DATO", valor: null, umbral: { valor: "0.5", unidad: "%" }, motivoSinDato: "LIMITES_DE_BANDA" });
    expect(() => copiarSenalesDueno(origen(limites))).not.toThrow();
    expect(() => copiarSenalesDueno(origen(LISTA_V7_SIN_FILA))).not.toThrow();
    expect(() => copiarSenalesDueno(origen(conLinea(LISTA_V7_FICTICIA, "historia", { estado: "SIN_DATO", valor: null, motivoSinDato: "LIMITES_DE_BANDA" })))).toThrow(RangeError);
    expect(() => copiarSenalesDueno(origen(conLinea(LISTA_V7_FICTICIA, "dividendo", { estado: "SIN_DATO", valor: null, motivoSinDato: "LIMITES_DE_BANDA" })))).toThrow(RangeError);
  });
  it("ida y vuelta: la fila v7 que arma `armarFilaDueno` la lee `leerFilaGuardada` con las ocho y la banda en las entradas", () => {
    const fila = armarFilaDueno(partes());
    expect(fila.versiones).toMatchObject({ veredicto: "veredicto-v7", senales: "senales-v3", fuenteCaja: "NO_APLICA" });
    expect((fila.entradas as unknown as { banda: unknown }).banda).toEqual({ precioTrii: { precio: "1499.000000", escritoPorJelk: true }, bandaPct: "1", toleranciaPct: "0.5" });
    const leida = leerFilaGuardada({ ...fila, id: "x", numero: "SIM-000001", creadaEn: "2027-03-02T15:26:40.000Z", usuarioId: "u-ficticio" });
    expect(leida.veredicto).toBe("veredicto-v7");
    expect(leida.huella).toBe(fila.huella);
    expect(leida.senales.tipo === "CON_SENALES" && leida.senales.lista.map((l) => l.clave)).toEqual([...ORDEN_SENALES_V3]);
  });
  it("el escritor no escribe la v6 ni la v5 (se leen, no se escriben): las versiones de la v6 dan FORMA en `versiones.veredicto`", () => {
    expect(() => armarFilaDueno(partes())).not.toThrow();
    for (const v of ["veredicto-v6", "veredicto-v5"]) {
      try {
        armarFilaDueno({ ...partes(), versiones: copiarVersionesDueno({ ...versionesDeDueno(BASE_VERSIONES, null), veredicto: v }, FILA_MARCADA) });
        throw new Error("NO_LANZA");
      } catch (e) {
        expect(e).toBeInstanceOf(ErrorFilaSimulacion);
        expect((e as ErrorFilaSimulacion).campo).toBe("versiones.veredicto");
      }
    }
  });
  it("las entradas sin la banda que cite la fila de umbrales (bandaPct null con fila) no pasan por el escritor", () => {
    const base = entradasFicticias(null);
    expect(() => armarFilaDueno({ ...partes(), entradas: copiarEntradasDueno({ ...base, recibidas: { ...base.recibidas, [CLAVE_MARCA]: VALOR_MARCA } }, null) })).toThrow(ErrorFilaSimulacion);
  });
});

describe("9 · los motivos de SIN_DATO por versión", () => {
  it("LIMITES_DE_BANDA solo está en la lista v3; SIN_UMBRALES, en la v2 y la v3, no en la v1", () => {
    expect(motivosSinDatoDe("puntas", "senales-v3")).toContain("LIMITES_DE_BANDA");
    expect(motivosSinDatoDe("puntas", "senales-v2")).not.toContain("LIMITES_DE_BANDA");
    expect(motivosSinDatoDe("puntas", "senales-v1")).not.toContain("LIMITES_DE_BANDA");
    expect(motivosSinDatoDe("puntas", "senales-v2")).toContain("SIN_UMBRALES");
    expect(motivosSinDatoDe("puntas", "senales-v1")).not.toContain("SIN_UMBRALES");
    expect(motivosSinDatoDe("puntas", "senales-v1")).toContain("PUNTAS_NO_ESCRITAS");
  });
  it("`historia` solo tiene motivos en la v3 (en la v1 y la v2 no es una señal) y una versión que no existe no tiene ninguno", () => {
    expect(motivosSinDatoDe("historia", "senales-v3")).toEqual(expect.arrayContaining(["HISTORIA_INSUFICIENTE", "SIN_UMBRALES"]));
    expect(motivosSinDatoDe("historia", "senales-v2")).toEqual([]);
    expect(motivosSinDatoDe("historia", "senales-v1")).toEqual([]);
    expect(motivosSinDatoDe("puntas", "senales-v4")).toEqual([]);
    expect(motivosSinDatoDe("puntas", "__proto__")).toEqual([]);
  });
});
