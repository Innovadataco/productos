// E2' · ayuda de las pruebas existentes de la vista de la decisión (no es una prueba). Desde E2' las cifras de dinero de la zona salen de las SEÑALES (aVistaDecision(r, senales)), no del motor.
// Para que las pruebas de siempre sigan afirmando las MISMAS cifras, aquí se arman las señales 2, 3 y 4 con lo que calculó el motor (la comisión de la orden, el precio de equilibrio, la ganancia
// por lotes): así «Paga», «Recibe», «Para no perder» y «Ganancia real» valen lo que valían. Sin tarifa o con datos insuficientes, esas señales salen SIN_DATO (TARIFA o COSTO), como el motor decía «sin dato».
import { Prisma } from "@prisma/client";
import { aVistaDecision, type VistaDecision } from "@/app/operar/decision/vista";
import type { ResultadoCalculo } from "@/operar/decision/calcular";
import type { SenalesDueno } from "@/operar/guardadas/dto-dueno";
import { senalInformativa, senalSinDato } from "@/operar/senales/construir";
import { senalEscenarios, type CorridaEscenarios, type OrdenEscenarios } from "@/operar/senales/escenarios";
import { D, insumosDelResultado, probabilidadesDelOcho } from "./calculos.ficticio";
import { informativa, sinDato } from "./senales.ficticio";

type Obj = Record<string, unknown>;
const CIEN = 100;
const dec = (v: unknown): Prisma.Decimal => new Prisma.Decimal(String(v));

/**
 * B5 · la señal 8 (v3): el constructor REAL (`senalEscenarios`) sobre los mismos escenarios que usó el motor para `r` y la misma orden, como en el servidor (una sola corrida). Sin tarifa, el motivo es TARIFA (lo dice el
 * constructor); sin los escenarios anotados (un `calcularTodo` directo, sin `calcular`) es NO_CALCULADA y la prueba que lo use lo verá en la línea.
 */
function senal8(r: ResultadoCalculo, s3: Obj | null, tarifa: boolean): Obj {
  const insumos = insumosDelResultado(r);
  if (insumos === undefined) return sinDato("escenarios", "NO_CALCULADA");
  const esc = insumos.escenarios;
  const o = r.orden as unknown as { cantidad: string; precio: string };
  const corrida: CorridaEscenarios = { estado: "CORRIDA", escenarios: esc, cierres: esc.estado === "SIN_CIERRES" ? 0 : esc.dias };
  const tarifas = tarifa ? insumos.tarifas : {};
  const base = { cantidad: BigInt(o.cantidad), precio: D(o.precio), tarifas };
  const eq = r.equilibrio as unknown as Obj;
  const orden: OrdenEscenarios = r.lado === "COMPRAR"
    ? { lado: "COMPRA", ...base, noPerder: s3 !== null && tarifa ? senalInformativa("no-perder", { precio: String(eq.precioEquilibrio), distanciaPct: String((s3.valor as Obj).distanciaPct) }) : senalSinDato("no-perder", "TARIFA") }
    : { lado: "VENTA", ...base };
  const { color: _color, ...dto } = senalEscenarios({ corrida, orden }) as unknown as Obj;
  const porMes = probabilidadesDelOcho(r);
  if (porMes === undefined || dto.estado !== "INFORMATIVA") return dto;
  // `conHorizontes` (M1): las probabilidades de la prueba pasan al % de los plazos con dato de la 8 (2 decimales fijos, como la 8).
  const valor = dto.valor as { plazos: readonly Obj[] };
  return { ...dto, valor: { ...valor, plazos: valor.plazos.map((p) => (p.estado === "OK" && porMes[p.meses as number] !== undefined ? { ...p, probabilidadPct: (porMes[p.meses as number]! * 100).toFixed(2) } : p)) } };
}

/** Las señales 2, 3 y 4 con lo que dijo el motor, y la 8 con sus escenarios (las demás sin dato: no entran en las cifras). Lista de la v3, la que escribe el servidor. */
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
  const lista = [sinDato("dividendo", "SIN_DECRETO"), s2, s3, s4, sinDato("tendencia", "HISTORIA_INSUFICIENTE"), sinDato("puntas", "PUNTAS_NO_ESCRITAS"), senal8(r, r.lado === "COMPRAR" && eqBien ? s3 : null, tarifa)];
  return { version: "senales-v3", lista, historia: { usados: 0, noVerificados: 0 } } as unknown as SenalesDueno;
}

/** `aVistaDecision` con las señales del motor: la llamada de siempre, con la firma de E2'. */
export const vistaDe = (r: ResultadoCalculo): VistaDecision => aVistaDecision(r, senalesDelMotor(r));
