import "server-only";
/**
 * El lector de UNA especie para la hoja de vida de /operar (HOJA-1). Solo lectura, en una sola foto REPEATABLE READ de solo
 * lectura (`enSoloLectura`: la base rechaza cualquier escritura), con `select` explícito: nunca la fila cifrada (`fila_fuente`,
 * su crudo) ni el encargo. Lee SOLO la especie pedida, viva o cerrada:
 * - sus órdenes aprobadas, sus lotes, las asignaciones que la tocan y sus dividendos (fracciones de escisión incluidas);
 * - su posición, de `calcularPosiciones` (src/lotes/posiciones.ts) sobre ESAS filas: lo mismo que `posiciones()` da para ella;
 * - los dos últimos cierres vigentes con la regla del tablero (`unCierrePorDia`: un cierre por día, gana el traído después);
 * - su historia para el motor y las gráficas, con los cierres de Yahoo DESDE EL PRIMERO (`leerEntradasDeEspecie`);
 * - sus eventos corporativos (como origen o destino), los decretos con ex desde hoy (en pesos y, aparte, en USD) y las reglas de la versión vigente del plan.
 * SOLO EL DUEÑO (HOJA-SEC A1): /operar deja entrar a la familia (`exigirSesion`) y la hoja no es suya. `leerEspecie` recibe el usuario de la
 * sesión y, si no es el dueño (`esDueno`: solo el valor exacto DUENO; falla cerrada), da null ANTES de abrir la transacción: ni una
 * consulta. Quien la llama, además, exige al dueño con `exigirDueno()`/`exigirDuenoApi(` (lo cuida un candado sobre src/app).
 * Un id con formato inválido (`esIdDeInstrumento`), que no existe o que no es una acción da null: lo primero, sin consultar.
 */
import { Prisma, type PrismaClient } from "@prisma/client";
import { esDueno } from "../../auth/roles";
import { enSoloLectura } from "../../conciliacion/leer";
import { pagosPendientesPorMonedaDeEspecieEnFoto, proximosPorMonedaDeEspecieEnFoto } from "../../datos-oficiales/decretos/leer";
import { DECRETOS_EN_PESOS } from "../../datos-oficiales/decretos/vigentes";
import type { FilaYahoo } from "../../dividendos/tipos";
import { TOPE_FILAS } from "../../dividendos/tope";
import { costoSinComisionDelLote } from "../../lotes/costo";
import { calcularPosiciones, type AsignacionLeida, type LoteLeido, type VentaLeida } from "../../lotes/posiciones-calculo";
import { esFechaDeNegocio } from "../../plan/fechas";
import { leerDecisionesDeEspecie, leerReglasDeEspecie, leerVersiones } from "../../plan/lectura";
import { leerEntradasDeEspecie } from "../../proyecciones/leer";
import { unCierrePorDia } from "../../tablero/cierres";
import { esIdDeInstrumento } from "./id";
import type { CierreHoja, DatosEspecie, DecretoHoja, OrdenHoja, VersionDeEspecie } from "./tipos";

type Lector = Prisma.TransactionClient;
/** Filas de cierre que se piden para sacar los dos últimos días (varias fuentes el mismo día caben de sobra). */
const CIERRES_A_LEER = 20;
const DIAS_DE_CIERRE = 2;

async function leerOrdenes(tx: Lector, instrumentoId: string): Promise<OrdenHoja[]> {
  const filas = await tx.orden.findMany({
    where: { instrumentoId, estado: "APROBADO", cantidadCompletada: { gt: 0n } },
    select: { id: true, lado: true, fechaOperacion: true, cantidadCompletada: true, precioUnitario: true, totalInvertido: true, comision: true },
    orderBy: [{ fechaOperacion: "asc" }, { id: "asc" }],
  });
  return filas.map((o) => ({ id: o.id, lado: o.lado, fecha: o.fechaOperacion, cantidad: o.cantidadCompletada, precio: o.precioUnitario, totalInvertido: o.totalInvertido, comision: o.comision }));
}

async function leerUltimosCierres(tx: Lector, instrumentoId: string): Promise<CierreHoja[]> {
  const filas = await tx.precioCierre.findMany({
    where: { instrumentoId, reemplazadoEn: null },
    select: { id: true, instrumentoId: true, fecha: true, precio: true, estado: true, fuente: true, traidoEn: true },
    orderBy: [{ fecha: "desc" }, { traidoEn: "desc" }, { id: "desc" }],
    take: CIERRES_A_LEER,
  });
  return unCierrePorDia(filas)
    .reverse()
    .slice(0, DIAS_DE_CIERRE)
    .map((c) => ({ fecha: c.fecha, precio: c.precio, fuente: c.fuente, traidoEn: c.traidoEn, verificado: c.estado === "VERIFICADO" }));
}

/** Todos los decretos que cuentan de la especie EN PESOS (vigentes y no anulados: el filtro único; los de USD van aparte), para los controles de D2 y el cruce con Yahoo. */
async function leerDecretos(tx: Lector, instrumentoId: string): Promise<DecretoHoja[]> {
  return tx.dividendoDecretado.findMany({
    where: { instrumentoId, ...DECRETOS_EN_PESOS },
    select: { id: true, instrumentoId: true, tipo: true, cuota: true, valorPorAccion: true, fechaAnuncio: true, fechaEx: true, fechaPago: true, referenciaOficial: true, nota: true, version: true },
    orderBy: [{ fechaPago: "asc" }, { cuota: "asc" }, { id: "asc" }],
    take: TOPE_FILAS,
  });
}

/** Las filas de dividendo_yahoo de la especie (fuente NO oficial). */
async function leerYahoo(tx: Lector, instrumentoId: string): Promise<FilaYahoo[]> {
  return tx.dividendoYahoo.findMany({
    where: { instrumentoId },
    select: { instrumentoId: true, instante: true, valor: true, traidoEn: true },
    orderBy: [{ instante: "desc" }, { traidoEn: "desc" }, { id: "desc" }],
    take: TOPE_FILAS,
  });
}

/** Las versiones del plan que ya rigen (vigentes desde hoy o antes), más viejas primero, con las reglas de la especie de cada una. */
async function leerVersionesDeEspecie(tx: Lector, instrumentoId: string, hoy: Date): Promise<VersionDeEspecie[]> {
  const versiones = (await leerVersiones(tx)).filter((v) => v.vigenteDesde.getTime() <= hoy.getTime()).sort((a, b) => a.version - b.version);
  return Promise.all(versiones.map(async (v) => ({
    version: v.version, vigenteDesde: v.vigenteDesde, motivo: v.motivo, reglas: v.reglas === 0 ? [] : await leerReglasDeEspecie(tx, v.id, instrumentoId),
  })));
}

async function leerEnFoto(tx: Lector, instrumentoId: string, hoy: Date): Promise<DatosEspecie | null> {
  const instrumento = await tx.instrumento.findFirst({ where: { id: instrumentoId, tipo: "ACCION" }, select: { id: true, nemotecnico: true, nombre: true, dominioEmisor: true } });
  if (instrumento === null) return null;
  const [ordenes, lotes, asignaciones, dividendos, eventos, ultimosCierres, proximosDeLasMonedas, pagosPendientesDeLasMonedas, decretos, yahoo, version] = await Promise.all([
    leerOrdenes(tx, instrumentoId),
    tx.lote.findMany({ where: { instrumentoId }, select: { id: true, origen: true, ordenId: true, eventoId: true, fechaCompra: true, cantidad: true, costoTotal: true, comision: true } }),
    tx.asignacionVenta.findMany({
      where: { OR: [{ lote: { instrumentoId } }, { ordenVenta: { instrumentoId } }] },
      select: { ordenVentaId: true, loteId: true, cantidad: true, costoBase: true, lote: { select: { instrumentoId: true } }, ordenVenta: { select: { instrumentoId: true } } },
    }),
    tx.dividendo.findMany({ where: { instrumentoId }, select: { id: true, fechaPago: true, tipo: true, montoNeto: true, eventoId: true }, orderBy: [{ fechaPago: "asc" }, { id: "asc" }] }),
    tx.eventoCorporativo.findMany({
      where: { fecha: { lte: hoy }, OR: [{ origenId: instrumentoId }, { destinoId: instrumentoId }] },
      select: { id: true, tipo: true, fecha: true, origenId: true, destinoId: true, razon: true, origen: { select: { nemotecnico: true } }, destino: { select: { nemotecnico: true } } },
      orderBy: [{ fecha: "asc" }, { id: "asc" }],
    }),
    leerUltimosCierres(tx, instrumentoId),
    proximosPorMonedaDeEspecieEnFoto(tx, hoy, instrumentoId),
    pagosPendientesPorMonedaDeEspecieEnFoto(tx, hoy, instrumentoId),
    leerDecretos(tx, instrumentoId),
    leerYahoo(tx, instrumentoId),
    tx.planVersion.findFirst({ where: { vigenteDesde: { lte: hoy } }, orderBy: { version: "desc" }, select: { id: true, version: true } }),
  ]);
  const reglas = version === null ? [] : await leerReglasDeEspecie(tx, version.id, instrumentoId);
  const versionesPlan = await leerVersionesDeEspecie(tx, instrumentoId, hoy);
  const diario = await leerDecisionesDeEspecie(tx, hoy, instrumentoId);
  // Lo que `posiciones()` lee de todas, aquí de esta sola: sus lotes, sus ventas aprobadas y las asignaciones que la tocan.
  const lotesLeidos = lotes.map((l): LoteLeido => ({ id: l.id, instrumentoId, nemotecnico: instrumento.nemotecnico, fechaCompra: l.fechaCompra, cantidad: l.cantidad, costo: costoSinComisionDelLote(l), comision: l.comision }));
  const ventasLeidas = ordenes.filter((o) => o.lado === "VENTA").map((o): VentaLeida => ({ id: o.id, instrumentoId, fecha: o.fecha, cantidad: o.cantidad }));
  const asignacionesLeidas = asignaciones.map((a): AsignacionLeida => ({
    ventaId: a.ordenVentaId, loteId: a.loteId, cantidad: a.cantidad, costoBase: a.costoBase, especieLote: a.lote.instrumentoId, especieVenta: a.ordenVenta.instrumentoId,
  }));
  const calculadas = calcularPosiciones({ lotes: lotesLeidos, ventas: ventasLeidas, asignaciones: asignacionesLeidas });
  const posicion = calculadas.posiciones.find((p) => p.instrumentoId === instrumentoId) ?? null;
  const incompleta = calculadas.especiesIncompletas.includes(instrumentoId);
  const entradas = await leerEntradasDeEspecie(tx, hoy, { instrumentoId, nemotecnico: instrumento.nemotecnico, cantidad: posicion?.cantidad ?? 0n }, incompleta);
  return {
    hoy, instrumento, incompleta,
    posicion: posicion === null ? null : { cantidad: posicion.cantidad, costoVivo: posicion.costoVivo, costoVivoConComision: posicion.costoVivoConComision, lotesVivos: posicion.lotesVivos },
    ordenes,
    lotes: lotes.map((l) => ({ id: l.id, origen: l.origen, ordenId: l.ordenId, eventoId: l.eventoId, fecha: l.fechaCompra, cantidad: l.cantidad, costo: costoSinComisionDelLote(l) })),
    asignaciones: asignaciones.map((a) => ({ ordenVentaId: a.ordenVentaId, loteId: a.loteId, cantidad: a.cantidad, costoBase: a.costoBase })),
    dividendos,
    eventos: eventos.map((e) => ({
      id: e.id, tipo: e.tipo, fecha: e.fecha, origenId: e.origenId, origenNemotecnico: e.origen.nemotecnico, destinoId: e.destinoId, destinoNemotecnico: e.destino.nemotecnico, razon: e.razon,
    })),
    ultimosCierres, entradas, proximos: proximosDeLasMonedas.pesos, pagosPendientes: pagosPendientesDeLasMonedas.pesos,
    proximosUsd: proximosDeLasMonedas.usd, pagosPendientesUsd: pagosPendientesDeLasMonedas.usd, decretos, yahoo, versionPlan: version?.version ?? null, reglas, versionesPlan,
    decisiones: diario.decisiones, resultadosDecisiones: diario.resultados, decisionesCortadas: diario.truncado,
  };
}

/** El usuario de la sesión: de él solo importa el rol. */
export type UsuarioDeLaHoja = { readonly rol: string };

/** `hoy`: fecha de negocio en Colombia (medianoche UTC). Quien no es el dueño, un id que no existe o que no es una acción dan null. */
export async function leerEspecie(db: PrismaClient, usuario: UsuarioDeLaHoja, instrumentoId: string, hoy: Date): Promise<DatosEspecie | null> {
  if (typeof usuario !== "object" || usuario === null || !esDueno(usuario)) return null;
  if (!esFechaDeNegocio(hoy)) throw new RangeError("hoy debe ser una fecha de negocio (medianoche UTC).");
  if (!esIdDeInstrumento(instrumentoId)) return null;
  return enSoloLectura(db, (tx) => leerEnFoto(tx, instrumentoId, hoy));
}
