/**
 * La simulación del motor (src/operar/simulador) como texto para la pantalla: pesos exactos con `textoPesos`, pesos
 * porcentuales a 2 decimales (mitad hacia arriba, solo para mostrar: el motor no redondea), cantidades con miles y los
 * textos del simulador (comisión, reglas, avisos y errores). Puro.
 */
import { Prisma } from "@prisma/client";
import { cantidadEs } from "@/plan/edicion/formato";
import { DECIMALES_PESO } from "@/operar/analisis/decimales";
import { porcentajeEs } from "@/operar/analisis/texto";
import { precioPrellenable } from "@/operar/pantalla/precio-yahoo";
import { textoAfectacion, textoAviso, textoPesos, textoComision, textoError, textoPesosRedondos, textoRegla, NOTA_CAJA_SIN_COMISION, NOTA_VALORACION } from "@/operar/simulador/textos";
import type { ComisionEstimada, PosicionSimulada, ResultadoSimulacion, Tenencia } from "@/operar/simulador/tipos";
import type { VistaAnalisisSimulacion } from "@/operar/analisis/vista";
import { TEXTOS_SIMULADOR_DUENO as D } from "./textos-simulador-dueno";
import type { VistaPractica } from "./practico/tipos";
import { fecha } from "../tablero/formato";
import { fechaSimulacion } from "@/operar/guardadas/formato";
import type { PrecioUsado } from "@/operar/guardadas/tipos";
import type { EspecieSimulable, FuenteComision, RespuestaFamilia } from "./tipos-simulador";

export const SIN_CIERRE = "sin cierre";
export const SIN_PESO = "—";
export const CAJA_ESCRITA = "Caja de la simulación: el saldo que usted escribió, no la de Acciones & Valores (no se guarda).";
export const CAJA_SIN_CERTIFICACION = "Sin certificación de Acciones & Valores: la caja de antes es 0.";
export const AVISO_CAJA_AV_NEGATIVA = "La caja certificada por Acciones & Valores es negativa y no es su saldo en Trii.";
export const NOTA_VALORACION_CON_PRECIO = "Es el precio de la especie operada; las demás se valoran a su último cierre y la caja se mueve al precio límite de la orden.";
export const NOTA_ESCENARIOS_CON_PRECIO = "Los escenarios a 12 meses parten de la historia de cierres; el precio escrito solo cuenta en el valor de partida si la especie no tiene historia de cierres.";
/** «Valorado con el precio escrito: $ 2.345,5 (trii Pro), no con el cierre del 12-mar-2027.» */
export function textoPrecioEscrito(precio: Prisma.Decimal, cierreFecha: Date | null): string {
  const base = `Valorado con el precio escrito: ${textoPesos(precio)} (trii Pro)`;
  return cierreFecha === null ? `${base}; la especie no tiene cierre guardado.` : `${base}, no con el cierre del ${fecha(cierreFecha.toISOString().slice(0, 10))}.`;
}

/** R5b (D6) · el precio USADO verificado en el servidor (precio-usado.ts) y el instante de la simulación; solo lo recibe la vista del dueño. */
export interface PrecioVerificado {
  readonly precioUsado: PrecioUsado;
  readonly ahora: Date;
}
/** «de las 15:26» si la barra de Yahoo es del día de la simulación (hora de Colombia); si no, «del 25-mar-2027 14:00 COT» (el formato de las condiciones). */
export function cuandoYahoo(instanteBarra: Date, ahora: Date): string {
  const barra = fechaSimulacion(instanteBarra);
  return barra.slice(0, 11) === fechaSimulacion(ahora).slice(0, 11) ? `de las ${barra.slice(12, 17)}` : `del ${barra}`;
}
/** El «cuándo» de la barra de Yahoo verificada, o null si la fuente no es YAHOO o no trae su instante (todo lo demás se rotula como hoy). */
export const cuandoDeLaFuente = (v: PrecioVerificado | null): string | null =>
  v === null || v.precioUsado.fuente !== "YAHOO" || v.precioUsado.instanteBarra === null ? null : cuandoYahoo(new Date(v.precioUsado.instanteBarra), v.ahora);
/** «Valorado con el precio de Yahoo de las 15:26: $ 2.345,5, no con el cierre del 12-mar-2027.» */
export function textoPrecioYahoo(precio: Prisma.Decimal, cuando: string, cierreFecha: Date | null): string {
  const base = `${D.VALORADO_YAHOO} ${cuando}: ${textoPesos(precio)}`;
  return cierreFecha === null ? `${base}; la especie no tiene cierre guardado.` : `${base}, no con el cierre del ${fecha(cierreFecha.toISOString().slice(0, 10))}.`;
}
export const textoCajaCertificada = (dia: string): string => `Caja certificada por Acciones & Valores al ${fecha(dia)}; no es su saldo en Trii.`;

export const FUENTES: Readonly<Record<ComisionEstimada["estado"], FuenteComision>> = { TARIFA: "TARIFA", ESTIMADA: "HISTORIA", SIN_HISTORIA: "SIN_HISTORIA" };

/** «12,34 %», «12,30 %» (siempre dos decimales, como todo peso de /operar), «sin cierre» o «—» si el valor de las acciones es 0. */
export function textoPeso(t: Tenencia): string {
  if (t.valoracion.estado === "SIN_CIERRE") return SIN_CIERRE;
  const p = t.valoracion.pesoPct;
  return p === null ? SIN_PESO : `${porcentajeEs(p.toDecimalPlaces(DECIMALES_PESO, Prisma.Decimal.ROUND_HALF_UP).toFixed(DECIMALES_PESO))} %`;
}

/** El último cierre de la posición como texto: el precio de la ficha (null si el pedido no lo aceptaría) y su día en palabras (null si no se sabe). */
function cierreDe(p: PosicionSimulada): EspecieSimulable["cierre"] {
  if (p.cierre === null) return null;
  const precio = precioPrellenable(p.cierre.precio);
  return precio === null ? null : { precio, fecha: p.cierre.fecha === undefined ? null : fecha(p.cierre.fecha.toISOString().slice(0, 10)) };
}

export const especiesSimulables = (posiciones: readonly PosicionSimulada[]): EspecieSimulable[] =>
  posiciones.map((p) => ({ id: p.instrumentoId, nemotecnico: p.nemotecnico, cantidad: cantidadEs(p.cantidad), cierre: cierreDe(p) }));

/** El precio actual escrito para la especie operada y el día del último cierre con que se habría valorado (null si no tiene). */
export interface PrecioEscrito {
  readonly precio: Prisma.Decimal;
  readonly cierreFecha: Date | null;
}

/** La respuesta de la ruta: la vista o los errores del dueño, ya como texto. `cajaAl` es el corte de la caja (null sin certificación; «ESCRITA» si la escribió el dueño). */
export function aRespuestaSimulacion(
  r: ResultadoSimulacion,
  instrumentoId: string,
  posiciones: readonly PosicionSimulada[],
  cajaAl: Date | null | "ESCRITA",
  analisis: VistaAnalisisSimulacion | null = null,
  precioEscrito: PrecioEscrito | null = null,
  practico: VistaPractica | null = null,
  avisoPunta?: string,
): RespuestaFamilia {
  if (!r.ok) return { ok: false, errores: r.errores.map(textoError) };
  const s = r.simulacion;
  const operada = posiciones.find((p) => p.instrumentoId === instrumentoId)?.nemotecnico ?? "";
  const conComision = s.comision.estado !== "SIN_HISTORIA";
  const notasPrecio = (pe: PrecioEscrito): string[] => [textoPrecioEscrito(pe.precio, pe.cierreFecha), NOTA_VALORACION_CON_PRECIO, NOTA_ESCENARIOS_CON_PRECIO];
  return {
    ok: true,
    vista: {
      especies: s.especies.map((e) => ({
        nemotecnico: e.nemotecnico,
        operada: e.instrumentoId === instrumentoId,
        cantidadAntes: cantidadEs(e.antes.cantidad),
        cantidadDespues: cantidadEs(e.despues.cantidad),
        pesoAntes: textoPeso(e.antes),
        pesoDespues: textoPeso(e.despues),
      })),
      valorOrden: textoPesosRedondos(s.valorOrden),
      comision: { fuente: FUENTES[s.comision.estado], valor: conComision ? textoPesosRedondos(s.comision.valor) : null, texto: textoComision(s.comision) },
      cajaAntes: textoPesosRedondos(s.cajaAntes),
      cajaDespues: textoPesosRedondos(s.cajaDespues),
      cajaFuente: cajaAl === "ESCRITA" ? CAJA_ESCRITA : cajaAl === null ? CAJA_SIN_CERTIFICACION : textoCajaCertificada(cajaAl.toISOString().slice(0, 10)),
      valorAccionesAntes: textoPesosRedondos(s.valorAccionesAntes),
      valorAccionesDespues: textoPesosRedondos(s.valorAccionesDespues),
      reglas: s.reglasAfectadas.map((a) => ({ texto: textoRegla(a.regla, operada), afectaciones: a.afectaciones.map((x) => textoAfectacion(x, a.regla, false)) })),
      avisos: [...(cajaAl !== "ESCRITA" && s.cajaAntes.isNeg() && !s.cajaAntes.isZero() ? [AVISO_CAJA_AV_NEGATIVA] : []), ...s.avisos.map(textoAviso)],
      notas: [...(precioEscrito === null ? [NOTA_VALORACION] : notasPrecio(precioEscrito)), ...(conComision ? [] : [NOTA_CAJA_SIN_COMISION])],
      analisis,
      practico,
      ...(avisoPunta === undefined ? {} : { avisoPunta }),
    },
  };
}
