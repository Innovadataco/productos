// CANDADO de propiedad · D-035 §4 · «NO por regla dura → SIN VEREDICTO → ESPERAR → SÍ»: si el estado del plan trae una regla dura
// (MENOR_QUE_MINIMO o REGLA_CONTRARIA_TOCADA, solas o juntas) el veredicto es SIEMPRE NO, y su motivo es la regla dura; nunca SÍ,
// ESPERAR ni SIN_VEREDICTO. El repo no usa fast-check: barrido determinista y amplio (producto cartesiano, sin azar), contra
// la función pura `veredicto` y contra `calcularTodo`. Control positivo: sin regla dura salen SÍ, ESPERAR y SIN_VEREDICTO y nunca NO.
// Datos inventados (FICT-*), 2027.
import { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { proximos, type DecretoVigente } from "@/datos-oficiales/decretos/proximos";
import { calcularTodo, type EntradaCalcular } from "@/operar/decision/calcular";
import { IMPUESTOS_POR_CONFIRMAR, type EfectoConDecreto, type EfectoDelDividendo } from "@/operar/decision/dividendo";
import { resultadoDeVenta, type TarifasDeLosDosLados } from "@/operar/decision/equilibrio";
import { HORIZONTE_VEREDICTO_MESES } from "@/operar/decision/parametros";
import type { EstadoPlan } from "@/operar/decision/plan";
import type { PlazoMinimo } from "@/operar/decision/plazo";
import type { DecisionProbabilidad } from "@/operar/decision/probabilidad";
import { veredicto, type CodigoVeredicto, type EntradaVeredicto } from "@/operar/decision/veredicto";
import { PARAMETROS_ESPECIE } from "@/operar/practico/proyeccion";
import type { LadoSimulado, OperacionSimulada, ReglaSimulada, TarifaSimulada } from "@/operar/simulador/tipos";
import type { CalendarioBvc } from "@/precios/negociacion";
import { validarParametros } from "@/proyecciones/parametros";
import type { AccionEntrada } from "@/proyecciones/tipos";
import { diasHabiles, portafolio, retornosRepetidos, serieDeRetornos } from "../../analisis/fixtures/portafolio.ficticio";
import { tarifaSimple } from "../tarifa/apoyo/tarifa.ficticio";

const D = (v: string | number) => new Prisma.Decimal(v);
const dia = (iso: string) => new Date(`${iso}T00:00:00Z`);
const LADOS: readonly LadoSimulado[] = ["COMPRAR", "VENDER"];

// ------------------------------------------------------------------------------------------------ planes (estado del plan)
const LIBRE: EstadoPlan = { estado: "EN_REGLA", minimo: { estado: "SIN_MINIMO" }, nivelesNoAlcanzados: [], contrariasTocadas: [], prohibiciones: [] };
const NIVELES: readonly EstadoPlan["nivelesNoAlcanzados"][number][] = [
  { reglaId: "n1", condicion: "CIERRE_SOBRE", nivel: "6125", distanciaPct: "22.5" },
  { reglaId: "n2", condicion: "CIERRE_SOBRE", nivel: "7000", distanciaPct: "40" },
];
const MENORES = (["ESPECIE", "PORTAFOLIO"] as const).map((aplica): EstadoPlan["minimo"] => ({ estado: "MENOR_QUE_MINIMO", aplica, nivel: "90000", reglaId: `m-${aplica}`, excepciones: "POR_VERIFICAR" }));
const CONTRARIAS: readonly EstadoPlan["contrariasTocadas"][number][][] = [
  [{ reglaId: "c1", condicion: "CIERRE_SOBRE", nivel: "4000" }],
  [{ reglaId: "c1", condicion: "CIERRE_BAJO", nivel: "4000" }, { reglaId: "c2", condicion: "CIERRE_SOBRE", nivel: "900" }],
];
type Dura = "MENOR" | "CONTRARIA" | "AMBAS";
const DURAS: readonly Dura[] = ["MENOR", "CONTRARIA", "AMBAS"];

/** Todos los planes con regla dura (cada dura × cada variante × con y sin niveles no alcanzados) y sus gemelos sin ella. */
function planes(): readonly { readonly dura: Dura; readonly conDura: EstadoPlan; readonly sinDura: EstadoPlan }[] {
  const salida: { dura: Dura; conDura: EstadoPlan; sinDura: EstadoPlan }[] = [];
  for (const niveles of [[], [NIVELES[0]!], NIVELES]) {
    for (const dura of DURAS) {
      for (const minimo of dura === "CONTRARIA" ? [LIBRE.minimo] : MENORES) {
        for (const contrarias of dura === "MENOR" ? [[]] : CONTRARIAS) {
          const estado = minimo.estado === "MENOR_QUE_MINIMO" ? "MENOR_QUE_MINIMO" : "REGLA_CONTRARIA_TOCADA";
          salida.push({
            dura,
            conDura: { estado, minimo, nivelesNoAlcanzados: niveles, contrariasTocadas: contrarias, prohibiciones: [] },
            sinDura: { ...LIBRE, estado: niveles.length > 0 ? "NIVEL_NO_ALCANZADO" : "EN_REGLA", nivelesNoAlcanzados: niveles },
          });
        }
      }
    }
  }
  return salida;
}

// ------------------------------------------------------------------------------------------------ función pura `veredicto`
const ok = (p3: number): DecisionProbabilidad => ({
  estado: "OK", referencia: 1000,
  horizontes: [1, 3, 6, 12].map((mes) => ({ mes, probabilidad: mes === HORIZONTE_VEREDICTO_MESES ? p3 : 0, ganancia: { mediana: D(0), p5: D(0), p95: D(0) }, abanico: { p5: 1, p50: 1, p95: 1 } })),
});
const DECISIONES: readonly { readonly sinTarifa: boolean; readonly decision: DecisionProbabilidad | null }[] = [
  ...[0, 0.49, 0.5, 0.51, 1].map((p) => ({ sinTarifa: false, decision: ok(p) })),
  { sinTarifa: false, decision: { estado: "HISTORIA_CORTA", dias: 30 } },
  { sinTarifa: false, decision: { estado: "SIN_CIERRES" } },
  { sinTarifa: true, decision: null },
];
const conDecreto = (c: Partial<EfectoConDecreto>): EfectoDelDividendo => ({
  tipo: "CON_DECRETO", fechaEx: dia("2027-06-16"), fechaPago: dia("2027-06-23"), valorPorAccion: D("2.5"), decretos: [], cobra: "NO_CUMPLE",
  bruto: D(250), equilibrioConDividendo: null, brutoQueDejaDeCobrar: D(250), brutoQuePodriaDejarDeCobrar: null, diasHabilesALaEx: 5,
  exEnDiaNoHabil: false, calendarioCubreLaEx: true, impuestos: IMPUESTOS_POR_CONFIRMAR, otrasCuotas: [], enUsd: [], ...c,
});
const DIVIDENDOS: readonly EfectoDelDividendo[] = [
  { tipo: "SIN_DECRETO" },
  conDecreto({}),
  conDecreto({ cobra: "CUMPLE", brutoQueDejaDeCobrar: null }),
  conDecreto({ cobra: "POR_VERIFICAR", brutoQueDejaDeCobrar: null, brutoQuePodriaDejarDeCobrar: D(250) }),
  conDecreto({ calendarioCubreLaEx: false }),
];
const GANANCIAS: readonly (Prisma.Decimal | null)[] = [D(-100), D(-300), D(0), D(100)];
const UMBRALES: readonly number[] = [0, 0.25, 0.5, 0.75, 1];
const PLAZOS: readonly (PlazoMinimo | null)[] = [null, { estado: "FECHA", horizonteMeses: 3, fecha: "2027-09-09" }, { estado: "NO_VALE_LA_PENA", hastaMeses: 12 }];

interface CasoPuro {
  readonly entrada: (plan: EstadoPlan) => EntradaVeredicto;
  readonly umbral: number;
}
function casosPuros(): readonly CasoPuro[] {
  const casos: CasoPuro[] = [];
  for (const lado of LADOS) {
    for (const { sinTarifa, decision } of DECISIONES) {
      for (const dividendo of DIVIDENDOS) {
        for (const ganancia of lado === "VENDER" ? GANANCIAS : [null]) {
          for (const plazoMinimo of lado === "COMPRAR" ? PLAZOS : [null]) {
            for (const umbral of UMBRALES) {
              casos.push({ umbral, entrada: (plan) => ({ lado, sinTarifa, decision, gananciaRealizada: sinTarifa ? null : ganancia, dividendo, plan, plazoMinimo }) });
            }
          }
        }
      }
    }
  }
  return casos;
}

const motivosEsperados = (plan: EstadoPlan): string[] => [
  ...(plan.minimo.estado === "MENOR_QUE_MINIMO" ? ["MENOR_QUE_MINIMO"] : []),
  ...plan.contrariasTocadas.map(() => "REGLA_CONTRARIA_TOCADA"),
];

describe("candado · regla dura → NO (función pura `veredicto`)", () => {
  const casos = casosPuros();
  const planesDuros = planes();

  it("recorre un barrido amplio (casos × planes con regla dura)", () => {
    expect(casos.length).toBe(1400);
    expect(planesDuros.length).toBe(24);
    expect(casos.length * planesDuros.length).toBe(33_600);
    expect(new Set(planesDuros.map((p) => p.dura))).toEqual(new Set(["MENOR", "CONTRARIA", "AMBAS"]));
  });

  it("con cualquier regla dura el veredicto es NO, con exactamente los motivos de la regla dura, sin espera y sin plazo", () => {
    const fallas: string[] = [];
    for (const caso of casos) {
      for (const { conDura } of planesDuros) {
        const v = veredicto(caso.entrada(conDura), caso.umbral);
        const esperados = motivosEsperados(conDura);
        const motivos = v.motivos.map((m) => m.codigo) as string[];
        if (v.veredicto !== "NO" || motivos.join() !== esperados.join() || v.espera !== null || v.datos.plazoMinimo !== null) {
          fallas.push(`${v.veredicto} [${motivos.join()}] ${JSON.stringify({ ...caso.entrada(conDura), plan: conDura.estado })}`);
          if (fallas.length >= 5) break;
        }
      }
      if (fallas.length >= 5) break;
    }
    expect(fallas).toEqual([]);
  }, TIMEOUT_BARRIDO_MS);

  it("CONTROL POSITIVO · sin regla dura nunca sale NO y salen SÍ, ESPERAR y SIN_VEREDICTO (el barrido sí discrimina)", () => {
    const vistos = new Map<CodigoVeredicto, number>();
    for (const caso of casos) {
      for (const { sinDura } of planesDuros) {
        const codigo = veredicto(caso.entrada(sinDura), caso.umbral).veredicto;
        vistos.set(codigo, (vistos.get(codigo) ?? 0) + 1);
      }
    }
    expect(vistos.get("NO") ?? 0).toBe(0);
    expect(vistos.get("SI") ?? 0).toBeGreaterThan(0);
    expect(vistos.get("ESPERAR") ?? 0).toBeGreaterThan(0);
    expect(vistos.get("SIN_VEREDICTO") ?? 0).toBeGreaterThan(0);
  });
});

// ------------------------------------------------------------------------------------------------ `calcularTodo`
const HOY = dia("2027-06-09");
const CAL_CUBRE: CalendarioBvc = { noHabiles: new Set<string>(), aniosCubiertos: new Set([2027]) };
const CAL_NO_CUBRE: CalendarioBvc = { noHabiles: new Set<string>(), aniosCubiertos: new Set<number>() };
const dosLados = (t: TarifaSimulada): TarifasDeLosDosLados => ({ COMPRA: { ...t, lado: "COMPRA" }, VENTA: { ...t, lado: "VENTA" } });
const TARIFAS: readonly TarifasDeLosDosLados[] = [dosLados(tarifaSimple()), {}];

function escenarios(dias = diasHabiles("2019-01-02", 300), referencia = 1300) {
  const p = validarParametros({ ...PARAMETROS_ESPECIE, trayectorias: 100, semilla: 46133 });
  if (!p.ok) throw new Error("parámetros inválidos");
  const cierres = serieDeRetornos(dias, 1237.4, retornosRepetidos(dias.length - 1));
  const e = portafolio([{ id: "FICT-A", cantidad: 37, cierres }], {});
  const accion = e.historia.posiciones.find((x): x is AccionEntrada => x.tipo === "ACCION")!;
  return { historia: e.historia, accion, referencia, parametros: p.valor };
}
const ESCENARIOS = [
  escenarios(), // probabilidad normal
  escenarios(diasHabiles("2019-01-02", 300), 1), // el precio de referencia es 1: la probabilidad es 0
  escenarios(diasHabiles("2019-01-02", 30)), // historia corta
] as const;

const decreto: DecretoVigente = {
  id: "dec-1", instrumentoId: "ins-a", nemotecnico: "FICTA", tipo: "ORDINARIO", cuota: 1, moneda: "COP", valorPorAccion: D("2.5"), fechaAnuncio: dia("2027-03-17"),
  fechaEx: dia("2027-06-16"), fechaPago: dia("2027-06-23"), referenciaOficial: "sfc:FICT-1", version: 1, vigente: true, anulada: false,
};
const PROXIMOS = [proximos([decreto], new Map(), HOY), proximos([], new Map(), HOY)] as const;

const regla = (c: Partial<ReglaSimulada>): ReglaSimulada => ({
  id: "r", instrumentoId: null, condicion: "MONTO_ORDEN_BAJO", nivel: D(1), accion: "COMPRAR", cantidad: null, plazoHasta: null, detalle: "", ...c,
});
/** Las reglas de cada caso. Mínimo: monto > valor de la orden (37 × 1.300 = 48.100). Contraria: la regla de la OTRA acción cuyo nivel el precio ya tocó. */
const reglaMinimo = (instrumentoId: string | null): ReglaSimulada => regla({ id: "minimo", instrumentoId, condicion: "MONTO_ORDEN_BAJO", nivel: D(10_000_000) });
const reglaContraria = (lado: LadoSimulado): ReglaSimulada =>
  lado === "COMPRAR"
    ? regla({ id: "contraria", instrumentoId: "FICT-A", condicion: "CIERRE_SOBRE", nivel: D(1000), accion: "VENDER" })
    : regla({ id: "contraria", instrumentoId: "FICT-A", condicion: "CIERRE_BAJO", nivel: D(2000), accion: "COMPRAR" });
const reglaNivel = (lado: LadoSimulado): ReglaSimulada => regla({ id: "nivel", instrumentoId: "FICT-A", condicion: "CIERRE_SOBRE", nivel: D(5000), accion: lado });
const reglasDe = (dura: Dura | null, nivel: boolean, ambito: string | null, lado: LadoSimulado): ReglaSimulada[] => [
  ...(dura === "MENOR" || dura === "AMBAS" ? [reglaMinimo(ambito)] : []),
  ...(dura === "CONTRARIA" || dura === "AMBAS" ? [reglaContraria(lado)] : []),
  ...(nivel ? [reglaNivel(lado)] : []),
];

// Lo recibido neto de vender 37 a 1.300 con la tarifa del caso: el costo de los lotes se arma para dar la ganancia pedida.
const NETO_VENTA = dosLados(tarifaSimple());
const GANANCIAS_CALCULAR = ["-300", "-50", "0", "1000"] as const;

/** Las `reglas` se meten en la entrada en tiempo de ejecución (cast): `calcularTodo` ya no las lee, y una implementación que volviera a leerlas haría fallar el barrido. */
function entradaCalcular(lado: LadoSimulado, reglas: ReglaSimulada[], c: { tarifas: TarifasDeLosDosLados; esc: number; prox: number; cal: CalendarioBvc; ganancia: string }): EntradaCalcular {
  const operacion: OperacionSimulada = { instrumentoId: "FICT-A", lado, cantidad: 37n, precioLimite: D(1300) };
  const neto = netoDeVender();
  return {
    operacion, tarifas: c.tarifas, hoy: HOY,
    costoDeLotes: lado === "VENDER" ? neto.sub(c.ganancia) : null, tenenciaActual: 100n, especie: "FICTA", proximos: PROXIMOS[c.prox]!, calendario: c.cal,
    escenarios: ESCENARIOS[c.esc]!, reglas,
  } as unknown as EntradaCalcular;
}
function netoDeVender(): Prisma.Decimal {
  const r = resultadoDeVenta({ cantidad: 37n, precioVenta: D(1300), costoDeLotes: D(1) }, NETO_VENTA);
  if (r.estado !== "CALCULADO") throw new Error("se esperaba CALCULADO");
  return r.recibidoNeto;
}

interface CasoCalcular {
  readonly lado: LadoSimulado;
  readonly tarifas: TarifasDeLosDosLados;
  readonly esc: number;
  readonly prox: number;
  readonly cal: CalendarioBvc;
  readonly ganancia: string;
  readonly nivel: boolean;
  readonly ambito: string | null;
}
function casosCalcular(): readonly CasoCalcular[] {
  const casos: CasoCalcular[] = [];
  for (const lado of LADOS) for (const tarifas of TARIFAS) for (let esc = 0; esc < ESCENARIOS.length; esc++) for (let prox = 0; prox < PROXIMOS.length; prox++)
    for (const cal of [CAL_CUBRE, CAL_NO_CUBRE]) for (const ganancia of lado === "VENDER" ? GANANCIAS_CALCULAR : ["0"]) for (const nivel of [false, true]) for (const ambito of [null, "FICT-A"])
      casos.push({ lado, tarifas, esc, prox, cal, ganancia, nivel, ambito });
  return casos;
}
const correr = (c: CasoCalcular, dura: Dura | null) => calcularTodo(entradaCalcular(c.lado, reglasDe(dura, c.nivel, c.ambito, c.lado), c));
const describir = (c: CasoCalcular, dura: Dura | null): string =>
  `${c.lado} dura=${dura} tarifa=${Object.keys(c.tarifas).length > 0} esc=${c.esc} prox=${c.prox} calCubre=${c.cal === CAL_CUBRE} ganancia=${c.ganancia} nivel=${c.nivel} ambito=${c.ambito}`;

// Barrido determinista (sin azar) de ~1,5 s con carga baja: con la carga alta del equipo pasaba el timeout de 5 s de vitest, y en la CI del 13-12-2026 un it de este barrido tardó 23,0 s y pasó el de 20 s (el archivo entero, 29,4 s).
const TIMEOUT_BARRIDO_MS = 60 * 1000;

describe("candado · D-039 fase 1 · `calcularTodo` ya no mira las reglas del plan: ninguna regla dura mueve el resultado", () => {
  const casos = casosCalcular();

  it("recorre un barrido amplio (casos × 3 reglas duras)", () => {
    expect(casos.length).toBe(480);
    expect(casos.length * DURAS.length).toBe(1440);
  });

  it("con cualquier regla dura (mínimo, contraria o las dos) el resultado es IDÉNTICO al de sin reglas, y no trae veredicto, plan ni plazo mínimo", () => {
    const fallas: string[] = [];
    for (const caso of casos) {
      const sin = correr(caso, null);
      for (const dura of DURAS) {
        const r = correr(caso, dura);
        const trae = ["veredicto", "plan", "plazoMinimo"].filter((k) => k in r);
        if (trae.length > 0 || JSON.stringify(r) !== JSON.stringify(sin)) {
          fallas.push(`${trae.join()} :: ${describir(caso, dura)}`);
          if (fallas.length >= 5) break;
        }
      }
      if (fallas.length >= 5) break;
    }
    expect(fallas).toEqual([]);
  }, TIMEOUT_BARRIDO_MS);

  it("CONTROL POSITIVO · la entrada que recibe calcularTodo SÍ trae reglas con cada regla dura, en todos los casos (el barrido no es vacuo)", () => {
    for (const caso of casos) for (const dura of DURAS) {
      const reglas = (entradaCalcular(caso.lado, reglasDe(dura, caso.nivel, caso.ambito, caso.lado), { tarifas: caso.tarifas, esc: caso.esc, prox: caso.prox, cal: caso.cal, ganancia: caso.ganancia }) as unknown as { reglas: unknown[] }).reglas;
      if (reglas.length < 1) throw new Error(`sin reglas: ${describir(caso, dura)}`);
    }
    expect((entradaCalcular("COMPRAR", reglasDe(null, false, null, "COMPRAR"), { tarifas: TARIFAS[0]!, esc: 0, prox: 0, cal: CAL_CUBRE, ganancia: "0" }) as unknown as { reglas: unknown[] }).reglas).toHaveLength(0);
  }, TIMEOUT_BARRIDO_MS);

  it("CONTROL POSITIVO · el barrido distingue casos: cambiar la tarifa o el costo de los lotes SÍ cambia el resultado", () => {
    const distintos = new Set(casos.map((c) => JSON.stringify(correr(c, null))));
    expect(distintos.size).toBeGreaterThan(20);
  }, TIMEOUT_BARRIDO_MS);
});
