// Lo que lee y arma /dividendos (src/app/dividendos/datos.ts) contra la base de PRUEBAS, con datos inventados de una especie propia: una compra
// (Trii, con su lote), un dividendo cobrado, dos decretos (uno ya pagado y uno futuro) y dos eventos de Yahoo. Comprueba de punta a punta el
// costo del tablero (`costoVivo`), la rentabilidad, los controles contra lo cobrado y lo decretado, la proyección y que NADA se escriba.
// La base es compartida con otros archivos: se miran solo las filas de la especie de esta prueba. Fechas derivadas de hoy (ningún literal).
import { Prisma, PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { datosDividendos } from "@/app/dividendos/datos";
import { cifrarCrudo } from "@/cifrado/campos";
import { importarArchivoTrii } from "@/importacion/trii/importar";
import { construirLotes } from "@/lotes/construir";
import { sumarDias } from "@/plan/fechas";
import { fechaEnBogota } from "@/precios/horario";
import { limpiarEspecies } from "./apoyo/limpiar-especies";

const db = new PrismaClient();
const corrida = Date.now().toString(36).toUpperCase().slice(-5);
const NEMO = `ZD${corrida}`;
const HOY = fechaEnBogota(new Date());
const d = (dias: number): Date => sumarDias(HOY, dias);
const iso = (f: Date): string => f.toISOString().slice(0, 10);
const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const trii = (f: Date): string => `"${f.getUTCDate()} ${MESES[f.getUTCMonth()]} ${f.getUTCFullYear()}, 10:00 a. m."`;
const ORD = "Fecha y hora,Símbolo de la acción,Tipo de orden,Estado,Acciones completadas,Acciones pendientes,Precio por acción,Total invertido,Valor comisión,Total estimado\n";
const DIV = "Fecha y hora,Ticker,Estado,Valor total\n";
const bytes = (t: string) => new TextEncoder().encode(t);
const mesDe = (f: Date): string => `${MESES[f.getUTCMonth()]}-${f.getUTCFullYear()}`;
const fechaTexto = (f: Date): string => `${f.getUTCDate()}-${MESES[f.getUTCMonth()]}-${f.getUTCFullYear()}`;

let duenoId = "";
let especieId = "";
const decretos: string[] = [];

async function decretar(indice: number, anuncio: Date, ex: Date, pago: Date, valor: string): Promise<void> {
  const cuota = 1;
  const carga = await db.cargaArchivo.create({ data: { tipoFuente: "REGISTRO_DECRETOS", nombreArchivo: `decretos-${corrida}-${indice}.ficticio.csv`, sha256: `${indice}`.repeat(64).slice(0, 64), estado: "CARGADO", cargadoPorId: duenoId } });
  const llave = { tipoFuente: "REGISTRO_DECRETOS" as const, claveNatural: `dv${corrida}${indice}`.padStart(64, "0"), ocurrencia: 1 };
  const fila = await db.filaFuente.create({ data: { ...llave, primeraCargaId: carga.id, primeraFilaNo: 1, crudo: cifrarCrudo({ especie: NEMO, valor }, llave) } });
  decretos.push((await db.dividendoDecretado.create({ data: { filaFuenteId: fila.id, instrumentoId: especieId, tipo: "ORDINARIO", valorPorAccion: valor, fechaAnuncio: anuncio, cuota, fechaEx: ex, fechaPago: pago, referenciaOficial: "https://www.superfinanciera.gov.co/ficticio/decreto-dv" } })).id);
}

beforeAll(async () => {
  const base = (await db.$queryRaw<{ db: string }[]>`SELECT current_database() AS db`)[0]?.db ?? "";
  if (!base.endsWith("_test")) throw new Error(`Se negó a correr sobre «${base}»`);
  duenoId = (await db.usuario.create({ data: { email: `dueno-dividendos-${corrida.toLowerCase()}@ejemplo.invalid`, rol: "DUENO" } })).id;
  // 100 acciones a 1.000 = 100.000 de costo (sin comisión); Trii pagó 450,50 netos 100 días antes de hoy.
  const compra = `${trii(d(-200))},${NEMO},Compra,Aprobado,100/100,0,1000,100000.00,0,100000.00`;
  for (const [archivo, csv] of [[`o-div-${corrida}.ficticio.csv`, ORD + compra + "\n"], [`d-div-${corrida}.ficticio.csv`, `${DIV}${iso(d(-100))},${NEMO},,450.50\n`]] as const) {
    const r = await importarArchivoTrii(db, { nombreArchivo: archivo, contenido: bytes(csv), usuarioId: duenoId });
    if (r.estado !== "CARGADO") throw new Error(`siembra ${archivo}: ${r.estado} ${r.errores.map((e) => e.codigo).join(",")}`);
  }
  await construirLotes(db);
  especieId = (await db.instrumento.findFirstOrThrow({ where: { nemotecnico: NEMO } })).id;
  await decretar(1, d(-130), d(-110), d(-100), "4.505");
  await decretar(2, d(-5), d(50), d(60), "5");
  await db.dividendoYahoo.createMany({
    data: [
      { instrumentoId: especieId, instante: new Date(d(-110).getTime() + 14.5 * 3_600_000), valor: "4.505", fuente: "yahoo:div" },
      { instrumentoId: especieId, instante: new Date(d(-300).getTime() + 14.5 * 3_600_000), valor: "4", fuente: "yahoo:div" },
    ],
  });
}, 60_000);

afterAll(async () => {
  const cargas = (await db.cargaArchivo.findMany({ where: { nombreArchivo: { endsWith: `-${corrida}.ficticio.csv`, not: { startsWith: "decretos-" } } }, select: { id: true } })).map((x) => x.id);
  // El dividendo de Trii también es de solo inserción y lo cita su fila de origen: se borra con el procedimiento del dueño, antes de la limpieza.
  await db.$transaction(async (tx) => {
    await tx.$executeRawUnsafe("SET LOCAL inv.reversion = 'on'");
    await tx.$executeRawUnsafe(`DELETE FROM dividendo WHERE "instrumentoId" = '${especieId}'`);
  });
  await limpiarEspecies(db, { instrumentos: [especieId], cargas, decretos });
  await db.$disconnect();
});

describe("datosDividendos · la especie sembrada", () => {
  it("la rentabilidad es neto 12 m ÷ el costo del tablero (costoVivo del lote): 450,50 ÷ 100.000 = 0,45 %", async () => {
    const v = await datosDividendos(db, HOY, "1a");
    const dial = v.dials.items.find((x) => x.titulo === NEMO);
    expect(dial?.valor).toBe("0,45");
    const fila = v.pagado.filas.find((f) => f.especie === NEMO);
    expect(fila).toMatchObject({ pagos: "1", neto: "$ 451", rentabilidad: "0,45 %" });
    expect(fila!.ultimoPago).toBe(fechaTexto(d(-100)));
    expect(v.dials.nota).toContain(`${NEMO} $ 100.000`);
  });

  it("el evento de Yahoo del día de la fecha ex cuadra con el decreto y con lo cobrado (4,505 × 100 = 450,50); el más viejo, de antes de comprar, no trae control de cobrado", async () => {
    const v = await datosDividendos(db, HOY, "1a");
    const tarjetas = v.yahoo.tarjetas.filter((t) => t.especie === NEMO);
    expect(tarjetas).toHaveLength(2);
    const reciente = tarjetas[0]!;
    expect(reciente.fecha).toBe(fechaTexto(d(-110)));
    expect(reciente.valor).toBe("$ 4,51");
    expect(reciente.chips.map((c) => c.texto)).toEqual(["✓ Cuadra con el decreto", "✓ Cuadra con lo cobrado"]);
    expect(reciente.tono).toBe("ok");
    const viejo = tarjetas[1]!;
    expect(viejo.chips.map((c) => c.texto)).toEqual(["! Valor atípico frente a los decretos y a sus otros eventos · por verificar"]);
    expect(viejo.tono).toBe("med");
  });

  it("la proyección: el decreto futuro (5 × 100 = $ 500) es DECRETADO en su mes; el decreto pagado no se cuenta", async () => {
    const v = await datosDividendos(db, HOY, "1a");
    const filas = v.proyeccion.filas.filter((f) => f.especie === NEMO);
    expect(filas).toEqual([expect.objectContaining({ mes: mesDe(d(60)), bruto: "$ 500", origen: "Decretado" })]);
  });

  it("el horizonte de 6 meses y el de 2 años traen la misma especie; a 2 años, el último decreto se repite en su época", async () => {
    const seis = await datosDividendos(db, HOY, "6m");
    expect(seis.proyeccion.clave).toBe("6m");
    const dos = await datosDividendos(db, HOY, "2a");
    const suyas = dos.proyeccion.filas.filter((f) => f.especie === NEMO);
    expect(suyas.map((f) => f.origen)).toEqual(["Decretado", "Supuesto"]);
    expect(suyas[1]!.mes).toBe(mesDe(d(60 + 365)));
  });

  it("solo lee: la lectura no escribió nada en dividendo_yahoo, dividendo ni dividendo_decretado", async () => {
    const contar = async () => [await db.dividendoYahoo.count(), await db.dividendo.count(), await db.dividendoDecretado.count()];
    const antes = await contar();
    await datosDividendos(db, HOY, "1a");
    expect(await contar()).toEqual(antes);
  });

  it("el SQL de la lectura nunca selecciona el crudo ni el encargo (solo las columnas de dividendos)", async () => {
    const v = await datosDividendos(db, HOY, "1a");
    expect(JSON.stringify(v)).not.toMatch(/crudo|cifrad|encargo/i);
  });
});

describe("datosDividendos · tipo de dato", () => {
  it("la vista es JSON puro (strings y números): sin Decimal, Date ni BigInt", async () => {
    const v = await datosDividendos(db, HOY, "1a");
    expect(() => JSON.stringify(v)).not.toThrow();
    expect(JSON.parse(JSON.stringify(v))).toEqual(v);
    expect(Prisma.Decimal.isDecimal(v.netoAcumulado.valor)).toBe(false);
  });
});
