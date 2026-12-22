// Siembra de las pruebas de integración de INV-SPEC-18 (ida y vuelta y recálculo al guardar): especies, decretos y órdenes ficticios, SIEMPRE por los caminos
// reales (guardarDecretos y la importación de Trii), nunca por SQL a mano. No es una prueba (no termina en .test.ts). Solo datos inventados; la base debe ser *_test.
import { PrismaClient } from "@prisma/client";
import { obtenerLlavero } from "@/cifrado/llavero";
import { ENCABEZADO_DECRETOS, leerCsvDecretos } from "@/datos-oficiales/decretos/csv";
import { recalcularCargandoModulo } from "@/cli/recalcular-cargando-modulo";
import { guardarDecretos, type RecalcularTrasGuardar, type ResultadoGuardar } from "@/datos-oficiales/decretos/guardar";
import type { DecretoDeEsperado } from "@/esperados/tipos";
import { importarArchivoTrii } from "@/importacion/trii/importar";
import { fechaEnBogota } from "@/precios/horario";

export const DIA_MS = 86_400_000;
const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

export const iso = (d: Date): string => d.toISOString().slice(0, 10);
export const masDias = (d: Date, dias: number): Date => new Date(d.getTime() + dias * DIA_MS);

/** Las tres fechas de un decreto ficticio, como las lee el CSV (AAAA-MM-DD). */
export interface FechasDecreto {
  readonly anuncio: string;
  readonly ex: string;
  readonly pago: string;
}

/** Fechas fijas de 2027 (la ex y el pago pasan antes del «hoy» que pase quien llama). */
export const FECHAS_2027: FechasDecreto = { anuncio: "2027-03-17", ex: "2027-05-12", pago: "2027-05-19" };

/** Fechas relativas a hoy en Bogotá: la ex y el pago ya pasaron, así que la cantidad es fija y no depende de cuándo corre la prueba. */
export function fechasPasadas(hoy: Date = fechaEnBogota(new Date())): FechasDecreto {
  return { anuncio: iso(masDias(hoy, -60)), ex: iso(masDias(hoy, -30)), pago: iso(masDias(hoy, -20)) };
}

export interface Dueno {
  readonly id: string;
  readonly email: string;
}

export async function exigirBasePruebas(db: PrismaClient): Promise<void> {
  const base = (await db.$queryRaw<{ db: string }[]>`SELECT current_database() AS db`)[0]?.db ?? "";
  if (!base.endsWith("_test")) throw new Error(`Se negó a correr sobre «${base}»: solo bases *_test`);
}

export async function crearDueno(db: PrismaClient, etiqueta: string): Promise<Dueno> {
  const email = `dueno-${etiqueta}@ejemplo.invalid`;
  return { id: (await db.usuario.create({ data: { email, rol: "DUENO" } })).id, email };
}

/** Una acción ficticia sin órdenes (para los casos que calculan con una tenencia que pasan a mano). */
export async function crearEspecie(db: PrismaClient, nemotecnico: string): Promise<string> {
  return (await db.instrumento.create({ data: { tipo: "ACCION", nemotecnico, nombre: "Acción ficticia" } })).id;
}

export interface CuotaCsv {
  readonly especie: string;
  readonly cuota?: number;
  readonly valor: string;
  readonly moneda?: "COP" | "USD";
  readonly anulada?: boolean;
  readonly fechas?: FechasDecreto;
}

const referencia = (especie: string): string => `https://www.bvc.com.co/ficticio/esperados-${especie.toLowerCase()}`;

const filaCsv = (c: CuotaCsv): string => {
  const f = c.fechas ?? FECHAS_2027;
  return [c.especie, "ORDINARIO", f.anuncio, String(c.cuota ?? 1), c.valor, c.moneda ?? "COP", "DINERO", f.ex, f.pago, referencia(c.especie), c.anulada === true ? "SI" : "", c.anulada === true ? "anulado-ficticio" : ""].join(",");
};

/**
 * Guarda decretos por el camino único (guardarDecretos), con `ahora` para el filtro del anuncio. `recalcular` se inyecta: undefined pone el recálculo real
 * (F3b), cargado al llamarlo como lo hace el CLI (`recalcularCargandoModulo`: así una prueba puede simular que el módulo no carga); una función vacía lo apaga (para sembrar decretos sin que el recálculo escriba esperados por su cuenta).
 */
export async function guardarCuotas(
  db: PrismaClient, dueno: Dueno, ids: ReadonlyMap<string, string>, cuotas: readonly CuotaCsv[], recalcular?: RecalcularTrasGuardar, ahora: Date = new Date(),
): Promise<ResultadoGuardar> {
  const bytes = new TextEncoder().encode(`${ENCABEZADO_DECRETOS.join(",")}\n${cuotas.map(filaCsv).join("\n")}\n`);
  const csv = leerCsvDecretos(bytes, fechaEnBogota(ahora));
  if (!csv.ok) throw new Error("El CSV ficticio de la siembra no es válido");
  const resueltos = csv.filas.map((fila) => {
    const instrumentoId = ids.get(fila.decreto.especie);
    if (instrumentoId === undefined) throw new Error("Especie ficticia sin id en la siembra");
    return { fila, instrumentoId };
  });
  return guardarDecretos(db, { usuarioId: dueno.id, sha256: csv.sha256, resueltos, llavero: obtenerLlavero(), recalcular: recalcular ?? recalcularCargandoModulo });
}

/** La versión vigente de una cuota, con la forma que lee el cálculo (DecretoDeEsperado). */
export async function decretoVigente(db: PrismaClient, instrumentoId: string, cuota = 1): Promise<DecretoDeEsperado> {
  const d = await db.dividendoDecretado.findFirstOrThrow({ where: { instrumentoId, cuota, reemplazadoEn: null } });
  return {
    id: d.id, instrumentoId: d.instrumentoId, tipo: d.tipo, cuota: d.cuota, fechaAnuncio: d.fechaAnuncio, valorPorAccion: d.valorPorAccion,
    moneda: d.moneda, fechaEx: d.fechaEx, fechaPago: d.fechaPago, version: d.version, anulada: d.anulada, reemplazadoEn: d.reemplazadoEn,
  };
}

/** Una compra aprobada de Trii por la importación real (crea la especie si no existe). La fecha es la de la operación. */
export async function comprarAcciones(db: PrismaClient, dueno: Dueno, compras: readonly { readonly nemotecnico: string; readonly cantidad: number; readonly fecha: Date }[], sello: string): Promise<void> {
  const trii = (d: Date) => `"${d.getUTCDate()} ${MESES[d.getUTCMonth()]} ${d.getUTCFullYear()}, 10:00 a. m."`;
  const encabezado = "Fecha y hora,Símbolo de la acción,Tipo de orden,Estado,Acciones completadas,Acciones pendientes,Precio por acción,Total invertido,Valor comisión,Total estimado\n";
  const filas = compras.map((c) => `${trii(c.fecha)},${c.nemotecnico},Compra,Aprobado,${c.cantidad}/${c.cantidad},0,1000.0,${c.cantidad * 1000}.0,0,${c.cantidad * 1000}.0`);
  const r = await importarArchivoTrii(db, { nombreArchivo: `ordenes-${sello}.ficticio.csv`, contenido: new TextEncoder().encode(encabezado + filas.join("\n") + "\n"), usuarioId: dueno.id });
  if (r.estado !== "CARGADO") throw new Error("La importación ficticia de órdenes no quedó CARGADA");
}
