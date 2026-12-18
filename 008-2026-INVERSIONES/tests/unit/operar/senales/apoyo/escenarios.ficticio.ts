/**
 * Apoyo de las pruebas de la señal 8 (escenarios). Todo INVENTADO (FICTICIA-*, 2019-2021): ninguna cifra sale de una base.
 * - `escenariosFabricados`: un `EscenariosEspecie` en OK con los precios de cada plazo escritos a mano, para cuentas que se verifican a mano.
 * - `escenariosReales`: el motor de verdad (`escenariosEspecie`) sobre una serie inventada, con la semilla que se pida, también con 0 acciones.
 */
import { Prisma } from "@prisma/client";
import { escenariosEspecie, HORIZONTES_DECISION, type AbanicoPrecio, type EntradaEscenariosEspecie, type EscenariosEspecie } from "@/operar/decision/escenarios-especie";
import { PARAMETROS_ESPECIE } from "@/operar/practico/proyeccion";
import { validarParametros } from "@/proyecciones/parametros";
import type { AccionEntrada } from "@/proyecciones/tipos";
import { diasHabiles, portafolio, retornosRepetidos, serieDeRetornos } from "../../../analisis/fixtures/portafolio.ficticio";

export const D = (v: Prisma.Decimal.Value): Prisma.Decimal => new Prisma.Decimal(v);

export type PreciosPorPlazo = Readonly<Record<(typeof HORIZONTES_DECISION)[number], readonly number[]>>;

/** El abanico de relleno: la señal 8 NO lo lee (D3: sin p50 ni p95), así que cualquier valor sirve; aquí, mínimo, mitad y máximo. */
function abanicoDe(precios: readonly number[]): AbanicoPrecio {
  const orden = [...precios].sort((a, b) => a - b);
  return { p5: orden[0]!, p50: orden[Math.floor(orden.length / 2)]!, p95: orden[orden.length - 1]! };
}

/** Los precios de cada trayectoria a 1, 3, 6 y 12 meses, tal cual (el motor los entrega SIN ordenar). */
export function escenariosFabricados(porPlazo: PreciosPorPlazo, referencia = 1000, dias = 520): Extract<EscenariosEspecie, { estado: "OK" }> {
  const precios = new Map(HORIZONTES_DECISION.map((m) => [m, Float64Array.from(porPlazo[m])] as const));
  const abanicos = new Map(HORIZONTES_DECISION.map((m) => [m, abanicoDe(porPlazo[m])] as const));
  return { estado: "OK", referencia, precios, abanicos, dias };
}

/** n precios: 2 bajos (`bajo1` y `bajo2`), `intermedios` de 1.290 y `arriba` valores de `valorArriba`; el orden queda revuelto de forma fija (rotado 7 lugares). */
export function preciosDe(n: number, bajo1: number, bajo2: number, arriba: number, valorArriba: number | readonly number[] = 1400): number[] {
  const altos = Array.isArray(valorArriba) ? [...valorArriba] : Array.from({ length: arriba }, () => valorArriba as number);
  if (altos.length !== arriba) throw new Error("valorArriba no coincide con arriba");
  const lista = [bajo1, bajo2, ...Array.from({ length: n - 2 - arriba }, () => 1290), ...altos];
  if (lista.length !== n) throw new Error("n no cuadra");
  return [...lista.slice(7), ...lista.slice(0, 7)];
}

/** La entrada del motor sobre una serie inventada de `dias` días hábiles; `cantidad` 0 = la especie no se tiene. */
export function entradaReal(o: { readonly cantidad?: number; readonly dias?: number; readonly semilla?: number; readonly trayectorias?: number } = {}): EntradaEscenariosEspecie {
  const { cantidad = 0, dias = 300, semilla = 46133, trayectorias = 200 } = o;
  const v = validarParametros({ ...PARAMETROS_ESPECIE, trayectorias, semilla });
  if (!v.ok) throw new Error("parámetros inválidos");
  const fechas = diasHabiles("2019-01-02", dias);
  const cierres = serieDeRetornos(fechas, 1237.4, retornosRepetidos(dias - 1));
  const e = portafolio([{ id: "FICTICIA-E8", cantidad, cierres }], {});
  const accion = e.historia.posiciones.find((p): p is AccionEntrada => p.tipo === "ACCION")!;
  return { historia: e.historia, accion, referencia: 1300, parametros: v.valor };
}

/** El motor real (`escenariosEspecie`) sobre esa serie. */
export const escenariosReales = (o: Parameters<typeof entradaReal>[0] = {}): EscenariosEspecie => escenariosEspecie(entradaReal(o));
