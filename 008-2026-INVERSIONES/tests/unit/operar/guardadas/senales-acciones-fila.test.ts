// E2' · ronda 4 · D3 · `acciones` de la señal 1 de punta a punta en la fila v5: se escribe (copiarSenalesDueno), se guarda (armarFilaDueno) y se lee (leerFilaGuardada); sin `acciones` se rechaza
// en los dos sentidos. Rojo primero (con la tabla de formas SIN `acciones`, ver la mutación del informe). Datos inventados.
import { describe, expect, it } from "vitest";
import { copiarEntradasDueno, copiarPrecioDueno, copiarResultadoDueno, copiarSenalesDueno, copiarVersionesDueno, copiarVistaDueno } from "@/operar/guardadas/dto-dueno";
import { armarFilaDueno, ErrorFilaSimulacion } from "@/operar/guardadas/fila";
import { leerFilaGuardada } from "@/operar/guardadas/senales-guardadas";
import { versionesDeDueno } from "@/operar/guardadas/versiones";
import { entradasFicticias, precioFicticio } from "./apoyo/fila.ficticio";
import { copiaJson, filaConSenales } from "./apoyo/fila-v5.ficticio";
import { filaDelLector } from "../senales/apoyo/lector-umbrales.ficticio";
import { a7Lineas } from "./apoyo/fila-v7.ficticio";

const FILA_UMBRALES = await filaDelLector({ id: "umbrales-ficticio-1", version: 1 });

const COP = { fechaEx: "2027-06-17", dias: 8, fechaPago: "2027-06-24", valorPorAccion: "420", total: "15540", acciones: "37", antesDeLaEx: "LO_PIERDE_SI_VENDE_ANTES", moneda: "COP", cobra: "CUMPLE" };
const USD = { fechaEx: "2027-06-17", dias: 8, fechaPago: "2027-06-24", valorPorAccion: "0.2", total: "7.4", acciones: "37", antesDeLaEx: "LO_RECIBE_SI_COMPRA_ANTES", moneda: "USD" };
const sinAcciones = <T extends Record<string, unknown>>(v: T) => Object.fromEntries(Object.entries(v).filter(([k]) => k !== "acciones"));

const linea = (clave: string, valor: unknown) => ({ clave, estado: "INFORMATIVA", color: "NEUTRO", valor, umbral: null, motivoSinDato: null });
// E3' T5a: las tres señales con umbral van como SIN_AVISO, con su umbral (la fila cita la fila de umbrales).
const lineaUmbral = (clave: string, valor: unknown, unidad: string) => ({ clave, estado: "SIN_AVISO", color: "NEUTRO", valor, umbral: { valor: "15", unidad }, motivoSinDato: null });
const origen = (dividendo: unknown) => ({
  lista: a7Lineas([
    lineaUmbral("dividendo", dividendo, "dias"),
    lineaUmbral("comision", { total: "150.0000", pct: "0.31185031", cantidadDesde: { tipo: "NUNCA_BAJA" } }, "%"),
    linea("no-perder", { precio: "1303", distanciaPct: "0.230769" }),
    linea("ganancia-real", { aplica: false, nota: "NO_APLICA_EN_COMPRA" }),
    linea("tendencia", { tendencia: "SUBE", media50: "1300", media200: "1268.29", diferenciaPct: "2.5", volatilidadMensualPct: "6.1" }),
    lineaUmbral("puntas", { compra: "1295", venta: "1305", diferencia: "10", medio: "1300", diferenciaPct: "0.76923076923076923077", hora: null }, "%"),
  ]),
  historia: { usados: 3, noVerificados: 1 },
}) as never;
const codigoDe = (f: () => unknown): string => {
  try {
    f();
    return "NO_LANZO";
  } catch (e) {
    return e instanceof ErrorFilaSimulacion ? e.code : `OTRO:${String(e)}`;
  }
};

describe("`acciones` · escribir", () => {
  it.each([["pesos", COP], ["dólares", USD]])("el dividendo en %s con `acciones` se copia y la copia lleva `acciones`", (_n, v) => {
    const s = copiarSenalesDueno(origen(v));
    expect((s.lista[0]!.valor as unknown as { acciones: string }).acciones).toBe("37");
  });
  it.each([["pesos", COP], ["dólares", USD]])("el dividendo en %s SIN `acciones` se rechaza con RangeError", (_n, v) => {
    expect(() => copiarSenalesDueno(origen(sinAcciones(v)))).toThrow(RangeError);
  });
  it("`acciones` con otro tipo (número) se rechaza con RangeError", () => {
    expect(() => copiarSenalesDueno(origen({ ...COP, acciones: 37 }))).toThrow(RangeError);
  });
});

describe("`acciones` · ida y vuelta de la fila v5", () => {
  const tecnica = () => copiarVistaDueno({ tipo: "DUENO", especies: [{ nemotecnico: "FICTICIA-A", cantidadAntes: "1", cantidadDespues: "2" }], valorOrden: "$ 1", comision: { fuente: "TARIFA", valor: "$ 1", texto: "t" }, notas: [], decision: { sinCifras: "NO_CALCULADA" }, condiciones: "c" } as never);
  const versiones = () => copiarVersionesDueno({ ...versionesDeDueno({ instanteCalculo: new Date("2027-03-02T15:26:40.000Z"), hoy: new Date("2027-03-02T00:00:00Z"), cierre: null, tarifas: {}, semilla: 1, trayectorias: 2 }, null) }, FILA_UMBRALES);
  const partes = (dividendo: unknown) => ({
    entradas: copiarEntradasDueno(entradasFicticias(null), FILA_UMBRALES), precio: copiarPrecioDueno(precioFicticio()), versiones: versiones(),
    resultado: copiarResultadoDueno({ tecnica: tecnica(), decisionEnviada: true, decisionNoEnviada: null, degradadas: [], senales: copiarSenalesDueno(origen(dividendo)) } as never),
  });
  it.each([["pesos", COP], ["dólares", USD]])("el dividendo en %s: lo que escribe `armarFilaDueno` lo lee `leerFilaGuardada` igual, con `acciones`", (_n, v) => {
    const fila = armarFilaDueno(partes(v));
    const leida = leerFilaGuardada({ ...fila, id: "x", numero: "SIM-000001", creadaEn: "2027-03-02T15:26:40.000Z", usuarioId: "u-ficticio" });
    expect(leida.senales.tipo).toBe("CON_SENALES");
    if (leida.senales.tipo === "CON_SENALES") expect(leida.senales.lista[0]!.valor).toEqual(v);
  });
});

describe("`acciones` · leer", () => {
  const conDividendo = (valor: unknown) => {
    const f = filaConSenales();
    f.resultado.senales.lista[0] = { clave: "dividendo", estado: "INFORMATIVA", valor: copiaJson(valor), umbral: null, motivoSinDato: null };
    return f;
  };
  it("CONTROL: la v5 con un dividendo con `acciones` se lee", () => {
    expect(codigoDe(() => leerFilaGuardada(conDividendo(COP)))).toBe("NO_LANZO");
  });
  it.each([["pesos", COP], ["dólares", USD]])("una v5 con el dividendo en %s SIN `acciones` da FORMA", (_n, v) => {
    expect(codigoDe(() => leerFilaGuardada(conDividendo(sinAcciones(v))))).toBe("FORMA");
  });
  it("una v5 con `acciones` numérico da FORMA", () => {
    expect(codigoDe(() => leerFilaGuardada(conDividendo({ ...COP, acciones: 37 })))).toBe("FORMA");
  });
});
