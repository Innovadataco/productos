/**
 * Siembra de /dividendos para el E2E (frente dividendos-panel). La llama tests/e2e/zz-dividendos.spec.ts, que ESCRIBE en la base e2e (por eso el
 * prefijo «zz-»: corre al final). Cada llamada crea UNA especie propia con datos INVENTADOS (nada real), todo relativo a HOY (ningún literal de fecha):
 *   - una compra de 100 acciones a 1.000 (Trii, con su lote: costo 100.000) y un dividendo de Trii de 450,50 netos (hoy − 100 días);
 *   - dos decretos: el que se pagó (valor 4,505, ex hoy − 110) y uno futuro (valor 5, pago hoy + 60);
 *   - cuatro eventos de Yahoo: el de la fecha ex (cuadra con el decreto y con lo cobrado), uno viejo y atípico (de antes de comprar) y un posible
 *     duplicado (dos eventos del mismo valor el mismo día).
 * Devuelve el nemotécnico y los textos que la prueba espera.
 */
import { cifrarCrudo } from "../../../src/cifrado/campos";
import { importarArchivoTrii } from "../../../src/importacion/trii/importar";
import { construirLotes } from "../../../src/lotes/construir";
import { sumarDias } from "../../../src/plan/fechas";
import { fechaEnBogota } from "../../../src/precios/horario";
import { baseE2E } from "../cuentas";

const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const ORD = "Fecha y hora,Símbolo de la acción,Tipo de orden,Estado,Acciones completadas,Acciones pendientes,Precio por acción,Total invertido,Valor comisión,Total estimado\n";
const DIV = "Fecha y hora,Ticker,Estado,Valor total\n";
const HORA_EVENTO_MS = 14.5 * 3_600_000;

export interface SiembraDividendos {
  readonly nemo: string;
  /** El día (texto de la pantalla) del evento que cuadra. */
  readonly fechaEvento: string;
  /** El mes (texto de la gráfica) del decretado futuro. */
  readonly mesDecretado: string;
}

const fechaTexto = (f: Date): string => `${f.getUTCDate()}-${MESES[f.getUTCMonth()]}-${f.getUTCFullYear()}`;
const trii = (f: Date): string => `"${f.getUTCDate()} ${MESES[f.getUTCMonth()]} ${f.getUTCFullYear()}, 10:00 a. m."`;
const iso = (f: Date): string => f.toISOString().slice(0, 10);

export async function sembrarDividendos(sufijoCorto: string): Promise<SiembraDividendos> {
  const db = baseE2E();
  const hoy = fechaEnBogota(new Date());
  const d = (dias: number): Date => sumarDias(hoy, dias);
  const nemo = `ZD${sufijoCorto.replace(/[^a-z0-9]/gi, "").slice(-8).toUpperCase()}`;
  const dueno = await db.usuario.findFirstOrThrow({ where: { rol: "DUENO" }, select: { id: true } });
  for (const [archivo, csv] of [
    [`o-${nemo}.ficticio.csv`, `${ORD}${trii(d(-200))},${nemo},Compra,Aprobado,100/100,0,1000,100000.00,0,100000.00\n`],
    [`d-${nemo}.ficticio.csv`, `${DIV}${iso(d(-100))},${nemo},,450.50\n`],
  ] as const) {
    const r = await importarArchivoTrii(db, { nombreArchivo: archivo, contenido: new TextEncoder().encode(csv), usuarioId: dueno.id });
    if (r.estado !== "CARGADO") throw new Error(`siembra ${archivo}: ${r.estado}`);
  }
  await construirLotes(db);
  const especie = await db.instrumento.findFirstOrThrow({ where: { nemotecnico: nemo }, select: { id: true } });
  const decretar = async (indice: number, anuncio: Date, ex: Date, pago: Date, valor: string): Promise<void> => {
    const carga = await db.cargaArchivo.create({ data: { tipoFuente: "REGISTRO_DECRETOS", nombreArchivo: `decretos-${nemo}-${indice}.ficticio.csv`, sha256: `${indice}${nemo}`.padEnd(64, "d").slice(0, 64), estado: "CARGADO", cargadoPorId: dueno.id } });
    const llave = { tipoFuente: "REGISTRO_DECRETOS" as const, claveNatural: `dv${nemo}${indice}`.toLowerCase().padStart(64, "0"), ocurrencia: 1 };
    const fila = await db.filaFuente.create({ data: { ...llave, primeraCargaId: carga.id, primeraFilaNo: 1, crudo: cifrarCrudo({ especie: nemo, valor }, llave) } });
    await db.dividendoDecretado.create({
      data: { filaFuenteId: fila.id, instrumentoId: especie.id, tipo: "ORDINARIO", valorPorAccion: valor, fechaAnuncio: anuncio, cuota: 1, fechaEx: ex, fechaPago: pago, referenciaOficial: "https://www.superfinanciera.gov.co/ficticio/decreto-e2e" },
    });
  };
  await decretar(1, d(-130), d(-110), d(-100), "4.505");
  await decretar(2, d(-5), d(50), d(60), "5");
  const evento = (dias: number, minutos: number, valor: string) => ({ instrumentoId: especie.id, instante: new Date(d(dias).getTime() + HORA_EVENTO_MS + minutos * 60_000), valor, fuente: "yahoo:div" });
  await db.dividendoYahoo.createMany({ data: [evento(-110, 0, "4.505"), evento(-300, 0, "4"), evento(-60, 0, "3"), evento(-60, 1, "3")] });
  return { nemo, fechaEvento: fechaTexto(d(-110)), mesDecretado: `${MESES[d(60).getUTCMonth()]}-${d(60).getUTCFullYear()}` };
}
