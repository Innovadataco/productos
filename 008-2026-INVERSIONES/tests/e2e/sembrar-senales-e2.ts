/**
 * Siembra del e2e de las señales del dueño (E2', D-039 fase 2), con Prisma y datos INVENTADOS. La llama el `beforeAll` de zz-operar-senales-e2.spec.ts, no sembrar.ts: sus órdenes
 * las cuentan otras pantallas. Idempotente (un reintento no la repite). Las dos especies quedan en CERO acciones sin ganar ni perder (compra y venta a 1.000, sin comisión): no mueven
 * el tablero ni las cifras de las otras pantallas.
 *  - FICTS · una compra de FICT sin posición: 260 cierres de «yahoo» (los 3 VERIFICADO caen dentro de los últimos 250, así que la tendencia usa 250 y 247 no están verificados) y un
 *    decreto con la fecha ex a 8 días de hoy y $ 12,75 por acción.
 *  - FICTP · un pago por cobrar: compró 10 acciones 30 días atrás, la fecha ex ya pasó (hace 15 días) y el pago sigue pendiente (en 10 días). El e2e simula VENDER las 10. Sin cierres.
 * E3b (a) · A5 · `sembrarSenalesE3b` suma las dos especies de la señal 5 (precio frente a su historia) y de la banda de la 7, también en CERO acciones y con datos inventados:
 *  - FICTG · 364 cierres de «yahoo» dentro de la ventana de 365 días (hoy − 364 a ayer: más que los 200 de la señal 5 y que los 250 de la 6), una rampa de 300 (el mínimo, el más viejo) a 500 (el máximo, el de ayer), y un decreto con la ex a 8 días y $ 6 por acción.
 *    Más atrás, FUERA de la ventana, 36 cierres de extremos que no deben contar: el de hoy − 365 (justo afuera) a $ 900 y los de hoy − 366 a hoy − 400 a $ 100. Si la ventana se corriera un día, el máximo y el mínimo de 52 semanas cambiarían. Con ellos la
 *    especie junta más de 250 días hábiles de cierres, pero su escenario a 3 meses SALE «sin dato» igual: FICTG tiene cantidad 0 y el motor solo lee la historia de las posiciones vivas
 *    (src/operar/pantalla/simular-servidor.ts:200 y :207). El escenario con dato se mide en FICTV (abajo), que tiene los mismos cierres y 10 acciones.
 *    Es barata a propósito: con una acción a $ 488 la comisión mínima ($ 9,17) pasa del 1 % y las cuatro señales con umbral (1, 2, 5 y 7) pueden avisar a la vez.
 *  - FICTQ · solo 2 cierres: la historia es insuficiente para la 5 (menos de 200 cierres en 365 días), la 6 y la 8.
 *  - FICTV (`sembrarSenalesE3bVenta`) · los mismos cierres y decreto de FICTG, pero con 10 acciones vivas: la venta con 4 avisos y el escenario a 3 meses con dato.
 * Los cierres van con la fuente «yahoo» y NO_VERIFICADO salvo tres: el rol de la siembra es el dueño de la tabla y el disparador de verificación no corre para él (como en sembrar.ts).
 */
import { Prisma, type PrismaClient } from "@prisma/client";
import { cifrarCrudo } from "../../src/cifrado/campos";
import { importarArchivoTrii } from "../../src/importacion/trii/importar";
import { construirLotes } from "../../src/lotes/construir";
import { sumarDias } from "../../src/plan/fechas";
import { fechaEnBogota } from "../../src/precios/horario";

export const NEMO_SENALES = "FICTS";
export const NEMO_POR_COBRAR = "FICTP";
/** Cierres sembrados de FICTS (más de 250, para que la ventana de los 250 más nuevos deje fuera a los más viejos). */
export const CIERRES_SEMBRADOS = 260;
/** Los cierres VERIFICADO, por posición del más viejo (1) al más nuevo (260): los tres dentro de la ventana de los 250 más nuevos (posiciones 11 a 260). */
export const POSICIONES_VERIFICADAS: readonly number[] = [100, 150, 200];
export const VENTANA_TENDENCIA = 250;
export const DIAS_A_LA_EX = 8;
/** Los días de hoy al pago del decreto de FICTS: la siembra y el e2e usan esta misma constante. */
export const DIAS_AL_PAGO = 20;
export const DIVIDENDO_POR_ACCION = "12.75";
/** El precio alrededor del cual rondan los cierres de FICTS (así el precio de las pruebas no dispara el aviso del ±20 %). */
const PRECIO_BASE = 1600;

const MES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"] as const;
const ENCABEZADO = "Fecha y hora,Símbolo de la acción,Tipo de orden,Estado,Acciones completadas,Acciones pendientes,Precio por acción,Total invertido,Valor comisión,Total estimado\n";
const CANTIDAD = 10;
const PRECIO_ORDEN = 1000;

/** «3 jun 2024, 10:00 a. m.» (el formato de Trii). */
const fechaTrii = (f: Date, hora: number): string => {
  const h12 = hora % 12 === 0 ? 12 : hora % 12;
  return `${f.getUTCDate()} ${MES[f.getUTCMonth()]} ${f.getUTCFullYear()}, ${h12}:00 ${hora < 12 ? "a. m." : "p. m."}`;
};
const orden = (nemo: string, f: Date, hora: number, lado: "Compra" | "Venta"): string =>
  `"${fechaTrii(f, hora)}",${nemo},${lado},Aprobado,${CANTIDAD},0,${PRECIO_ORDEN}.0,${CANTIDAD * PRECIO_ORDEN}.0,0.0,${CANTIDAD * PRECIO_ORDEN}.0`;

/** Un precio inventado que ronda 1.600, distinto cada día y siempre igual. */
const precioDelDia = (k: number): string => (Math.round((PRECIO_BASE + 40 * Math.sin(k * 0.21) + 10 * Math.sin(k * 0.9)) * 100) / 100).toFixed(2);

/** Un decreto de dividendo inventado, con su carga y su fila fuente (la ex y el pago como fechas ya calculadas). */
async function decretar(db: PrismaClient, duenoId: string, instrumentoId: string, nemo: string, anuncio: Date, ex: Date, pago: Date, valor: string): Promise<void> {
  const carga = await db.cargaArchivo.create({ data: { tipoFuente: "REGISTRO_DECRETOS", nombreArchivo: `decretos-senales-${nemo}.ficticio.csv`, sha256: `s${nemo}`.padEnd(64, "e").slice(0, 64), estado: "CARGADO", cargadoPorId: duenoId } });
  const llave = { tipoFuente: "REGISTRO_DECRETOS" as const, claveNatural: `dvs${nemo}`.toLowerCase().padStart(64, "0"), ocurrencia: 1 };
  const fila = await db.filaFuente.create({ data: { ...llave, primeraCargaId: carga.id, primeraFilaNo: 1, crudo: cifrarCrudo({ especie: nemo, valor }, llave) } });
  await db.dividendoDecretado.create({
    data: { filaFuenteId: fila.id, instrumentoId, tipo: "ORDINARIO", valorPorAccion: valor, fechaAnuncio: anuncio, cuota: 1, fechaEx: ex, fechaPago: pago, referenciaOficial: "https://www.superfinanciera.gov.co/ficticio/decreto-e2e-senales" },
  });
}

export async function sembrarSenalesE2(db: PrismaClient): Promise<void> {
  if ((await db.instrumento.count({ where: { nemotecnico: NEMO_SENALES } })) > 0) return;
  const hoy = fechaEnBogota(new Date());
  const d = (dias: number): Date => sumarDias(hoy, dias);
  const dueno = await db.usuario.findFirstOrThrow({ where: { rol: "DUENO" }, select: { id: true } });

  const filas = [
    orden(NEMO_SENALES, new Date("2024-06-03T00:00:00Z"), 10, "Compra"), orden(NEMO_SENALES, new Date("2024-06-03T00:00:00Z"), 14, "Venta"),
    orden(NEMO_POR_COBRAR, d(-30), 10, "Compra"),
  ];
  const r = await importarArchivoTrii(db, { nombreArchivo: "senales-e2.ficticio.csv", contenido: new TextEncoder().encode(ENCABEZADO + filas.join("\n") + "\n"), usuarioId: dueno.id });
  if (r.estado !== "CARGADO") throw new Error(`senales-e2.ficticio.csv quedó ${r.estado}: ${r.errores.map((e) => e.codigo).join(", ")}`);
  const lotes = await construirLotes(db);
  if (lotes.especiesRechazadas.length > 0) throw new Error("La siembra de las señales no debía rechazar ninguna especie.");

  const { id: senales } = await db.instrumento.findFirstOrThrow({ where: { nemotecnico: NEMO_SENALES }, select: { id: true } });
  const { id: porCobrar } = await db.instrumento.findFirstOrThrow({ where: { nemotecnico: NEMO_POR_COBRAR }, select: { id: true } });

  await db.precioCierre.createMany({
    data: Array.from({ length: CIERRES_SEMBRADOS }, (_, i) => {
      const k = i + 1;
      const fecha = d(-(CIERRES_SEMBRADOS + 1 - k));
      const precio = precioDelDia(k);
      const verificado = POSICIONES_VERIFICADAS.includes(k);
      return {
        instrumentoId: senales, fecha, precio: new Prisma.Decimal(precio), fuente: "yahoo", estado: verificado ? ("VERIFICADO" as const) : ("NO_VERIFICADO" as const),
        ...(verificado ? { fuenteReferencia: `certificacion:${fecha.toISOString().slice(0, 10)}`, precioReferencia: new Prisma.Decimal(precio), desviacionPct: new Prisma.Decimal(0) } : {}),
      };
    }),
  });

  await decretar(db, dueno.id, senales, NEMO_SENALES, d(-3), d(DIAS_A_LA_EX), d(DIAS_AL_PAGO), DIVIDENDO_POR_ACCION);
  await decretar(db, dueno.id, porCobrar, NEMO_POR_COBRAR, d(-40), d(-15), d(10), "30");
}

// ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------
// E3b (a) · A5 · FICTG y FICTQ (señal 5 y banda de la 7)
// ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------
export const NEMO_HISTORIA = "FICTG";
export const NEMO_POCA_HISTORIA = "FICTQ";
/** Los cierres de FICTG DENTRO de la ventana de 365 días, (hoy − 365, hoy]: el día k = 1 es el más viejo (hoy − 364) y k = 364 el de ayer. */
export const CIERRES_HISTORIA = 364;
/** Los cierres de FICTG FUERA de la ventana: el primero es el de hoy − 365 ($ 900, justo afuera) y los demás, de hoy − 366 hacia atrás ($ 100). */
export const CIERRES_FUERA_DE_VENTANA = 36;
export const PRECIO_JUSTO_AFUERA = "900.00";
export const PRECIO_MAS_ATRAS = "100.00";
export const MINIMO_HISTORIA = 300;
export const MAXIMO_HISTORIA = 500;
export const DIVIDENDO_HISTORIA = "6";
/** El cierre de FICTG del día k (1 a 364): una rampa de 300 a 500 con dos decimales; el mínimo es el del día 1 y el máximo el del 364. */
export const cierreDeHistoria = (k: number): number => Math.round((MINIMO_HISTORIA + ((MAXIMO_HISTORIA - MINIMO_HISTORIA) * (k - 1)) / (CIERRES_HISTORIA - 1)) * 100) / 100;
/** La media de los últimos `n` cierres de FICTG (la cuenta de las señales 5 y 6: la media de los n más nuevos). */
export const mediaDeHistoria = (n: number): number => {
  const ultimos = Array.from({ length: n }, (_, i) => cierreDeHistoria(CIERRES_HISTORIA - n + 1 + i));
  return ultimos.reduce((a, b) => a + b, 0) / n;
};
/** Los dos cierres de FICTQ (anteayer y ayer). */
export const CIERRES_POCA_HISTORIA = 2;
const PRECIO_POCA_HISTORIA = "400.00";

/** Los cierres de la historia de FICTG (y de FICTV): los 364 de la ventana, en rampa de 300 a 500, y los 36 de extremos FUERA de ella. */
async function sembrarCierresDeHistoria(db: PrismaClient, instrumentoId: string, d: (dias: number) => Date): Promise<void> {
  await db.precioCierre.createMany({
    data: Array.from({ length: CIERRES_HISTORIA }, (_, i) => {
      const k = i + 1;
      return { instrumentoId, fecha: d(-(CIERRES_HISTORIA + 1 - k)), precio: new Prisma.Decimal(cierreDeHistoria(k).toFixed(2)), fuente: "yahoo", estado: "NO_VERIFICADO" as const };
    }),
  });
  await db.precioCierre.createMany({
    data: Array.from({ length: CIERRES_FUERA_DE_VENTANA }, (_, j) => ({
      instrumentoId, fecha: d(-(CIERRES_HISTORIA + 1 + j)), precio: new Prisma.Decimal(j === 0 ? PRECIO_JUSTO_AFUERA : PRECIO_MAS_ATRAS), fuente: "yahoo", estado: "NO_VERIFICADO" as const,
    })),
  });
}

export async function sembrarSenalesE3b(db: PrismaClient): Promise<void> {
  if ((await db.instrumento.count({ where: { nemotecnico: NEMO_HISTORIA } })) > 0) return;
  const hoy = fechaEnBogota(new Date());
  const d = (dias: number): Date => sumarDias(hoy, dias);
  const dueno = await db.usuario.findFirstOrThrow({ where: { rol: "DUENO" }, select: { id: true } });

  const filas = [
    orden(NEMO_HISTORIA, new Date("2024-06-03T00:00:00Z"), 10, "Compra"), orden(NEMO_HISTORIA, new Date("2024-06-03T00:00:00Z"), 14, "Venta"),
    orden(NEMO_POCA_HISTORIA, new Date("2024-06-03T00:00:00Z"), 10, "Compra"), orden(NEMO_POCA_HISTORIA, new Date("2024-06-03T00:00:00Z"), 14, "Venta"),
  ];
  const r = await importarArchivoTrii(db, { nombreArchivo: "senales-e3b.ficticio.csv", contenido: new TextEncoder().encode(ENCABEZADO + filas.join("\n") + "\n"), usuarioId: dueno.id });
  if (r.estado !== "CARGADO") throw new Error(`senales-e3b.ficticio.csv quedó ${r.estado}: ${r.errores.map((e) => e.codigo).join(", ")}`);
  const lotes = await construirLotes(db);
  if (lotes.especiesRechazadas.length > 0) throw new Error("La siembra de las señales de E3b no debía rechazar ninguna especie.");

  const { id: historia } = await db.instrumento.findFirstOrThrow({ where: { nemotecnico: NEMO_HISTORIA }, select: { id: true } });
  const { id: pocaHistoria } = await db.instrumento.findFirstOrThrow({ where: { nemotecnico: NEMO_POCA_HISTORIA }, select: { id: true } });

  await sembrarCierresDeHistoria(db, historia, d);
  await db.precioCierre.createMany({
    data: Array.from({ length: CIERRES_POCA_HISTORIA }, (_, i) => ({ instrumentoId: pocaHistoria, fecha: d(-(CIERRES_POCA_HISTORIA - i)), precio: new Prisma.Decimal(PRECIO_POCA_HISTORIA), fuente: "yahoo", estado: "NO_VERIFICADO" as const })),
  });
  await decretar(db, dueno.id, historia, NEMO_HISTORIA, d(-3), d(DIAS_A_LA_EX), d(DIAS_AL_PAGO), DIVIDENDO_HISTORIA);
}

// ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------
// E3b (a) · A5 · FICTV: la especie CON POSICIÓN y con la misma historia que FICTG (venta con 4 avisos y escenario a 3 meses con dato REAL)
// ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------
export const NEMO_VENTA = "FICTV";
/** Las acciones que tiene FICTV: compradas hace 30 días a $ 1.000 (el precio fijo de `orden`). A diferencia de las demás de E3b, esta especie NO queda en cero: el motor del escenario solo mira las posiciones vivas (cantidad > 0). */
export const ACCIONES_VENTA = 10;
const DIAS_DE_LA_COMPRA_VENTA = 30;

/**
 * FICTV · 10 acciones vivas (compra de hace 30 días a $ 1.000, sin comisión) y los MISMOS cierres de FICTG (364 en la ventana, en rampa de $ 300 a $ 500, y 36 de extremos fuera de ella) y el mismo decreto (ex a 8 días, $ 6).
 * Solo difiere de FICTG en la posición: el motor del escenario a 3 meses (src/operar/pantalla/simular-servidor.ts:200-207) lee la historia de las posiciones VIVAS, así que FICTG (cantidad 0) sale «sin dato» y FICTV, con dato.
 * Mueve el tablero (valora 10 acciones a $ 500): solo la llama el spec que corre al final (zzzzz-…), después de los que miran el total del portafolio.
 */
export async function sembrarSenalesE3bVenta(db: PrismaClient): Promise<void> {
  if ((await db.instrumento.count({ where: { nemotecnico: NEMO_VENTA } })) > 0) return;
  const hoy = fechaEnBogota(new Date());
  const d = (dias: number): Date => sumarDias(hoy, dias);
  const dueno = await db.usuario.findFirstOrThrow({ where: { rol: "DUENO" }, select: { id: true } });

  const r = await importarArchivoTrii(db, { nombreArchivo: "senales-e3b-venta.ficticio.csv", contenido: new TextEncoder().encode(ENCABEZADO + orden(NEMO_VENTA, d(-DIAS_DE_LA_COMPRA_VENTA), 10, "Compra") + "\n"), usuarioId: dueno.id });
  if (r.estado !== "CARGADO") throw new Error(`senales-e3b-venta.ficticio.csv quedó ${r.estado}: ${r.errores.map((e) => e.codigo).join(", ")}`);
  const lotes = await construirLotes(db);
  if (lotes.especiesRechazadas.length > 0) throw new Error("La siembra de FICTV no debía rechazar ninguna especie.");

  const { id } = await db.instrumento.findFirstOrThrow({ where: { nemotecnico: NEMO_VENTA }, select: { id: true } });
  await sembrarCierresDeHistoria(db, id, d);
  await decretar(db, dueno.id, id, NEMO_VENTA, d(-3), d(DIAS_A_LA_EX), d(DIAS_AL_PAGO), DIVIDENDO_HISTORIA);
}
