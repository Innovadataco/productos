// El formulario de decretos (D1, R3: src/datos-oficiales/decretos/registrar.ts sobre el camino único guardar.ts) contra la
// base de PRUEBAS: graba el autor (registradoPorId) y la carga «formulario-decretos»; reenviar lo mismo no escribe nada;
// editar una cuota es la v2 que retira la v1 y deja la otra cuota intacta; una versión de partida vieja es
// CONFLICTO_CONCURRENTE sin escribir nada (ni de las cuotas que sí cambiaban); anular crea una versión `anulada` con su
// nota (sin nota, rechaza; sin decreto, rechaza); una especie sin registrar no crea instrumentos; el CLI sigue grabando
// a quien carga el CSV. Datos inventados: especies FICT*, el reloj de la prueba en 2027.
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { descifrarCrudo } from "@/cifrado/campos";
import { esSobre } from "@/cifrado/sobre";
import { ENCABEZADO_DECRETOS } from "@/datos-oficiales/decretos/csv";
import { COLUMNAS } from "@/datos-oficiales/decretos/filas";
import { sha256Pedido, type CuotaPedido, type PedidoDecreto } from "@/datos-oficiales/decretos/formulario";
import { leerHistorial } from "@/datos-oficiales/decretos/historial";
import { estadoDe } from "@/datos-oficiales/decretos/historial-estado";
import { importarDecretos } from "@/datos-oficiales/decretos/importar";
import { recalcularTrasDecreto } from "@/datos-oficiales/decretos/recalcular-tras";
import { registrarDecreto, type ResultadoRegistrar } from "@/datos-oficiales/decretos/registrar";
import { ACEPTADAS, DOMINIO, DOMINIO_B, RECHAZADAS_POR_DOMINIO, RECHAZADAS_POR_FORMA, cabeEnCsv } from "../unit/datos-oficiales/decretos/dominio-emisor.casos";

const db = new PrismaClient();
const corrida = String(Date.now()).slice(-6);
const AHORA = new Date("2027-06-01T12:00:00Z");
const emailDueno = `dueno-formulario-${corrida}@ejemplo.invalid`;
const nemo = (letra: string) => `FICT${letra}${corrida}`;
const ids: Record<string, string> = {};
const dia = (iso: string) => new Date(`${iso}T00:00:00Z`);

const cuota = (n: number, c: Partial<CuotaPedido> = {}): CuotaPedido => ({
  cuota: n, valorPorAccion: n === 1 ? "44" : "48,5", fechaEx: n === 1 ? "2027-03-15" : "2027-04-14", fechaPago: n === 1 ? "2027-03-29" : "2027-04-28",
  versionBase: 0, anulada: false, nota: null, ...c,
});
const pedido = (letra: string, cuotas: readonly CuotaPedido[], c: Partial<PedidoDecreto> = {}): PedidoDecreto => ({
  especie: nemo(letra), tipo: "ORDINARIO", fechaAnuncio: "2027-01-12", moneda: "COP", referencia: "sfc:ficticio-formulario", nota: null, cuotas, ...c,
});
const registrar = (p: PedidoDecreto, autorId = ids["dueno"]!): Promise<ResultadoRegistrar> => registrarDecreto(db, p, { autorId, ahora: AHORA });

async function huella() {
  const [cargas, filas, vistas, decretos, retirados, instrumentos] = await Promise.all([
    db.cargaArchivo.count(), db.filaFuente.count(), db.filaDeCarga.count(), db.dividendoDecretado.count(),
    db.dividendoDecretado.count({ where: { reemplazadoEn: { not: null } } }), db.instrumento.count(),
  ]);
  return { cargas, filas, vistas, decretos, retirados, instrumentos };
}
const versiones = (letra: string, n: number) =>
  db.dividendoDecretado.findMany({ where: { instrumentoId: ids[letra]!, cuota: n }, orderBy: { version: "asc" }, include: { filaFuente: true } });

beforeAll(async () => {
  const base = (await db.$queryRaw<{ db: string }[]>`SELECT current_database() AS db`)[0]?.db ?? "";
  if (!base.endsWith("_test")) throw new Error(`Se negó a correr sobre «${base}»`);
  ids["dueno"] = (await db.usuario.create({ data: { email: emailDueno, rol: "DUENO" } })).id;
  for (const letra of ["A", "B", "C", "D", "E", "F"]) ids[letra] = (await db.instrumento.create({ data: { tipo: "ACCION", nemotecnico: nemo(letra), nombre: `Ficticia ${letra}` } })).id;
});
afterAll(async () => {
  await db.$disconnect();
});

describe("registrar un decreto del formulario", () => {
  it("2 cuotas nuevas: v1 con el autor, la carga del formulario con la huella del pedido y el crudo cifrado", async () => {
    const p = pedido("A", [cuota(1), cuota(2)]);
    const r = await registrar(p);
    expect(r).toEqual({ estado: "APLICADO", conteos: { filas: 2, nuevos: 2, versiones: 0, anulaciones: 0, sinCambios: 0 } });
    const [c1] = await versiones("A", 1);
    const [c2] = await versiones("A", 2);
    expect([c1!.version, c1!.registradoPorId, c1!.reemplazadoEn, c1!.valorPorAccion.toString()]).toEqual([1, ids["dueno"], null, "44"]);
    expect([c2!.version, c2!.registradoPorId, c2!.valorPorAccion.toString(), c2!.fechaEx]).toEqual([1, ids["dueno"], "48.5", dia("2027-04-14")]);
    const carga = await db.cargaArchivo.findUniqueOrThrow({ where: { id: c1!.filaFuente.primeraCargaId } });
    expect(carga).toMatchObject({ tipoFuente: "REGISTRO_DECRETOS", nombreArchivo: "formulario-decretos", sha256: sha256Pedido(p), cargadoPorId: ids["dueno"], filasTotal: 2 });
    expect(esSobre(c1!.filaFuente.crudo)).toBe(true);
    expect(JSON.stringify(c1!.filaFuente.crudo)).not.toContain(nemo("A"));
    const crudo = descifrarCrudo(c1!.filaFuente.crudo, c1!.filaFuente);
    expect(Object.keys(crudo)).toEqual([...COLUMNAS]);
    expect(crudo["valor_por_accion"]).toBe("44");
  });

  it("reenviar lo mismo (con la versión de partida que ya existe) no escribe nada", async () => {
    const antes = await huella();
    const r = await registrar(pedido("A", [cuota(1, { versionBase: 1 }), cuota(2, { versionBase: 1 })]));
    expect(r).toEqual({ estado: "SIN_CAMBIOS", conteos: { filas: 2, nuevos: 0, versiones: 0, anulaciones: 0, sinCambios: 2 } });
    expect(await huella()).toEqual(antes);
  });

  it("editar la cuota 1 es la v2 vigente, retira la v1 y deja la cuota 2 intacta", async () => {
    const antes2 = (await versiones("A", 2))[0]!;
    const r = await registrar(pedido("A", [cuota(1, { valorPorAccion: "45", versionBase: 1 }), cuota(2, { versionBase: 1 })]));
    expect(r).toEqual({ estado: "APLICADO", conteos: { filas: 2, nuevos: 0, versiones: 1, anulaciones: 0, sinCambios: 1 } });
    const [v1, v2] = await versiones("A", 1);
    expect(v1!.reemplazadoEn).not.toBeNull();
    expect([v2!.version, v2!.reemplazadoEn, v2!.valorPorAccion.toString(), v2!.registradoPorId]).toEqual([2, null, "45", ids["dueno"]]);
    const despues = await versiones("A", 2);
    expect(despues).toHaveLength(1);
    expect(despues[0]).toMatchObject({ id: antes2.id, version: 1, reemplazadoEn: null });
  });

  it("una versión de partida vieja (o 0 con la cuota ya registrada) es CONFLICTO_CONCURRENTE y no escribe nada, tampoco de las otras cuotas", async () => {
    const antes = await huella();
    const vieja = await registrar(pedido("A", [cuota(1, { valorPorAccion: "46", versionBase: 1 })]));
    expect(vieja).toEqual({ estado: "CONFLICTO", codigo: "CONFLICTO_CONCURRENTE" });
    const cero = await registrar(pedido("A", [cuota(1, { valorPorAccion: "46", versionBase: 0 })]));
    expect(cero).toEqual({ estado: "CONFLICTO", codigo: "CONFLICTO_CONCURRENTE" });
    const mezcla = await registrar(pedido("A", [cuota(2, { valorPorAccion: "49", versionBase: 1 }), cuota(1, { valorPorAccion: "46", versionBase: 1 })]));
    expect(mezcla).toEqual({ estado: "CONFLICTO", codigo: "CONFLICTO_CONCURRENTE" });
    expect(await huella()).toEqual(antes);
    expect((await versiones("A", 2))).toHaveLength(1);
  });

  it("anular la cuota 2 con su nota es la v2 `anulada` con esa nota; sin nota rechaza; repetirla no escribe", async () => {
    const antes = await huella();
    const sinNota = await registrar(pedido("A", [cuota(2, { versionBase: 1, anulada: true, nota: null })]));
    expect(sinNota).toEqual({ estado: "INVALIDO", campos: [{ campo: "cuota2.nota", codigo: "NOTA_OBLIGATORIA" }] });
    expect(await huella()).toEqual(antes);
    const anulada = cuota(2, { versionBase: 1, anulada: true, nota: "duplicado de otra cuota" });
    expect(await registrar(pedido("A", [anulada]))).toMatchObject({ estado: "APLICADO", conteos: { anulaciones: 1 } });
    const [v1, v2] = await versiones("A", 2);
    expect(v1!.reemplazadoEn).not.toBeNull();
    expect([v2!.version, v2!.anulada, v2!.nota, v2!.registradoPorId, v2!.reemplazadoEn]).toEqual([2, true, "duplicado de otra cuota", ids["dueno"], null]);
    expect((await versiones("A", 1)).map((v) => [v.version, v.anulada])).toEqual([[1, false], [2, false]]);
    const despues = await huella();
    expect(await registrar(pedido("A", [{ ...anulada, versionBase: 2 }]))).toMatchObject({ estado: "SIN_CAMBIOS" });
    expect(await huella()).toEqual(despues);
  });

  it("anular una cuota que no existe es ANULACION_SIN_DECRETO en su campo, sin escribir", async () => {
    const antes = await huella();
    const r = await registrar(pedido("B", [cuota(1, { anulada: true, nota: "no existía" })]));
    expect(r).toEqual({ estado: "INVALIDO", campos: [{ campo: "cuota1.anulada", codigo: "ANULACION_SIN_DECRETO" }] });
    expect(await huella()).toEqual(antes);
  });

  it("una especie sin registrar (o un fondo) es ESPECIE_NO_REGISTRADA en su campo y no crea instrumentos", async () => {
    const antes = await huella();
    const r = await registrar(pedido("Z", [cuota(1)]));
    expect(r).toEqual({ estado: "INVALIDO", campos: [{ campo: "especie", codigo: "ESPECIE_NO_REGISTRADA" }] });
    expect(await huella()).toEqual(antes);
  });

  it("un dato que no cumple las reglas (referencia, fechas) es INVALIDO en su campo, sin escribir", async () => {
    const antes = await huella();
    const r = await registrar(pedido("C", [cuota(1, { fechaEx: "2027-01-01" })], { referencia: "http://ejemplo.invalid/x" }));
    expect(r).toEqual({ estado: "INVALIDO", campos: [{ campo: "referencia", codigo: "REFERENCIA_NO_OFICIAL" }, { campo: "cuota1.fechaEx", codigo: "FECHAS_INCOHERENTES" }] });
    expect(await huella()).toEqual(antes);
  });

  it("dos decretos de la misma especie (otro anuncio u otro tipo) no se tocan entre sí", async () => {
    expect(await registrar(pedido("D", [cuota(1)]))).toMatchObject({ estado: "APLICADO" });
    expect(await registrar(pedido("D", [cuota(1)], { fechaAnuncio: "2027-02-02" }))).toMatchObject({ estado: "APLICADO", conteos: { nuevos: 1 } });
    expect(await registrar(pedido("D", [cuota(1, { valorPorAccion: "120" })], { tipo: "EXTRAORDINARIO" }))).toMatchObject({ estado: "APLICADO", conteos: { nuevos: 1 } });
    expect(await db.dividendoDecretado.count({ where: { instrumentoId: ids["D"]!, reemplazadoEn: null } })).toBe(3);
  });

  it("el CLI del CSV sigue grabando a quien carga el CSV como autor de cada versión", async () => {
    const csv = `${ENCABEZADO_DECRETOS.join(",")}\n${nemo("E")},ORDINARIO,2021-03-17,1,10.5,COP,DINERO,2021-04-14,2021-04-21,sfc:ficticio-cli,,\n`;
    const r = await importarDecretos(db, { contenido: new TextEncoder().encode(csv), email: emailDueno, aplicar: true }, { recalcular: recalcularTrasDecreto });
    expect(r).toMatchObject({ estado: "APLICADO" });
    const [v] = await versiones("E", 1);
    expect(v!.registradoPorId).toBe(ids["dueno"]);
  });

  it("el historial dice por cada versión Vigente, Reemplazada el … o Anulada, con quién la registró, sin leer la fila cruda", async () => {
    const versionesA = (await leerHistorial(db)).filter((v) => v.nemotecnico === nemo("A")).map((v) => [v.cuota, v.version, estadoDe(v).tipo, v.por]);
    expect(versionesA).toEqual([[1, 1, "REEMPLAZADA", "DUENO"], [1, 2, "VIGENTE", "DUENO"], [2, 1, "REEMPLAZADA", "DUENO"], [2, 2, "ANULADA", "DUENO"]]);
    const retirada = (await leerHistorial(db)).find((v) => v.nemotecnico === nemo("A") && v.cuota === 1 && v.version === 1)!;
    expect(retirada.reemplazadoEn).not.toBeNull();
    expect(estadoDe(retirada)).toEqual({ tipo: "REEMPLAZADA", el: retirada.reemplazadoEn });
  });

  it("lo registrado antes del formulario (sin autor, como lo viejo) muestra a quien cargó la fila", async () => {
    const carga = await db.cargaArchivo.create({ data: { tipoFuente: "REGISTRO_DECRETOS", nombreArchivo: "sembrado.ficticio.csv", sha256: "f".repeat(64), estado: "CARGADO", cargadoPorId: ids["dueno"]! } });
    const ff = await db.filaFuente.create({ data: { tipoFuente: "REGISTRO_DECRETOS", claveNatural: "a".repeat(64), ocurrencia: 1, primeraCargaId: carga.id, primeraFilaNo: 2, crudo: {} } });
    const { id } = await db.dividendoDecretado.create({
      data: {
        filaFuenteId: ff.id, instrumentoId: ids["F"]!, tipo: "ORDINARIO", fechaAnuncio: dia("2026-01-12"), cuota: 1, valorPorAccion: "7", fechaEx: dia("2027-03-15"), fechaPago: dia("2027-03-29"),
        referenciaOficial: "sfc:ficticio-viejo",
      },
    });
    const r = (await leerHistorial(db)).find((x) => x.id === id)!;
    expect([r.registradoEn !== null, r.por]).toEqual([true, "DUENO"]);
    expect((await db.dividendoDecretado.findUniqueOrThrow({ where: { id } })).registradoPorId).toBeNull();
  });
});

// INV-SPEC-17 / D-042 · lo mismo por el formulario (registrarDecreto): el campo `referencia` con REFERENCIA_FUERA_DEL_EMISOR o EMISOR_SIN_DOMINIO.
describe("registrar un decreto del formulario · la referencia contra el dominio de la especie (D-042)", () => {
  const e = { A: `FICTRA${corrida}`, B: `FICTRB${corrida}`, N: `FICTRN${corrida}` };
  const por: Record<string, string> = {};
  const p = (nemotecnico: string, referencia: string, c: Partial<PedidoDecreto> = {}) => ({ ...pedido("A", [cuota(1)]), especie: nemotecnico, referencia, ...c });

  // Si la siembra falla (hasta la migración de F3 la columna no existe), cada prueba falla con ese error en lugar de saltarse.
  let siembra: unknown = null;
  beforeAll(async () => {
    try {
      for (const [letra, nemotecnico] of Object.entries(e)) por[letra] = (await db.instrumento.create({ data: { tipo: "ACCION", nemotecnico, nombre: `Ficticia R${letra}` } })).id;
      await db.$executeRaw`UPDATE instrumento SET "dominioEmisor" = ${DOMINIO} WHERE id = ${por["A"]!}`;
      await db.$executeRaw`UPDATE instrumento SET "dominioEmisor" = ${DOMINIO_B} WHERE id = ${por["B"]!}`;
    } catch (error) {
      siembra = error;
    }
  });
  beforeEach(() => {
    if (siembra !== null) throw siembra;
  });

  it.each(ACEPTADAS.filter((c) => c.con === "EMISOR").map((c, i) => [c.caso, c.referencia, i] as const))("la página del emisor de la especie se guarda tal cual: %s", async (_caso, referencia, i) => {
    const r = await registrar(p(e.A, referencia, { fechaAnuncio: `2026-01-${String(10 + i).padStart(2, "0")}` }));
    expect(r).toMatchObject({ estado: "APLICADO", conteos: { nuevos: 1 } });
    expect((await db.dividendoDecretado.findFirstOrThrow({ where: { instrumentoId: por["A"]!, referenciaOficial: referencia } })).referenciaOficial).toBe(referencia);
  });

  it.each(RECHAZADAS_POR_DOMINIO.map((c) => [c.caso, c.referencia] as const))("que no es del emisor: INVALIDO en `referencia` con REFERENCIA_FUERA_DEL_EMISOR, sin escribir: %s", async (_caso, referencia) => {
    const antes = await huella();
    expect(await registrar(p(e.A, referencia))).toEqual({ estado: "INVALIDO", campos: [{ campo: "referencia", codigo: "REFERENCIA_FUERA_DEL_EMISOR" }] });
    expect(await huella()).toEqual(antes);
  });

  it.each(RECHAZADAS_POR_FORMA.filter((c) => c.referencia === c.referencia.trim()).map((c) => [c.caso, c.referencia] as const))("de forma mala: INVALIDO en `referencia` con REFERENCIA_NO_OFICIAL, sin escribir: %s", async (_caso, referencia) => {
    const antes = await huella();
    expect(await registrar(p(e.A, referencia))).toEqual({ estado: "INVALIDO", campos: [{ campo: "referencia", codigo: "REFERENCIA_NO_OFICIAL" }] });
    expect(await huella()).toEqual(antes);
  });

  it("la especie sin dominio guardado: EMISOR_SIN_DOMINIO para el https de un emisor; la SFC, la BVC y el radicado se guardan", async () => {
    const antes = await huella();
    expect(await registrar(p(e.N, "https://emisor-ficticio.test/x"))).toEqual({ estado: "INVALIDO", campos: [{ campo: "referencia", codigo: "EMISOR_SIN_DOMINIO" }] });
    expect(await huella()).toEqual(antes);
    for (const [i, ref] of ["https://www.superfinanciera.gov.co/ficticio/x", "https://www.bvc.com.co/ficticio/x", "sfc:FICT-DOM-F"].entries()) {
      expect(await registrar(p(e.N, ref, { fechaAnuncio: `2027-02-0${i + 1}` })), ref).toMatchObject({ estado: "APLICADO" });
    }
  });

  it("la respuesta no repite el dominio ni la referencia", async () => {
    const r = await registrar(p(e.A, "https://otro-emisor-ficticio.test/x"));
    expect(r.estado).toBe("INVALIDO");
    expect(JSON.stringify(r)).not.toMatch(/ficticio\.test|https/);
  });

  it("anular con la referencia idéntica a la vigente pasa (aunque el dominio ya no la cubra); con una byte distinta, no", async () => {
    const vieja = "https://otro-emisor-ficticio.test/vieja-f";
    await db.$executeRaw`UPDATE instrumento SET "dominioEmisor" = ${DOMINIO_B} WHERE id = ${por["B"]!}`;
    expect(await registrar(p(e.B, vieja, { fechaAnuncio: "2027-03-01" }))).toMatchObject({ estado: "APLICADO" });
    await db.$executeRaw`UPDATE instrumento SET "dominioEmisor" = ${DOMINIO} WHERE id = ${por["B"]!}`; // el dominio cambió
    const anulacion = (referencia: string) => p(e.B, referencia, { fechaAnuncio: "2027-03-01", cuotas: [cuota(1, { versionBase: 1, anulada: true, nota: "registrado con la cuota equivocada" })] });
    const antes = await huella();
    expect(await registrar(anulacion(`${vieja}2`))).toEqual({ estado: "INVALIDO", campos: [{ campo: "referencia", codigo: "REFERENCIA_FUERA_DEL_EMISOR" }] });
    expect(await huella()).toEqual(antes);
    expect(await registrar(anulacion(vieja))).toMatchObject({ estado: "APLICADO", conteos: { anulaciones: 1 } });
  });
});
