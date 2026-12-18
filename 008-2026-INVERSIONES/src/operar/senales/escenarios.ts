/**
 * Señal 8 · escenarios con la historia (D-039 §1; E3b (b) · B2). Informativa, sin umbral: la probabilidad, a 1, 3, 6 y 12 meses, de estar sobre una referencia
 * y el peor 5 % (la ganancia neta en el percentil 5, el «Escenario malo» del detalle). No decide nada ni recomienda comprar o vender.
 * - COMPRA: la referencia es el PRECIO PARA NO PERDER, el de la señal 3 (se recibe esa señal ya calculada: no se recalcula). Probabilidad = `probabilidadAlcanzar`
 *   y peor 5 % = `gananciaNeta`, ambas de `decision/probabilidad.ts`.
 * - VENTA: la referencia es lo que se recibe HOY (`mantenerContraNetoDeHoy`, `decision/neto-hoy.ts`): probabilidad de recibir MÁS que hoy y peor 5 % de esa diferencia.
 * Función PURA: recibe el `EscenariosEspecie` YA calculado por el motor (aquí no se corre ninguna simulación), la cuenta de cierres que se usaron (para el mínimo por plazo)
 * y la orden. No lee la tenencia: con 0 acciones, la compra de una especie con historia completa trae valor. Determinista: la misma entrada da la misma salida.
 *
 * D2 · el mínimo de historia por plazo es una CONSTANTE de historia (no un umbral editable), PROVISIONAL hasta contar en la base local: 250 cierres hábiles en 1, 3 y 6 meses
 * (el `MINIMO_DIAS` del motor) y 500 en 12 meses. Cada plazo se mira por separado. Si no hay historia para el plazo de 3 meses, la señal entera sale SIN_DATO
 * «HISTORIA_INSUFICIENTE» (la vista principal dirá «sin dato»); si solo falla el de 12, la señal sale con ese plazo INSUFICIENTE y los demás con su dato.
 * D3 · por plazo se guarda SOLO la probabilidad y el peor 5 % (sin p50 ni p95), en texto con decimales FIJOS (nunca `String(number)`, nunca notación científica).
 * D6 · el motivo «OCUPADO»: el turno de la decisión está ocupado o la frecuencia superada; no hay corrida y la señal sale SIN_DATO sin tocar a las otras siete.
 * B3 · D-B3-1 · el motivo «NO_CALCULADA»: el lector o el motor FALLARON (la corrida es `{ estado: "FALLO" }`); la señal sale SIN_DATO, distinta de OCUPADO, y las otras siete siguen. Solo en la lista v3.
 *
 * Precedencia del SIN_DATO (la primera que se cumple): OCUPADO · NO_CALCULADA · SIN_CIERRES (el motor lo dice o hay 0 cierres) · HISTORIA_INSUFICIENTE (el motor dice HISTORIA_CORTA o no
 * alcanza el plazo de 3 meses) · TARIFA (sin tarifa de venta, o sin tarifa en uno de los lados de una compra: la señal 3 sale SIN_DATO). Un defecto de quien llama
 * (orden mal formada, cierres que no son un entero, una señal 3 de otra orden o forjada, trayectorias que faltan) lanza, en cualquier estado salvo OCUPADO y FALLO (que no traen cierres ni trayectorias); la orden se revisa siempre.
 *
 * Cifras: el porcentaje y los pesos van a 2 decimales fijos, redondeo «mitad hacia arriba» (el de Decimal) sobre la cuenta exacta. La probabilidad del motor es un `number`
 * (fracción de trayectorias, k/n): `Decimal` lo toma por su forma decimal más corta (no por la expansión binaria), así que k/n que termina (p. ej. 3/800 = 0,00375) entra exacto y
 * no hay ruido de punto flotante en los bordes del redondeo (una prueba recorre las 801 cuentas de 800 trayectorias). Un cero negativo se escribe «0.00».
 *
 * Está en su archivo: `tipos.ts` y `construir.ts` todavía traen la forma vieja (con p50 y p95, sin OCUPADO). En B4 se mueven allá (ver el informe de B2).
 */
import { Prisma } from "@prisma/client";
import type { EscenariosEspecie } from "@/operar/decision/escenarios-especie";
import { equilibrioDeCompra } from "@/operar/decision/equilibrio";
import { mantenerContraNetoDeHoy } from "@/operar/decision/neto-hoy";
import { gananciaNeta, probabilidadAlcanzar } from "@/operar/decision/probabilidad";
import { desgloseConTarifa } from "@/operar/simulador/tarifa";
import type { TarifaSimulada, TarifasVigentes } from "@/operar/simulador/tipos";
import { aDecimal, CIEN, exigirOrden, validarSenal } from "./construir";
import { PLAZOS_ESCENARIO, type PlazoEscenarioMeses, type SenalNoPerder } from "./tipos";

type Decimal = Prisma.Decimal;

// ---------------------------------------------------------------- constantes de historia (D2)
/** Cierres hábiles mínimos por plazo (PROVISIONALES, D2). No es un umbral editable ni comparte constante con las señales 5 y 6. 250 = el `MINIMO_DIAS` del motor (una prueba lo cruza). */
export const MINIMO_CIERRES_ESCENARIOS: Readonly<Record<PlazoEscenarioMeses, number>> = Object.freeze({ 1: 250, 3: 250, 6: 250, 12: 500 });

/** El plazo con el que se decide si la señal entera tiene dato (la línea principal lo muestra a 3 meses). */
const PLAZO_PRINCIPAL: PlazoEscenarioMeses = 3;

/** Decimales fijos de las cifras (D3). */
export const DECIMALES_PROBABILIDAD_PCT = 2;
export const DECIMALES_PESOS_ESCENARIOS = 2;

// ---------------------------------------------------------------- tipos de la señal (forma D3 y D6)
/** Los motivos de SIN_DATO de la señal 8: los dos que ya trae `tipos.ts`, «OCUPADO» (D6, solo la lista v3), «TARIFA» (propuesta de B2: sin tarifa no hay precio para no perder ni neto de hoy) y «NO_CALCULADA» (B3 · D-B3-1: el lector o el motor fallaron). */
export const MOTIVOS_SIN_DATO_ESCENARIOS = ["HISTORIA_INSUFICIENTE", "SIN_CIERRES", "OCUPADO", "TARIFA", "NO_CALCULADA"] as const;
export type MotivoSinDatoEscenarios = (typeof MOTIVOS_SIN_DATO_ESCENARIOS)[number];

/** Un plazo con su historia: la probabilidad (en %) y el peor 5 % (ganancia neta p5, en pesos), ambos en texto con decimales fijos; o INSUFICIENTE con lo que hay y lo que hace falta. */
export type PlazoEscenarioV3 =
  | { readonly meses: PlazoEscenarioMeses; readonly estado: "OK"; readonly probabilidadPct: string; readonly p5: string }
  | { readonly meses: PlazoEscenarioMeses; readonly estado: "INSUFICIENTE"; readonly motivo: "HISTORIA_INSUFICIENTE"; readonly cierres: number; readonly minimo: number };

export interface ValorEscenariosV3 {
  readonly lado: "COMPRA" | "VENTA";
  /** Compra: el precio para no perder (señal 3). Venta: lo que se recibe hoy (neto de la comisión). En pesos, 2 decimales fijos. */
  readonly referencia: string;
  /** Siempre los 4 plazos, en el orden de `PLAZOS_ESCENARIO`. */
  readonly plazos: readonly PlazoEscenarioV3[];
}

interface SenalEscenariosBase {
  readonly clave: "escenarios";
  readonly color: "NEUTRO";
  readonly umbral: null;
}
export interface SenalEscenariosInformativaV3 extends SenalEscenariosBase {
  readonly estado: "INFORMATIVA";
  readonly valor: ValorEscenariosV3;
  readonly motivoSinDato: null;
}
export interface SenalEscenariosSinDatoV3 extends SenalEscenariosBase {
  readonly estado: "SIN_DATO";
  readonly valor: null;
  readonly motivoSinDato: MotivoSinDatoEscenarios;
}
export type SenalEscenariosV3 = SenalEscenariosInformativaV3 | SenalEscenariosSinDatoV3;

// ---------------------------------------------------------------- entrada
/** Lo que pasó con el motor: corrió (con su resultado y la cuenta de cierres usados), el turno de la decisión estaba ocupado (D6) o el lector o el motor fallaron (B3 · D-B3-1; el error original lo registra quien llama, una sola vez). */
export type CorridaEscenarios =
  | {
      readonly estado: "CORRIDA";
      readonly escenarios: EscenariosEspecie;
      /** Cierres hábiles de la serie que se usó (los de la historia de la especie): un entero no negativo. */
      readonly cierres: number;
    }
  | { readonly estado: "OCUPADO" }
  | { readonly estado: "FALLO" };

/** La orden. En compra, `noPerder` es la señal 3 de ESTA orden, ya calculada: su precio es la referencia. */
export type OrdenEscenarios =
  | { readonly lado: "COMPRA"; readonly cantidad: bigint; readonly precio: Decimal; readonly tarifas: TarifasVigentes; readonly noPerder: SenalNoPerder }
  | { readonly lado: "VENTA"; readonly cantidad: bigint; readonly precio: Decimal; readonly tarifas: TarifasVigentes };

export interface EntradaEscenarios {
  readonly corrida: CorridaEscenarios;
  readonly orden: OrdenEscenarios;
}

// ---------------------------------------------------------------- cifras
const aPesos = (d: Decimal): string => {
  const t = d.toFixed(DECIMALES_PESOS_ESCENARIOS);
  return /^-0\.0+$/.test(t) ? t.slice(1) : t;
};
/** La fracción de trayectorias (number del motor) como % con 2 decimales fijos. */
const aPorcentaje = (fraccion: number): string => new Prisma.Decimal(fraccion).mul(CIEN).toFixed(DECIMALES_PROBABILIDAD_PCT);

// ---------------------------------------------------------------- historia por plazo (D2)
export function historiaAlcanzaParaPlazo(meses: PlazoEscenarioMeses, cierres: number): boolean {
  if (!Object.hasOwn(MINIMO_CIERRES_ESCENARIOS, meses)) throw new RangeError("Escenarios: el plazo debe ser 1, 3, 6 o 12 meses.");
  if (!Number.isInteger(cierres) || cierres < 0) throw new RangeError("Escenarios: los cierres deben ser un entero no negativo.");
  return cierres >= MINIMO_CIERRES_ESCENARIOS[meses];
}

// ---------------------------------------------------------------- emisión
/** Congela a fondo (listas y objetos simples). En B4 estos dos constructores se cambian por `senalInformativa`/`senalSinDato` de construir.ts, para que `validarSenal` los reconozca. */
function congelar<T>(valor: T): T {
  if (typeof valor !== "object" || valor === null || Object.isFrozen(valor)) return valor;
  Object.freeze(valor);
  for (const hijo of Object.values(valor)) congelar(hijo);
  return valor;
}
const informativa = (valor: ValorEscenariosV3): SenalEscenariosInformativaV3 =>
  congelar({ clave: "escenarios", estado: "INFORMATIVA", color: "NEUTRO", valor, umbral: null, motivoSinDato: null });
const sinDato = (motivo: MotivoSinDatoEscenarios): SenalEscenariosSinDatoV3 =>
  congelar({ clave: "escenarios", estado: "SIN_DATO", color: "NEUTRO", valor: null, umbral: null, motivoSinDato: motivo });

// ---------------------------------------------------------------- la orden, ya revisada
type OrdenCompraLista = {
  readonly lado: "COMPRA";
  readonly cantidad: Decimal;
  readonly sEstrella: Decimal;
  readonly costoEntrada: Decimal;
  readonly comisionVenta: (valor: Decimal) => Decimal;
};
type OrdenVentaLista = { readonly lado: "VENTA"; readonly cantidad: bigint; readonly precio: Decimal; readonly tarifaVenta: TarifaSimulada };

/**
 * Revisa la orden (los defectos de quien llama lanzan, en cualquier estado) y la deja lista; "TARIFA" si falta una tarifa. En compra la referencia sale de la señal 3, y esa señal tiene
 * que ser la de ESTA orden: se cruza con `equilibrioDeCompra` (que además da el costo de entrada) y, si no coincide, es un defecto de quien llama.
 */
function prepararOrden(orden: OrdenEscenarios): OrdenCompraLista | OrdenVentaLista | "TARIFA" {
  const { cantidad, precio } = exigirOrden(orden.cantidad, orden.precio);
  if (orden.lado === "VENTA") {
    const tarifaVenta = orden.tarifas.VENTA;
    return tarifaVenta === undefined ? "TARIFA" : { lado: "VENTA", cantidad, precio, tarifaVenta };
  }
  validarSenal(orden.noPerder);
  if (orden.noPerder.clave !== "no-perder") throw new TypeError("Escenarios: la señal de referencia debe ser la 3 (precio para no perder).");
  const tarifaVenta = orden.tarifas.VENTA;
  if (orden.noPerder.estado !== "INFORMATIVA" || tarifaVenta === undefined) return "TARIFA";
  const equilibrio = equilibrioDeCompra({ cantidad, precioCompra: precio }, orden.tarifas);
  if (equilibrio.estado !== "CALCULADO") return "TARIFA";
  const sEstrella = new Prisma.Decimal(orden.noPerder.valor.precio);
  if (!sEstrella.eq(equilibrio.precioEquilibrio)) throw new RangeError("Escenarios: la señal 3 no es la de esta orden.");
  return {
    lado: "COMPRA", cantidad: aDecimal(cantidad), sEstrella, costoEntrada: equilibrio.costoEntrada,
    comisionVenta: (valor) => desgloseConTarifa(valor, tarifaVenta).total,
  };
}

// ---------------------------------------------------------------- las cifras por plazo
type Trayectorias = Extract<EscenariosEspecie, { estado: "OK" }>["precios"];
interface CifrasDelPlazo {
  readonly probabilidadPct: string;
  readonly p5: string;
}
interface CifrasDeLaOrden {
  readonly referencia: string;
  readonly porPlazo: ReadonlyMap<number, CifrasDelPlazo>;
}

function preciosDelPlazo(precios: Trayectorias, meses: PlazoEscenarioMeses): ArrayLike<number> {
  const p = precios.get(meses);
  if (p === undefined || p.length === 0) throw new RangeError(`Escenarios: faltan las trayectorias del plazo de ${meses} meses.`);
  return p;
}

function cifrasDeCompra(o: OrdenCompraLista, precios: Trayectorias, plazos: readonly PlazoEscenarioMeses[]): CifrasDeLaOrden {
  const porPlazo = new Map(plazos.map((meses) => {
    const trayectorias = preciosDelPlazo(precios, meses);
    const { p5 } = gananciaNeta(trayectorias, { cantidad: o.cantidad, costoEntrada: o.costoEntrada, comisionVenta: o.comisionVenta });
    return [meses, { probabilidadPct: aPorcentaje(probabilidadAlcanzar(trayectorias, o.sEstrella)), p5: aPesos(p5) }] as const;
  }));
  return { referencia: aPesos(o.sEstrella), porPlazo };
}

function cifrasDeVenta(o: OrdenVentaLista, precios: Trayectorias, plazos: readonly PlazoEscenarioMeses[]): CifrasDeLaOrden {
  const trayectorias = new Map(plazos.map((meses) => [meses, preciosDelPlazo(precios, meses)] as const));
  const r = mantenerContraNetoDeHoy({ cantidad: o.cantidad, precioLimite: o.precio, tarifaVenta: o.tarifaVenta, trayectorias });
  const porPlazo = new Map(r.horizontes.map((h) => [h.mes, { probabilidadPct: aPorcentaje(h.probabilidad), p5: aPesos(h.ganancia.p5) }] as const));
  return { referencia: aPesos(r.netoHoy), porPlazo };
}

// ---------------------------------------------------------------- la señal
export function senalEscenarios(entrada: EntradaEscenarios): SenalEscenariosV3 {
  const orden = prepararOrden(entrada.orden);
  const { corrida } = entrada;
  if (corrida.estado === "OCUPADO") return sinDato("OCUPADO");
  if (corrida.estado === "FALLO") return sinDato("NO_CALCULADA");
  const { escenarios, cierres } = corrida;
  // `historiaAlcanzaParaPlazo` lanza si `cierres` no es un entero no negativo: se mira antes que el estado del motor.
  const alcanzaElPrincipal = historiaAlcanzaParaPlazo(PLAZO_PRINCIPAL, cierres);
  if (escenarios.estado === "SIN_CIERRES" || cierres === 0) return sinDato("SIN_CIERRES");
  if (escenarios.estado === "HISTORIA_CORTA" || !alcanzaElPrincipal) return sinDato("HISTORIA_INSUFICIENTE");
  if (orden === "TARIFA") return sinDato("TARIFA");

  const conHistoria = PLAZOS_ESCENARIO.filter((meses) => historiaAlcanzaParaPlazo(meses, cierres));
  const { referencia, porPlazo } = orden.lado === "COMPRA" ? cifrasDeCompra(orden, escenarios.precios, conHistoria) : cifrasDeVenta(orden, escenarios.precios, conHistoria);
  const plazos = PLAZOS_ESCENARIO.map((meses): PlazoEscenarioV3 => {
    const cifras = porPlazo.get(meses);
    return cifras === undefined
      ? { meses, estado: "INSUFICIENTE", motivo: "HISTORIA_INSUFICIENTE", cierres, minimo: MINIMO_CIERRES_ESCENARIOS[meses] }
      : { meses, estado: "OK", probabilidadPct: cifras.probabilidadPct, p5: cifras.p5 };
  });
  return informativa({ lado: orden.lado, referencia, plazos });
}
