/**
 * Señal 8 · escenarios con la historia (D-039 §1; E3b (b) · B2). Informativa, sin umbral: la probabilidad, a 1, 3, 6 y 12 meses, de estar sobre una referencia
 * y el peor 5 % (la ganancia neta en el percentil 5, el «Escenario malo» del detalle). No decide nada ni recomienda comprar o vender.
 * - COMPRA: la referencia es el PRECIO PARA NO PERDER, el de la señal 3 (se recibe esa señal ya calculada: no se recalcula). Probabilidad = `probabilidadAlcanzar`
 *   y peor 5 % = `gananciaNeta`, ambas de `decision/probabilidad.ts`.
 * - VENTA: la referencia es lo que se recibe HOY («Recibe» de la pantalla: el valor de la orden menos la comisión de la señal 2 a centavos, B5); la probabilidad de recibir MÁS que hoy y el peor 5 % de esa diferencia salen de `mantenerContraNetoDeHoy` (`decision/neto-hoy.ts`).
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
 * alcanza el plazo de 3 meses) · TARIFA (no hay referencia: falta la tarifa de venta, o en una compra la señal 3 sale SIN_DATO —por falta de tarifa en un lado, o CON tarifa: TARIFA_INVIABLE, AJUSTE_NO_CIERRA— o el equilibrio no se calcula). Un defecto de quien llama
 * (orden mal formada, cierres que no son un entero, una señal 3 de otra orden o forjada, trayectorias que faltan) lanza, en cualquier estado salvo OCUPADO y FALLO (que no traen cierres ni trayectorias); la orden se revisa siempre.
 *
 * Cifras: el porcentaje y los pesos van a 2 decimales fijos, redondeo «mitad hacia arriba» (el de Decimal) sobre la cuenta exacta. La probabilidad del motor es un `number`
 * (fracción de trayectorias, k/n): `Decimal` lo toma por su forma decimal más corta (no por la expansión binaria), así que k/n que termina entra exacto y no hay ruido de punto flotante en los bordes del redondeo.
 * En producción n = 2.000 (`TRAYECTORIAS_PANTALLA`, src/app/proyecciones/controles.ts): k/2000 × 100 = k/20 % tiene a lo más 2 decimales y no hay borde de redondeo; el redondeo se prueba con n = 800 (k/8 %, tercer decimal en 5 para k impar:
 * una prueba recorre las 801 cuentas), que sí lo tiene. Un cero negativo se escribe «0.00».
 *
 * B4: los tipos de la 8 (forma D3, motivos) viven en `tipos.ts` (aquí se re-exportan con los nombres de B2) y la señal sale por `senalInformativa`/`senalSinDato` de `construir.ts`, así que `validarSenal` y `invariantesOk` la aceptan
 * como a las demás (INFORMATIVA o SIN_DATO, sin umbral, con el motivo validado contra `MOTIVOS_SIN_DATO`). El mínimo de cierres por plazo vive en `minimo-cierres.ts` (módulo hoja que la pantalla puede importar).
 */
import { Prisma } from "@prisma/client";
import type { EscenariosEspecie } from "@/operar/decision/escenarios-especie";
import { equilibrioDeCompra } from "@/operar/decision/equilibrio";
import { mantenerContraNetoDeHoy } from "@/operar/decision/neto-hoy";
import { gananciaNeta, probabilidadAlcanzar } from "@/operar/decision/probabilidad";
import { desgloseConTarifa } from "@/operar/simulador/tarifa";
import type { TarifaSimulada, TarifasVigentes } from "@/operar/simulador/tipos";
import { aDecimal, CIEN, exigirOrden, senalInformativa, senalSinDato, validarSenal, valorDeLaOrden } from "./construir";
import { MINIMO_CIERRES_ESCENARIOS, PLAZO_PRINCIPAL_ESCENARIOS } from "./minimo-cierres";
import { MOTIVOS_SIN_DATO, PLAZOS_ESCENARIO, type MotivoSinDatoDe, type PlazoEscenarioMeses, type PlazoEscenarioV3, type SenalDe, type SenalNoPerder, type ValorEscenariosV3 } from "./tipos";

type Decimal = Prisma.Decimal;

// ---------------------------------------------------------------- constantes de historia (D2)
// Los cierres hábiles mínimos por plazo (PROVISIONALES, D2) están en `minimo-cierres.ts` (`MINIMO_CIERRES_ESCENARIOS`): una sola definición, módulo hoja.

// El plazo con el que se decide si la señal entera tiene dato (la línea principal lo muestra a 3 meses) es `PLAZO_PRINCIPAL_ESCENARIOS` (`minimo-cierres.ts`): una sola fuente con la pantalla (B6a · T5).

/** Decimales fijos de las cifras (D3). */
export const DECIMALES_PROBABILIDAD_PCT = 2;
export const DECIMALES_PESOS_ESCENARIOS = 2;

// ---------------------------------------------------------------- tipos de la señal (forma D3 y D6; definidos en tipos.ts desde B4)
/** Los motivos de SIN_DATO de la señal 8: los de `MOTIVOS_SIN_DATO.escenarios` (tipos.ts): «HISTORIA_INSUFICIENTE» y «SIN_CIERRES», «OCUPADO» (D6), «TARIFA» (sin tarifa no hay precio para no perder ni neto de hoy) y «NO_CALCULADA» (B3 · D-B3-1: el lector o el motor fallaron). */
export const MOTIVOS_SIN_DATO_ESCENARIOS = MOTIVOS_SIN_DATO.escenarios;
export type MotivoSinDatoEscenarios = MotivoSinDatoDe<"escenarios">;
export type { PlazoEscenarioV3, ValorEscenariosV3 };

/** La señal 8 en sus dos estados válidos (INFORMATIVA con valor, o SIN_DATO con motivo): la unión de `tipos.ts`. */
export type SenalEscenariosV3 = SenalDe<"escenarios">;
export type SenalEscenariosInformativaV3 = Extract<SenalEscenariosV3, { readonly estado: "INFORMATIVA" }>;
export type SenalEscenariosSinDatoV3 = Extract<SenalEscenariosV3, { readonly estado: "SIN_DATO" }>;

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
// La 8 sale por los constructores de `construir.ts` (emitidos y congelados a fondo): `validarSenal` la reconoce y el DTO la copia.
const informativa = (valor: ValorEscenariosV3): SenalEscenariosInformativaV3 => senalInformativa("escenarios", valor);
const sinDato = (motivo: MotivoSinDatoEscenarios): SenalEscenariosSinDatoV3 => senalSinDato("escenarios", motivo);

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
  // B6b · angosta el tipo (`Calculo` trae SIN_TARIFA). Con la señal 3 INFORMATIVA de ESTA orden y sus tarifas no ocurre: la 3 INFORMATIVA ya requirió las dos tarifas (y la de venta se miró arriba), así que `equilibrioDeCompra` da CALCULADO.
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
  // B5 · la referencia es lo que la pantalla llama «Recibe»: el valor de la orden menos la comisión de la señal 2 (su `total`, el de `desgloseConTarifa` sobre el mismo valor de 40 cifras) redondeada a centavos UNA vez. Con el neto exacto
  // (`r.netoHoy`, redondeado al final) a veces difiere en un centavo (doble redondeo) y la pantalla tendría que decir «sin dato». Las probabilidades y el p5 siguen midiéndose contra el neto exacto del motor.
  const valorOrden = valorDeLaOrden(o.cantidad, o.precio);
  const comisionDeLaSenal2 = desgloseConTarifa(valorOrden, o.tarifaVenta).total.toDecimalPlaces(DECIMALES_PESOS_ESCENARIOS, Prisma.Decimal.ROUND_HALF_UP);
  return { referencia: aPesos(valorOrden.sub(comisionDeLaSenal2)), porPlazo };
}

// ---------------------------------------------------------------- la señal
export function senalEscenarios(entrada: EntradaEscenarios): SenalEscenariosV3 {
  const orden = prepararOrden(entrada.orden);
  const { corrida } = entrada;
  if (corrida.estado === "OCUPADO") return sinDato("OCUPADO");
  if (corrida.estado === "FALLO") return sinDato("NO_CALCULADA");
  const { escenarios, cierres } = corrida;
  // `historiaAlcanzaParaPlazo` lanza si `cierres` no es un entero no negativo: se mira antes que el estado del motor.
  const alcanzaElPrincipal = historiaAlcanzaParaPlazo(PLAZO_PRINCIPAL_ESCENARIOS, cierres);
  if (escenarios.estado === "SIN_CIERRES" || cierres === 0) return sinDato("SIN_CIERRES");
  if (escenarios.estado === "HISTORIA_CORTA" || !alcanzaElPrincipal) return sinDato("HISTORIA_INSUFICIENTE");
  if (orden === "TARIFA") return sinDato("TARIFA");

  const conHistoria = PLAZOS_ESCENARIO.filter((meses) => historiaAlcanzaParaPlazo(meses, cierres));
  const { referencia, porPlazo } = orden.lado === "COMPRA" ? cifrasDeCompra(orden, escenarios.precios, conHistoria) : cifrasDeVenta(orden, escenarios.precios, conHistoria);
  const plazos = PLAZOS_ESCENARIO.map((meses): PlazoEscenarioV3 => {
    // B6a · T3 · el plazo se decide por la HISTORIA, no por si hay cifras: con historia y sin cifras es un defecto (del motor o de quien llama), no un plazo «insuficiente» con cierres por encima del mínimo.
    if (!conHistoria.includes(meses)) return { meses, estado: "INSUFICIENTE", motivo: "HISTORIA_INSUFICIENTE", cierres, minimo: MINIMO_CIERRES_ESCENARIOS[meses] };
    const cifras = porPlazo.get(meses);
    if (cifras === undefined) throw new RangeError(`Escenarios: hay historia para el plazo de ${meses} meses y faltan sus cifras.`);
    return { meses, estado: "OK", probabilidadPct: cifras.probabilidadPct, p5: cifras.p5 };
  });
  return informativa({ lado: orden.lado, referencia, plazos });
}
