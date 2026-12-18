// E3b (b) · B4 · la fila v7 guardada con las OCHO señales («veredicto-v7» con «senales-v3»: la MISMA versión, D-039 una sola subida por despliegue y D8 «una sola publica»). ROJO primero. Datos FICTICIOS.
// - Ida y vuelta: lo que escribe `armarFilaDueno` lo lee `leerFilaGuardada` y el DTO que sale es EL guardado (con la 8, copiada con `copiarSenalesDueno`).
// - Qué pasa con una fila v7 VIEJA de 7 señales (sin la 8): ya no es válida para el DTO v3 vivo (la lectura la rechaza con FORMA en `resultado.senales`). Decisión de B4: NO se migra; no hay filas v7 publicadas
//   en producción (D8: no se publicó nada), así que ninguna fila real queda ilegible. Está probado aquí (sección «una fila v7 de 7 señales»).
// - v5 y v6 (senales-v1 y senales-v2) quedan INTACTAS: la 8 no es señal de esas versiones (ni la lista de 7, ni OCUPADO ni NO_CALCULADA).
import { describe, expect, it } from "vitest";
import { copiarEntradasDueno, copiarPrecioDueno, copiarResultadoDueno, copiarSenalesDueno, copiarVersionesDueno, copiarVistaDueno } from "@/operar/guardadas/dto-dueno";
import { armarFilaDueno, ErrorFilaSimulacion } from "@/operar/guardadas/fila";
import { leerFilaGuardada, leerSenalesGuardadas } from "@/operar/guardadas/senales-guardadas";
import { versionesDeDueno } from "@/operar/guardadas/versiones";
import { ORDEN_SENALES_V3 } from "@/operar/senales/orden-senales";
import { filaDelLector } from "../senales/apoyo/lector-umbrales.ficticio";
import { entradasFicticias, precioFicticio } from "./apoyo/fila.ficticio";
import { huellaSimulacion } from "@/operar/guardadas/huella";
import { copiaJson, filaConSenales, LISTA_V5_FICTICIA } from "./apoyo/fila-v5.ficticio";
import { filaV6, LISTA_V6_FICTICIA, UMBRALES_FICTICIOS } from "./apoyo/fila-v6.ficticio";
import { CLAVE_MARCA, filaV7, LINEA_ESCENARIOS_FICTICIA, LISTA_V7_FICTICIA, lineaEscenariosSinDato, VALOR_ESCENARIOS_FICTICIO, VALOR_MARCA } from "./apoyo/fila-v7.ficticio";

function falloDeLectura(fila: unknown): string {
  try {
    leerFilaGuardada(fila);
    return "NO_LANZA";
  } catch (e) {
    return e instanceof ErrorFilaSimulacion ? `${e.code}:${e.campo}` : `OTRO:${String(e)}`;
  }
}
const sinOcho = LISTA_V7_FICTICIA.filter((l) => l.clave !== "escenarios");
const con8 = (linea: unknown): readonly unknown[] => [...sinOcho, linea];
const FILA_MARCADA = await filaDelLector({ ...UMBRALES_FICTICIOS, puntasBandaPct: 1, puntasBandaToleranciaPct: 0.5 });
const BASE_VERSIONES = { instanteCalculo: new Date("2027-03-02T15:26:40.000Z"), hoy: new Date("2027-03-02T00:00:00Z"), cierre: null, tarifas: {}, semilla: 1, trayectorias: 2 };
const conColor = (l: { readonly estado: string }) => ({ ...l, color: l.estado === "AVISO" ? "ROJO" : "NEUTRO" });
const origen = (lista: readonly unknown[] = LISTA_V7_FICTICIA) => ({ lista: lista.map((l) => conColor(l as { estado: string })), historia: { usados: 3, noVerificados: 1 } }) as never;
const partes = (lista: readonly unknown[] = LISTA_V7_FICTICIA, ladoOrden: "COMPRAR" | "VENDER" = "COMPRAR") => {
  const base = entradasFicticias(null);
  return {
    entradas: copiarEntradasDueno({ ...base, lado: ladoOrden, recibidas: { ...base.recibidas, lado: ladoOrden, [CLAVE_MARCA]: VALOR_MARCA } }, FILA_MARCADA),
    precio: copiarPrecioDueno(precioFicticio()),
    versiones: copiarVersionesDueno(versionesDeDueno(BASE_VERSIONES, null), FILA_MARCADA),
    resultado: copiarResultadoDueno({
      tecnica: copiarVistaDueno({ tipo: "DUENO", especies: [{ nemotecnico: "FICTICIA-A", cantidadAntes: "1", cantidadDespues: "2" }], valorOrden: "$ 1", comision: { fuente: "TARIFA", valor: null, texto: "t" }, notas: [], decision: { sinCifras: "PASA_DEL_TOPE" }, condiciones: "c" } as never),
      decisionEnviada: true,
      decisionNoEnviada: null,
      degradadas: [],
      senales: copiarSenalesDueno(origen(lista)),
    }),
  };
};
const comoLeida = (fila: ReturnType<typeof armarFilaDueno>) => ({ ...fila, id: "x", numero: "SIM-000001", creadaEn: "2027-03-02T15:26:40.000Z", usuarioId: "u-ficticio" });

describe("la fila v7 guardada con la 8: ida y vuelta (escribir y leer)", () => {
  it("la fila v7 ficticia (8 líneas) se lee: las 8 en su orden, la 8 INFORMATIVA con su valor tal como se guardó y color NEUTRO", () => {
    const leida = leerFilaGuardada(filaV7());
    expect(leida.veredicto).toBe("veredicto-v7");
    if (leida.senales.tipo !== "CON_SENALES") throw new Error("se esperaban señales");
    expect(leida.senales.lista).toHaveLength(8);
    expect(leida.senales.lista.map((s) => s.clave)).toEqual([...ORDEN_SENALES_V3]);
    expect(leida.senales.lista.map((s) => s.color)).toEqual(["ROJO", "NEUTRO", "NEUTRO", "NEUTRO", "ROJO", "NEUTRO", "ROJO", "NEUTRO"]);
    expect(leida.senales.lista[7]).toEqual({ clave: "escenarios", estado: "INFORMATIVA", valor: VALOR_ESCENARIOS_FICTICIO, umbral: null, motivoSinDato: null, color: "NEUTRO" });
  });
  it("ida y vuelta: `armarFilaDueno` escribe la fila con 8 claves en `resultado.senales.lista` y `leerFilaGuardada` devuelve la MISMA lista y la misma huella", () => {
    const fila = armarFilaDueno(partes());
    const guardadas = (fila.resultado as unknown as { senales: { version: string; lista: { clave: string }[] } }).senales;
    expect(guardadas.version).toBe("senales-v3");
    expect(guardadas.lista.map((l) => l.clave)).toEqual([...ORDEN_SENALES_V3]);
    expect(guardadas.lista).toHaveLength(8);
    expect(fila.versiones).toMatchObject({ veredicto: "veredicto-v7", senales: "senales-v3" });
    const leida = leerFilaGuardada(comoLeida(fila));
    expect(leida.huella).toBe(fila.huella);
    if (leida.senales.tipo !== "CON_SENALES") throw new Error("se esperaban señales");
    // DTO = lo guardado: lo leído (sin el color derivado) es EL jsonb que se escribió.
    expect(leida.senales.lista.map(({ color: _color, ...resto }) => resto)).toEqual(guardadas.lista);
    expect(leida.senales.lista[7]).toMatchObject({ clave: "escenarios", estado: "INFORMATIVA", valor: VALOR_ESCENARIOS_FICTICIO });
  });
  it("`copiarSenalesDueno` con la 8 INFORMATIVA y su jsonb: pasa por JSON (lo que va a la base) y vuelve igual", () => {
    const s = copiarSenalesDueno(origen());
    const vuelta = JSON.parse(JSON.stringify(s)) as typeof s;
    expect(vuelta.lista[7]).toEqual(s.lista[7]);
    expect(vuelta.lista).toHaveLength(8);
  });
  it.each(["HISTORIA_INSUFICIENTE", "SIN_CIERRES", "OCUPADO", "TARIFA", "NO_CALCULADA"])("la 8 SIN_DATO «%s»: ida y vuelta de la fila entera (las otras siete intactas)", (motivo) => {
    const lista = con8(lineaEscenariosSinDato(motivo));
    const fila = armarFilaDueno(partes(lista));
    const leida = leerFilaGuardada(comoLeida(fila));
    if (leida.senales.tipo !== "CON_SENALES") throw new Error("se esperaban señales");
    expect(leida.senales.lista[7]).toEqual({ clave: "escenarios", estado: "SIN_DATO", valor: null, umbral: null, motivoSinDato: motivo, color: "NEUTRO" });
    const base = leerFilaGuardada(comoLeida(armarFilaDueno(partes())));
    if (base.senales.tipo !== "CON_SENALES") throw new Error("se esperaban señales");
    expect(JSON.stringify(leida.senales.lista.slice(0, 7))).toBe(JSON.stringify(base.senales.lista.slice(0, 7)));
  });
  it("el escritor rechaza una 8 mal formada (FORMA/RangeError al copiar): con p50 o con un plazo de menos no se llega a escribir", () => {
    const sinUno = { ...LINEA_ESCENARIOS_FICTICIA, valor: { ...VALOR_ESCENARIOS_FICTICIO, plazos: VALOR_ESCENARIOS_FICTICIO.plazos.slice(1) } };
    expect(() => partes(con8(sinUno))).toThrow(RangeError);
  });
});

describe("la lectura valida la 8 con la misma tabla (una fila guardada manipulada no entra)", () => {
  const filaCon = (linea: unknown) => filaV7({ lista: con8(linea) });
  it("CONTROL: la fila con la 8 base se lee", () => {
    expect(falloDeLectura(filaCon(LINEA_ESCENARIOS_FICTICIA))).toBe("NO_LANZA");
  });
  it.each([
    ["p50 en un plazo (lo ataja el DTO cerrado: la clave no existe en el esquema)", { ...LINEA_ESCENARIOS_FICTICIA, valor: { ...VALOR_ESCENARIOS_FICTICIO, plazos: VALOR_ESCENARIOS_FICTICIO.plazos.map((p, i) => (i === 0 ? { ...p, p50: "1.00" } : p)) } }, "FORMA:resultado"],
    ["3 plazos", { ...LINEA_ESCENARIOS_FICTICIA, valor: { ...VALOR_ESCENARIOS_FICTICIO, plazos: VALOR_ESCENARIOS_FICTICIO.plazos.slice(0, 3) } }],
    ["B6a · T2 · el plazo de 3 meses INSUFICIENTE (la señal entera sería SIN_DATO)", { ...LINEA_ESCENARIOS_FICTICIA, valor: { ...VALOR_ESCENARIOS_FICTICIO, plazos: VALOR_ESCENARIOS_FICTICIO.plazos.map((p, i) => (i === 1 ? { meses: 3, estado: "INSUFICIENTE", motivo: "HISTORIA_INSUFICIENTE", cierres: 300, minimo: 400 } : p)) } }],
    ["B6a · T2 · dos INSUFICIENTE con `cierres` distintos", { ...LINEA_ESCENARIOS_FICTICIA, valor: { ...VALOR_ESCENARIOS_FICTICIO, plazos: VALOR_ESCENARIOS_FICTICIO.plazos.map((p, i) => (i === 2 ? { meses: 6, estado: "INSUFICIENTE", motivo: "HISTORIA_INSUFICIENTE", cierres: 299, minimo: 400 } : p)) } }],
    ["plazos en otro orden", { ...LINEA_ESCENARIOS_FICTICIA, valor: { ...VALOR_ESCENARIOS_FICTICIO, plazos: [...VALOR_ESCENARIOS_FICTICIO.plazos].reverse() } }],
    ["una cifra con notación científica", { ...LINEA_ESCENARIOS_FICTICIA, valor: { ...VALOR_ESCENARIOS_FICTICIO, referencia: "2.2e3" } }],
    ["la 8 con umbral", { ...LINEA_ESCENARIOS_FICTICIA, umbral: { valor: "1", unidad: "%" } }],
    ["SIN_DATO con un motivo de otra señal", lineaEscenariosSinDato("SIN_UMBRALES")],
    ["SIN_DATO con valor", { ...lineaEscenariosSinDato("OCUPADO"), valor: VALOR_ESCENARIOS_FICTICIO }],
    ["estado AVISO", { ...LINEA_ESCENARIOS_FICTICIA, estado: "AVISO", umbral: { valor: "1", unidad: "%" } }],
  ] as readonly (readonly [string, unknown, string?])[])("%s → FORMA", (_nombre, linea, esperado = "FORMA:resultado.senales") => {
    expect(falloDeLectura(filaCon(linea))).toBe(esperado);
  });
  it("`leerSenalesGuardadas` también lee la 8 (el mismo camino, con el color derivado y sin confiar en lo guardado)", () => {
    const f = filaV7();
    const leida = leerSenalesGuardadas(f.resultado, f.versiones);
    if (leida.tipo !== "CON_SENALES") throw new Error("se esperaban señales");
    expect(leida.lista[7]).toMatchObject({ clave: "escenarios", color: "NEUTRO", umbral: null });
  });
});

// B6a · T1-lado · el `lado` de la 8 INFORMATIVA («COMPRA» o «VENTA») y el de la orden de las entradas («COMPRAR» o «VENDER») dicen lo mismo, en las DOS rutas: la que escribe (`armarFilaDueno`) y la que lee (`leerFilaGuardada`).
// Una fila con la 8 de venta en una compra (o al revés) es una contradicción: la pantalla la tendría que degradar a «sin dato» sin avisar. Con la 8 SIN_DATO no hay lado que cruzar.
describe("T1-lado · el lado de la 8 INFORMATIVA es el de la orden de las entradas", () => {
  const ocho = (lado: string) => ({ ...LINEA_ESCENARIOS_FICTICIA, valor: { ...VALOR_ESCENARIOS_FICTICIO, lado } });
  const listaCon = (linea: unknown) => [...sinOcho, linea];
  const filaLeida = (ladoOrden: "COMPRAR" | "VENDER", linea: unknown) => {
    const f = filaV7({ lista: listaCon(linea) });
    f.entradas = { ...f.entradas, lado: ladoOrden, recibidas: { ...f.entradas.recibidas, lado: ladoOrden } };
    f.huella = huellaSimulacion({ formato: f.formato, entradas: f.entradas, precio: f.precio, versiones: f.versiones });
    return f;
  };
  const escribe = (ladoOrden: "COMPRAR" | "VENDER", linea: unknown) => armarFilaDueno(partes(listaCon(linea), ladoOrden));
  const falloDeEscritura = (ladoOrden: "COMPRAR" | "VENDER", linea: unknown): string => {
    try {
      escribe(ladoOrden, linea);
      return "NO_LANZA";
    } catch (e) {
      return e instanceof ErrorFilaSimulacion ? `${e.code}:${e.campo}` : `OTRO:${String(e)}`;
    }
  };
  const CASOS = [
    ["COMPRAR", "COMPRA", true],
    ["VENDER", "VENTA", true],
    ["COMPRAR", "VENTA", false],
    ["VENDER", "COMPRA", false],
  ] as const;
  it.each(CASOS)("LECTURA · orden %s con la 8 de %s: %s", (ladoOrden, lado8, vale) => {
    expect(falloDeLectura(filaLeida(ladoOrden, ocho(lado8)))).toBe(vale ? "NO_LANZA" : "FORMA:entradas.lado");
  });
  it.each(CASOS)("ESCRITURA · orden %s con la 8 de %s: %s", (ladoOrden, lado8, vale) => {
    expect(falloDeEscritura(ladoOrden, ocho(lado8))).toBe(vale ? "NO_LANZA" : "FORMA:entradas.lado");
  });
  it("la 8 SIN_DATO no tiene lado: con cualquier orden, en las dos rutas, la fila vale", () => {
    for (const ladoOrden of ["COMPRAR", "VENDER"] as const) {
      for (const motivo of ["HISTORIA_INSUFICIENTE", "SIN_CIERRES", "OCUPADO", "TARIFA", "NO_CALCULADA"]) {
        expect(falloDeLectura(filaLeida(ladoOrden, lineaEscenariosSinDato(motivo))), `lee ${ladoOrden} ${motivo}`).toBe("NO_LANZA");
        expect(falloDeEscritura(ladoOrden, lineaEscenariosSinDato(motivo)), `escribe ${ladoOrden} ${motivo}`).toBe("NO_LANZA");
      }
    }
  });
  it("lo que lee `leerSenalesGuardadas` (la otra ruta de lectura, sin las entradas) no cruza: el cruce es de la fila entera", () => {
    const f = filaLeida("VENDER", ocho("COMPRA"));
    expect(() => leerSenalesGuardadas(f.resultado, f.versiones)).not.toThrow();
  });
});

describe("una fila v7 de 7 señales (sin la 8): ya NO es válida para el DTO v3 vivo — DECIDIDO y PROBADO", () => {
  it("la lectura la rechaza con FORMA en `resultado.senales` (la v3 viva trae 8 líneas); no se migra: no hay filas v7 publicadas (D8)", () => {
    const vieja = filaV7({ lista: sinOcho });
    expect(falloDeLectura(vieja)).toBe("FORMA:resultado.senales");
    expect(() => leerSenalesGuardadas(vieja.resultado, vieja.versiones)).toThrow(ErrorFilaSimulacion);
  });
  it("el escritor tampoco la escribe: `copiarSenalesDueno` con 7 líneas lanza RangeError", () => {
    expect(() => copiarSenalesDueno(origen(sinOcho))).toThrow(RangeError);
  });
  it("con la 8 ya presente la MISMA fila se lee (control: lo único que cambia es la octava línea)", () => {
    expect(falloDeLectura(filaV7({ lista: sinOcho }))).toBe("FORMA:resultado.senales");
    expect(falloDeLectura(filaV7({ lista: LISTA_V7_FICTICIA }))).toBe("NO_LANZA");
  });
  it("una v7 con la 8 en otra posición o con 9 líneas se rechaza", () => {
    const [octava] = LISTA_V7_FICTICIA.slice(7);
    const enMedio = [...LISTA_V7_FICTICIA.slice(0, 6), octava, LISTA_V7_FICTICIA[6]];
    expect(falloDeLectura(filaV7({ lista: enMedio }))).toBe("FORMA:resultado.senales");
    expect(falloDeLectura(filaV7({ lista: [...LISTA_V7_FICTICIA, octava] }))).toBe("FORMA:resultado.senales");
  });
});

describe("v5 y v6 quedan INTACTAS: la 8 no es señal de senales-v1 ni de senales-v2", () => {
  it("CONTROL: la v5 y la v6 ficticias se leen como hoy", () => {
    expect(falloDeLectura(filaConSenales())).toBe("NO_LANZA");
    expect(falloDeLectura(filaV6())).toBe("NO_LANZA");
  });
  it("una v6 con la 8 agregada (siete líneas) se rechaza", () => {
    expect(falloDeLectura(filaV6({ lista: [...LISTA_V6_FICTICIA, LINEA_ESCENARIOS_FICTICIA] }))).toBe("FORMA:resultado.senales");
  });
  it("una v6 con OCUPADO o NO_CALCULADA en cualquier señal se rechaza (solo existen en la lista v3)", () => {
    for (const motivo of ["OCUPADO", "NO_CALCULADA"]) {
      const lista = LISTA_V6_FICTICIA.map((l) => (l.clave === "tendencia" ? { clave: "tendencia", estado: "SIN_DATO", valor: null, umbral: null, motivoSinDato: motivo } : l));
      expect(falloDeLectura(filaV6({ lista })), motivo).toBe("FORMA:resultado.senales");
    }
  });
  it("una v5 con la 8 (siete líneas) o con OCUPADO/NO_CALCULADA se rechaza", () => {
    const filaV5Con = (lista: readonly unknown[]) => {
      const f = copiaJson(filaConSenales()) as unknown as Record<string, any>;
      f.resultado = { ...f.resultado, senales: { ...f.resultado.senales, lista: copiaJson(lista) } };
      f.huella = huellaSimulacion({ formato: f.formato, entradas: f.entradas, precio: f.precio, versiones: f.versiones });
      return f;
    };
    expect(falloDeLectura(filaV5Con(LISTA_V5_FICTICIA))).toBe("NO_LANZA");
    expect(falloDeLectura(filaV5Con([...LISTA_V5_FICTICIA, lineaEscenariosSinDato("OCUPADO")]))).toBe("FORMA:resultado.senales");
    for (const motivo of ["OCUPADO", "NO_CALCULADA"]) {
      const lista = LISTA_V5_FICTICIA.map((l) => (l.clave === "tendencia" ? { clave: "tendencia", estado: "SIN_DATO", valor: null, umbral: null, motivoSinDato: motivo } : l));
      expect(falloDeLectura(filaV5Con(lista)), motivo).toBe("FORMA:resultado.senales");
    }
  });
  it("una v7 con OCUPADO o NO_CALCULADA en una señal que no es la 8 se rechaza (el motivo es de su clave)", () => {
    for (const motivo of ["OCUPADO", "NO_CALCULADA"]) {
      const lista = LISTA_V7_FICTICIA.map((l) => (l.clave === "tendencia" ? { clave: "tendencia", estado: "SIN_DATO", valor: null, umbral: null, motivoSinDato: motivo } : l));
      expect(falloDeLectura(filaV7({ lista })), motivo).toBe("FORMA:resultado.senales");
    }
  });
});
