// INV-SPEC-18 · F1 (ROJO) · un movimiento esperado NO es caja y NO cambia ninguna cifra existente. Con una base ficticia sembrada (acciones FICT con órdenes de
// Trii, un decreto en COP y otro en USD, un pago real y una certificación) se mide, sin esperados y con esperados insertados en `movimiento_esperado`:
//   cajaAlCorte · leerEntradas + calcularConciliacion (src/conciliacion) · obtenerResumen (los totales del tablero) · datosDividendos (/dividendos) ·
//   lo pagado (pagadoNeto) · leerEspecie + armarDividendos (la hoja de la especie).
// La igualdad profunda antes/después tiene que valer. ROJO hoy por TABLA AUSENTE: movimiento_esperado no existe hasta la F3 (el INSERT por SQL crudo falla con
// «relation does not exist»); la F3 la crea y entonces lo que queda midiendo es que ninguna cifra se mueva.
// Todo invocable aislado: cajaAlCorte, leerEntradas/calcularConciliacion (con una certificación importada), obtenerResumen, datosDividendos, leerEspecie y
// armarDividendos corren sobre la base de pruebas; ninguno se dejó sin medir. Datos inventados; la base debe terminar en `_test`.
import { createHash } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { datosDividendos } from "@/app/dividendos/datos";
import { calcularConciliacion } from "@/conciliacion/controles";
import { cajaAlCorte, leerEntradas, ordenesAlCorte } from "@/conciliacion/esperado";
import { enSoloLectura } from "@/conciliacion/leer";
import { ENCABEZADO_DECRETOS } from "@/datos-oficiales/decretos/csv";
import { importarDecretos } from "@/datos-oficiales/decretos/importar";
import { recalcularTrasDecreto } from "@/datos-oficiales/decretos/recalcular-tras";
import { leerEntradaPanel } from "@/dividendos/leer";
import { pagadoNeto } from "@/dividendos/pagado";
import { importarCertificacion } from "@/importacion/av/importar";
import { importarArchivoTrii } from "@/importacion/trii/importar";
import { armarDividendos } from "@/operar/hoja/dividendos";
import { leerEspecie } from "@/operar/hoja/leer";
import { obtenerResumen } from "@/tablero/datos";
import { CERTIFICACION_FICTICIA, generarCertificacionPdf, type EspecCertificacion } from "../fixtures/av/certificacion.ficticio";

const db = new PrismaClient();
const DIA = 86_400_000;
const corrida = Date.now().toString(36).toUpperCase().slice(-5);
const nemo = { a: `EA${corrida}`, b: `EB${corrida}`, c: `EC${corrida}` };
const email = `dueno-esp-${corrida.toLowerCase()}@ejemplo.invalid`;
const bytes = (t: string) => new TextEncoder().encode(t);
const iso = (d: Date) => d.toISOString().slice(0, 10);
const mas = (d: Date, dias: number) => new Date(d.getTime() + dias * DIA);
const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const trii = (d: Date) => `"${d.getUTCDate()} ${MESES[d.getUTCMonth()]} ${d.getUTCFullYear()}, 10:00 a. m."`;
const ENC_ORD = "Fecha y hora,Símbolo de la acción,Tipo de orden,Estado,Acciones completadas,Acciones pendientes,Precio por acción,Total invertido,Valor comisión,Total estimado\n";
const ENC_DIV = "Fecha y hora,Ticker,Estado,Valor total\n";
const orden = (d: Date, n: string, cant: number, precio: number) => `${trii(d)},${n},Compra,Aprobado,${cant}/${cant},0,${precio}.0,${cant * precio}.0,0,${cant * precio}.0`;
const decretoCsv = (especie: string, moneda: string, cuota: number, valor: string, anuncio: Date, ex: Date, pago: Date) =>
  [especie, "ORDINARIO", iso(anuncio), String(cuota), valor, moneda, "DINERO", iso(ex), iso(pago), `https://www.bvc.com.co/ficticio/esperados-${cuota}`, "", ""].join(",");

let duenoId = "";
let corte = new Date();
let hoy = new Date();
let certificacionId = "";
const ids: Record<string, string> = {};
let decretoUsdId = "";
let sinEsperados: Awaited<ReturnType<typeof cifras>>;

/** El primer miércoles sin certificación ni festivo desde el 1-sep-2027 (el año sembrado del calendario BVC es 2027): cada corrida usa el suyo (la fecha de corte es única) y arranca entre los rangos que otras pruebas fijan a mano (importar-certificacion, de marzo a julio; importar-certificacion-reintento, desde el 3 de noviembre; tablero-evolucion y series-leer, en marzo). */
async function corteLibre(): Promise<Date> {
  for (let d = new Date(Date.UTC(2027, 8, 1)); ; d = mas(d, 7)) {
    const ocupado = await db.certificacion.findFirst({ where: { fechaCorte: { gte: mas(d, -3), lte: mas(d, 3) } }, select: { id: true } });
    const festivo = await db.calendarioBvc.findFirst({ where: { dia: { gte: mas(d, -5), lte: mas(d, 1) }, esHabil: false }, select: { dia: true } });
    if (!ocupado && !festivo) return d;
  }
}

beforeAll(async () => {
  const base = (await db.$queryRaw<{ db: string }[]>`SELECT current_database() AS db`)[0]?.db ?? "";
  if (!base.endsWith("_test")) throw new Error(`Se negó a correr sobre «${base}»`);
  duenoId = (await db.usuario.create({ data: { email, rol: "DUENO" } })).id;
  corte = await corteLibre();
  hoy = mas(corte, 1);
  const ahora = mas(hoy, 0.6);
  const imp = (nombre: string, t: string) => importarArchivoTrii(db, { nombreArchivo: nombre, contenido: bytes(t), usuarioId: duenoId });
  const compras = mas(corte, -35);
  const pagoA = mas(corte, -14);
  expect((await imp(`o-${corrida}.ficticio.csv`, ENC_ORD + [orden(compras, nemo.a, 100, 1000), orden(compras, nemo.a, 50, 1000), orden(compras, nemo.b, 2000, 20), orden(compras, nemo.c, 10, 32500)].join("\n") + "\n")).estado).toBe("CARGADO");
  expect((await imp(`d-${corrida}.ficticio.csv`, `${ENC_DIV}${iso(pagoA)},${nemo.a},,4613.27\n`)).estado).toBe("CARGADO");
  for (const k of ["a", "b", "c"] as const) ids[k] = (await db.instrumento.findFirstOrThrow({ where: { nemotecnico: nemo[k] } })).id;
  // Un decreto en COP (cobrado) y otro por venir; uno en USD (cobrado, sin TRM) y otro por venir.
  const filas = [
    decretoCsv(nemo.a, "COP", 1, "4.291731", mas(corte, -45), mas(corte, -21), pagoA),
    decretoCsv(nemo.a, "COP", 2, "3.719413", mas(corte, -7), mas(corte, 14), mas(corte, 21)),
    decretoCsv(nemo.b, "USD", 1, "0.123456", mas(corte, -44), mas(corte, -20), mas(corte, -13)),
    decretoCsv(nemo.b, "USD", 2, "0.2", mas(corte, -6), mas(corte, 15), mas(corte, 22)),
  ];
  const r = await importarDecretos(db, { contenido: bytes(`${ENCABEZADO_DECRETOS.join(",")}\n${filas.join("\n")}\n`), email, aplicar: true }, { ahora, recalcular: recalcularTrasDecreto });
  if (r.estado !== "APLICADO") throw new Error(`no se registraron los decretos: ${JSON.stringify(r)}`);
  decretoUsdId = (await db.dividendoDecretado.findFirstOrThrow({ where: { instrumentoId: ids["b"]!, cuota: 2, reemplazadoEn: null } })).id;
  // La certificación del corte (para la conciliación): las mismas especies FICT.
  const fic = await db.instrumento.create({ data: { tipo: "FIC", codigoFic: `7${String(Date.now() % 1000).padStart(3, "0")}9`, nombre: "Fondo ficticio" } });
  const rv = CERTIFICACION_FICTICIA.rentaVariable;
  const espec: EspecCertificacion = {
    ...CERTIFICACION_FICTICIA,
    fondos: [{ ...CERTIFICACION_FICTICIA.fondos[0]!, nit: `9981${String(Date.now() % 100000).padStart(5, "0")}-0` }],
    rentaVariable: [{ ...rv[0]!, nemo: nemo.a }, { ...rv[1]!, nemo: nemo.a }, { ...rv[2]!, nemo: nemo.b }, { ...rv[3]!, nemo: nemo.c }],
    creadoEn: `D:${iso(mas(corte, 1)).replace(/-/g, "")}101500-05'00'`,
  };
  const c = await importarCertificacion(db, { contenido: generarCertificacionPdf(espec), usuarioId: duenoId, fechaCorte: corte, fondoCodigo: fic.codigoFic, hoy: mas(corte, 2) });
  expect(c.errores).toEqual([]);
  certificacionId = (await db.certificacion.findFirstOrThrow({ where: { fechaCorte: corte }, select: { id: true } })).id;
  sinEsperados = await cifras();
});

afterAll(async () => {
  await db.$disconnect();
});

/** Todas las cifras que un esperado no debe mover, de cada lector, en una foto de solo lectura (menos el tablero y los paneles, que traen la suya). */
async function cifras() {
  const { caja, conciliacion, entradas } = await enSoloLectura(db, async (tx) => {
    const ordenes = await ordenesAlCorte(tx, corte);
    const lectura = await leerEntradas(tx, certificacionId);
    return { caja: await cajaAlCorte(tx, corte, [], ordenes), entradas: lectura.entradas, conciliacion: calcularConciliacion(lectura.entradas) };
  });
  const panel = await leerEntradaPanel(db, hoy);
  const hoja = await leerEspecie(db, { rol: "DUENO" }, ids["a"]!, hoy);
  return {
    caja,
    entradas,
    conciliacion,
    tablero: await obtenerResumen(db),
    panelDividendos: await datosDividendos(db, hoy, "1a"),
    pagado: pagadoNeto(panel.cobrados, hoy),
    hoja: hoja === null ? null : { dividendos: armarDividendos(hoja), proximos: hoja.proximos, pagosPendientes: hoja.pagosPendientes },
  };
}

/** Un literal de SQL para un valor inventado (todo es una constante de esta prueba; nada viene de fuera). */
const lit = (v: string | number | bigint | boolean | Date | null): string =>
  v === null ? "NULL" : typeof v === "string" ? `'${v.replace(/'/g, "''")}'` : v instanceof Date ? `'${iso(v)}'` : String(v);

/** Una fila de movimiento_esperado, con el diseño de la SPEC 18 (F3 crea la tabla). Un valor por columna. */
function filaEsperada(c: Record<string, string | number | bigint | boolean | Date | null>): string {
  const columnas = Object.keys(c).map((k) => `"${k}"`).join(", ");
  return `INSERT INTO movimiento_esperado (${columnas}) VALUES (${Object.values(c).map(lit).join(", ")})`;
}

describe("un esperado no cambia ninguna cifra", () => {
  it("(control) medir dos veces sin esperados da lo mismo: la medida es estable", async () => {
    expect(await cifras()).toEqual(sinEsperados);
    // Y la medida no está vacía: hay caja, conciliación, dividendos pagados y decretos.
    expect(sinEsperados.pagado.pagosTotal).toBeGreaterThan(0);
    expect(sinEsperados.conciliacion.controles.length).toBeGreaterThan(0);
    expect(sinEsperados.hoja).not.toBeNull();
  });

  it("con esperados insertados (COP, USD provisional y ANULADO) la caja, la conciliación, el tablero, /dividendos, lo pagado y la hoja dan IGUAL", async () => {
    const clave = (cuota: number, e: string) => createHash("sha256").update(JSON.stringify(["DIVIDENDO", e, "ORDINARIO", iso(mas(corte, -6)), cuota])).digest("hex");
    const decretoCop = await db.dividendoDecretado.findFirstOrThrow({ where: { instrumentoId: ids["a"]!, cuota: 2, reemplazadoEn: null } });
    const comun = { tipo: "DIVIDENDO", version: 1, tipoDividendo: "ORDINARIO", fechaAnuncio: mas(corte, -7), cuota: 2, decretoVersion: 1, cantidadFija: false, retencionOrigen: "SIN_DATO", movimientoRealId: null };
    // Por SQL crudo: la tabla se crea en la F3; hasta entonces este INSERT falla por tabla ausente (el rojo esperado).
    await db.$executeRawUnsafe(filaEsperada({
      ...comun, id: `fict-esp-${corrida}-1`, clave: clave(2, ids["a"]!), instrumentoId: ids["a"]!, decretoId: decretoCop.id, estado: "ESPERADO", fechaDerecho: mas(corte, 14), fechaPago: mas(corte, 21),
      cantidad: 150n, monedaDecreto: "COP", valorPorAccion: "3.719413", bruto: "557.91", brutoCop: "557.91", netoCop: "557.91", provisional: false,
    }));
    await db.$executeRawUnsafe(filaEsperada({
      ...comun, id: `fict-esp-${corrida}-2`, clave: clave(2, ids["b"]!), instrumentoId: ids["b"]!, decretoId: decretoUsdId, estado: "ESPERADO", fechaDerecho: mas(corte, 15), fechaPago: mas(corte, 22),
      cantidad: 2000n, monedaDecreto: "USD", valorPorAccion: "0.2", bruto: "400", brutoCop: "1580100.00", netoCop: "1580100.00", trmValor: "3950.25", trmDesde: mas(corte, 20), provisional: true,
    }));
    await db.$executeRawUnsafe(filaEsperada({
      ...comun, id: `fict-esp-${corrida}-3`, clave: clave(2, ids["c"]!), instrumentoId: ids["c"]!, decretoId: decretoCop.id, estado: "ANULADO", fechaDerecho: mas(corte, 14), fechaPago: mas(corte, 21),
      cantidad: 10n, monedaDecreto: "COP", valorPorAccion: "3.719413", provisional: false,
    }));
    const conEsperados = await cifras();
    expect(conEsperados.caja).toEqual(sinEsperados.caja);
    expect(conEsperados.entradas).toEqual(sinEsperados.entradas);
    expect(conEsperados.conciliacion).toEqual(sinEsperados.conciliacion);
    expect(conEsperados.tablero).toEqual(sinEsperados.tablero);
    expect(conEsperados.panelDividendos).toEqual(sinEsperados.panelDividendos);
    expect(conEsperados.pagado).toEqual(sinEsperados.pagado);
    expect(conEsperados.hoja).toEqual(sinEsperados.hoja);
    // Y los esperados sí están en su tabla (el insert no fue en vacío).
    const n = await db.$queryRawUnsafe<{ n: number }[]>(`SELECT count(*)::int AS n FROM movimiento_esperado WHERE id LIKE 'fict-esp-${corrida}-%'`);
    expect(n[0]?.n).toBe(3);
  });

  it("(control positivo) un pago REAL sí mueve la caja, el tablero y lo pagado: la medida detecta una cifra que cambia", async () => {
    const pago = mas(corte, -3);
    const r = await importarArchivoTrii(db, { nombreArchivo: `d2-${corrida}.ficticio.csv`, contenido: bytes(`${ENC_DIV}${iso(pago)},${nemo.a},,1000.50\n`), usuarioId: duenoId });
    expect(r.estado).toBe("CARGADO");
    const despues = await cifras();
    expect(despues.caja).not.toEqual(sinEsperados.caja);
    expect(despues.pagado).not.toEqual(sinEsperados.pagado);
    expect(despues.tablero).not.toEqual(sinEsperados.tablero);
  });
});

afterAll(async () => {
  // Las tablas de esperados son de solo inserción y retiro: lo que sembró esta prueba se retira (no se borra) para que no quede vigente.
  await db.$executeRawUnsafe(`UPDATE movimiento_esperado SET "reemplazadoEn" = now() WHERE id LIKE 'fict-esp-${corrida}-%' AND "reemplazadoEn" IS NULL`).catch(() => undefined);
});
