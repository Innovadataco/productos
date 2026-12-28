// «Incluye N estimados» de la conciliación (INV-SPEC-28, F4) contra la base de PRUEBAS. Solo datos ficticios.
// - N (comisionesEstimadasAlCorte) = dividendos con ajustes INFERIDO de COMISION_DIVIDENDO_TRII con fecha ≤ corte cuya SUMA de
//   ajustes no INFERIDO (fecha ≤ corte) es 0: se usa la suma, no la existencia (tras un --deshacer, el EXTRACTO y su
//   compensación suman 0 y el dividendo vuelve a contar). Un estimado con fecha > corte no cuenta; la fracción de escisión y
//   un valor ≤ 238 no tienen ajuste y no cuentan.
// - leerEntradas trae N en el efectivo y la caja incluye los ajustes (cajaAlCorte no cambió); `detalle.comisionesEstimadas`
//   llega en los tres caminos del efectivo (CUADRA, t_mas_2, NO_CUADRA).
// - Una conciliación guardada con la v3 sale DESACTUALIZADA (la versión sube a v4), sin exigir que cuadre.
// La cuenta es una sola (en la base compartida, N y la caja incluyen lo de los otros archivos): cada caso mide N antes y
// después de sembrar, y compara la diferencia. Ningún criterio exige que la conciliación cuadre.
import { randomBytes } from "node:crypto";
import { Prisma, PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { conciliarCertificacion } from "@/conciliacion/conciliar";
import { calcularConciliacion, VERSION_CALCULO } from "@/conciliacion/controles";
import { cajaAlCorte, comisionesEstimadasAlCorte, leerEntradas } from "@/conciliacion/esperado";
import { enSoloLectura, frescuraDelCorte } from "@/conciliacion/leer";
import { importarCertificacion } from "@/importacion/av/importar";
import { CERTIFICACION_FICTICIA, generarCertificacionPdf } from "../fixtures/av/certificacion.ficticio";
import { exigirBaseDePruebas } from "./apoyo/base-de-pruebas";

const db = new PrismaClient();
const corrida = Date.now().toString(36);
const digitos = String(Date.now()).slice(-5);
const DIA = 86_400_000;
const dec = (v: string) => new Prisma.Decimal(v);
const dia = (iso: string) => new Date(`${iso}T00:00:00Z`);

// Jueves hábil de la BVC de 2027 que no usa ningún otro archivo de conciliación (la certificación es única por corte).
const CORTE = dia("2027-12-23");
const ANTERIOR = dia("2027-12-13"); // antes de todos los pagos de este archivo
const PAGO = dia("2027-12-14");
const POSTERIOR = dia("2027-12-30"); // después del corte

let duenoId = "";
let cargaId = "";
let accionId = "";
let certificacionId = "";
let contador = 0;

/** Un dividendo ficticio (fila de fuente + dividendo) de FICTICIA-A; sin ajustes. */
async function dividendo(fechaPago: Date, montoNeto = "10000.0000"): Promise<string> {
  contador += 1;
  const fila = await db.filaFuente.create({
    data: { tipoFuente: "TRII_DIVIDENDOS", claveNatural: randomBytes(32).toString("hex"), ocurrencia: 1, primeraCargaId: cargaId, primeraFilaNo: contador, crudo: { ficticio: true } },
  });
  const d = await db.dividendo.create({ data: { filaFuenteId: fila.id, fechaPago, instrumentoId: accionId, montoNeto: dec(montoNeto) } });
  return d.id;
}

/** Un ajuste de caja ficticio ligado al dividendo (por defecto, el estimado: INFERIDO −238 de la comisión). */
function ajuste(dividendoId: string, datos: Partial<Prisma.AjusteCajaUncheckedCreateInput> = {}) {
  return db.ajusteCaja.create({
    data: {
      fecha: PAGO, monto: dec("-238"), categoria: "COMISION_DIVIDENDO_TRII", fuente: "INFERIDO", motivo: "ajuste ficticio de comisión",
      referenciaEvidencia: `dividendo:${dividendoId}`, creadoPorId: duenoId, ...datos,
    },
  });
}

const estimados = (corte: Date) => comisionesEstimadasAlCorte(db, corte);
const entradasDelCorte = () => enSoloLectura(db, (tx) => leerEntradas(tx, certificacionId));

/** Cuánto sube N en `corte` por lo que siembra `sembrar`. */
async function cuantoSube(corte: Date, sembrar: () => Promise<void>): Promise<number> {
  const antes = await estimados(corte);
  await sembrar();
  return (await estimados(corte)) - antes;
}

beforeAll(async () => {
  await exigirBaseDePruebas(db);
  duenoId = (await db.usuario.create({ data: { email: `dueno-comision-est-${corrida}@ejemplo.invalid`, rol: "DUENO" } })).id;
  cargaId = (await db.cargaArchivo.create({ data: { tipoFuente: "TRII_DIVIDENDOS", nombreArchivo: `comision-est-${corrida}.ficticio.csv`, sha256: randomBytes(32).toString("hex"), estado: "CARGADO", cargadoPorId: duenoId } })).id;
  accionId = (await db.instrumento.create({ data: { tipo: "ACCION", nemotecnico: `FICTICIA-A-${digitos}`, nombre: "FICTICIA-A" } })).id;
  const codigo = `74${digitos}`;
  await db.instrumento.create({ data: { tipo: "FIC", codigoFic: codigo, nombre: "Fondo ficticio de comisiones" } });
  const espec = {
    ...CERTIFICACION_FICTICIA,
    fondos: [{ ...CERTIFICACION_FICTICIA.fondos[0]!, nit: `99704${digitos}-2` }],
    efectivo: [{ ...CERTIFICACION_FICTICIA.efectivo[0]!, saldo: "COP 9.871.234.567,89" }],
    creadoEn: `D:${new Date(CORTE.getTime() + DIA).toISOString().slice(0, 10).replace(/-/g, "")}101500-05'00'`,
  };
  const r = await importarCertificacion(db, { contenido: generarCertificacionPdf(espec), usuarioId: duenoId, fechaCorte: CORTE, fondoCodigo: codigo, hoy: new Date(CORTE.getTime() + 2 * DIA) });
  expect(r.errores).toEqual([]);
  certificacionId = (await db.certificacion.findUniqueOrThrow({ where: { fechaCorte: CORTE }, select: { id: true } })).id;
});

afterAll(async () => {
  await db.$disconnect();
});

describe("N de comisiones estimadas a un corte", () => {
  it("un dividendo con su ajuste INFERIDO cuenta 1 a un corte ≥ el pago y 0 a un corte anterior", async () => {
    const antesCorte = await estimados(CORTE);
    const antesAnterior = await estimados(ANTERIOR);
    const antesPago = await estimados(PAGO);
    const id = await dividendo(PAGO);
    await ajuste(id);
    expect((await estimados(CORTE)) - antesCorte).toBe(1);
    // Exactamente el día del pago ya cuenta (la fecha del ajuste es la del pago, ≤ corte).
    expect((await estimados(PAGO)) - antesPago).toBe(1);
    // Desde un corte anterior al pago, el mismo dividendo no cuenta.
    expect((await estimados(ANTERIOR)) - antesAnterior).toBe(0);
  });

  it("un ajuste EXTRACTO distinto (suma ≠ 0) saca al dividendo de N; el estimado sigue ahí pero ya no es «sin un real distinto»", async () => {
    const sube = await cuantoSube(CORTE, async () => {
      const id = await dividendo(PAGO);
      await ajuste(id);
      await ajuste(id, { fuente: "EXTRACTO", monto: dec("-300"), motivo: "real ficticio" });
    });
    expect(sube).toBe(0);
  });

  it("EXTRACTO + su compensación suman 0 y el dividendo vuelve a contar como estimado (N por suma, no por existencia)", async () => {
    const sube = await cuantoSube(CORTE, async () => {
      const id = await dividendo(PAGO);
      await ajuste(id);
      await ajuste(id, { fuente: "EXTRACTO", monto: dec("-300"), motivo: "real ficticio" });
      await ajuste(id, { fuente: "EXTRACTO", monto: dec("300"), motivo: "deshace el real ficticio" });
    });
    expect(sube).toBe(1);
  });

  it("un MANUAL cuenta como real distinto igual que un EXTRACTO (todo lo que no es INFERIDO)", async () => {
    expect(await cuantoSube(CORTE, async () => { const id = await dividendo(PAGO); await ajuste(id); await ajuste(id, { fuente: "MANUAL", monto: dec("-250") }); })).toBe(0);
  });

  it("solo con ajustes EXTRACTO (sin INFERIDO) no es un estimado: no cuenta", async () => {
    expect(await cuantoSube(CORTE, async () => { const id = await dividendo(PAGO); await ajuste(id, { fuente: "EXTRACTO", monto: dec("-300") }); })).toBe(0);
  });

  it("la fracción de escisión y un valor ≤ 238 no tienen ajuste y no cuentan", async () => {
    const sube = await cuantoSube(CORTE, async () => {
      await dividendo(PAGO, "238.0000");
      await dividendo(PAGO, "120.0000");
      const origen = await db.instrumento.create({ data: { tipo: "ACCION", nemotecnico: `FICT-ORI-${corrida.toUpperCase()}`, nombre: "Origen ficticio" } });
      const destino = await db.instrumento.create({ data: { tipo: "ACCION", nemotecnico: `FICT-DES-${corrida.toUpperCase()}`, nombre: "Destino ficticio" } });
      const evento = await db.eventoCorporativo.create({ data: { tipo: "ESCISION", fecha: ANTERIOR, origenId: origen.id, destinoId: destino.id, razon: dec("0.37") } });
      contador += 1;
      const fila = await db.filaFuente.create({ data: { tipoFuente: "TRII_DIVIDENDOS", claveNatural: randomBytes(32).toString("hex"), ocurrencia: 1, primeraCargaId: cargaId, primeraFilaNo: contador, crudo: { ficticio: true } } });
      await db.dividendo.create({ data: { filaFuenteId: fila.id, fechaPago: PAGO, instrumentoId: destino.id, tipo: "FRACCION_ESCISION", montoNeto: dec("85.0000"), eventoId: evento.id } });
    });
    expect(sube).toBe(0);
  });

  it("un estimado con fecha posterior al corte no cuenta ahí, y sí a un corte que lo alcanza", async () => {
    const enCorte = await cuantoSube(CORTE, async () => { const id = await dividendo(POSTERIOR); await ajuste(id, { fecha: POSTERIOR }); });
    expect(enCorte).toBe(0);
    const antes = await estimados(dia("2027-12-31"));
    const otro = await dividendo(POSTERIOR);
    await ajuste(otro, { fecha: POSTERIOR });
    expect((await estimados(dia("2027-12-31"))) - antes).toBe(1);
  });

  it("un real con fecha posterior al corte no saca al dividendo de N a ese corte (el filtro de fecha vale para los dos lados)", async () => {
    // A CORTE el real aún no existe: el dividendo cuenta; al 2027-12-31 ya lo cubre un real distinto: no cuenta.
    const antesCorte = await estimados(CORTE);
    const antesDespues = await estimados(dia("2027-12-31"));
    const id2 = await dividendo(PAGO);
    await ajuste(id2);
    await ajuste(id2, { fuente: "EXTRACTO", monto: dec("-300"), fecha: POSTERIOR });
    expect((await estimados(CORTE)) - antesCorte).toBe(1);
    expect((await estimados(dia("2027-12-31"))) - antesDespues).toBe(0);
  });

  it("cuenta dividendos, no ajustes: dos INFERIDO del mismo dividendo suman 1", async () => {
    expect(await cuantoSube(CORTE, async () => { const id = await dividendo(PAGO); await ajuste(id); await ajuste(id, { monto: dec("-10") }); })).toBe(1);
  });

  it("solo mira la categoría de la comisión: un INFERIDO de otra categoría con la misma referencia no cuenta, ni un real de otra categoría saca de N", async () => {
    expect(await cuantoSube(CORTE, async () => { const id = await dividendo(PAGO); await ajuste(id, { categoria: "OTRO" }); })).toBe(0);
    expect(await cuantoSube(CORTE, async () => {
      const id = await dividendo(PAGO);
      await ajuste(id);
      await ajuste(id, { categoria: "OTRO", fuente: "EXTRACTO", monto: dec("-300") });
    })).toBe(1);
  });
});

describe("leerEntradas: la caja incluye los ajustes y el efectivo trae N", () => {
  it("el ajuste estimado baja la caja liquidada y la operada exactamente su monto, y N sube 1 (cajaAlCorte no cambió)", async () => {
    const antes = await entradasDelCorte();
    const cajaAntes = await cajaAlCorte(db, CORTE, [], []);
    const id = await dividendo(PAGO);
    // Con el dividendo solo (sin ajuste) la caja sube su neto; el ajuste lo baja en la comisión.
    const conDividendo = await entradasDelCorte();
    await ajuste(id);
    const despues = await entradasDelCorte();
    const cajaDespues = await cajaAlCorte(db, CORTE, [], []);
    expect(dec(despues.entradas.efectivo.liquidado).sub(conDividendo.entradas.efectivo.liquidado).toString()).toBe("-238");
    expect(dec(despues.entradas.efectivo.operado).sub(conDividendo.entradas.efectivo.operado).toString()).toBe("-238");
    expect(dec(cajaDespues.liquidado).sub(dec(cajaAntes.liquidado)).toString()).toBe("9762");
    expect(dec(despues.entradas.efectivo.liquidado).sub(dec(antes.entradas.efectivo.liquidado)).toString()).toBe("9762");
    expect(despues.entradas.efectivo.comisionesEstimadas - conDividendo.entradas.efectivo.comisionesEstimadas).toBe(1);
    expect(conDividendo.entradas.efectivo.comisionesEstimadas).toBe(antes.entradas.efectivo.comisionesEstimadas);
  });

  it("el N de leerEntradas es el de comisionesEstimadasAlCorte al corte de la certificación", async () => {
    const id = await dividendo(PAGO);
    await ajuste(id);
    const { entradas } = await entradasDelCorte();
    expect(entradas.efectivo.comisionesEstimadas).toBe(await estimados(CORTE));
    expect(entradas.efectivo.comisionesEstimadas).toBeGreaterThan(0);
    expect(Number.isInteger(entradas.efectivo.comisionesEstimadas)).toBe(true);
  });
});

describe("detalle.comisionesEstimadas en los tres caminos del efectivo", () => {
  it("CUADRA, t_mas_2 y NO_CUADRA traen N en el detalle, con las cifras de la base; sin exigir que cuadre la conciliación", async () => {
    const id = await dividendo(PAGO);
    await ajuste(id);
    const { entradas } = await entradasDelCorte();
    const n = entradas.efectivo.comisionesEstimadas;
    expect(n).toBeGreaterThan(0);
    const efectivoDe = (efectivo: typeof entradas.efectivo) => calcularConciliacion({ ...entradas, efectivo }).controles.find((c) => c.tipo === "EFECTIVO")!;

    const cuadra = efectivoDe({ ...entradas.efectivo, certificado: entradas.efectivo.liquidado });
    expect([cuadra.resultado, cuadra.detalle]).toEqual(["CUADRA", { comisionesEstimadas: n }]);

    const liquidado = dec(entradas.efectivo.liquidado).add(500).toString();
    const tMas2 = efectivoDe({ ...entradas.efectivo, liquidado, operado: entradas.efectivo.liquidado, certificado: entradas.efectivo.liquidado });
    expect([tMas2.resultado, tMas2.codigoMotivo]).toEqual(["PENDIENTE_LIQUIDACION", "t_mas_2"]);
    expect(tMas2.detalle).toEqual({ operado: dec(entradas.efectivo.liquidado).toDecimalPlaces(6).toString(), comisionesEstimadas: n });

    const noCuadra = efectivoDe({ ...entradas.efectivo, certificado: dec(entradas.efectivo.liquidado).add(5000).toString() });
    expect(noCuadra.resultado).toBe("NO_CUADRA");
    expect(noCuadra.detalle).toMatchObject({ sinExplicar: "5000", comisionesEstimadas: n });
  });

  it("guardada: el control EFECTIVO de la conciliación real lleva comisionesEstimadas en su detalle", async () => {
    const { entradas } = await entradasDelCorte();
    const { conciliacionId, versionCalculo } = await conciliarCertificacion(db, { fechaCorte: CORTE });
    expect(versionCalculo).toBe("conciliacion-v4");
    const efectivo = await db.controlConciliacion.findFirstOrThrow({ where: { conciliacionId, tipo: "EFECTIVO" }, select: { detalle: true } });
    expect(efectivo.detalle).toMatchObject({ comisionesEstimadas: entradas.efectivo.comisionesEstimadas });
  });
});

describe("frescura: una conciliación guardada con la v3 sale DESACTUALIZADA tras subir a v4", () => {
  it("la v4 recién guardada está AL_DIA; una copia con la versión v3 y las mismas cifras, DESACTUALIZADA", async () => {
    expect(VERSION_CALCULO).toBe("conciliacion-v4");
    await conciliarCertificacion(db, { fechaCorte: CORTE });
    expect(await frescuraDelCorte(db, CORTE)).toBe("AL_DIA");

    const ultima = await db.conciliacion.findFirstOrThrow({ where: { certificacionId }, orderBy: [{ calculadaEn: "desc" }, { id: "desc" }], include: { controles: true } });
    const v3 = await db.conciliacion.create({ data: { certificacionId, fechaCorte: CORTE, versionCalculo: "conciliacion-v3", resultado: ultima.resultado } });
    await db.controlConciliacion.createMany({
      data: ultima.controles.map((c) => ({
        conciliacionId: v3.id, tipo: c.tipo, instrumentoId: c.instrumentoId, esperado: c.esperado, real: c.real, diferencia: c.diferencia, tolerancia: c.tolerancia,
        resultado: c.resultado, codigoMotivo: c.codigoMotivo, detalle: c.detalle ?? undefined,
      })),
    });
    expect(await frescuraDelCorte(db, CORTE)).toBe("DESACTUALIZADA");
  });
});
