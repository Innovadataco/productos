/**
 * La vista del riesgo y los puntos para revisar del portafolio en el tablero (BORRADO de /analisis): el análisis del motor
 * (src/analisis/) en texto, ya formateado, sin recalcular nada. Puro. Lo que el motor no calculó se dice en palabras: nunca un 0
 * inventado. Los ids opacos no salen en pantalla: se cruzan con los nombres del tablero. La tabla por especie (peso,
 * rendimientos, volatilidad, caída, dividendo y contribución) ya no está aquí: vive en la hoja de vida de cada acción.
 */
import type { Observacion } from "@/analisis/catalogo";
import type { Analisis, Concentracion, PortafolioConFondo, RiesgoPortafolio } from "@/analisis/tipos";
import { textoAviso } from "@/proyecciones/supuestos";
import { componer } from "../../_comun/fecha-dato/componer";
import type { Procedencia, ProcedenciaCompuesta } from "../../_comun/fecha-dato/tipos";
import { cop, fecha, numero } from "../formato";
import {
  conSigno, NOTA_FONDO, porcentaje, SIN_CAIDA_HISTORICA, SIN_HISTORIA_SUFICIENTE, SIN_VALOR, SIN_VARIACION, textoObservacion, textoUmbral, TITULO_VOLATILIDAD,
} from "./textos";

const UNA_ESPECIE = "una especie";

export interface EntradaRiesgo {
  readonly analisis: Analisis;
  readonly observaciones: readonly Observacion[];
  /** instrumentoId → nemotécnico. */
  readonly nombres: ReadonlyMap<string, string>;
  /** Con qué cierres de las acciones se calculó (día, hora, fuente y días hábiles de atraso). Ausente o vacío: sin fecha que decir. */
  readonly cierres?: readonly Procedencia[];
  /** El fondo FIC: sin valor de unidad hasta hoy (por id) y la procedencia del valor con que se valoró cada uno. Ausente: sin datos del fondo. */
  readonly fondos?: { readonly sinValor: readonly string[]; readonly procedencias: ReadonlyMap<string, Procedencia> };
}

export interface FilaComposicionVista {
  /** «acciones» o el instrumentoId del fondo (llave de la fila; no se pinta). */
  readonly id: string;
  readonly nombre: string;
  readonly valor: string;
  readonly peso: string | null;
  readonly procedencia: Procedencia | null;
}

export interface MatrizVista {
  readonly ids: readonly string[];
  readonly nombres: readonly string[];
  readonly filas: readonly { readonly id: string; readonly nombre: string; readonly celdas: readonly string[] }[];
}

interface EfectoVista {
  readonly id: string;
  readonly nombre: string;
  readonly pesos: string;
  /** null: la especie no tuvo caída en su historia. */
  readonly fraccion: string | null;
}

export interface VistaRiesgo {
  readonly titulos: { readonly volatilidad: string };
  readonly composicion: {
    readonly filas: readonly FilaComposicionVista[];
    readonly total: string | null;
    readonly nota: string;
    readonly sinValor: string | null;
    /** Los cierres de las acciones con que se calculó, por el más viejo; null si no hay ninguno. */
    readonly procedenciaAcciones: ProcedenciaCompuesta | null;
  };
  readonly portafolio: {
    readonly volatilidad: string;
    readonly ventana: string | null;
    readonly cubierta: string | null;
    readonly concentracion: readonly string[];
    readonly matriz: MatrizVista | null;
    readonly efectos: readonly EfectoVista[];
  };
  readonly puntos: readonly { readonly texto: string; readonly umbral: string }[];
  readonly avisos: readonly string[];
}

type Nombre = (id: string | null) => string;

function concentracion(c: Concentracion | null, nombre: Nombre): readonly string[] {
  if (c === null) return ["Sin especies con valor."];
  const tres = c.tresPrimeras.instrumentoIds.map(nombre).join(", ");
  return [
    `${c.especies === 1 ? "1 especie" : `${c.especies} especies`} con valor.`,
    `La de mayor valor, ${nombre(c.primera.instrumentoId)}, pesa ${porcentaje(c.primera.peso)}.`,
    `Las ${c.tresPrimeras.instrumentoIds.length === 1 ? "primera" : `${c.tresPrimeras.instrumentoIds.length} primeras`} (${tres}) pesan ${porcentaje(c.tresPrimeras.peso)}.`,
    `Índice de Herfindahl: ${numero(c.hhi, 2)} (equivale a ${numero(1 / c.hhi, 1)} especies de igual peso).`,
  ];
}

function matriz(r: RiesgoPortafolio, nombre: Nombre): MatrizVista | null {
  if (r.estado !== "CALCULADO") return null;
  const nombres = r.correlacion.ids.map(nombre);
  return {
    ids: r.correlacion.ids,
    nombres,
    filas: r.correlacion.valores.map((fila, i) => ({ id: r.correlacion.ids[i]!, nombre: nombres[i]!, celdas: fila.map((x) => (x === null ? SIN_VARIACION : numero(x, 2))) })),
  };
}

function portafolio(a: Analisis, nombre: Nombre): VistaRiesgo["portafolio"] {
  const r = a.riesgo;
  const efectos = a.especies.flatMap((e): EfectoVista[] => {
    if (e.efectoCaida === null) return [];
    const base = { id: e.instrumentoId, nombre: nombre(e.instrumentoId) };
    // Sin caída en la historia el motor da 0: se dice en palabras.
    if (e.efectoCaida.pesos.isZero()) return [{ ...base, pesos: SIN_CAIDA_HISTORICA, fraccion: null }];
    return [{ ...base, pesos: cop(e.efectoCaida.pesos.toNumber(), true), fraccion: conSigno(e.efectoCaida.fraccionPortafolio) }];
  });
  const calculado = r.estado === "CALCULADO";
  return {
    volatilidad: calculado ? porcentaje(r.volatilidadAnual) : SIN_HISTORIA_SUFICIENTE,
    ventana: calculado ? `Ventana común: del ${fecha(r.ventana.desde)} al ${fecha(r.ventana.hasta)} (${r.ventana.ruedas} ruedas).` : null,
    cubierta: calculado ? `Cubre ${porcentaje(r.fraccionCubierta)} del valor de las acciones.` : null,
    concentracion: concentracion(a.concentracion, nombre),
    matriz: matriz(r, nombre),
    efectos,
  };
}

function composicion(a: Analisis, x: EntradaRiesgo, nombre: Nombre): VistaRiesgo["composicion"] {
  const c: PortafolioConFondo | undefined = a.conFondo;
  // Sin la entrada del fondo no hay peso que mostrar (null); con ella, un peso que no se calcula se dice.
  const peso = (p: number | null): string => (p === null ? SIN_VALOR : porcentaje(p));
  const acciones: FilaComposicionVista = { id: "acciones", nombre: "Acciones", valor: cop(a.valorAcciones.toNumber()), peso: c === undefined ? null : peso(c.pesoAcciones), procedencia: null };
  const fondos = (c?.fondos ?? []).map((f): FilaComposicionVista => ({
    id: f.instrumentoId, nombre: nombre(f.instrumentoId), valor: cop(f.valor.toNumber()), peso: peso(f.peso), procedencia: x.fondos?.procedencias.get(f.instrumentoId) ?? null,
  }));
  const sin = x.fondos?.sinValor ?? [];
  const sinValor = sin.length === 0 ? null : `Sin un valor en pesos hasta hoy (no se suman): ${sin.map(nombre).join(" · ")}.`;
  return { filas: [acciones, ...fondos], total: c === undefined ? null : cop(c.valorTotal.toNumber()), nota: NOTA_FONDO, sinValor, procedenciaAcciones: componer(x.cierres ?? []) };
}

export function aVistaRiesgo(x: EntradaRiesgo): VistaRiesgo {
  const a = x.analisis;
  const nombre: Nombre = (id) => (id === null ? UNA_ESPECIE : (x.nombres.get(id) ?? UNA_ESPECIE));
  return {
    titulos: { volatilidad: TITULO_VOLATILIDAD },
    composicion: composicion(a, x, nombre),
    portafolio: portafolio(a, nombre),
    puntos: x.observaciones.map((o) => ({ texto: textoObservacion(o, nombre), umbral: textoUmbral(o.clave) })),
    avisos: a.avisos.map((v) => textoAviso({ ...v, nombre: v.instrumentoId === null ? null : nombre(v.instrumentoId) })),
  };
}
