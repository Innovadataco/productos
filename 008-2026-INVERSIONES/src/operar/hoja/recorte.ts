/**
 * La historia de la hoja recortada a lo que lee `leerEntradas` (src/proyecciones/leer.ts): los últimos ANIOS_HISTORIA_MAX años.
 * `leerEntradasDeEspecie` trae la historia DESDE EL PRIMER CIERRE (la gráfica de «Todo» la necesita); las proyecciones de la hoja
 * deben salir con la misma historia que el motor de /operar, así que la recortan con esta función. Puro; no cambia lo recibido.
 * - Los cierres (de la acción y de los destinos de sus escisiones) y los valores de unidad desde `inicioDeLaHistoria(hoy)`, inclusive.
 * - Los dividendos pagados desde ese día y los decretos con pago desde diez días antes (VENTANA_PAGO_DESPUES_DIAS: el pago de Trii
 *   que cruza un decreto llega hasta diez días después de su pago), el mismo rango de `rangoDeDecretos`.
 * - Los movimientos de la tenencia NO se recortan: `leerHistoria` tampoco, y sin ellos la cantidad no cuadra.
 */
import { VENTANA_PAGO_DESPUES_DIAS } from "../../datos-oficiales/decretos/ventana";
import { sumarDias } from "../../plan/fechas";
import { inicioDeLaHistoria } from "../../proyecciones/metodo";
import type { Cierre, EntradasProyeccion, PosicionEntrada } from "../../proyecciones/tipos";

/** Devuelve la misma lista si nada cae fuera (para no copiar de más y poder comparar por referencia). */
function desdeEl<T>(filas: readonly T[], dia: (f: T) => Date, desde: Date): readonly T[] {
  const dentro = filas.filter((f) => dia(f).getTime() >= desde.getTime());
  return dentro.length === filas.length ? filas : dentro;
}

function recortarPosicion(p: PosicionEntrada, desde: Date): PosicionEntrada {
  if (p.tipo === "FONDO") {
    const valores = desdeEl(p.valores, (v) => v.dia, desde);
    return valores === p.valores ? p : { ...p, valores };
  }
  const cierres = desdeEl(p.cierres, (c) => c.dia, desde);
  const dividendos = desdeEl(p.dividendos, (d) => d.fechaPago, desde);
  const decretos = desdeEl(p.decretos, (d) => d.fechaPago, sumarDias(desde, -VENTANA_PAGO_DESPUES_DIAS));
  return cierres === p.cierres && dividendos === p.dividendos && decretos === p.decretos ? p : { ...p, cierres, dividendos, decretos };
}

export function recortarHistoria(e: EntradasProyeccion): EntradasProyeccion {
  const desde = inicioDeLaHistoria(e.hoy);
  const posiciones = e.posiciones.map((p) => recortarPosicion(p, desde));
  const destinos = Object.entries(e.cierresDestino).map(([id, cs]): [string, readonly Cierre[]] => [id, desdeEl(cs, (c) => c.dia, desde)]);
  const igual = posiciones.every((p, i) => p === e.posiciones[i]) && destinos.every(([id, cs]) => cs === e.cierresDestino[id]);
  return igual ? e : { ...e, posiciones, cierresDestino: Object.fromEntries(destinos) };
}
