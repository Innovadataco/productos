/**
 * Siembra del e2e de las señales del dueño (E2', D-039 fase 2), con Prisma y datos INVENTADOS. La llama el `beforeAll` de zz-operar-senales-e2.spec.ts, no sembrar.ts: sus órdenes
 * las cuentan otras pantallas. Idempotente (un reintento no la repite). Las dos especies quedan en CERO acciones sin ganar ni perder (compra y venta a 1.000, sin comisión): no mueven
 * el tablero ni las cifras de las otras pantallas.
 *  - FICTS · una compra de FICT sin posición: 260 cierres de «yahoo» (los 3 VERIFICADO caen dentro de los últimos 250, así que la tendencia usa 250 y 247 no están verificados) y un
 *    decreto con la fecha ex a 8 días de hoy y $ 12,75 por acción.
 *  - FICTP · un pago por cobrar: compró 10 acciones 30 días atrás, la fecha ex ya pasó (hace 15 días) y el pago sigue pendiente (en 10 días). El e2e simula VENDER las 10. Sin cierres.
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

  const decretar = async (instrumentoId: string, nemo: string, anuncio: Date, ex: Date, pago: Date, valor: string): Promise<void> => {
    const carga = await db.cargaArchivo.create({ data: { tipoFuente: "REGISTRO_DECRETOS", nombreArchivo: `decretos-senales-${nemo}.ficticio.csv`, sha256: `s${nemo}`.padEnd(64, "e").slice(0, 64), estado: "CARGADO", cargadoPorId: dueno.id } });
    const llave = { tipoFuente: "REGISTRO_DECRETOS" as const, claveNatural: `dvs${nemo}`.toLowerCase().padStart(64, "0"), ocurrencia: 1 };
    const fila = await db.filaFuente.create({ data: { ...llave, primeraCargaId: carga.id, primeraFilaNo: 1, crudo: cifrarCrudo({ especie: nemo, valor }, llave) } });
    await db.dividendoDecretado.create({
      data: { filaFuenteId: fila.id, instrumentoId, tipo: "ORDINARIO", valorPorAccion: valor, fechaAnuncio: anuncio, cuota: 1, fechaEx: ex, fechaPago: pago, referenciaOficial: "https://www.superfinanciera.gov.co/ficticio/decreto-e2e-senales" },
    });
  };
  await decretar(senales, NEMO_SENALES, d(-3), d(DIAS_A_LA_EX), d(DIAS_AL_PAGO), DIVIDENDO_POR_ACCION);
  await decretar(porCobrar, NEMO_POR_COBRAR, d(-40), d(-15), d(10), "30");
}
