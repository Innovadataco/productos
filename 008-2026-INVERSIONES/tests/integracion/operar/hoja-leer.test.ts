// El lector de UNA especie de la hoja de vida (HOJA-1) contra la base de PRUEBAS: órdenes ficticias importadas con el importador
// de Trii, lotes por `construirLotes`, cierres ficticios, un decreto por su camino único y una versión del plan por el dominio.
// La base es compartida y las pruebas corren en serie: se afirma solo sobre las especies propias (HJ<corrida>*) y el plan, que
// es global y solo avanza, se crea después de la última versión (como informe.test.ts). Datos inventados, fechas de 2027.
import { Prisma, PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ENCABEZADO_DECRETOS } from "@/datos-oficiales/decretos/csv";
import { pagosPendientesEnFoto, proximosEnFoto } from "@/datos-oficiales/decretos/leer";
import { importarDecretos } from "@/datos-oficiales/decretos/importar";
import { recalcularTrasDecreto } from "@/datos-oficiales/decretos/recalcular-tras";
import { enSoloLectura } from "@/conciliacion/leer";
import { registrarDecision } from "@/plan/decisiones";
import { resultadosDeDecisiones } from "@/plan/resultados-lote";
import { armarDividendos } from "@/operar/hoja/dividendos";
import { armarPlan } from "@/operar/hoja/plan";
import { armarRenglonDividendo } from "@/operar/hoja/renglones";
import { recortarHistoria } from "@/operar/hoja/recorte";
import { leerEntradas, leerEntradasDeEspecie } from "@/proyecciones/leer";
import { posiciones } from "@/lotes/posiciones";
import { registrarLoteEscision } from "@/lotes/escision";
import { importarArchivoTrii } from "@/importacion/trii/importar";
import { construirLotes } from "@/lotes/construir";
import { armarEncabezado, filaDeLaEspecie } from "@/operar/hoja/encabezado";
import { armarHistorial } from "@/operar/hoja/historial";
import { leerEspecie } from "@/operar/hoja/leer";
import type { DatosEspecie } from "@/operar/hoja/tipos";
import { sumarDias } from "@/plan/fechas";
import { crearVersionPlan } from "@/plan/versiones";
import { fechaEnBogota } from "@/precios/horario";
import { gananciaTotalDe } from "@/tablero/calculo";
import { obtenerResumen } from "@/tablero/datos";

const consultas: string[] = [];
const dbLeer = new PrismaClient({ log: [{ emit: "event", level: "query" }] });
dbLeer.$on("query", (e) => consultas.push(`${e.query} -- ${e.params}`));
const db = new PrismaClient();
const corrida = Date.now().toString(36).toUpperCase().slice(-5);
const NEMO = { viva: `HJ${corrida}V`, cerrada: `HJ${corrida}C`, ajena: `HJ${corrida}X` } as const;
const DUENO = { rol: "DUENO" } as const;
const NOTA_DECRETO = "Nota ficticia de la hoja";
const HOY = new Date("2027-06-15T00:00:00.000Z");
const HOY_REAL = fechaEnBogota(new Date());
const VIGENCIA_MINIMA = new Date("2023-02-09T00:00:00.000Z"); // desde 2023: conciliacion.test.ts exige que nadie escriba antes (candado: tests/unit/plan/integracion-sin-fechas-viejas.test.ts)
const ORD = "Fecha y hora,Símbolo de la acción,Tipo de orden,Estado,Acciones completadas,Acciones pendientes,Precio por acción,Total invertido,Valor comisión,Total estimado\n";
const csv = (t: string) => new TextEncoder().encode(t);
const dia = (iso: string) => new Date(`${iso}T00:00:00Z`);
const iso = (d: Date) => d.toISOString().slice(0, 10);
const ids: Record<keyof typeof NEMO | "destino", string> = { viva: "", cerrada: "", ajena: "", destino: "" };
let duenoEmail = "";
let numeroVersion = 0;

async function sembrarOrdenes(duenoId: string): Promise<void> {
  const imp = async (nombre: string, texto: string) => {
    const r = await importarArchivoTrii(db, { nombreArchivo: nombre, contenido: csv(texto), usuarioId: duenoId });
    if (r.estado !== "CARGADO") throw new Error(`${nombre} quedó ${r.estado}`);
  };
  const v = NEMO.viva, c = NEMO.cerrada, x = NEMO.ajena;
  await imp(`hoja-ordenes-${corrida}.ficticio.csv`, ORD + [
    `"12 ene 2027, 10:00 a. m.",${v},Compra,Aprobado,100,0,10.0,1000.0,7.0,1007.0`,
    `"4 mar 2027, 10:00 a. m.",${v},Venta,Aprobado,40,0,15.0,600.0,7.0,593.0`,
    `"12 ene 2027, 10:00 a. m.",${c},Compra,Aprobado,50,0,20.0,1000.0,7.0,1007.0`,
    `"2 feb 2027, 10:00 a. m.",${c},Venta,Aprobado,50,0,25.0,1250.0,7.0,1243.0`,
    `"12 ene 2027, 10:00 a. m.",${x},Compra,Aprobado,10,0,5.0,50.0,7.0,57.0`,
    "",
  ].join("\n"));
  await imp(`hoja-dividendos-${corrida}.ficticio.csv`, `Fecha y hora,Ticker,Estado,Valor total\n2027-04-15,${v},,33.0\n`);
  await construirLotes(db);
  // Una escisión de la viva hacia un destino nuevo (el evento va dentro del historial; sin lotes ni fracción).
  const destino = await db.instrumento.create({ data: { tipo: "ACCION", nemotecnico: `HJ${corrida}D`, nombre: "Destino ficticio de la hoja" } });
  ids.destino = destino.id;
  await db.eventoCorporativo.create({ data: { tipo: "ESCISION", fecha: dia("2027-02-26"), origenId: (await db.instrumento.findFirstOrThrow({ where: { nemotecnico: v } })).id, destinoId: destino.id } });
  for (const k of Object.keys(NEMO) as (keyof typeof NEMO)[]) ids[k] = (await db.instrumento.findFirstOrThrow({ where: { nemotecnico: NEMO[k] } })).id;
}

async function sembrarCierres(): Promise<void> {
  const fila = (instrumentoId: string, f: string, precio: number, fuente = "yahoo", traidoEn?: Date) =>
    ({ instrumentoId, fecha: dia(f), precio: new Prisma.Decimal(precio), fuente, estado: "NO_VERIFICADO" as const, ...(traidoEn ? { traidoEn } : {}) });
  await db.precioCierre.createMany({
    data: [
      fila(ids.viva, "2016-03-01", 9), fila(ids.viva, "2027-01-12", 10), fila(ids.viva, "2027-03-04", 15), fila(ids.viva, "2027-06-11", 11), fila(ids.viva, "2027-06-14", 12),
      // Otra fuente el mismo día, traída después: gana en el tablero (la regla de src/tablero/cierres.ts) pero no es un cierre de Yahoo.
      fila(ids.viva, "2027-06-14", 12.5, "manual", new Date("2027-06-15T01:00:00Z")),
      fila(ids.cerrada, "2027-01-12", 20), fila(ids.cerrada, "2027-02-02", 25), fila(ids.cerrada, "2027-03-01", 26),
      fila(ids.ajena, "2027-01-12", 5), fila(ids.ajena, "2027-06-14", 6),
    ],
  });
}

async function sembrarPlan(duenoId: string): Promise<void> {
  const ultima = await db.planVersion.findFirst({ orderBy: { version: "desc" }, select: { vigenteDesde: true } });
  const vigenteDesde = ultima && ultima.vigenteDesde >= VIGENCIA_MINIMA ? sumarDias(ultima.vigenteDesde, 1) : VIGENCIA_MINIMA;
  if (vigenteDesde > HOY_REAL) throw new Error("La base de pruebas tiene versiones del plan que empiezan después de hoy: reiníciela.");
  const v = await crearVersionPlan(db, {
    vigenteDesde, motivo: "Plan ficticio de la hoja de vida", autorId: duenoId,
    reglas: [
      { instrumentoId: ids.viva, condicion: "CIERRE_BAJO", nivel: "9.5", accion: "VENDER", cantidad: 10n, plazoHasta: null, detalle: "Regla ficticia de la viva" },
      { instrumentoId: ids.ajena, condicion: "CIERRE_SOBRE", nivel: "8", accion: "VENDER", cantidad: 1n, plazoHasta: null, detalle: "Regla ficticia de la ajena" },
      { instrumentoId: null, condicion: "LIBRE", nivel: null, accion: "NO_ACTUAR", cantidad: null, plazoHasta: null, detalle: "Orden límite siempre (ficticia)" },
    ],
  }, { hoy: HOY_REAL });
  numeroVersion = v.version;
}

async function sembrarDecretos(): Promise<void> {
  const linea = (nemo: string, valor: string, cuota = "1", ex = "2027-07-08", pago = "2027-07-15", nota = "") =>
    [nemo, "ORDINARIO", "2027-06-01", cuota, valor, "COP", "DINERO", ex, pago, "sfc:FICTICIO-HOJA-1", "", nota].join(",");
  // La cuota 2 de la viva ya pasó su ex (10-jun) y llega el 20-jun: con hoy = 15-jun es un pago pendiente.
  const contenido = csv(`${ENCABEZADO_DECRETOS.join(",")}\n${linea(NEMO.viva, "25.5", "1", "2027-07-08", "2027-07-15", NOTA_DECRETO)}\n${linea(NEMO.viva, "10", "2", "2027-06-10", "2027-06-20")}\n${linea(NEMO.ajena, "3")}\n`);
  const r = await importarDecretos(db, { contenido, email: duenoEmail, aplicar: true }, { ahora: new Date(HOY.getTime() + 17 * 3_600_000), recalcular: recalcularTrasDecreto });
  if (r.estado !== "APLICADO") throw new Error(`Los decretos no se registraron: ${r.estado === "RECHAZADO" ? r.hallazgos.map((h) => `${h.linea}:${h.codigo}`).join(", ") : r.estado}`);
}

/** Un lote de escisión para el destino (la especie con escisión) y un evento de Yahoo de la viva, a un día de la ex de su cuota 1. */
async function sembrarEscisionYYahoo(): Promise<void> {
  await registrarLoteEscision(db, { destino: `HJ${corrida}D`, fechaEvento: "2027-02-26", cantidad: "5", costoUnitario: "10" });
  await db.dividendoYahoo.create({ data: { instrumentoId: ids.viva, instante: new Date("2027-07-07T17:00:00Z"), valor: new Prisma.Decimal("25.5"), fuente: "yahoo" } });
}

let decisionViva = "";
let decisionAjena = "";
let vigenteDesdePlan = new Date(0);

/** Una decisión de la viva y una de la ajena, en la fecha desde la que rige la versión creada (la única que se puede citar). */
async function sembrarDecisiones(duenoId: string): Promise<void> {
  vigenteDesdePlan = (await db.planVersion.findFirstOrThrow({ where: { version: numeroVersion }, select: { vigenteDesde: true } })).vigenteDesde;
  const base = { fechaDecision: vigenteDesdePlan, accion: "NO_ACTUAR" as const, cantidad: 10n, motivo: "Decisión ficticia de la hoja", autorId: duenoId };
  decisionViva = (await registrarDecision(db, { ...base, instrumentoId: ids.viva }, { hoy: HOY_REAL })).id;
  decisionAjena = (await registrarDecision(db, { ...base, instrumentoId: ids.ajena }, { hoy: HOY_REAL })).id;
}

beforeAll(async () => {
  const nombre = (await db.$queryRaw<{ db: string }[]>`SELECT current_database() AS db`)[0]?.db ?? "";
  if (!nombre.endsWith("_test")) throw new Error(`Se negó a correr sobre «${nombre}»: solo bases *_test`);
  duenoEmail = `dueno-hoja-${corrida.toLowerCase()}@ejemplo.invalid`;
  const dueno = await db.usuario.create({ data: { email: duenoEmail, rol: "DUENO" } });
  await sembrarOrdenes(dueno.id);
  await sembrarCierres();
  await sembrarPlan(dueno.id);
  await sembrarDecretos();
  await sembrarEscisionYYahoo();
  await sembrarDecisiones(dueno.id);
});

afterAll(async () => {
  await Promise.all([db.$disconnect(), dbLeer.$disconnect()]);
});

/** Lee y devuelve las consultas que hizo SOLO esa lectura. */
async function leerConRegistro(id: string, hoy = HOY): Promise<{ datos: DatosEspecie | null; sql: string[] }> {
  consultas.length = 0;
  const datos = await leerEspecie(dbLeer as unknown as PrismaClient, DUENO, id, hoy);
  await new Promise((r) => setTimeout(r, 50)); // los eventos de consulta llegan después
  return { datos, sql: [...consultas] };
}

describe("leerEspecie · solo la especie pedida", () => {
  it("trae las órdenes, los lotes, las asignaciones y los dividendos de la viva, y nada de las otras", async () => {
    const { datos, sql } = await leerConRegistro(ids.viva);
    const d = datos!;
    expect([d.instrumento.id, d.instrumento.nemotecnico]).toEqual([ids.viva, NEMO.viva]);
    expect(d.ordenes.map((o) => [o.lado, o.cantidad, iso(o.fecha)]).sort()).toEqual([["COMPRA", 100n, "2027-01-12"], ["VENTA", 40n, "2027-03-04"]]);
    expect([d.lotes.length, d.asignaciones.length, d.dividendos.map((x) => x.montoNeto.toString())]).toEqual([1, 1, ["33"]]);
    expect(d.entradas.posiciones.map((p) => p.instrumentoId)).toEqual([ids.viva]);
    const todo = JSON.stringify(d, (_k, v) => (typeof v === "bigint" ? v.toString() : v));
    expect(todo).not.toContain(ids.cerrada);
    expect(todo).not.toContain(ids.ajena);
    expect(sql.some((s) => s.includes(ids.ajena) || s.includes(ids.cerrada))).toBe(false);
  });

  it("los eventos corporativos de la especie vienen con sus nemotécnicos y solo los de ella", async () => {
    const d = (await leerConRegistro(ids.viva)).datos!;
    expect(d.eventos.map((e) => [e.tipo, iso(e.fecha), e.origenNemotecnico, e.destinoNemotecnico])).toEqual([["ESCISION", "2027-02-26", NEMO.viva, `HJ${corrida}D`]]);
    expect((await leerConRegistro(ids.cerrada)).datos!.eventos).toEqual([]);
    const fila = armarHistorial(d);
    if (fila.tipo !== "OK") throw new Error("historial");
    expect(fila.valor.filas.filter((f) => f.tipo === "EVENTO").map((f) => [iso(f.fecha), f.evento?.rol, f.evento?.contraparte])).toEqual([["2027-02-26", "ORIGEN", `HJ${corrida}D`]]);
  });

  it("la posición viva sale de los lotes y las asignaciones de la especie", async () => {
    const d = (await leerConRegistro(ids.viva)).datos!;
    expect([d.posicion?.cantidad, d.posicion?.costoVivo.toString(), d.posicion?.lotesVivos, d.incompleta]).toEqual([60n, "600", 1, false]);
    expect(d.entradas.posiciones[0]).toMatchObject({ tipo: "ACCION", cantidad: 60 });
  });

  it("los dos últimos cierres siguen la regla del tablero: un cierre por día, gana el traído después", async () => {
    const d = (await leerConRegistro(ids.viva)).datos!;
    expect(d.ultimosCierres.map((c) => [iso(c.fecha), c.precio.toString(), c.fuente])).toEqual([["2027-06-14", "12.5", "manual"], ["2027-06-11", "11", "yahoo"]]);
    // La historia para el motor es solo la de Yahoo.
    expect(d.entradas.posiciones[0]).toMatchObject({ cierres: expect.arrayContaining([expect.objectContaining({ precio: 12 })]) });
  });

  it("una especie CERRADA trae su posición nula y sus cierres desde el primero", async () => {
    const d = (await leerConRegistro(ids.cerrada)).datos!;
    expect([d.posicion, d.incompleta]).toEqual([null, false]);
    const accion = d.entradas.posiciones[0]!;
    expect(accion.tipo === "ACCION" && accion.cantidad).toBe(0);
    expect(accion.tipo === "ACCION" && accion.cierres.map((c) => iso(c.dia))).toEqual(["2027-01-12", "2027-02-02", "2027-03-01"]);
    expect([d.ordenes.length, d.asignaciones.length]).toEqual([2, 1]);
  });

  it("los decretos próximos y las reglas del plan son solo de la especie", async () => {
    const d = (await leerConRegistro(ids.viva)).datos!;
    expect(d.proximos.map((p) => [p.instrumentoId, p.valorPorAccion.toString(), iso(p.fechaEx), p.tenencia])).toEqual([[ids.viva, "25.5", "2027-07-08", 60n]]);
    expect(d.versionPlan).toBe(numeroVersion);
    expect(d.reglas.map((r) => [r.instrumentoId, r.detalle])).toEqual([[ids.viva, "Regla ficticia de la viva"]]);
  });

  it("un id que no existe, o que no es una acción, da null", async () => {
    expect((await leerConRegistro("no-existe-hoja")).datos).toBeNull();
    const fondo = await db.instrumento.findFirst({ where: { tipo: { not: "ACCION" } }, select: { id: true } });
    if (fondo) expect((await leerConRegistro(fondo.id)).datos).toBeNull();
  });

  it("la familia (solo lectura) recibe null y la base no recibe ni una consulta", async () => {
    consultas.length = 0;
    expect(await leerEspecie(dbLeer as unknown as PrismaClient, { rol: "FAMILIA" }, ids.viva, HOY)).toBeNull();
    await new Promise((r) => setTimeout(r, 50));
    expect(consultas).toEqual([]);
  });

  it("un hoy que no es fecha de negocio se rechaza antes de leer", async () => {
    await expect(leerEspecie(dbLeer as unknown as PrismaClient, DUENO, ids.viva, new Date("2027-06-15T10:00:00Z"))).rejects.toBeInstanceOf(RangeError);
  });
});

describe("leerEspecie · nunca la fila cifrada ni el encargo, y nunca escribe", () => {
  it("ninguna consulta toca fila_fuente, el crudo ni el encargo", async () => {
    const { sql } = await leerConRegistro(ids.viva);
    expect(sql.length).toBeGreaterThan(0);
    const consulta = sql.map((s) => s.split(" -- ")[0]!).join("\n");
    expect(consulta).not.toMatch(/fila_fuente|crudo|encargo/i);
  });

  it("todo corre en una transacción de solo lectura y sin INSERT, UPDATE ni DELETE", async () => {
    const { sql } = await leerConRegistro(ids.cerrada);
    const textos = sql.map((s) => s.split(" -- ")[0]!.trim());
    expect(textos.some((t) => /SET TRANSACTION READ ONLY/i.test(t))).toBe(true);
    expect(textos.filter((t) => /^(INSERT|UPDATE|DELETE|TRUNCATE|ALTER|CREATE|DROP)\b/i.test(t))).toEqual([]);
  });

  it("no cambia ninguna tabla que lee", async () => {
    const contar = async () => [await db.orden.count(), await db.lote.count(), await db.asignacionVenta.count(), await db.dividendo.count(), await db.precioCierre.count()];
    const antes = await contar();
    await leerConRegistro(ids.viva);
    await leerConRegistro(ids.cerrada);
    expect(await contar()).toEqual(antes);
  });
});

describe("la hoja cuadra con el tablero de la base", () => {
  it("viva: el resultado total y los totales del historial son los de la fila del tablero", async () => {
    const d = (await leerConRegistro(ids.viva)).datos!;
    const fila = (await obtenerResumen(db)).tablero.filas.find((f) => f.nemotecnico === NEMO.viva)!;
    const e = armarEncabezado(d, null);
    if (e.resultadoTotal.tipo !== "OK") throw new Error("resultado");
    expect(e.resultadoTotal.valor.total.equals(gananciaTotalDe(fila))).toBe(true);
    expect(filaDeLaEspecie(d)!.cantidad).toBe(fila.cantidad);
    const h = armarHistorial(d);
    if (h.tipo !== "OK") throw new Error("historial");
    expect([h.valor.totales.realizado, h.valor.totales.dividendos, h.valor.totales.comisiones].map(String)).toEqual([fila.realizada, fila.dividendos, fila.comisiones].map(String));
    expect(e.precio.tipo === "OK" && e.precio.valor.precio.toString()).toBe("12.5");
  });

  it("cerrada: el resultado total es el de la fila cerrada del tablero", async () => {
    const d = (await leerConRegistro(ids.cerrada)).datos!;
    const fila = (await obtenerResumen(db)).tablero.cerradas.find((f) => f.nemotecnico === NEMO.cerrada)!;
    const e = armarEncabezado(d, null);
    if (e.resultadoTotal.tipo !== "OK") throw new Error("resultado");
    expect(e.resultadoTotal.valor.total.equals(gananciaTotalDe(fila))).toBe(true);
    expect(e.posicion).toEqual({ tipo: "SIN_POSICION" });
    const h = armarHistorial(d);
    if (h.tipo !== "OK") throw new Error("historial");
    expect(h.valor.totales.realizado.toString()).toBe("250"); // 1250 − 1000
    expect(h.valor.filas.map((f) => f.tipo)).toEqual(["VENTA", "COMPRA"]);
  });
});

describe("M3(a): calcularPosiciones de una sola especie da lo mismo que posiciones() de todas", () => {
  it("una especie con escisión, como origen (la viva) y como destino (con su lote de escisión)", async () => {
    const todas = await posiciones(db);
    for (const [clave, cantidadEsperada] of [["viva", 60n], ["destino", 5n]] as const) {
      const d = (await leerConRegistro(ids[clave])).datos!;
      const deTodas = todas.posiciones.find((p) => p.instrumentoId === ids[clave])!;
      expect([d.posicion?.cantidad, d.posicion?.costoVivo.toString(), d.posicion?.lotesVivos]).toEqual([deTodas.cantidad, deTodas.costoVivo.toString(), deTodas.lotesVivos]);
      expect(d.posicion?.cantidad).toBe(cantidadEsperada);
      expect(d.incompleta).toBe(todas.especiesIncompletas.includes(ids[clave]));
    }
  });

  it("el destino trae su lote de escisión y su evento como destino", async () => {
    const d = (await leerConRegistro(ids.destino)).datos!;
    expect(d.lotes.map((l) => [l.origen, l.cantidad, l.eventoId !== null])).toEqual([["ESCISION", 5n, true]]);
    expect(d.eventos.map((e) => [e.destinoId, e.origenId])).toEqual([[ids.destino, ids.viva]]);
  });
});

describe("M3(b): leerEntradasDeEspecie da lo mismo que leerEntradas para esa especie", () => {
  const deLaEspecie = (hoy: Date) => enSoloLectura(db, (tx) => leerEntradasDeEspecie(tx, hoy, { instrumentoId: ids.viva, nemotecnico: NEMO.viva, cantidad: 60n }, false));

  it("la acción es la misma (dividendos, decretos, movimientos, escisiones y días no hábiles), salvo que la de una especie trae los cierres desde el primero", async () => {
    const [una, todas] = [await deLaEspecie(HOY), await leerEntradas(db, HOY)];
    const a = una.posiciones[0]!;
    const b = todas.posiciones.find((p) => p.instrumentoId === ids.viva)!;
    if (a.tipo !== "ACCION" || b.tipo !== "ACCION") throw new Error("acción");
    expect({ ...a, cierres: null }).toEqual({ ...b, cierres: null });
    expect(una.escisiones).toEqual(todas.escisiones.filter((e) => e.origenId === ids.viva || e.destinoId === ids.viva));
    // leerEntradas deja fuera de `cierresDestino` a los destinos que están vivos (sus cierres van en sus posiciones: aquí el destino
    // tiene su lote de escisión); la de una especie los trae siempre, porque su historia no tiene otra posición donde buscarlos.
    const posicionDestino = todas.posiciones.find((p) => p.instrumentoId === ids.destino);
    expect(posicionDestino).toBeDefined();
    expect(una.cierresDestino).toEqual({ [ids.destino]: posicionDestino?.tipo === "ACCION" ? posicionDestino.cierres : null });
    expect(una.noHabiles).toEqual(todas.noHabiles);
  });

  it("con la historia recortada a ANIOS_HISTORIA_MAX (B4), los cierres también: lo de 2016 queda fuera, como en leerEntradas", async () => {
    const [una, todas] = [await deLaEspecie(HOY), await leerEntradas(db, HOY)];
    const a = una.posiciones[0]!;
    const b = todas.posiciones.find((p) => p.instrumentoId === ids.viva)!;
    if (a.tipo !== "ACCION" || b.tipo !== "ACCION") throw new Error("acción");
    expect(a.cierres.map((c) => iso(c.dia))).toContain("2016-03-01");
    expect(b.cierres.map((c) => iso(c.dia))).not.toContain("2016-03-01");
    const recortada = recortarHistoria(una).posiciones[0]!;
    expect(recortada.tipo === "ACCION" && recortada.cierres).toEqual(b.cierres);
    expect(recortada).toEqual(b);
  });
});

describe("dividendos de la hoja contra el panel de decretos", () => {
  it("proximosEnFoto de la especie es lo mismo que el de todas, filtrado a la especie", async () => {
    const [una, todas] = await enSoloLectura(db, async (tx) => [await proximosEnFoto(tx, HOY, ids.viva), await proximosEnFoto(tx, HOY)] as const);
    expect(una.map((p) => p.id)).toEqual(todas.filter((p) => p.instrumentoId === ids.viva).map((p) => p.id));
    expect(una).toEqual(todas.filter((p) => p.instrumentoId === ids.viva));
  });

  it("la cuota 2 (ex pasada, pago 20-jun) no es un próximo sino un pago pendiente, y no se repite en los dos", async () => {
    const d = (await leerConRegistro(ids.viva)).datos!;
    expect(d.proximos.map((p) => [p.cuota, iso(p.fechaEx)])).toEqual([[1, "2027-07-08"]]);
    expect(d.pagosPendientes.map((p) => [p.cuota, iso(p.fechaEx), iso(p.fechaPago), p.tenencia, p.brutoEstimado?.toString()])).toEqual([[2, "2027-06-10", "2027-06-20", 60n, "600"]]); // 60 acciones al cierre previo a la ex (la venta del 4-mar ya cuenta), por $ 10
    const todos = await enSoloLectura(db, (tx) => pagosPendientesEnFoto(tx, HOY));
    expect(todos.filter((p) => p.instrumentoId === ids.viva).map((p) => p.id)).toEqual(d.pagosPendientes.map((p) => p.id));
    expect(todos.some((p) => p.instrumentoId === ids.ajena)).toBe(false);
  });

  it("el renglón toma el próximo (ex ≥ hoy); con hoy después de la ex de la cuota 1 y antes de su pago, dice «Pago pendiente»", async () => {
    const hoy = armarRenglonDividendo((await leerConRegistro(ids.viva)).datos!);
    expect(hoy.tipo === "OK" && [hoy.valor.estado, iso(hoy.valor.fechaEx)]).toEqual(["PROXIMO", "2027-07-08"]);
    const luego = armarRenglonDividendo((await leerConRegistro(ids.viva, new Date("2027-07-12T00:00:00Z"))).datos!);
    expect(luego.tipo === "OK" && [luego.valor.estado, luego.valor.brutoEstimado?.toString(), iso(luego.valor.fechaPago)]).toEqual(["PAGO_PENDIENTE", "1530", "2027-07-15"]);
    const despues = armarRenglonDividendo((await leerConRegistro(ids.viva, new Date("2027-07-16T00:00:00Z"))).datos!);
    expect(despues).toEqual({ tipo: "DATOS_INSUFICIENTES", motivo: "SIN_DECRETOS" });
  });

  it("la sección «Dividendos» trae los decretos con su fuente y el chip de D2 del evento de Yahoo; lo de otra especie no entra", async () => {
    const d = (await leerConRegistro(ids.viva)).datos!;
    expect(d.decretos.map((x) => x.instrumentoId)).toEqual([ids.viva, ids.viva]);
    expect(d.yahoo.map((y) => [y.instrumentoId, y.valor.toString()])).toEqual([[ids.viva, "25.5"]]);
    const s = armarDividendos(d);
    if (s.tipo !== "OK") throw new Error("dividendos");
    expect(s.valor.proximos.map((p) => [p.clase, p.fuente, p.nota])).toEqual([["PAGO_PENDIENTE", "SFC", null], ["PROXIMO", "SFC", NOTA_DECRETO]]);
    expect(s.valor.proximos[1]!.chips.map((c) => c.texto)).toContain("✓ Cuadra con el decreto");
    expect(s.valor.pagadoPorAnio.map((a) => [a.anio, a.neto.toString()])).toEqual([[2027, "33"]]);
  });
});

describe("el plan de la hoja: versiones, reglas y decisiones de la especie", () => {
  it("la versión creada trae la regla de la viva y nada de la ajena; las versiones sin regla de ella vienen con la lista vacía", async () => {
    const d = (await leerConRegistro(ids.viva)).datos!;
    const mia = d.versionesPlan.find((v) => v.version === numeroVersion)!;
    expect(mia.reglas.map((r) => [r.instrumentoId, r.detalle])).toEqual([[ids.viva, "Regla ficticia de la viva"]]);
    expect(d.versionesPlan.filter((v) => v.version !== numeroVersion).every((v) => v.reglas.every((r) => r.instrumentoId === ids.viva))).toBe(true);
    expect(d.versionesPlan.map((v) => v.version)).toEqual([...d.versionesPlan.map((v) => v.version)].sort((a, b) => a - b));
    const plan = armarPlan(d);
    expect(plan.tipo === "OK" && plan.valor.vigente?.version).toBe(numeroVersion);
  });

  it("las decisiones son solo las de la especie, con el resultado que da resultadosDeDecisiones", async () => {
    const d = (await leerConRegistro(ids.viva)).datos!;
    expect(d.decisiones.map((x) => x.id)).toEqual([decisionViva]);
    expect(d.decisiones.map((x) => x.id)).not.toContain(decisionAjena);
    const esperado = (await resultadosDeDecisiones(db, [decisionViva], HOY)).get(decisionViva)!;
    expect(d.resultadosDecisiones.get(decisionViva)).toEqual(esperado);
    expect(d.decisionesCortadas).toBe(false);
  });

  it("con hoy a pocos días de la decisión, los dos plazos quedan «pendiente»", async () => {
    const hoy = new Date(vigenteDesdePlan.getTime() + 3 * 86_400_000);
    const plan = armarPlan((await leerConRegistro(ids.viva, hoy)).datos!);
    if (plan.tipo !== "OK") throw new Error("plan");
    expect(plan.valor.decisiones.map((x) => [x.id, x.d30, x.d90])).toEqual([[decisionViva, { estado: "PENDIENTE" }, { estado: "PENDIENTE" }]]);
  });

  it("una especie sin plan ni decisiones (la cerrada): datos insuficientes SIN_REGLA", async () => {
    expect(armarPlan((await leerConRegistro(ids.cerrada)).datos!)).toEqual({ tipo: "DATOS_INSUFICIENTES", motivo: "SIN_REGLA" });
  });
});
