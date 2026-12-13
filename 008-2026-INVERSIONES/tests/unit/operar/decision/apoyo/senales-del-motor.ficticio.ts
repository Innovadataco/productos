// E2' · ayuda de las pruebas existentes de la vista de la decisión (no es una prueba). Desde E2' las cifras de dinero de la zona salen de las SEÑALES (aVistaDecision(r, senales)), no del motor.
// Para que las pruebas de siempre sigan afirmando las MISMAS cifras, aquí se arman las señales 2, 3 y 4 con lo que calculó el motor (la comisión de la orden, el precio de equilibrio, la ganancia
// por lotes): así «Paga», «Recibe», «Para no perder» y «Ganancia real» valen lo que valían. Sin tarifa o con datos insuficientes, esas señales salen SIN_DATO (TARIFA o COSTO), como el motor decía «sin dato».
import { Prisma } from "@prisma/client";
import { aVistaDecision, type VistaDecision } from "@/app/operar/decision/vista";
import type { ResultadoCalculo } from "@/operar/decision/calcular";
import type { SenalesDueno } from "@/operar/guardadas/dto-dueno";
import { informativa, sinDato } from "./senales.ficticio";

type Obj = Record<string, unknown>;
const CIEN = 100;
const dec = (v: unknown): Prisma.Decimal => new Prisma.Decimal(String(v));

/** Las señales 2, 3 y 4 con lo que dijo el motor (y las demás sin dato: no entran en las cifras). */
export function senalesDelMotor(r: ResultadoCalculo): SenalesDueno {
  const eq = r.equilibrio as unknown as Obj;
  const orden = r.orden as unknown as Obj;
  const v = r.venta as unknown as Obj | null;
  const eqBien = eq.estado === "CALCULADO" && !String(eq.calidad ?? "").startsWith("DATOS");
  const ventaBien = v !== null && v !== undefined && v.estado === "CALCULADO";
  const tarifa = ventaBien || (r.lado === "COMPRAR" && eqBien);
  const comision = r.lado === "COMPRAR"
    ? (eqBien ? dec(eq.comisionCompra) : null)
    : (ventaBien ? dec(orden.valor).sub(dec(v!.recibidoNeto)) : null);
  const valor = dec(orden.valor);
  const s2 = !tarifa || comision === null
    ? sinDato("comision", "TARIFA")
    : informativa("comision", { total: comision.toFixed(), pct: valor.gt(0) ? comision.div(valor).mul(CIEN).toFixed() : "0" });
  const s3 = r.lado === "COMPRAR" && eqBien
    ? informativa("no-perder", { precio: String(eq.precioEquilibrio), distanciaPct: dec(eq.precioEquilibrio).sub(dec(orden.precio)).div(dec(orden.precio)).mul(CIEN).toFixed() })
    : sinDato("no-perder", "TARIFA");
  const s4 = ventaBien
    ? informativa("ganancia-real", { aplica: true, recibeNeto: String(v!.recibidoNeto), costoPromedio: "0", costoDeLoVendido: String(v!.costoDeLotes), ganancia: String(v!.gananciaRealizada) })
    : r.lado === "COMPRAR" ? informativa("ganancia-real", { aplica: false, nota: "NO_APLICA_EN_COMPRA" }) : sinDato("ganancia-real", "TARIFA");
  const lista = [sinDato("dividendo", "SIN_DECRETO"), s2, s3, s4, sinDato("tendencia", "HISTORIA_INSUFICIENTE"), sinDato("puntas", "PUNTAS_NO_ESCRITAS")];
  return { version: "senales-v1", lista, historia: { usados: 0, noVerificados: 0 } } as unknown as SenalesDueno;
}

/** `aVistaDecision` con las señales del motor: la llamada de siempre, con la firma de E2'. */
export const vistaDe = (r: ResultadoCalculo): VistaDecision => aVistaDecision(r, senalesDelMotor(r));
