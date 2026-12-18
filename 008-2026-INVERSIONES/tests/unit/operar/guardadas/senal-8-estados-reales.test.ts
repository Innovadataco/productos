// E3b (b) · B6a · LA RED DE LOS VALIDADORES: todo estado de la señal 8 que el dominio produce de verdad, en COMPRA y en VENTA, pasa por los validadores REALES (el ensamblado `senalesDelDueno` con sus constructores y
// `copiarSenalesDueno`, `valorCumpleForma`, el escritor `armarFilaDueno`, el lector `leerFilaGuardada`/`leerSenalesGuardadas` con su `validarSenales`), SIN filtrar ni reparar nada, y TODO se acepta.
// Es la prueba que impide que un validador más estricto (B6a: T2 invariantes de plazos, T1-lado cruce del lado, T4, T6) rechace una fila válida. Debe seguir VERDE después de cada cambio de un validador.
// Los estados salen de corridas REALES del motor (`escenariosEspecie` sobre una serie inventada) y de los motivos que el dominio emite: OK a los 4 plazos; 12 meses INSUFICIENTE (250 a 499 cierres); SIN_DATO con cada uno de los 5 motivos.
// «6 y 12 INSUFICIENTE» NO lo produce el dominio con las constantes de hoy (los mínimos de 1, 3 y 6 meses son iguales, 250: si el 3 alcanza, el 6 también); se prueba aparte con una tabla de mínimos HIPOTÉTICA (`vi.doMock`),
// para que un cambio futuro de los mínimos no choque con un validador demasiado estricto. Datos FICTICIOS.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const proximosPorMonedaDeEspecieEnFoto = vi.hoisted(() => vi.fn());
const leerCierresDeSenales = vi.hoisted(() => vi.fn());
const leerCierresDeLaVentana = vi.hoisted(() => vi.fn());
vi.mock("@/datos-oficiales/decretos/leer", () => ({ proximosPorMonedaDeEspecieEnFoto }));
vi.mock("@/operar/senales-servidor/leer-historia", () => ({ leerCierresDeSenales }));
vi.mock("@/operar/senales-servidor/leer-ventana-historia", () => ({ leerCierresDeLaVentana }));

import { copiarEntradasDueno, copiarPrecioDueno, copiarResultadoDueno, copiarSenalesDueno, copiarVersionesDueno, copiarVistaDueno } from "@/operar/guardadas/dto-dueno";
import { armarFilaDueno } from "@/operar/guardadas/fila";
import { valorCumpleForma } from "@/operar/guardadas/formas-valor";
import { huellaSimulacion } from "@/operar/guardadas/huella";
import { leerFilaGuardada, leerSenalesGuardadas } from "@/operar/guardadas/senales-guardadas";
import { versionesDeDueno } from "@/operar/guardadas/versiones";
import { senalesDelDueno, type EntradaSenalesDueno } from "@/operar/senales-servidor/ensamblar";
import type { CorridaEscenarios } from "@/operar/senales/escenarios";
import type { CierreDelDia } from "@/operar/senales/tendencia";
import { filaDelLector } from "../senales/apoyo/lector-umbrales.ficticio";
import { escenariosReales } from "../senales/apoyo/escenarios.ficticio";
import { D, dosLados } from "../senales/apoyo/tarifas.ficticio";
import { entradasFicticias, precioFicticio } from "./apoyo/fila.ficticio";
import { UMBRALES_FICTICIOS } from "./apoyo/fila-v6.ficticio";
import { CLAVE_MARCA, filaV7, VALOR_MARCA } from "./apoyo/fila-v7.ficticio";

type Lado = "COMPRA" | "VENTA";
type Copia = Awaited<ReturnType<typeof senalesDelDueno>>;
const LADOS: readonly Lado[] = ["COMPRA", "VENTA"];
const DIA_MS = 86_400_000;
const HOY = new Date("2026-12-07T00:00:00Z");
const dec = (n: number) => ({ toNumber: () => n });
const FILA_BD = { id: "umbrales-ficticio-7", version: 7, dividendoDiasAviso: 15, comisionPctAviso: dec(1), historiaDistanciaPctAviso: dec(10), puntasDiferenciaPctAviso: dec(2), puntasBandaPct: dec(1), puntasBandaToleranciaPct: dec(0.5) };
const txCon = () => ({ umbralSenalVersion: { findFirst: async () => FILA_BD } }) as never;
const cierre = (atras: number): CierreDelDia => ({ dia: new Date(HOY.getTime() - atras * DIA_MS).toISOString().slice(0, 10), precio: D(150) });

beforeEach(() => {
  proximosPorMonedaDeEspecieEnFoto.mockReset().mockResolvedValue({ pesos: [], usd: [] });
  leerCierresDeSenales.mockReset().mockResolvedValue({ cierres: [], noVerificados: 0 });
  leerCierresDeLaVentana.mockReset().mockResolvedValue(Array.from({ length: 231 }, (_, a) => cierre(a)).reverse());
});

// ---------------------------------------------------------------- las corridas reales
/** Los cierres que usó el motor (como `cierresDelMotor` de corrida-escenarios.ts): sus días; 0 sin cierres. */
const corridaDe = (escenarios: ReturnType<typeof escenariosReales>): CorridaEscenarios => ({ estado: "CORRIDA", escenarios, cierres: escenarios.estado === "SIN_CIERRES" ? 0 : escenarios.dias });
const real = (dias: number) => corridaDe(escenariosReales({ cantidad: 0, dias }));

interface Caso {
  readonly nombre: string;
  readonly corrida: CorridaEscenarios;
  /** El motivo o los estados que se esperan (para que la prueba no sea vacua: el dominio dijo lo que se quería probar). */
  readonly espera: { readonly estado: "INFORMATIVA"; readonly plazos: readonly string[] } | { readonly estado: "SIN_DATO"; readonly motivo: string };
  readonly sinTarifas?: boolean;
}
const CASOS: readonly Caso[] = [
  { nombre: "OK a los 4 plazos (520 cierres reales)", corrida: real(520), espera: { estado: "INFORMATIVA", plazos: ["OK", "OK", "OK", "OK"] } },
  { nombre: "OK a los 4 plazos justo en el mínimo de 12 meses (500 cierres reales)", corrida: real(500), espera: { estado: "INFORMATIVA", plazos: ["OK", "OK", "OK", "OK"] } },
  { nombre: "12 meses INSUFICIENTE (300 cierres reales)", corrida: real(300), espera: { estado: "INFORMATIVA", plazos: ["OK", "OK", "OK", "INSUFICIENTE"] } },
  { nombre: "12 meses INSUFICIENTE con 499 cierres reales (el borde)", corrida: real(499), espera: { estado: "INFORMATIVA", plazos: ["OK", "OK", "OK", "INSUFICIENTE"] } },
  { nombre: "12 meses INSUFICIENTE con 250 cierres reales (el mínimo de 1, 3 y 6)", corrida: real(250), espera: { estado: "INFORMATIVA", plazos: ["OK", "OK", "OK", "INSUFICIENTE"] } },
  { nombre: "SIN_DATO HISTORIA_INSUFICIENTE (120 cierres reales: el motor dice HISTORIA_CORTA)", corrida: real(120), espera: { estado: "SIN_DATO", motivo: "HISTORIA_INSUFICIENTE" } },
  { nombre: "SIN_DATO HISTORIA_INSUFICIENTE (249 cierres con el motor en OK)", corrida: { estado: "CORRIDA", escenarios: escenariosReales({ cantidad: 0, dias: 520 }), cierres: 249 }, espera: { estado: "SIN_DATO", motivo: "HISTORIA_INSUFICIENTE" } },
  { nombre: "SIN_DATO SIN_CIERRES (la especie no tiene cierres)", corrida: { estado: "CORRIDA", escenarios: { estado: "SIN_CIERRES" }, cierres: 0 }, espera: { estado: "SIN_DATO", motivo: "SIN_CIERRES" } },
  { nombre: "SIN_DATO OCUPADO (el turno de la decisión estaba ocupado)", corrida: { estado: "OCUPADO" }, espera: { estado: "SIN_DATO", motivo: "OCUPADO" } },
  { nombre: "SIN_DATO TARIFA (sin tarifa de venta)", corrida: real(520), sinTarifas: true, espera: { estado: "SIN_DATO", motivo: "TARIFA" } },
  { nombre: "SIN_DATO NO_CALCULADA (el lector o el motor fallaron)", corrida: { estado: "FALLO" }, espera: { estado: "SIN_DATO", motivo: "NO_CALCULADA" } },
];

const entradaDe = (lado: Lado, caso: Pick<Caso, "corrida" | "sinTarifas">): EntradaSenalesDueno => ({
  instrumentoId: "ins-a", nemotecnico: "FICTA", lado, cantidad: 10n, precio: D("150"), tenencia: lado === "VENTA" ? 10n : 0n, hoy: HOY,
  tarifas: caso.sinTarifas === true ? {} : dosLados(), calendario: { noHabiles: new Set<string>(), aniosCubiertos: new Set([2026]) },
  costo: lado === "VENTA" ? { costoConComision: D("1400"), cantidad: 10n } : null, punta: null, corrida: caso.corrida,
});

// ---------------------------------------------------------------- la fila real (escritor y lector) con el lado de la orden que toca
const LADO_ENTRADAS = { COMPRA: "COMPRAR", VENTA: "VENDER" } as const;
const conColor = (l: { readonly estado: string }) => ({ ...l, color: l.estado === "AVISO" ? "ROJO" : "NEUTRO" });
const FILA_MARCADA = await filaDelLector({ ...UMBRALES_FICTICIOS, puntasBandaPct: 1, puntasBandaToleranciaPct: 0.5 });
const BASE_VERSIONES = { instanteCalculo: new Date("2027-03-02T15:26:40.000Z"), hoy: new Date("2027-03-02T00:00:00Z"), cierre: null, tarifas: {}, semilla: 1, trayectorias: 2 };

/** La fila que ESCRIBE `armarFilaDueno` con la copia real de las señales (el lado de la orden de las entradas es el de la 8) y la lectura de esa misma fila. */
function escribirYLeer(lado: Lado, copia: Copia) {
  const base = entradasFicticias(null);
  const entradas = { ...base, lado: LADO_ENTRADAS[lado], recibidas: { ...base.recibidas, lado: LADO_ENTRADAS[lado], [CLAVE_MARCA]: VALOR_MARCA } };
  const fila = armarFilaDueno({
    entradas: copiarEntradasDueno(entradas, FILA_MARCADA),
    precio: copiarPrecioDueno(precioFicticio()),
    versiones: copiarVersionesDueno(versionesDeDueno(BASE_VERSIONES, null), FILA_MARCADA),
    resultado: copiarResultadoDueno({
      tecnica: copiarVistaDueno({ tipo: "DUENO", especies: [{ nemotecnico: "FICTICIA-A", cantidadAntes: "1", cantidadDespues: "2" }], valorOrden: "$ 1", comision: { fuente: "TARIFA", valor: null, texto: "t" }, notas: [], decision: { sinCifras: "PASA_DEL_TOPE" }, condiciones: "c" } as never),
      decisionEnviada: true,
      decisionNoEnviada: null,
      degradadas: [],
      senales: copiarSenalesDueno({ lista: copia.lista.map(conColor), historia: copia.historia } as never),
    }),
  });
  return { fila, leida: leerFilaGuardada({ ...fila, id: "x", numero: "SIM-000001", creadaEn: "2027-03-02T15:26:40.000Z", usuarioId: "u-ficticio" }) };
}

/** La fila v7 de lectura (el apoyo `filaV7`, con la huella recalculada) con la lista real y el lado de la orden de la 8: la que guardó otro proceso y se lee de la base. */
function filaLeidaCon(lado: Lado, copia: Copia) {
  const f = filaV7({ lista: copia.lista });
  f.entradas = { ...f.entradas, lado: LADO_ENTRADAS[lado], recibidas: { ...f.entradas.recibidas, lado: LADO_ENTRADAS[lado] } };
  f.huella = huellaSimulacion({ formato: f.formato, entradas: f.entradas, precio: f.precio, versiones: f.versiones });
  return f;
}

const ocho = (s: Copia) => s.lista.find((l) => l.clave === "escenarios")!;

/** Todo lo que se exige de un estado real: el dominio dijo lo que se quería probar y CADA validador real lo acepta, sin filtrar ni reparar. */
async function aceptaTodo(lado: Lado, caso: Caso, ensamblar: typeof senalesDelDueno = senalesDelDueno): Promise<void> {
  // 1 · el ensamblado real: constructores, `validarSenal` y `copiarSenalesDueno` (lanza si algo no cumple).
  const copia = await ensamblar(txCon(), entradaDe(lado, caso));
  const o = ocho(copia) as unknown as { estado: string; valor: { lado: string; plazos: { estado: string }[] } | null; motivoSinDato: string | null };
  expect(copia.lista.map((l) => l.clave)).toHaveLength(8);
  if (caso.espera.estado === "INFORMATIVA") {
    expect(o.estado).toBe("INFORMATIVA");
    expect(o.valor?.lado).toBe(lado);
    expect(o.valor?.plazos.map((p) => p.estado)).toEqual(caso.espera.plazos);
    // 2 · la tabla de formas del valor (la misma de escribir y de leer), sobre el valor tal cual salió.
    expect(valorCumpleForma("escenarios", o.valor)).toBe(true);
  } else {
    expect(o.estado).toBe("SIN_DATO");
    expect(o.motivoSinDato).toBe(caso.espera.motivo);
  }
  // 3 · el DTO otra vez, sobre la copia ya hecha (la copia de la copia es la copia).
  expect(JSON.stringify(copiarSenalesDueno({ lista: copia.lista.map(conColor), historia: copia.historia } as never))).toBe(JSON.stringify(copia));
  // 4 · el escritor de la fila y su lectura (`validarSenales` de fila.ts por `armarFilaDueno` y por `leerFilaGuardada`).
  const { fila, leida } = escribirYLeer(lado, copia);
  expect(leida.huella).toBe(fila.huella);
  if (leida.senales.tipo !== "CON_SENALES") throw new Error("se esperaban señales");
  expect(leida.senales.lista).toHaveLength(8);
  expect(leida.senales.lista.at(-1)).toMatchObject({ clave: "escenarios", estado: caso.espera.estado });
  // 5 · la fila que otro proceso guardó (el apoyo de lectura) y `leerSenalesGuardadas`, la otra ruta de lectura.
  const guardada = filaLeidaCon(lado, copia);
  expect(() => leerFilaGuardada(guardada)).not.toThrow();
  expect(leerSenalesGuardadas(guardada.resultado, guardada.versiones).tipo).toBe("CON_SENALES");
}

describe.each(LADOS)("la 8 en %s: cada estado que el dominio produce de verdad lo aceptan todos los validadores reales", (lado) => {
  it.each(CASOS.map((c) => [c.nombre, c] as const))("%s", async (_nombre, caso) => {
    await aceptaTodo(lado, caso);
  });
  it("la lista de estados cubre lo pedido: OK a los 4, 12 meses INSUFICIENTE y los 5 motivos de SIN_DATO (control: la prueba no pasa vacía)", () => {
    const estados = new Set(CASOS.map((c) => (c.espera.estado === "INFORMATIVA" ? c.espera.plazos.join("/") : `SIN_DATO:${c.espera.motivo}`)));
    expect([...estados].sort()).toEqual(["OK/OK/OK/INSUFICIENTE", "OK/OK/OK/OK", "SIN_DATO:HISTORIA_INSUFICIENTE", "SIN_DATO:NO_CALCULADA", "SIN_DATO:OCUPADO", "SIN_DATO:SIN_CIERRES", "SIN_DATO:TARIFA"]);
  });
});

describe("los estados reales llegan distintos a la fila: la 8 de compra y la de venta no son la misma (el cruce del lado tiene algo que cruzar)", () => {
  it("con la misma corrida real, el lado de la 8 es el de la orden y las cifras de la venta no son las de la compra", async () => {
    const compra = ocho(await senalesDelDueno(txCon(), entradaDe("COMPRA", { corrida: real(520) }))) as unknown as { valor: { lado: string; referencia: string } };
    const venta = ocho(await senalesDelDueno(txCon(), entradaDe("VENTA", { corrida: real(520) }))) as unknown as { valor: { lado: string; referencia: string } };
    expect([compra.valor.lado, venta.valor.lado]).toEqual(["COMPRA", "VENTA"]);
    expect(compra.valor.referencia).not.toBe(venta.valor.referencia);
  });
});

// ---------------------------------------------------------------- 6 y 12 meses INSUFICIENTE: solo con otra tabla de mínimos (hipotética)
describe.each(LADOS)("la 8 en %s con una tabla de mínimos HIPOTÉTICA (6 meses pide 400): «6 y 12 meses INSUFICIENTE» también lo aceptan los validadores", (lado) => {
  afterEach(() => {
    vi.doUnmock("@/operar/senales/minimo-cierres");
    vi.resetModules();
  });
  it("300 cierres reales: 1 y 3 meses OK, 6 y 12 meses INSUFICIENTE con el mismo `cierres` y sus mínimos (400 y 500)", async () => {
    vi.resetModules();
    vi.doMock("@/operar/senales/minimo-cierres", async (importar) => {
      const origen = await importar<typeof import("@/operar/senales/minimo-cierres")>();
      return { ...origen, MINIMO_CIERRES_ESCENARIOS: Object.freeze({ 1: 250, 3: 250, 6: 400, 12: 500 }) };
    });
    const { senalesDelDueno: ensamblarOtraVez } = await import("@/operar/senales-servidor/ensamblar");
    const caso: Caso = { nombre: "6 y 12", corrida: real(300), espera: { estado: "INFORMATIVA", plazos: ["OK", "OK", "INSUFICIENTE", "INSUFICIENTE"] } };
    await aceptaTodo(lado, caso, ensamblarOtraVez);
    const o = ocho(await ensamblarOtraVez(txCon(), entradaDe(lado, caso))) as unknown as { valor: { plazos: unknown[] } };
    expect(o.valor.plazos.slice(2)).toEqual([
      { meses: 6, estado: "INSUFICIENTE", motivo: "HISTORIA_INSUFICIENTE", cierres: 300, minimo: 400 },
      { meses: 12, estado: "INSUFICIENTE", motivo: "HISTORIA_INSUFICIENTE", cierres: 300, minimo: 500 },
    ]);
  });
});
