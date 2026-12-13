/**
 * Siembra de la hoja de vida de la acción para el E2E (H10). La llama el `beforeAll` de tests/e2e/zz-operar-hoja.spec.ts, NO tests/e2e/sembrar.ts: sus
 * órdenes son órdenes de más y otras pantallas las cuentan (plan.spec dice «4 órdenes anteriores al plan»), así que sembrarlas para todos rompería otros e2e.
 * Corre después de ellos (el prefijo `zz-` ordena el archivo cerca del final) y es idempotente (un reintento del worker no la repite). Datos INVENTADOS.
 * FICTH es una especie que quedó en CERO acciones sin ganar ni perder (todo a 1.000, sin comisión): no mueve el «¿Gano?», ni los costos, ni los
 * pesos de las otras pantallas, y le da a la hoja los casos raros de la gráfica (pendientes-hoja.md, react-reviewer HOJA-G):
 *   - un lunes (3-jun-2024) con TRES hechos en la misma rueda: compra de 100, compra de 50 y venta de 150;
 *   - ruedas vecinas: una compra y una venta el viernes 14-jun y una compra puesta el sábado 15-jun y su venta el lunes 17-jun (la orden puesta en sábado opera en la
 *     rueda del lunes 17-jun: su fecha de operación es el lunes);
 *   - lo reciente, dentro de 1M y 3M: una compra y una venta el lunes 11-nov-2024, y una escisión el 13-nov, dos ruedas antes del último cierre;
 *   - cierres de Yahoo de lunes a viernes entre el 1-jun-2023 y el 15-nov-2024 (más de 250 ruedas: la proyección sí sale).
 * FICTJ, también en cero, tiene HISTORIA CORTA (33 cierres): la proyección dice «historia corta» y los rangos largos no alcanzan.
 * Sin decretos ni plan: «Sin regla para esta acción» y «Sin decretos publicados». Y una especie destino (FICTK) solo para el evento.
 * La escisión no lleva lote ni pago: no toca las posiciones de nadie.
 */
import { Prisma, type PrismaClient } from "@prisma/client";
import { importarArchivoTrii } from "../../src/importacion/trii/importar";
import { construirLotes } from "../../src/lotes/construir";

export const NEMO_HOJA = "FICTH";
export const NEMO_DESTINO_HOJA = "FICTK";
/** Una especie en cero con HISTORIA CORTA: unos 33 cierres de Yahoo (del 1-oct al 15-nov-2024), una compra y su venta el 4-nov-2024 a 1.000. */
export const NEMO_CORTA = "FICTJ";
const MES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"] as const;
const ENCABEZADO = "Fecha y hora,Símbolo de la acción,Tipo de orden,Estado,Acciones completadas,Acciones pendientes,Precio por acción,Total invertido,Valor comisión,Total estimado\n";
const PRECIO = 1000;

/** «3 jun 2024, 10:00 a. m.» (el formato de Trii). */
function fechaTrii(dia: string, hora: number, minuto = 0): string {
  const [y, m, d] = dia.split("-").map(Number) as [number, number, number];
  const h12 = hora % 12 === 0 ? 12 : hora % 12;
  return `${d} ${MES[m - 1]} ${y}, ${h12}:${String(minuto).padStart(2, "0")} ${hora < 12 ? "a. m." : "p. m."}`;
}

function ordenDe(nemo: string, dia: string, hora: number, lado: "Compra" | "Venta", n: number): string {
  return `"${fechaTrii(dia, hora)}",${nemo},${lado},Aprobado,${n},0,${PRECIO}.0,${n * PRECIO}.0,0.0,${n * PRECIO}.0`;
}
const orden = (dia: string, hora: number, lado: "Compra" | "Venta", n: number): string => ordenDe(NEMO_HOJA, dia, hora, lado, n);

/** Las órdenes de FICTH: cada compra se vende del todo el mismo día (o el siguiente hábil), siempre a 1.000 y sin comisión. */
export const ORDENES_HOJA: readonly string[] = [
  orden("2024-06-03", 10, "Compra", 100), orden("2024-06-03", 11, "Compra", 50), orden("2024-06-03", 14, "Venta", 150),
  orden("2024-06-14", 10, "Compra", 20), orden("2024-06-14", 14, "Venta", 20),
  orden("2024-06-15", 10, "Compra", 10), orden("2024-06-17", 11, "Venta", 10),
  orden("2024-11-11", 10, "Compra", 5), orden("2024-11-11", 14, "Venta", 5),
];
const ORDENES_CORTA: readonly string[] = [ordenDe(NEMO_CORTA, "2024-11-04", 10, "Compra", 10), ordenDe(NEMO_CORTA, "2024-11-04", 14, "Venta", 10)];

const DIA_MS = 86_400_000;

/** Un precio inventado que ronda 1.000 (entre 950 y 1.050), distinto cada día y siempre igual. */
const precioDelDia = (k: number): number => Math.round((PRECIO + 40 * Math.sin(k * 0.21) + 10 * Math.sin(k * 0.9)) * 100) / 100;

export async function sembrarHoja(db: PrismaClient, usuarioId: string): Promise<void> {
  if ((await db.instrumento.count({ where: { nemotecnico: NEMO_HOJA } })) > 0) return;
  const r = await importarArchivoTrii(db, { nombreArchivo: "hoja.ficticio.csv", contenido: new TextEncoder().encode(ENCABEZADO + [...ORDENES_HOJA, ...ORDENES_CORTA].join("\n") + "\n"), usuarioId });
  if (r.estado !== "CARGADO") throw new Error(`hoja.ficticio.csv quedó ${r.estado}: ${r.errores.map((e) => e.codigo).join(", ")}`);
  const lotes = await construirLotes(db);
  if (lotes.especiesRechazadas.length > 0) throw new Error("La siembra de la hoja no debía rechazar ninguna especie.");
  const { id } = await db.instrumento.findFirstOrThrow({ where: { nemotecnico: NEMO_HOJA }, select: { id: true } });
  const corta = await db.instrumento.findFirstOrThrow({ where: { nemotecnico: NEMO_CORTA }, select: { id: true } });
  const noHabiles = new Set((await db.calendarioBvc.findMany({ where: { esHabil: false }, select: { dia: true } })).map((d) => d.dia.toISOString().slice(0, 10)));
  const cierres = (instrumentoId: string, desde: string, hasta: string): Prisma.PrecioCierreCreateManyInput[] => {
    const filas: Prisma.PrecioCierreCreateManyInput[] = [];
    let k = 0;
    for (let t = Date.parse(`${desde}T00:00:00Z`); t <= Date.parse(`${hasta}T00:00:00Z`); t += DIA_MS) {
      const dia = new Date(t);
      if (dia.getUTCDay() === 0 || dia.getUTCDay() === 6 || noHabiles.has(dia.toISOString().slice(0, 10))) continue;
      k += 1;
      filas.push({ instrumentoId, fecha: dia, precio: new Prisma.Decimal(precioDelDia(k).toFixed(2)), fuente: "yahoo", estado: "NO_VERIFICADO" });
    }
    return filas;
  };
  await db.precioCierre.createMany({ data: [...cierres(id, "2023-06-01", "2024-11-15"), ...cierres(corta.id, "2024-10-01", "2024-11-15")] });
  const destino = await db.instrumento.create({ data: { tipo: "ACCION", nemotecnico: NEMO_DESTINO_HOJA, nombre: "Destino ficticio de la escisión de la hoja" } });
  await db.eventoCorporativo.create({ data: { tipo: "ESCISION", fecha: new Date("2024-11-13T00:00:00Z"), origenId: id, destinoId: destino.id } });
}
