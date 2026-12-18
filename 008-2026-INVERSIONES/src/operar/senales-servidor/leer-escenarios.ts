import "server-only";
/**
 * El LECTOR AMPLIADO de la señal 8 · escenarios con la historia (spec §1c:136; E3b (b), B1; decisiones D1 y D9 de Fábrica Inv, 17-12): arma las `EntradasProyeccion` de UNA especie para `escenariosEspecie`, SE TENGA O NO
 * (con 0 acciones la acción entra con cantidad 0: su valor de hoy es 0, no null, y el motor da cifras igual; el camino de hoy, `leerEntradas`, solo trae las especies que se tienen).
 * - Cierres: la serie de E2' (la misma de `leerCierresDeSenales`): Yahoo (la constante de precios/guardar.ts), vigentes, en COP y hasta `hoy`; la ventana es la del MOTOR, 10 años (`inicioDeLaHistoria(hoy)`, inclusive): los
 *   250 cierres son el mínimo de historia de la señal, no su ventana. Se leen los de la especie y los de los destinos de SUS escisiones (el patrón de `proyecciones/leer.ts`, sin tocar `leerHistoria`, que comparten la hoja y las proyecciones).
 * - Escisiones: las propias (como origen o como destino) y las de sus destinos (para ver si son en cadena), hasta hoy; y los días no hábiles del calendario.
 * - Dividendos, decretos y movimientos van VACÍOS: con `reinvertirDividendos: false` (PARAMETROS_ESPECIE) el precio de cada trayectoria no depende de ellos (`proyecciones/simulacion.ts`); una prueba lo fija
 *   (tests/unit/operar/senales-servidor/escenarios-sin-dividendos.test.ts) y otra, de contrato, fija que este lector ni consulta esas tablas. No lee fondos ni órdenes ni lotes: la cantidad la pone quien llama.
 * La única diferencia aceptada con `leerEntradas` es el filtro de moneda COP (D9). Solo lee `precio_cierre`, `evento_corporativo` y `calendario_bvc`: no escribe ni toca nada más. Quien llama lo corre dentro de la foto
 * de solo lectura de sus otras lecturas (o con el cliente), y corre `escenariosEspecie` dentro del turno de las proyecciones.
 */
import type { Prisma } from "@prisma/client";
import { esFechaDeNegocio } from "@/plan/fechas";
import { FUENTE } from "@/precios/guardar";
import { aNumeroExacto } from "@/proyecciones/leer";
import { inicioDeLaHistoria } from "@/proyecciones/metodo";
import type { AccionEntrada, Cierre, EntradasProyeccion } from "@/proyecciones/tipos";

/** Solo lo que el lector usa del cliente: acepta la transacción, el cliente de la foto o un doble de prueba. */
type LectorDeEscenarios = {
  readonly precioCierre: Pick<Prisma.TransactionClient["precioCierre"], "findMany">;
  readonly eventoCorporativo: Pick<Prisma.TransactionClient["eventoCorporativo"], "findMany">;
  readonly calendarioBvc: Pick<Prisma.TransactionClient["calendarioBvc"], "findMany">;
};

/** La especie operada: viva (cantidad > 0) o no (cantidad 0n); `cantidad` es la de hoy, que pone quien llama. */
export interface EspecieDeEscenarios {
  readonly instrumentoId: string;
  readonly nemotecnico: string | null;
  readonly cantidad: bigint;
}

const ESCISION_SELECT = { origenId: true, destinoId: true, fecha: true, razon: true } as const;
const ESCISION_ORDEN = [{ fecha: "asc" }, { origenId: "asc" }, { destinoId: "asc" }] as const;
const mismaEscision = (a: { origenId: string; destinoId: string; fecha: Date }, b: { origenId: string; destinoId: string; fecha: Date }): boolean =>
  a.origenId === b.origenId && a.destinoId === b.destinoId && a.fecha.getTime() === b.fecha.getTime();

/** `hoy`: fecha de negocio en Colombia (medianoche UTC); lo posterior no cuenta. */
export async function leerEntradasDeEscenarios(tx: LectorDeEscenarios, hoy: Date, especie: EspecieDeEscenarios): Promise<EntradasProyeccion> {
  // Sin un id (texto no vacío), el filtro por especie no filtraría y leería todas.
  if (typeof especie !== "object" || especie === null || typeof especie.instrumentoId !== "string" || especie.instrumentoId === "") throw new TypeError("instrumentoId debe ser un texto no vacío.");
  if (!esFechaDeNegocio(hoy)) throw new RangeError("hoy debe ser una fecha de negocio (medianoche UTC).");
  const { instrumentoId } = especie;
  const cantidad = aNumeroExacto(especie.cantidad);
  const propias = await tx.eventoCorporativo.findMany({
    where: { tipo: "ESCISION", fecha: { lte: hoy }, OR: [{ origenId: instrumentoId }, { destinoId: instrumentoId }] },
    select: ESCISION_SELECT,
    orderBy: [...ESCISION_ORDEN],
  });
  const destinos = [...new Set(propias.filter((e) => e.origenId === instrumentoId).map((e) => e.destinoId))];
  // La escisión de un destino hace falta para ver si es en cadena.
  const deLosDestinos = destinos.length === 0 ? [] : await tx.eventoCorporativo.findMany({
    where: { tipo: "ESCISION", fecha: { lte: hoy }, origenId: { in: destinos } },
    select: ESCISION_SELECT,
    orderBy: [...ESCISION_ORDEN],
  });
  const eventos = [...propias, ...deLosDestinos.filter((d) => !propias.some((p) => mismaEscision(p, d)))];
  const noHabiles = await tx.calendarioBvc.findMany({ where: { esHabil: false }, select: { dia: true } });
  // La serie de E2' (Yahoo, vigente, COP, hasta hoy), en la ventana del motor (10 años). Un cierre por día por el índice único vigente; sin `take`: la fecha acota (≈ 2.500 filas por especie).
  const filas = await tx.precioCierre.findMany({
    where: { instrumentoId: { in: [instrumentoId, ...destinos] }, fuente: FUENTE, reemplazadoEn: null, moneda: "COP", fecha: { gte: inicioDeLaHistoria(hoy), lte: hoy } },
    select: { instrumentoId: true, fecha: true, precio: true },
    orderBy: [{ instrumentoId: "asc" }, { fecha: "asc" }],
  });
  const cierresDe = (id: string): Cierre[] => filas.filter((f) => f.instrumentoId === id).map((f) => ({ dia: f.fecha, precio: f.precio.toNumber() }));
  const accion: AccionEntrada = {
    tipo: "ACCION", instrumentoId, nombre: especie.nemotecnico ?? instrumentoId, cantidad, cierres: cierresDe(instrumentoId), dividendos: [], decretos: [], movimientos: [],
  };
  return {
    hoy, posiciones: [accion],
    escisiones: eventos.map((e) => ({ origenId: e.origenId, destinoId: e.destinoId, fecha: e.fecha, razon: e.razon?.toNumber() ?? null })),
    cierresDestino: Object.fromEntries(destinos.map((id) => [id, cierresDe(id)])),
    noHabiles: noHabiles.map((d) => d.dia),
    incompletas: [],
  };
}
