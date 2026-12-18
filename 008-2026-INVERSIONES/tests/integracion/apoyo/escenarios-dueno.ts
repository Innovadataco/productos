// Apoyo de las pruebas de integración de la señal 8 en el camino del DUEÑO (E3b (b) · B3): siembra FICTICIA (un dueño, la tarifa de Trii, especies con N cierres hábiles y, si se pide, una posición viva o
// cerrada) y su limpieza. Solo contra `inversiones_test`. No es una prueba (no termina en .test.ts). Cada archivo que lo usa pone sus propios `vi.mock` (la sesión y la base) y llama a `crearEntorno`.
import { Prisma, type PrismaClient } from "@prisma/client";
import { exigirBaseDePruebas } from "./base-de-pruebas";
import { limpiarEspecies } from "./limpiar-especies";
import { importarArchivoTrii } from "@/importacion/trii/importar";
import { construirLotes } from "@/lotes/construir";

export const DIA_MS = 86_400_000;
/** El día de Colombia de la simulación: el 31-dic-2027 a las 10:00 en Bogotá. */
export const AHORA = new Date("2027-12-31T15:00:00Z");
export const HOY = new Date("2027-12-31T00:00:00Z");
export const D = (v: Prisma.Decimal.Value): Prisma.Decimal => new Prisma.Decimal(v);
const ORD = "Fecha y hora,Símbolo de la acción,Tipo de orden,Estado,Acciones completadas,Acciones pendientes,Precio por acción,Total invertido,Valor comisión,Total estimado\n";

/** Los días de lunes a viernes que NO son festivos del calendario de la base, hacia atrás desde `hasta` (incluido), `n` en total, ascendentes: los «días hábiles» del motor. */
export async function diasHabilesHasta(db: PrismaClient, hasta: Date, n: number): Promise<Date[]> {
  const festivos = new Set((await db.calendarioBvc.findMany({ where: { esHabil: false }, select: { dia: true } })).map((f) => f.dia.getTime()));
  const dias: Date[] = [];
  for (let d = hasta; dias.length < n; d = new Date(d.getTime() - DIA_MS)) if (d.getUTCDay() % 6 !== 0 && !festivos.has(d.getTime())) dias.unshift(d);
  return dias;
}

/** Un precio ficticio liso (sube y oscila); la fila de cada día es distinta. */
export const precioDeLaSerie = (j: number): Prisma.Decimal => D((1900 + 0.4 * j + 4 * Math.sin(j)).toFixed(2));

export interface Especie {
  readonly id: string;
  readonly nemotecnico: string;
}

export interface Entorno {
  readonly db: PrismaClient;
  readonly corrida: string;
  readonly duenoId: string;
  readonly ids: string[];
  readonly cargas: string[];
  readonly versionesTarifa: number[];
  /** Una especie nueva (nemotécnico único de la corrida); `cierres`: las fechas y la función de precio de cada cierre de Yahoo (NO_VERIFICADO). */
  especie(sufijo: string, cierres: readonly Date[], precio?: (j: number) => Prisma.Decimal): Promise<Especie>;
  /** Una posición: compra de `cantidad` a 1.500 el 13-dic-2027 y, si `cerrada`, la venta de todo el 14-dic (queda en 0 acciones). */
  posicion(e: Especie, cantidad: number, cerrada: boolean): Promise<void>;
  limpiar(): Promise<void>;
}

export async function crearEntorno(db: PrismaClient, prefijo: string): Promise<Entorno> {
  await exigirBaseDePruebas(db);
  const base = (await db.$queryRaw<{ db: string }[]>`SELECT current_database() AS db`)[0]?.db ?? "";
  if (!base.endsWith("_test")) throw new Error(`Se negó a correr sobre «${base}»`);
  const corrida = Date.now().toString(36).toUpperCase().slice(-5);
  const duenoId = (await db.usuario.create({ data: { email: `dueno-${prefijo}-${corrida}@ejemplo.invalid`, rol: "DUENO" } })).id;
  const ids: string[] = [];
  const cargas: string[] = [];
  const versionesTarifa: number[] = [];
  // La tarifa de Trii (compra y venta): cifras ficticias, versión nueva (la vigente es la de mayor versión).
  const ultima = (await db.tarifaComision.findFirst({ orderBy: { version: "desc" }, select: { version: true } }))?.version ?? 0;
  for (const [i, lado] of (["COMPRA", "VENTA"] as const).entries()) {
    versionesTarifa.push(ultima + 1 + i);
    await db.tarifaComision.create({ data: { version: ultima + 1 + i, comisionista: "TRII", lado, porcentaje: D("0.25"), minimoPorOrden: D("12500"), fijoPorOrden: D("0"), ivaPct: D("19"), otrosCargos: [], vigenteDesde: new Date("2027-01-11T00:00:00Z"), motivo: "Tarifa ficticia de la prueba", autorId: duenoId } });
  }
  const especies: string[] = [];
  return {
    db, corrida, duenoId, ids, cargas, versionesTarifa,
    async especie(sufijo, cierres, precio = precioDeLaSerie) {
      const nemotecnico = `FICT${corrida}${sufijo}`.toUpperCase();
      const id = (await db.instrumento.create({ data: { tipo: "ACCION", nemotecnico, nombre: `Especie ficticia ${sufijo}` } })).id;
      ids.push(id);
      especies.push(nemotecnico);
      // En lotes: una sola `createMany` de miles de filas pasa el tope de parámetros de la base.
      for (let i = 0; i < cierres.length; i += 1000) {
        await db.precioCierre.createMany({ data: cierres.slice(i, i + 1000).map((fecha, k) => ({ instrumentoId: id, fecha, precio: precio(i + k), fuente: "yahoo", estado: "NO_VERIFICADO" as const })) });
      }
      return { id, nemotecnico };
    },
    async posicion(e, cantidad, cerrada) {
      const filas = [`"13 dic 2027, 10:00 a. m.",${e.nemotecnico},Compra,Aprobado,${cantidad},0,1500.0,${cantidad * 1500}.0,375.0,${cantidad * 1500 + 375}.0`];
      if (cerrada) filas.push(`"14 dic 2027, 11:00 a. m.",${e.nemotecnico},Venta,Aprobado,${cantidad},0,1500.0,${cantidad * 1500}.0,375.0,${cantidad * 1500 - 375}.0`);
      const carga = await importarArchivoTrii(db, { nombreArchivo: `${prefijo}-${e.nemotecnico}.ficticio.csv`, contenido: new TextEncoder().encode(ORD + filas.join("\n") + "\n"), usuarioId: duenoId });
      cargas.push(carga.cargaId);
      await construirLotes(db);
    },
    async limpiar() {
      // La tabla de tarifas es de solo inserción: se retira con el procedimiento de corrección (inv.reversion), como limpiarEspecies, para que otros archivos no vean la mía.
      if (versionesTarifa.length > 0) {
        await db.$transaction(async (tx) => {
          await tx.$executeRawUnsafe("SET LOCAL inv.reversion = 'on'");
          await tx.$executeRawUnsafe(`DELETE FROM tarifa_comision WHERE version IN (${versionesTarifa.map(Number).join(", ")})`);
        });
      }
      const propias = ids.filter((i) => /^[a-z0-9-]{1,64}$/.test(i)).map((i) => `'${i}'`).join(", ");
      if (propias !== "") {
        await db.$transaction(async (tx) => {
          await tx.$executeRawUnsafe("SET LOCAL inv.reversion = 'on'");
          await tx.$executeRawUnsafe(`DELETE FROM asignacion_venta WHERE "loteId" IN (SELECT id FROM lote WHERE "instrumentoId" IN (${propias}))`);
        });
      }
      if (propias !== "") {
        await db.$transaction(async (tx) => {
          await tx.$executeRawUnsafe("SET LOCAL inv.reversion = 'on'");
          await tx.$executeRawUnsafe(`DELETE FROM evento_corporativo WHERE "origenId" IN (${propias}) OR "destinoId" IN (${propias})`);
        });
      }
      await limpiarEspecies(db, { instrumentos: ids, cargas });
    },
  };
}
