// D-039 fase 2 · E2' · C1 · el DTO CERRADO de las señales del dueño (dto-dueno.ts): lo primero del verde de C, que A y B importan y no redefinen. ROJO primero. Datos inventados.
// La forma que fijan estas pruebas (propuesta en el reporte del rojo):
//   SenalesDueno = { version: "senales-v1"; lista: readonly [las 6 claves de E2', en orden, SIN `color`]; historia: { usados: number; noVerificados: number } }  (con marca de `copiar*`)
//   copiarSenalesDueno({ lista: readonly Senal[] (6), historia }) → SenalesDueno: copia campo por campo, quita `color`, exige estado INFORMATIVA o SIN_DATO y umbral null; lanza sin citar lo recibido.
//   ResultadoDueno.senales: SenalesDueno · VersionesDueno.senales: "senales-v1" · ESQUEMA_SENALES_DUENO con Exacto (en ESQUEMA_RESULTADO_DUENO.senales).
import { describe, expect, it } from "vitest";
import {
  copiarEntradasDueno,
  copiarPrecioDueno,
  copiarResultadoDueno,
  copiarSenalesDueno,
  copiarVistaDueno,
  ESQUEMA_RESULTADO_DUENO,
  ESQUEMA_SENALES_DUENO,
  ESQUEMA_VERSIONES_DUENO,
  salioDeCopiar,
} from "@/operar/guardadas/dto-dueno";
import { armarFilaDueno, ErrorFilaSimulacion, type CodigoErrorFila } from "@/operar/guardadas/fila";
import { leerFilaGuardada } from "@/operar/guardadas/senales-guardadas";
import { versionesDeDueno } from "@/operar/guardadas/versiones";
import { VERSION_SENALES } from "@/operar/senales/version";
import { entradasFicticias, precioFicticio } from "./apoyo/fila.ficticio";

const H = true;
const codigoDe = (f: () => unknown): CodigoErrorFila | "NO_LANZO" => {
  try {
    f();
    return "NO_LANZO";
  } catch (e) {
    if (!(e instanceof ErrorFilaSimulacion)) throw e;
    return e.code;
  }
};

/** Las 8 señales (E3b: `historia` entre ganancia real y tendencia; E3b (b) · B4: `escenarios` al final) como las deja el ensamblador SIN fila de umbrales (E3' T5a): CON `color` (la señal pura lo trae); las tres con umbral van SIN_UMBRALES con umbral null. */
const senalesPuras = () =>
  [
    { clave: "dividendo", estado: "SIN_DATO", color: "NEUTRO", valor: null, umbral: null, motivoSinDato: "SIN_UMBRALES" },
    { clave: "comision", estado: "SIN_DATO", color: "NEUTRO", valor: null, umbral: null, motivoSinDato: "SIN_UMBRALES" },
    { clave: "no-perder", estado: "INFORMATIVA", color: "NEUTRO", valor: { precio: "2207", distanciaPct: "0.3000" }, umbral: null, motivoSinDato: null },
    { clave: "ganancia-real", estado: "INFORMATIVA", color: "NEUTRO", valor: { aplica: false, nota: "NO_APLICA_EN_COMPRA" }, umbral: null, motivoSinDato: null },
    { clave: "historia", estado: "SIN_DATO", color: "NEUTRO", valor: null, umbral: null, motivoSinDato: "SIN_UMBRALES" },
    { clave: "tendencia", estado: "SIN_DATO", color: "NEUTRO", valor: null, umbral: null, motivoSinDato: "HISTORIA_INSUFICIENTE" },
    { clave: "puntas", estado: "SIN_DATO", color: "NEUTRO", valor: null, umbral: null, motivoSinDato: "SIN_UMBRALES" },
    { clave: "escenarios", estado: "SIN_DATO", color: "NEUTRO", valor: null, umbral: null, motivoSinDato: "OCUPADO" },
  ] as const;
const origen = (lista: readonly unknown[] = senalesPuras(), historia: unknown = { usados: 3, noVerificados: 2 }) => ({ lista, historia }) as never;
const cambiar = (i: number, cambios: Record<string, unknown>) => senalesPuras().map((s, j) => (j === i ? { ...s, ...cambios } : s));

describe("copiarSenalesDueno · copia campo por campo", () => {
  it("la salida lleva la versión, las 8 señales SIN `color` y la historia", () => {
    const s = copiarSenalesDueno(origen());
    expect(s.version).toBe(VERSION_SENALES);
    expect(s.historia).toEqual({ usados: 3, noVerificados: 2 });
    expect(s.lista.map((x) => x.clave)).toEqual(["dividendo", "comision", "no-perder", "ganancia-real", "historia", "tendencia", "puntas", "escenarios"]);
    for (const x of s.lista) {
      expect(Object.keys(x).sort(), x.clave).toEqual(["clave", "estado", "motivoSinDato", "umbral", "valor"]);
      expect(x.umbral).toBeNull();
    }
    expect(s.lista[1]).toEqual({ clave: "comision", estado: "SIN_DATO", valor: null, umbral: null, motivoSinDato: "SIN_UMBRALES" });
    expect(s.lista[2]).toEqual({ clave: "no-perder", estado: "INFORMATIVA", valor: { precio: "2207", distanciaPct: "0.3000" }, umbral: null, motivoSinDato: null });
    expect(Object.keys(s).sort()).toEqual(["historia", "lista", "version"]);
  });

  it("una clave de más en una señal, en la historia o en el origen NO pasa a la salida", () => {
    const sucia = senalesPuras().map((x) => ({ ...x, secreto: "SECRETO-FICTICIO-3" }));
    const s = copiarSenalesDueno({ lista: sucia, historia: { usados: 1, noVerificados: 0, extra: 1 }, otra: 1 } as never);
    expect(JSON.stringify(s)).not.toContain("SECRETO-FICTICIO-3");
    expect(Object.keys(s.historia).sort()).toEqual(["noVerificados", "usados"]);
    expect(Object.keys(s).sort()).toEqual(["historia", "lista", "version"]);
  });

  it("no comparte objetos con el origen (ni la lista, ni una señal, ni su valor, ni la historia)", () => {
    const o = origen();
    const s = copiarSenalesDueno(o);
    const src = o as unknown as { lista: { valor: { total: string } | null }[]; historia: object };
    expect(s.lista).not.toBe(src.lista);
    // E3' T5a: la 1 y la 2 ya no traen valor (SIN_UMBRALES); el valor compartido se mira en la 3 (no-perder).
    expect(s.lista[2]).not.toBe(src.lista[2]);
    expect(s.lista[2]!.valor).not.toBe(src.lista[2]!.valor);
    expect(s.historia).not.toBe(src.historia);
  });

  it("el producto sale de `copiar*`: `salioDeCopiar` lo reconoce y un spread no", () => {
    const s = copiarSenalesDueno(origen());
    expect(salioDeCopiar(s)).toBe(true);
    expect(salioDeCopiar({ ...s })).toBe(false);
  });

  it.each([
    ["una señal en AVISO", () => origen(cambiar(1, { estado: "AVISO", color: "ROJO" }))],
    ["una señal SIN_AVISO", () => origen(cambiar(1, { estado: "SIN_AVISO" }))],
    ["un umbral distinto de null", () => origen(cambiar(1, { umbral: { clave: "comision", valor: "1", unidad: "%" } }))],
    ["una clave que no es de las 8 (una desconocida en lugar de tendencia)", () => origen(cambiar(5, { clave: "desconocida" }))],
    ["una clave repetida", () => origen(cambiar(6, { clave: "comision" }))],
    ["las claves fuera de orden", () => origen([senalesPuras()[1], senalesPuras()[0], ...senalesPuras().slice(2)])],
    ["6 señales (la lista de la v1 y la v2 ya no se escribe)", () => origen(senalesPuras().filter((x) => x.clave !== "historia" && x.clave !== "escenarios"))],
    ["7 señales (la lista v3 de antes de la 8: sin `escenarios`)", () => origen(senalesPuras().filter((x) => x.clave !== "escenarios"))],
    ["5 señales", () => origen(senalesPuras().slice(0, 5))],
    ["9 señales", () => origen([...senalesPuras(), senalesPuras()[0]])],
    ["la 8 antes de las puntas (otro orden)", () => origen([...senalesPuras().slice(0, 6), senalesPuras()[7], senalesPuras()[6]])],
    ["una historia con negativos", () => origen(senalesPuras(), { usados: -1, noVerificados: 0 })],
    ["una historia con decimales", () => origen(senalesPuras(), { usados: 1.5, noVerificados: 0 })],
    ["una historia con más no verificados que usados", () => origen(senalesPuras(), { usados: 1, noVerificados: 2 })],
    ["un origen que no es objeto", () => null as never],
  ] as const)("rechaza %s", (_n, fabricar) => {
    // RangeError a propósito: un «no es una función» (TypeError) por falta del módulo no puede pasar por rechazo.
    expect(() => copiarSenalesDueno(fabricar())).toThrow(RangeError);
  });

  it("el error no cita lo recibido", () => {
    try {
      copiarSenalesDueno(origen(cambiar(1, { estado: "SECRETO-FICTICIO-5" })));
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(RangeError);
      expect(String((e as Error).message)).not.toContain("SECRETO-FICTICIO-5");
    }
  });
});

describe("los esquemas con `senales`", () => {
  it("CANDADO (verde desde el commit de tipos): ESQUEMA_SENALES_DUENO trae version, la lista con sus 5 claves por señal (sin color) y la historia; el `valor` junta las claves de los 6 valores", () => {
    expect(Object.keys(ESQUEMA_SENALES_DUENO).sort()).toEqual(["historia", "lista", "version"]);
    const [linea] = ESQUEMA_SENALES_DUENO.lista;
    expect(Object.keys(linea).sort()).toEqual(["clave", "estado", "motivoSinDato", "umbral", "valor"]);
    expect(ESQUEMA_SENALES_DUENO.historia).toEqual({ usados: H, noVerificados: H });
    for (const k of ["fechaEx", "total", "pct", "precio", "aplica", "recibeNeto", "tendencia", "media200", "volatilidadMensualPct", "compra", "diferencia"]) expect(linea.valor, k).toHaveProperty(k, H);
  });
  it("va dentro del resultado (`resultado.senales`) y en las versiones (`versiones.senales`)", () => {
    expect(ESQUEMA_RESULTADO_DUENO).toHaveProperty("senales");
    expect((ESQUEMA_RESULTADO_DUENO as Record<string, unknown>)["senales"]).toEqual(ESQUEMA_SENALES_DUENO);
    expect(ESQUEMA_VERSIONES_DUENO).toHaveProperty("senales", H);
  });
});

describe("la fila del dueño con señales (v5): se arma, se valida y se vuelve a leer", () => {
  const especie = { nemotecnico: "FICTICIA-A", cantidadAntes: "1", cantidadDespues: "2" };
  const tecnica = () =>
    copiarVistaDueno({ tipo: "DUENO", especies: [especie], valorOrden: "$ 1", comision: { fuente: "TARIFA", valor: "$ 1", texto: "t" }, notas: [], decision: { sinCifras: "NO_CALCULADA" }, condiciones: "c" } as never);
  const versiones = () => versionesDeDueno({ instanteCalculo: new Date("2027-03-02T15:26:40.000Z"), hoy: new Date("2027-03-02T00:00:00Z"), cierre: null, tarifas: {}, semilla: 1, trayectorias: 2 }, null);
  const resultado = (senales: unknown = copiarSenalesDueno(origen())) => copiarResultadoDueno({ tecnica: tecnica(), decisionEnviada: true, decisionNoEnviada: null, degradadas: [], senales } as never);
  const partes = (r = resultado()) => ({ entradas: copiarEntradasDueno(entradasFicticias(null), null), precio: copiarPrecioDueno(precioFicticio()), versiones: versiones(), resultado: r });

  it("`copiarResultadoDueno` lleva `senales` y la fila las guarda: versiones.senales y resultado.senales.version coinciden", () => {
    const fila = armarFilaDueno(partes());
    expect(fila.versiones).toMatchObject({ veredicto: "veredicto-v7", senales: "senales-v3", fuenteCaja: "NO_APLICA" });
    expect((fila.resultado as unknown as { senales: { version: string; lista: unknown[] } }).senales.version).toBe("senales-v3");
    expect((fila.resultado as unknown as { senales: { lista: unknown[] } }).senales.lista).toHaveLength(8);
  });

  it("`copiarResultadoDueno` rechaza unas señales que no salieron de `copiarSenalesDueno` (un spread o un literal)", () => {
    const buenas = copiarSenalesDueno(origen());
    expect(() => resultado({ ...buenas })).toThrow(RangeError);
    expect(() => resultado({ version: "senales-v1", lista: [], historia: { usados: 0, noVerificados: 0 } })).toThrow(RangeError);
  });

  it("`armarFilaDueno` rechaza una clave de más dentro de `resultado.senales` (FORMA)", () => {
    const r = resultado();
    const sucio = { ...r, senales: { ...(r as unknown as { senales: object }).senales, extra: 1 } };
    expect(codigoDe(() => armarFilaDueno(partes(sucio as never)))).toBe("FORMA");
  });

  it("`senales` null con la degradada SENALES se arma; null sin la degradada, o la degradada con `senales`, dan FORMA (contrato §3, en las dos direcciones)", () => {
    const degradada = [{ parte: "SENALES", error: "ErrorFicticio" }];
    const conNulas = (degradadas: unknown[]) => partes(copiarResultadoDueno({ tecnica: tecnica(), decisionEnviada: true, decisionNoEnviada: null, degradadas, senales: null } as never));
    expect(armarFilaDueno(conNulas(degradada)).versiones).toMatchObject({ senales: "senales-v3" });
    expect(codigoDe(() => armarFilaDueno(conNulas([])))).toBe("FORMA");
    const conSenales = partes(copiarResultadoDueno({ tecnica: tecnica(), decisionEnviada: true, decisionNoEnviada: null, degradadas: degradada, senales: copiarSenalesDueno(origen()) } as never));
    expect(codigoDe(() => armarFilaDueno(conSenales))).toBe("FORMA");
  });

  it("`versiones.senales` y `resultado.tecnica.tipo` salen en la fila v5", () => {
    const fila = armarFilaDueno(partes());
    expect((fila.resultado as unknown as { tecnica: { tipo: string } }).tecnica.tipo).toBe("DUENO");
  });

  it("ida y vuelta: la fila que escribe `armarFilaDueno` la lee `leerFilaGuardada` con las 8 señales y la historia", () => {
    const fila = armarFilaDueno(partes());
    const leida = leerFilaGuardada({ ...fila, id: "x", numero: "SIM-000001", creadaEn: "2027-03-02T15:26:40.000Z", usuarioId: "u-ficticio" });
    expect(leida.veredicto).toBe("veredicto-v7");
    expect(leida.huella).toBe(fila.huella);
    expect(leida.senales.tipo).toBe("CON_SENALES");
    if (leida.senales.tipo === "CON_SENALES") {
      expect(leida.senales.lista.map((s) => s.clave)).toEqual(["dividendo", "comision", "no-perder", "ganancia-real", "historia", "tendencia", "puntas", "escenarios"]);
      expect(leida.senales.historia).toEqual({ usados: 3, noVerificados: 2 });
    }
  });
});
