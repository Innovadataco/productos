// E3' T5a · la fila v6 («veredicto-v6» con «senales-v2»): lleva la fila de umbrales, se lee con su estado y su umbral, y la v5 ya guardada se sigue leyendo. ROJO primero.
// Cada caso negativo lleva su CONTROL POSITIVO en la misma prueba: así el rojo es «la v6 aún no existe», no un texto de error de paso. Datos inventados.
import { describe, expect, it } from "vitest";
import { VERSION_VEREDICTO } from "@/operar/decision/parametros";
import { copiarEntradasDueno, copiarPrecioDueno, copiarResultadoDueno, copiarSenalesDueno, copiarVersionesDueno, copiarVistaDueno } from "@/operar/guardadas/dto-dueno";
import type { VersionesDueno } from "@/operar/guardadas/dto-dueno";
import { armarFilaDueno, ErrorFilaSimulacion, octetosJsonb, TOPES_JSONB } from "@/operar/guardadas/fila";
import { leerFilaGuardada } from "@/operar/guardadas/senales-guardadas";
import { versionesDeDueno } from "@/operar/guardadas/versiones";
import { SENALES_DE_VEREDICTO } from "@/operar/guardadas/versiones-con-senales";
import { exigirTopeDeBytes, TOPE_BYTES_SENALES } from "@/operar/senales-servidor/ensamblar";
import { VERSION_SENALES } from "@/operar/senales/version";
import { entradasFicticias, precioFicticio } from "./apoyo/fila.ficticio";
import { filaConSenales } from "./apoyo/fila-v5.ficticio";
import { filaDelLector } from "../senales/apoyo/lector-umbrales.ficticio";
import { a8Lineas } from "./apoyo/fila-v7.ficticio";
import { filaV6, LISTA_V6_FICTICIA, SENALES_DE_LA_V6, UMBRALES_FICTICIOS } from "./apoyo/fila-v6.ficticio";

const conColor = (l: { readonly estado: string }) => ({ ...l, color: l.estado === "AVISO" ? "ROJO" : "NEUTRO" });
// El escritor ya solo escribe la v7 (ocho líneas): estas pruebas armaban filas con el escritor; la lectura de la v6 de seis líneas se prueba con `filaV6()` (sin pasar por el escritor).
const origenCrudoV6 = (lista: readonly unknown[] = LISTA_V6_FICTICIA) => ({ lista: a8Lineas(lista as readonly { clave: string }[]).map((l) => conColor(l as { estado: string })), historia: { usados: 3, noVerificados: 1 } });
const origenV6 = (lista: readonly unknown[] = LISTA_V6_FICTICIA) => origenCrudoV6(lista) as never;
const sinUmbral = (clave: string) => LISTA_V6_FICTICIA.map((l) => (l.clave === clave ? { ...l, umbral: null } : l));
const conLinea = (clave: string, cambios: object) => LISTA_V6_FICTICIA.map((l) => (l.clave === clave ? { ...l, ...cambios } : l));
/** La lista v6 de una fila SIN fila de umbrales: dividendo, comisión y puntas pasan a SIN_DATO «SIN_UMBRALES» y no queda ninguna línea con umbral. */
const LISTA_SIN_FILA = LISTA_V6_FICTICIA.map((l) => (l.umbral === null ? l : { clave: l.clave, estado: "SIN_DATO", valor: null, umbral: null, motivoSinDato: "SIN_UMBRALES" }));
const BASE_VERSIONES = { instanteCalculo: new Date("2027-03-02T15:26:40.000Z"), hoy: new Date("2027-03-02T00:00:00Z"), cierre: null, tarifas: {}, semilla: 1, trayectorias: 2 };

/** El código y el campo del error de forma que lanza la lectura (o el texto de otro error, para que el fallo diga qué pasó). */
function falloDeLectura(fila: unknown): string {
  try {
    leerFilaGuardada(fila);
    return "NO_LANZA";
  } catch (e) {
    return e instanceof ErrorFilaSimulacion ? `${e.code}:${e.campo}` : `OTRO:${String(e)}`;
  }
}
const resultadoV6 = (lista: readonly unknown[] = LISTA_V6_FICTICIA) =>
  copiarResultadoDueno({
    tecnica: copiarVistaDueno({ tipo: "DUENO", especies: [{ nemotecnico: "FICTICIA-A", cantidadAntes: "1", cantidadDespues: "2" }], valorOrden: "$ 1", comision: { fuente: "TARIFA", valor: null, texto: "t" }, notas: [], decision: { sinCifras: "PASA_DEL_TOPE" }, condiciones: "c" } as never),
    decisionEnviada: true,
    decisionNoEnviada: null,
    degradadas: [],
    senales: copiarSenalesDueno(origenV6(lista)),
  });
/** T5b · la fila de umbrales que entrega el lector (la única marcada): `copiarVersionesDueno` ya no acepta un literal. */
const FILA_MARCADA = await filaDelLector({ ...UMBRALES_FICTICIOS });
const FILA_MAXIMA = await filaDelLector({ id: "u".repeat(36), version: 2147483647 });
const conUmbrales = () => copiarVersionesDueno({ ...versionesDeDueno(BASE_VERSIONES, null) }, FILA_MARCADA);
const partesV6 = (versiones: VersionesDueno = conUmbrales(), lista: readonly unknown[] = LISTA_V6_FICTICIA) => ({ entradas: copiarEntradasDueno(entradasFicticias(null), (versiones as { umbrales?: unknown }).umbrales == null ? null : FILA_MARCADA), precio: copiarPrecioDueno(precioFicticio()), versiones, resultado: resultadoV6(lista) });

describe("1 · la v6 (lectura) y la v7 (la que se escribe) llevan el {id, version} de la fila de umbrales, y un literal lanza", () => {
  it("la versión vigente es veredicto-v7 con senales-v3 (la v5 y la v6 solo se leen)", () => {
    expect(VERSION_VEREDICTO).toBe("veredicto-v7");
    expect(VERSION_SENALES).toBe("senales-v3");
    expect(SENALES_DE_VEREDICTO).toEqual({ "veredicto-v5": "senales-v1", "veredicto-v6": "senales-v2", "veredicto-v7": "senales-v3" });
  });
  it("la fila armada lleva `versiones.umbrales` igual al {id, version} dado, y la lectura lo devuelve con huella igual", () => {
    const fila = armarFilaDueno(partesV6());
    expect((fila.versiones as unknown as Record<string, unknown>).umbrales).toEqual(UMBRALES_FICTICIOS);
    expect(fila.versiones).toMatchObject({ veredicto: "veredicto-v7", senales: "senales-v3", fuenteCaja: "NO_APLICA" });
    const leida = leerFilaGuardada({ ...fila, id: "x", numero: "SIM-000001", creadaEn: "2027-03-02T15:26:40.000Z", usuarioId: "u" });
    expect(leida.veredicto).toBe("veredicto-v7");
    expect(leida.senales.tipo).toBe("CON_SENALES");
  });
  it("sin fila de umbrales, `umbrales` va en null; un {id, version} mal formado se rechaza", () => {
    const fila = armarFilaDueno(partesV6(copiarVersionesDueno({ ...versionesDeDueno(BASE_VERSIONES, null) }, null), LISTA_SIN_FILA));
    expect((fila.versiones as unknown as Record<string, unknown>).umbrales).toBeNull();
    expect(falloDeLectura(filaV6({ umbrales: null, lista: LISTA_SIN_FILA }))).toBe("NO_LANZA");
    for (const malo of [{ id: "", version: 3 }, { id: "u", version: 0 }, { id: "u" }, { id: "u", version: 3, otra: 1 }, "u", 3]) {
      // Un campo de más lo ataja el DTO cerrado (`versiones`); lo demás, la forma de `versiones.umbrales`.
      expect(falloDeLectura(filaV6({ umbrales: malo })), JSON.stringify(malo)).toMatch(/^FORMA:versiones(\.umbrales)?$/);
    }
  });
  it("una fila v6 sin la clave `umbrales` se rechaza, y una línea con umbral con `umbrales` en null también", () => {
    expect(falloDeLectura(filaV6())).toBe("NO_LANZA");
    const sin = filaV6();
    delete sin.versiones.umbrales;
    expect(falloDeLectura(sin)).toMatch(/^FORMA:/);
    expect(falloDeLectura(filaV6({ umbrales: null }))).toBe("FORMA:versiones.umbrales");
  });
  it("un literal (spread o a mano) en lugar de las versiones copiadas lanza FORMA", () => {
    const copiadas = conUmbrales();
    expect(() => armarFilaDueno(partesV6(copiadas))).not.toThrow();
    expect(() => armarFilaDueno(partesV6({ ...copiadas } as never))).toThrow(ErrorFilaSimulacion);
    expect(() => armarFilaDueno(partesV6({ ...copiadas, umbrales: { id: "otra", version: 9 } } as never))).toThrow(ErrorFilaSimulacion);
  });
});

describe("2 · una v5 guardada se sigue leyendo", () => {
  it("la v5 se lee con sus 6 señales y su `senales-v1`, y la v6 con las suyas", () => {
    expect(SENALES_DE_VEREDICTO["veredicto-v5"]).toBe("senales-v1");
    const v5 = leerFilaGuardada(filaConSenales());
    expect(v5.veredicto).toBe("veredicto-v5");
    expect(v5.senales.tipo).toBe("CON_SENALES");
    const v6 = leerFilaGuardada(filaV6());
    expect(v6.veredicto).toBe("veredicto-v6");
    expect(v6.senales.tipo).toBe("CON_SENALES");
  });
  it("una v5 con la versión de señales de la v6 (o al revés) se rechaza", () => {
    expect(falloDeLectura(filaV6())).toBe("NO_LANZA");
    const cruzada = filaConSenales("veredicto-v5");
    cruzada.versiones.senales = SENALES_DE_LA_V6;
    expect(falloDeLectura(cruzada)).toBe("FORMA:versiones.senales");
    expect(falloDeLectura(filaV6({ senales: "senales-v1" }))).toBe("FORMA:versiones.senales");
  });
});

describe("3 · un AVISO o SIN_AVISO de la v6 sin umbral no pasa; con él, sí, y la lectura trae su estado y su umbral", () => {
  it("la lectura devuelve el estado y el umbral guardados, con el color de `colorDe`", () => {
    const r = leerFilaGuardada(filaV6());
    if (r.senales.tipo !== "CON_SENALES") throw new Error("se esperaban señales");
    const dividendo = r.senales.lista[0]!;
    expect(dividendo).toMatchObject({ clave: "dividendo", estado: "AVISO", color: "ROJO", umbral: { valor: "7", unidad: "dias" } });
    expect(r.senales.lista[1]).toMatchObject({ clave: "comision", estado: "SIN_AVISO", color: "NEUTRO", umbral: { valor: "1", unidad: "%" } });
    expect(r.senales.lista[5]).toMatchObject({ clave: "puntas", estado: "AVISO", color: "ROJO" });
    expect(r.senales.lista[2]).toMatchObject({ estado: "INFORMATIVA", umbral: null });
  });
  it("sin umbral en el AVISO o el SIN_AVISO: la lectura da FORMA y la copia lanza RangeError", () => {
    expect(falloDeLectura(filaV6())).toBe("NO_LANZA");
    expect(() => copiarSenalesDueno(origenV6())).not.toThrow();
    for (const clave of ["dividendo", "comision", "puntas"]) {
      expect(falloDeLectura(filaV6({ lista: sinUmbral(clave) })), clave).toBe("FORMA:resultado.senales");
      expect(() => copiarSenalesDueno(origenV6(sinUmbral(clave))), clave).toThrow(RangeError);
    }
  });
  it("un umbral con otra unidad, con campos de más o con un valor que no es decimal se rechaza", () => {
    for (const umbral of [{ valor: "7", unidad: "%" }, { valor: "siete", unidad: "dias" }, { valor: "-7", unidad: "dias" }, { valor: 7, unidad: "dias" }, { valor: "7" }]) {
      expect(falloDeLectura(filaV6({ lista: conLinea("dividendo", { umbral }) })), JSON.stringify(umbral)).toBe("FORMA:resultado.senales");
    }
    expect(falloDeLectura(filaV6({ lista: conLinea("dividendo", { umbral: { valor: "7.5", unidad: "dias" } }) }))).toBe("FORMA:resultado.senales"); // E3' T5a parte 2 (BAJO-3): los días son enteros
    expect(falloDeLectura(filaV6({ lista: conLinea("comision", { umbral: { valor: "1.5", unidad: "%" } }) }))).toBe("NO_LANZA");
    // Una clave de más en el umbral la ataja el DTO cerrado (el campo es `resultado`, no `resultado.senales`); la copia también la rechaza, salvo la `clave` de su propia señal.
    expect(falloDeLectura(filaV6({ lista: conLinea("dividendo", { umbral: { valor: "7", unidad: "dias", clave: "x" } }) }))).toMatch(/^FORMA:resultado/);
    expect(() => copiarSenalesDueno(origenV6(conLinea("dividendo", { umbral: { valor: "7", unidad: "dias", clave: "comision" } })))).toThrow(RangeError);
    expect(() => copiarSenalesDueno(origenV6(conLinea("dividendo", { umbral: { valor: "7", unidad: "dias", clave: "dividendo" } })))).not.toThrow();
  });
  it("un AVISO en una señal sin umbral (no-perder), o una INFORMATIVA con umbral, se rechaza", () => {
    expect(falloDeLectura(filaV6({ lista: conLinea("no-perder", { estado: "AVISO", umbral: { valor: "1", unidad: "%" } }) }))).toBe("FORMA:resultado.senales");
    expect(falloDeLectura(filaV6({ lista: conLinea("no-perder", { umbral: { valor: "1", unidad: "%" } }) }))).toBe("FORMA:resultado.senales");
    expect(falloDeLectura(filaV6({ lista: conLinea("no-perder", {}) }))).toBe("NO_LANZA");
  });
  it("el valor de un AVISO lleva las formas con umbral: cantidadDesde (DESDE o NUNCA_BAJA), `medio` y `hora` (texto o null)", () => {
    const comision = (cantidadDesde: unknown) => conLinea("comision", { valor: { total: "330.0000", pct: "0.3000", cantidadDesde } });
    expect(falloDeLectura(filaV6({ lista: comision({ tipo: "NUNCA_BAJA" }) }))).toBe("NO_LANZA");
    expect(falloDeLectura(filaV6({ lista: comision({ tipo: "DESDE", cantidad: "1200" }) }))).toBe("NO_LANZA");
    for (const malo of [{ tipo: "DESDE" }, { tipo: "NUNCA_BAJA", cantidad: "1" }, { tipo: "OTRO" }, { tipo: "DESDE", cantidad: 5 }, "DESDE", null]) {
      expect(falloDeLectura(filaV6({ lista: comision(malo) })), JSON.stringify(malo)).toMatch(/^FORMA:resultado/);
    }
    const puntas = (cambios: object) => conLinea("puntas", { valor: { ...LISTA_V6_FICTICIA[5].valor, ...cambios } });
    expect(falloDeLectura(filaV6({ lista: puntas({ hora: null }) }))).toBe("NO_LANZA");
    expect(falloDeLectura(filaV6({ lista: puntas({ hora: 5 }) }))).toBe("FORMA:resultado.senales");
    expect(falloDeLectura(filaV6({ lista: puntas({ medio: undefined }) }))).toBe("FORMA:resultado.senales");
  });
  it("una línea v6 con umbral exige que la fila cite la fila de umbrales (`umbrales` no null)", () => {
    expect(falloDeLectura(filaV6({ umbrales: null }))).toBe("FORMA:versiones.umbrales");
  });
});

describe("4 · el escritor ya no escribe la v5", () => {
  it("`versionesDeDueno` da veredicto-v7 y senales-v3", () => {
    const v = versionesDeDueno(BASE_VERSIONES, null);
    expect(v.veredicto).toBe("veredicto-v7");
    expect(v.senales).toBe("senales-v3");
  });
  it("armar la fila con las versiones de la v5 (copiadas, pero v5) lanza FORMA", () => {
    expect(() => armarFilaDueno(partesV6())).not.toThrow();
    // Un AVISO con `umbrales` en null no se puede explicar: la fila lo rechaza (la versión de las versiones no cita la fila).
    expect(() => armarFilaDueno(partesV6(copiarVersionesDueno({ ...versionesDeDueno(BASE_VERSIONES, null) }, null)))).toThrow(ErrorFilaSimulacion);
    const v5 = copiarVersionesDueno({ ...versionesDeDueno(BASE_VERSIONES, null), veredicto: "veredicto-v5" }, FILA_MARCADA);
    try {
      armarFilaDueno(partesV6(v5));
      throw new Error("NO_LANZA");
    } catch (e) {
      expect(e).toBeInstanceOf(ErrorFilaSimulacion);
      expect((e as ErrorFilaSimulacion).campo).toBe("versiones.veredicto");
    }
  });
});

describe("5 · el peor caso (la v7, con la señal `historia` completa, la banda de las puntas y la 8 con sus cuatro plazos): el bloque queda bajo 4096 bytes y el resultado en 65.536 o menos", () => {
  const N = "9".repeat(48);
  const NU = `${"9".repeat(24)}.${"9".repeat(24)}`; // 49 caracteres, el más largo que admite un umbral decimal (DECIMAL_UMBRAL: 24 y 24 cifras)
  const DIAS = "999999999"; // el umbral del dividendo son días: entero de hasta 9 cifras
  const Q = "9".repeat(15); // cantidadDesde.cantidad: hasta 15 cifras (ENTERO_CANTIDAD_DESDE)
  const peor = [
    { clave: "dividendo", estado: "AVISO", valor: { fechaEx: "2027-06-17", dias: 9999999, fechaPago: "2027-06-24", valorPorAccion: N, total: N, acciones: "9".repeat(20), antesDeLaEx: "LO_RECIBE_SI_COMPRA_ANTES", moneda: "COP", cobra: "POR_VERIFICAR" }, umbral: { valor: DIAS, unidad: "dias" }, motivoSinDato: null },
    { clave: "comision", estado: "AVISO", valor: { total: N, pct: N, cantidadDesde: { tipo: "DESDE", cantidad: Q } }, umbral: { valor: NU, unidad: "%" }, motivoSinDato: null },
    { clave: "no-perder", estado: "INFORMATIVA", valor: { precio: N, distanciaPct: N }, umbral: null, motivoSinDato: null },
    { clave: "ganancia-real", estado: "INFORMATIVA", valor: { aplica: true, recibeNeto: N, costoPromedio: N, costoDeLoVendido: N, ganancia: N }, umbral: null, motivoSinDato: null },
    { clave: "historia", estado: "AVISO", valor: { cierresEnVentana: 999999, maximo52: { precio: N, dia: "2026-10-01" }, minimo52: { precio: N, dia: "2026-03-02" }, media50: N, media200: N, distanciaMaximoPct: N, distanciaMinimoPct: N, distanciaMedia50Pct: N, distanciaMedia200Pct: N, extremoCercano: "MINIMO", distanciaCercanaPct: N, fueraDelRango: false }, umbral: { valor: NU, unidad: "%" }, motivoSinDato: null },
    { clave: "tendencia", estado: "INFORMATIVA", valor: { tendencia: "IGUAL", media50: N, media200: N, diferenciaPct: N, volatilidadMensualPct: N }, umbral: null, motivoSinDato: null },
    { clave: "puntas", estado: "AVISO", valor: { compra: N, venta: N, diferencia: N, medio: N, diferenciaPct: N, hora: "23:59", banda: "SIN_PRECIO_TRII" }, umbral: { valor: NU, unidad: "%" }, motivoSinDato: null },
    // E3b (b) · B4 · la 8 en su peor caso legítimo: la referencia y el peor 5 % de cada plazo con 30 enteras y 2 decimales (lo más largo que admite la fila), la probabilidad «100.00».
    { clave: "escenarios", estado: "INFORMATIVA", valor: { lado: "VENTA", referencia: `${"9".repeat(30)}.99`, plazos: [1, 3, 6, 12].map((meses) => ({ meses, estado: "OK", probabilidadPct: "100.00", p5: `-${"9".repeat(30)}.99` })) }, umbral: null, motivoSinDato: null },
  ] as const;
  const origenPeor = { lista: peor.map(conColor), historia: { usados: 999999, noVerificados: 999999 } } as never;
  const octetos = (s: unknown): number => Buffer.byteLength(JSON.stringify(s), "utf8");

  it("con todas las cifras y los umbrales de la comisión y las puntas a 49 caracteres, el de días a 9 y la cantidad a 15 cifras, el bloque mide menos de TOPE_BYTES_SENALES y `exigirTopeDeBytes` no lanza", () => {
    const s = copiarSenalesDueno(origenPeor);
    expect(s.version).toBe("senales-v3");
    // El recuento (E3b (b) · B4): el peor caso legítimo de la v3 (las 8 señales; la historia con sus 12 campos a 48 caracteres y su umbral de 49; la 8 con cifras de 33 caracteres en los cuatro plazos) mide 3747 de 4096 octetos
    // (7 señales: 3200; la v2 medía 2276 con 6 señales); el tope no se alcanza con valores legítimos.
    expect(octetos(s)).toBe(3747);
    expect(octetos(s), `mide ${octetos(s)} de ${TOPE_BYTES_SENALES}`).toBeLessThan(TOPE_BYTES_SENALES);
    expect(() => exigirTopeDeBytes(s)).not.toThrow();
  });
  it("el borde: un bloque v6 de 4095 octetos pasa y uno de 4096 lanza (si no, SENALES quedaría en null sin avisar)", () => {
    const con = (relleno: number) => copiarSenalesDueno({ lista: [...origenCrudoV6().lista.slice(0, 1), { ...conColor(LISTA_V6_FICTICIA[1]), valor: { total: "x".repeat(relleno), pct: "0.3", cantidadDesde: { tipo: "NUNCA_BAJA" } } }, ...origenCrudoV6().lista.slice(2)], historia: { usados: 1, noVerificados: 0 } } as never);
    let relleno = 4096;
    while (octetos(con(relleno)) > 4096) relleno -= 1;
    expect(octetos(con(relleno))).toBe(4096);
    expect(() => exigirTopeDeBytes(con(relleno))).toThrow(RangeError);
    expect(octetos(con(relleno - 1))).toBe(4095);
    expect(() => exigirTopeDeBytes(con(relleno - 1))).not.toThrow();
  });
  it("el peor caso del bloque cabe en la fila: el resultado completo mide 65.536 octetos o menos, con la versión v7", () => {
    const resultado = copiarResultadoDueno({
      tecnica: copiarVistaDueno({ tipo: "DUENO", especies: [{ nemotecnico: "FICTICIA-A", cantidadAntes: "1", cantidadDespues: "2" }], valorOrden: "$ 1", comision: { fuente: "TARIFA", valor: null, texto: "t" }, notas: [], decision: { sinCifras: "PASA_DEL_TOPE" }, condiciones: "c" } as never),
      decisionEnviada: true,
      decisionNoEnviada: null,
      degradadas: [],
      senales: copiarSenalesDueno(origenPeor),
    });
    const versiones = copiarVersionesDueno({ ...versionesDeDueno(BASE_VERSIONES, null) }, FILA_MAXIMA);
    // B6a · T1-lado · la 8 del peor caso es de VENTA: la orden de las entradas también (VENDER).
    const entradas = { ...entradasFicticias(null), lado: "VENDER" as const, recibidas: { ...entradasFicticias(null).recibidas, lado: "VENDER" } };
    const fila = armarFilaDueno({ entradas: copiarEntradasDueno(entradas, FILA_MAXIMA), precio: copiarPrecioDueno(precioFicticio()), versiones, resultado });
    expect(octetosJsonb(fila.resultado as never)).toBeLessThanOrEqual(TOPES_JSONB.resultado);
    expect(fila.versiones).toMatchObject({ veredicto: "veredicto-v7" });
  });
});

describe("6 · una v5 con SIN_UMBRALES no se acepta; la v6 sí", () => {
  const sinUmbrales = (clave: string, motivo = "SIN_UMBRALES") => conLinea(clave, { estado: "SIN_DATO", valor: null, umbral: null, motivoSinDato: motivo });
  it("la v6 acepta SIN_UMBRALES en dividendo, comisión y puntas (con `umbrales` en null si ya no queda línea con umbral)", () => {
    expect(falloDeLectura(filaV6({ lista: LISTA_SIN_FILA, umbrales: null }))).toBe("NO_LANZA");
    expect(() => copiarSenalesDueno(origenV6(LISTA_SIN_FILA))).not.toThrow();
  });
  it("la v6 rechaza SIN_UMBRALES en las señales que no lo tienen (no-perder, ganancia-real, tendencia)", () => {
    expect(falloDeLectura(filaV6({ lista: sinUmbrales("no-perder") }))).toBe("FORMA:resultado.senales");
    expect(falloDeLectura(filaV6({ lista: sinUmbrales("tendencia") }))).toBe("FORMA:resultado.senales");
  });
  it("la v5 con SIN_UMBRALES (una v5 guardada nunca lo trae) da FORMA; con un motivo de siempre, se lee", () => {
    const v5 = (clave: string, motivo: string) => {
      const f = filaConSenales();
      f.resultado.senales.lista = f.resultado.senales.lista.map((l: { clave: string }) => (l.clave === clave ? { clave, estado: "SIN_DATO", valor: null, umbral: null, motivoSinDato: motivo } : l));
      return f;
    };
    expect(falloDeLectura(v5("dividendo", "SIN_DECRETO"))).toBe("NO_LANZA");
    for (const clave of ["dividendo", "comision", "puntas"]) expect(falloDeLectura(v5(clave, "SIN_UMBRALES")), clave).toBe("FORMA:resultado.senales");
  });
});
