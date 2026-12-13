// Apoyo INVENTADO de las pruebas de la pantalla de la hoja de vida (H10): una especie FICTICIA con historia, sus cálculos y los
// estados raros. Nada sale de una base. No es una prueba.
import type { Analisis } from "@/analisis/tipos";
import { analizar } from "@/analisis/analizar";
import type { PrecioActualEntrada } from "@/operar/hoja/encabezado";
import { armarEncabezado } from "@/operar/hoja/encabezado";
import { armarProyeccionYRenglon } from "@/operar/hoja/renglones";
import type { CalculoHoja } from "@/app/operar/hoja/vista";
import type { DatosEspecie } from "@/operar/hoja/tipos";
import { accion, dia, diasHabiles, entradas, serieAleatoria } from "../../proyecciones/ficticio";
import { portafolio } from "../../analisis/fixtures/portafolio.ficticio";
import { decretoHoja, D, proximo, regla, cierre, especieViva } from "./ficticio";

export const HOY = dia("2027-06-15");
export const ID = "id-fict-a";
const FESTIVOS = ["2026-05-18", "2026-12-08", "2027-01-11", "2027-05-17"].map(dia);
export const DIAS = diasHabiles("2026-01-05", 360, FESTIVOS);
export const CIERRES = serieAleatoria(DIAS, 100, 7);
const HISTORIA = entradas([accion(ID, 60, CIERRES)], { noHabiles: FESTIVOS, hoy: HOY });

/** Una especie viva con historia larga, un decreto próximo, una regla del plan y un cierre de ayer. */
export function datosCompletos(extra: Partial<DatosEspecie> = {}): DatosEspecie {
  return especieViva({
    entradas: HISTORIA,
    proximos: [proximo({ id: "dec-1", referenciaOficial: "sfc:FICT-1" })],
    decretos: [decretoHoja({ id: "dec-1", referenciaOficial: "sfc:FICT-1" })],
    versionPlan: 3,
    reglas: [regla({ id: "r1", nivel: D(9), condicion: "CIERRE_BAJO", accion: "VENDER" })],
    versionesPlan: [{ version: 3, vigenteDesde: dia("2027-05-01"), motivo: "ajuste ficticio", reglas: [regla({ id: "r1", nivel: D(9) })] }],
    ...extra,
  });
}

/** Una especie sin ningún cierre: no hay historia para proyectar. */
export const datosSinCierres = (): DatosEspecie =>
  datosCompletos({ ultimosCierres: [], entradas: entradas([accion(ID, 60, [])], { hoy: HOY }), proximos: [], decretos: [], reglas: [], versionPlan: null, versionesPlan: [] });

/** Una especie ya vendida por completo: sin posición, con su historial. */
export const datosCerrada = (): DatosEspecie =>
  datosCompletos({
    posicion: null,
    ordenes: [
      { id: "C1", lado: "COMPRA", fecha: dia("2027-01-04"), cantidad: 100n, precio: D(10), totalInvertido: D(1000), comision: D(7) },
      { id: "V1", lado: "VENTA", fecha: dia("2027-03-04"), cantidad: 100n, precio: D(15), totalInvertido: D(1500), comision: D(7) },
    ],
    asignaciones: [{ ordenVentaId: "V1", loteId: "L1", cantidad: 100n, costoBase: D(1000) }],
    dividendos: [], proximos: [], decretos: [], reglas: [], versionPlan: null, versionesPlan: [],
  });

export const YAHOO: PrecioActualEntrada = { precio: D(12.5), hora: "15:30", viejo: false };
export const cierreDeAyer = cierre("2027-06-14", 12);

/** El portafolio de la especie, con 300 ruedas, para el riesgo. */
export function analisisDe(): Analisis {
  const cierres = serieAleatoria(diasHabiles("2026-03-02", 300, FESTIVOS), 100, 11);
  return analizar(portafolio([{ id: ID, cantidad: 60, cierres }], { historia: { noHabiles: FESTIVOS } }));
}

/** Lo que `cargarHoja` arma dentro de su turno: el renglón y el plegable de la proyección, UNA vez, y el riesgo. */
export function calculoDe(datos: DatosEspecie, yahoo: PrecioActualEntrada | null = YAHOO): CalculoHoja {
  const precio = armarEncabezado(datos, yahoo).precio;
  const referencia = precio.tipo === "OK" ? precio.valor.precio : null;
  const { renglon, proyeccion } = armarProyeccionYRenglon(datos, referencia);
  return { tipo: "CALCULADO", renglon, proyeccion, analisis: { tipo: "OK", valor: analisisDe() } };
}
