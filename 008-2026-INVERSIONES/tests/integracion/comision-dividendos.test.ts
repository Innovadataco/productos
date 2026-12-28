// registrar-comision-dividendos (INV-SPEC-28, F3) contra la base de PRUEBAS: el neto real de cada dividendo de Trii entra a
// la caja como un ajuste COMISION_DIVIDENDO_TRII, por DIFERENCIA con lo ya ajustado.
// - El ensayo no escribe nada (ni la carga); todo o nada; aplicar escribe el ajuste, la carga y la fila cruda CIFRADA.
// - La segunda corrida da 0; estimado y luego real deja el total exacto en neto − montoNeto; real igual al estimado no escribe.
// - Aplicar → deshacer → aplicar: la caja (cajaAlCorte, sin modificarla) queda igual que tras el primer aplicar y no hay choque de claves;
//   un deshacer repetido no inserta nada.
// - CONTROL POSITIVO: un ajuste MANUAL plantado con delta ≠ 0 da REAL_DIVERGENTE (archivo rechazado, nada escrito); un ajuste con
//   referencia a un dividendo inexistente se cuenta como huérfano.
// - La caja con los ajustes menos la caja sin ellos es EXACTAMENTE la suma de los ajustes con fecha ≤ corte, en liquidado y en
//   operado, a dos cortes. Los disparadores de integridad de carga_archivo/fila_fuente aceptan este tipo de fuente del dueño y
//   siguen cerrados para inv_app. Cifras y especies inventadas; fechas en 2031.
import { Prisma, PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { clasificarCrudo, descifrarCrudo } from "@/cifrado/campos";
import { obtenerLlavero } from "@/cifrado/llavero";
import { cajaAlCorte, type OrdenAlCorte } from "@/conciliacion/esperado";
import { deshacerComision } from "@/dividendos/comision/deshacer";
import { CATEGORIA, TIPO_FUENTE, claveNaturalComision, motivoAjuste } from "@/dividendos/comision/guardar";
import { registrarComision } from "@/dividendos/comision/registrar";
import { enRollbackComoApp, exigirBaseYSuperusuario } from "./apoyo/inv-app-real";

const db = new PrismaClient();
const corrida = Date.now().toString(36);
let n = 0;
const unico = () => `${corrida}${(n += 1).toString(36)}`;
const dec = (v: string | number) => new Prisma.Decimal(v);
const dia = (iso: string) => new Date(`${iso}T00:00:00Z`);
const AHORA = new Date("2032-01-01T15:00:00Z");
const CORTE_1 = dia("2031-03-31");
const CORTE_2 = dia("2031-04-30");

let duenoId = "";
let email = "";
let cargaTrii = "";

class Especie {
  constructor(readonly id: string, readonly nemotecnico: string, readonly simbolo: string | null) {}
}
async function especie(conSimbolo = false): Promise<Especie> {
  const nemotecnico = `IC${unico()}`.toUpperCase();
  const simbolo = conSimbolo ? `SY${unico()}`.toUpperCase() : null;
  const i = await db.instrumento.create({ data: { tipo: "ACCION", nemotecnico, simboloTrii: simbolo, nombre: `Especie ficticia ${nemotecnico}` } });
  return new Especie(i.id, nemotecnico, simbolo);
}

/** Un dividendo como lo deja el importador de Trii (su fila cruda y su carga son ficticias). */
async function dividendo(e: Especie, fecha: string, montoNeto: string) {
  const fila = await db.filaFuente.create({ data: { tipoFuente: "TRII_DIVIDENDOS", claveNatural: `comision-${unico()}`, ocurrencia: 1, primeraCargaId: cargaTrii, primeraFilaNo: 1, crudo: { ficticio: true } } });
  return db.dividendo.create({ data: { filaFuenteId: fila.id, fechaPago: dia(fecha), instrumentoId: e.id, montoNeto: dec(montoNeto) } });
}

const referencia = (id: string) => `dividendo:${id}`;
function planto(id: string, fecha: string, monto: string, fuente: "INFERIDO" | "MANUAL" | "EXTRACTO", extra: Partial<Prisma.AjusteCajaUncheckedCreateInput> = {}) {
  return db.ajusteCaja.create({ data: { fecha: dia(fecha), monto: dec(monto), categoria: CATEGORIA, fuente, motivo: "ajuste ficticio plantado", referenciaEvidencia: referencia(id), creadoPorId: duenoId, ...extra } });
}
async function total(id: string): Promise<string> {
  const r = await db.ajusteCaja.aggregate({ where: { categoria: CATEGORIA, referenciaEvidencia: referencia(id) }, _sum: { monto: true } });
  return (r._sum.monto ?? dec(0)).toString();
}
const ajustesDe = (id: string) => db.ajusteCaja.findMany({ where: { categoria: CATEGORIA, referenciaEvidencia: referencia(id) }, orderBy: { creadoEn: "asc" } });

const csv = (...filas: ReadonlyArray<readonly [string, string, string]>): Uint8Array =>
  new TextEncoder().encode(["fecha,nemotecnico,neto,fuente", ...filas.map(([f, e, v]) => `${f},${e},${v},APP_TRII`)].join("\n"));
const correr = (contenido: Uint8Array, aplicar: boolean, correo = email) => registrarComision(db, { contenido, email: correo, aplicar }, { ahora: AHORA });

async function escrituras() {
  const [ajustes, cargas, filas, dividendos] = await Promise.all([
    db.ajusteCaja.count({ where: { categoria: CATEGORIA } }),
    db.cargaArchivo.count({ where: { tipoFuente: TIPO_FUENTE } }),
    db.filaFuente.count({ where: { tipoFuente: TIPO_FUENTE } }),
    db.dividendo.count(),
  ]);
  return { ajustes, cargas, filas, dividendos };
}

function cargaDe(r: Awaited<ReturnType<typeof correr>>): string {
  if (r.estado !== "APLICADO" || r.cargaId === null) throw new Error(`se esperaba APLICADO y llegó ${r.estado}`);
  return r.cargaId;
}

beforeAll(async () => {
  await exigirBaseYSuperusuario(db);
  email = `dueno-comision-${corrida}@ejemplo.invalid`;
  duenoId = (await db.usuario.create({ data: { email, rol: "DUENO" } })).id;
  cargaTrii = (await db.cargaArchivo.create({ data: { tipoFuente: "TRII_DIVIDENDOS", nombreArchivo: "trii-comision.ficticio.csv", sha256: "a".repeat(64), estado: "CARGADO", cargadoPorId: duenoId } })).id;
});

afterAll(async () => {
  await db.$disconnect();
});

describe("registrar-comision-dividendos · ensayo, todo o nada y aplicar", () => {
  it("el ensayo cuenta lo que haría y NO escribe nada: ni ajustes, ni carga, ni fila cruda", async () => {
    const e = await especie();
    await dividendo(e, "2031-06-10", "10000");
    const antes = await escrituras();
    const r = await correr(csv(["2031-06-10", e.nemotecnico, "9761.7"]), false);
    expect(r).toMatchObject({ modo: "ENSAYO", estado: "LISTO", cargaId: null, conteos: { filas: 1, nuevos: 1, corrigeEstimado: 0, sinCambios: 0, sinDividendo: 0 } });
    expect(await escrituras()).toEqual(antes);
  });

  it("todo o nada: una fila buena y una con neto mayor que el dividendo → RECHAZADO y no se escribe ninguna (tampoco la carga)", async () => {
    const e = await especie();
    const bueno = await dividendo(e, "2031-06-11", "10000");
    const e2 = await especie();
    await dividendo(e2, "2031-06-11", "500");
    const antes = await escrituras();
    const r = await correr(csv(["2031-06-11", e.nemotecnico, "9761.7"], ["2031-06-11", e2.nemotecnico, "500.0001"]), true);
    expect(r).toMatchObject({ estado: "RECHAZADO", total: 1, hallazgos: [{ linea: 3, columna: "neto", codigo: "NETO_MAYOR_QUE_ARCHIVO" }] });
    expect(await escrituras()).toEqual(antes);
    expect(await total(bueno.id)).toBe("0");
  });

  it("aplicar escribe el ajuste (fecha de pago, EXTRACTO, motivo con la carga, el dueño), la carga y la fila cruda CIFRADA", async () => {
    const e = await especie();
    const d = await dividendo(e, "2031-06-12", "10000");
    const contenido = csv(["2031-06-12", e.nemotecnico, "9761.7"]);
    const r = await correr(contenido, true);
    const cargaId = cargaDe(r);
    expect(r).toMatchObject({ modo: "APLICAR", estado: "APLICADO", conteos: { nuevos: 1, filas: 1 } });
    const [a, ...otros] = await ajustesDe(d.id);
    expect(otros).toEqual([]);
    expect(a).toMatchObject({ categoria: CATEGORIA, fuente: "EXTRACTO", motivo: motivoAjuste(cargaId), referenciaEvidencia: referencia(d.id), creadoPorId: duenoId });
    expect(a!.fecha.toISOString().slice(0, 10)).toBe("2031-06-12");
    expect(a!.monto.toString()).toBe("-238.3");
    const carga = await db.cargaArchivo.findUniqueOrThrow({ where: { id: cargaId } });
    expect(carga).toMatchObject({ tipoFuente: TIPO_FUENTE, estado: "CARGADO", cargadoPorId: duenoId, filasTotal: 1, filasNuevas: 1, filasRepetidas: 0, nombreArchivo: "comision-dividendos.csv" });
    expect(carga.sha256).toMatch(/^[0-9a-f]{64}$/);
    const fila = await db.filaFuente.findFirstOrThrow({ where: { tipoFuente: TIPO_FUENTE, primeraCargaId: cargaId } });
    expect(clasificarCrudo(fila.crudo)).toBe("sobre");
    expect(JSON.stringify(fila.crudo)).not.toContain("9761");
    expect(fila.claveNatural).toBe(claveNaturalComision(cargaId, d.id, "9761.7"));
    const llave = { tipoFuente: fila.tipoFuente, claveNatural: fila.claveNatural, ocurrencia: fila.ocurrencia };
    expect(descifrarCrudo(fila.crudo, llave, obtenerLlavero())).toEqual({ fecha: "2031-06-12", nemotecnico: e.nemotecnico, neto: "9761.7", fuente: "APP_TRII" });
  });

  it("la segunda corrida da 0: SIN_CAMBIOS, sin carga nueva ni ajustes nuevos (idempotencia por diferencia)", async () => {
    const e = await especie();
    const d = await dividendo(e, "2031-06-13", "10000");
    const contenido = csv(["2031-06-13", e.nemotecnico, "9761.7"]);
    cargaDe(await correr(contenido, true));
    const antes = await escrituras();
    const r = await correr(contenido, true);
    expect(r).toMatchObject({ estado: "SIN_CAMBIOS", cargaId: null, conteos: { nuevos: 0, sinCambios: 1, igualAlEstimado: 0 } });
    expect(await escrituras()).toEqual(antes);
    expect(await total(d.id)).toBe("-238.3");
    expect((await correr(contenido, false)).estado).toBe("SIN_CAMBIOS");
  });

  it("sin dividendo en esa fecha: SIN_DIVIDENDO se cuenta, se omite y NUNCA se crea un dividendo; la fila buena sí se aplica", async () => {
    const e = await especie();
    const d = await dividendo(e, "2031-06-14", "10000");
    const antes = await escrituras();
    const r = await correr(csv(["2031-06-14", e.nemotecnico, "9761.7"], ["2031-06-15", e.nemotecnico, "9761.7"]), true);
    expect(r).toMatchObject({ estado: "APLICADO", conteos: { filas: 1, nuevos: 1, sinDividendo: 1 } });
    const despues = await escrituras();
    expect(despues.dividendos).toBe(antes.dividendos);
    expect(despues.ajustes).toBe(antes.ajustes + 1);
    expect(await total(d.id)).toBe("-238.3");
  });

  it("la especie se resuelve por el símbolo de Trii o por el nemotécnico, como el importador; una desconocida rechaza", async () => {
    const e = await especie(true);
    const d = await dividendo(e, "2031-06-16", "10000");
    expect((await correr(csv(["2031-06-16", e.simbolo!, "9761.7"]), true)).estado).toBe("APLICADO");
    expect(await total(d.id)).toBe("-238.3");
    const antes = await escrituras();
    expect(await correr(csv(["2031-06-16", "NOEXISTE9", "9761.7"]), true)).toMatchObject({ estado: "RECHAZADO", hallazgos: [{ linea: 2, columna: "nemotecnico", codigo: "ESPECIE_DESCONOCIDA" }] });
    expect(await escrituras()).toEqual(antes);
  });

  it("dos dividendos el mismo día y especie: AMBIGUO rechaza el archivo sin escribir", async () => {
    const e = await especie();
    await dividendo(e, "2031-06-17", "10000");
    await dividendo(e, "2031-06-17", "300");
    const antes = await escrituras();
    expect(await correr(csv(["2031-06-17", e.nemotecnico, "100"]), true)).toMatchObject({ estado: "RECHAZADO", hallazgos: [{ linea: 2, columna: null, codigo: "AMBIGUO" }] });
    expect(await escrituras()).toEqual(antes);
  });

  it("USUARIO_NO_AUTORIZADO: otro correo, un dueño inactivo y alguien de la familia; no escribe nada", async () => {
    const e = await especie();
    await dividendo(e, "2031-06-18", "10000");
    const inactivo = `inactivo-comision-${corrida}@ejemplo.invalid`;
    const familia = `familia-comision-${corrida}@ejemplo.invalid`;
    await db.usuario.create({ data: { email: inactivo, rol: "DUENO", activo: false } });
    await db.usuario.create({ data: { email: familia, rol: "FAMILIA" } });
    const antes = await escrituras();
    for (const correo of [`otro-comision-${corrida}@ejemplo.invalid`, inactivo, familia]) {
      for (const aplicar of [false, true]) {
        expect(await correr(csv(["2031-06-18", e.nemotecnico, "9761.7"]), aplicar, correo), correo).toMatchObject({ estado: "RECHAZADO", hallazgos: [{ linea: 0, codigo: "USUARIO_NO_AUTORIZADO" }] });
      }
    }
    expect(await escrituras()).toEqual(antes);
  });

  it("dos aplicar a la vez del mismo archivo: el candado serializa, uno aplica y el otro ve SIN_CAMBIOS (un solo ajuste)", async () => {
    const e = await especie();
    const d = await dividendo(e, "2031-06-19", "10000");
    const contenido = csv(["2031-06-19", e.nemotecnico, "9761.7"]);
    const [a, b] = await Promise.all([correr(contenido, true), correr(contenido, true)]);
    expect([a.estado, b.estado].sort()).toEqual(["APLICADO", "SIN_CAMBIOS"]);
    expect((await ajustesDe(d.id)).length).toBe(1);
  });
});

describe("registrar-comision-dividendos · el estimado y el real (por diferencia)", () => {
  it("estimado y luego real: el total queda EXACTO en neto − montoNeto (se inserta la diferencia, no el objetivo)", async () => {
    const e = await especie();
    const d = await dividendo(e, "2031-07-01", "10000");
    await planto(d.id, "2031-07-01", "-238", "INFERIDO");
    const r = await correr(csv(["2031-07-01", e.nemotecnico, "9700"]), true);
    expect(r).toMatchObject({ estado: "APLICADO", conteos: { corrigeEstimado: 1, nuevos: 0 } });
    const reales = (await ajustesDe(d.id)).filter((a) => a.fuente === "EXTRACTO");
    expect(reales.map((a) => a.monto.toString())).toEqual(["-62"]);
    expect(await total(d.id)).toBe("-300");
    expect((await correr(csv(["2031-07-01", e.nemotecnico, "9700"]), true)).estado).toBe("SIN_CAMBIOS");
  });

  it("un real MENOR que el estimado inserta una corrección POSITIVA", async () => {
    const e = await especie();
    const d = await dividendo(e, "2031-07-02", "10000");
    await planto(d.id, "2031-07-02", "-238", "INFERIDO");
    expect((await correr(csv(["2031-07-02", e.nemotecnico, "9780"]), true)).estado).toBe("APLICADO");
    expect(await total(d.id)).toBe("-220");
    expect((await ajustesDe(d.id)).filter((a) => a.fuente === "EXTRACTO").map((a) => a.monto.toString())).toEqual(["18"]);
  });

  it("real igual al estimado: IGUAL_AL_ESTIMADO, SIN_CAMBIOS y no escribe nada (ni la carga)", async () => {
    const e = await especie();
    const d = await dividendo(e, "2031-07-03", "10000");
    await planto(d.id, "2031-07-03", "-238", "INFERIDO");
    const antes = await escrituras();
    const r = await correr(csv(["2031-07-03", e.nemotecnico, "9762"]), true);
    expect(r).toMatchObject({ estado: "SIN_CAMBIOS", conteos: { sinCambios: 1, igualAlEstimado: 1, nuevos: 0, corrigeEstimado: 0 } });
    expect(await escrituras()).toEqual(antes);
    expect(await total(d.id)).toBe("-238");
  });

  it("neto igual al montoNeto y sin ajustes: no inserta un ajuste en cero (monto <> 0)", async () => {
    const e = await especie();
    const d = await dividendo(e, "2031-07-04", "10000");
    const antes = await escrituras();
    expect(await correr(csv(["2031-07-04", e.nemotecnico, "10000"]), true)).toMatchObject({ estado: "SIN_CAMBIOS" });
    expect(await escrituras()).toEqual(antes);
    expect(await total(d.id)).toBe("0");
  });
});

describe("registrar-comision-dividendos · CONTROL POSITIVO: REAL_DIVERGENTE y HUERFANOS", () => {
  it("un MANUAL plantado con delta ≠ 0 da REAL_DIVERGENTE: archivo rechazado, nada escrito (tampoco la fila buena), nunca NUEVO ni CORRIGE", async () => {
    const e = await especie();
    const d = await dividendo(e, "2031-07-05", "10000");
    await planto(d.id, "2031-07-05", "-50", "MANUAL");
    const bueno = await especie();
    const dBueno = await dividendo(bueno, "2031-07-05", "10000");
    const antes = await escrituras();
    for (const aplicar of [false, true]) {
      const r = await correr(csv(["2031-07-05", e.nemotecnico, "9700"], ["2031-07-05", bueno.nemotecnico, "9700"]), aplicar);
      expect(r).toMatchObject({ estado: "RECHAZADO", total: 1, hallazgos: [{ linea: 2, columna: "neto", codigo: "REAL_DIVERGENTE" }] });
    }
    expect(await escrituras()).toEqual(antes);
    expect(await total(d.id)).toBe("-50");
    expect(await total(dBueno.id)).toBe("0");
  });

  it("un MANUAL cuyo total ya es el objetivo (delta 0) no diverge: SIN_CAMBIOS", async () => {
    const e = await especie();
    const d = await dividendo(e, "2031-07-06", "10000");
    await planto(d.id, "2031-07-06", "-300", "MANUAL");
    expect(await correr(csv(["2031-07-06", e.nemotecnico, "9700"]), true)).toMatchObject({ estado: "SIN_CAMBIOS", conteos: { sinCambios: 1, igualAlEstimado: 0 } });
  });

  it("un ajuste con referencia a un dividendo que no existe se cuenta como HUERFANO (+1) y no rechaza", async () => {
    const e = await especie();
    await dividendo(e, "2031-07-07", "10000");
    const contenido = csv(["2031-07-07", e.nemotecnico, "9761.7"]);
    const base = await correr(contenido, false);
    if (base.estado === "RECHAZADO") throw new Error("no debía rechazar");
    await planto(`noexiste${unico()}`, "2031-07-07", "-9", "INFERIDO");
    const con = await correr(contenido, false);
    if (con.estado === "RECHAZADO") throw new Error("los huérfanos no rechazan");
    expect(con.conteos.huerfanos).toBe(base.conteos.huerfanos + 1);
    expect(con.estado).toBe("LISTO");
  });
});

describe("registrar-comision-dividendos · aplicar → deshacer → aplicar, y la caja", () => {
  /** Una orden de compra ficticia que liquida entre los dos cortes: separa «liquidado» de «operado». */
  const ordenes = (e: Especie): OrdenAlCorte[] => [
    { instrumentoId: e.id, lado: "COMPRA", cantidadCompletada: 10n, fechaOperacion: dia("2031-03-20"), fechaLiquidacion: dia("2031-04-10"), totalEstimado: dec("1234.5") },
  ];
  const caja = async (corte: Date, e: Especie) => {
    const c = await cajaAlCorte(db, corte, [], ordenes(e));
    return { liquidado: dec(c.liquidado), operado: dec(c.operado) };
  };
  async function cajas(e: Especie) {
    return { c1: await caja(CORTE_1, e), c2: await caja(CORTE_2, e) };
  }
  const resta = (a: Awaited<ReturnType<typeof cajas>>, b: Awaited<ReturnType<typeof cajas>>) => ({
    c1: { liquidado: a.c1.liquidado.sub(b.c1.liquidado).toString(), operado: a.c1.operado.sub(b.c1.operado).toString() },
    c2: { liquidado: a.c2.liquidado.sub(b.c2.liquidado).toString(), operado: a.c2.operado.sub(b.c2.operado).toString() },
  });

  it("CAJA: con los ajustes − sin ellos = el ajuste EXACTO con fecha ≤ corte, en liquidado y en operado, a dos cortes", async () => {
    const e = await especie();
    await dividendo(e, "2031-03-17", "10000"); // FICTICIA-A: 10.000,00, ajuste −238,30 (≤ corte 1)
    await dividendo(e, "2031-04-17", "20000"); // entre los cortes: solo cuenta en el corte 2
    await dividendo(e, "2031-05-17", "5000"); // después del corte 2: no cuenta en ninguno
    const sin = await cajas(e);
    cargaDe(await correr(csv(["2031-03-17", e.nemotecnico, "9761.7"], ["2031-04-17", e.nemotecnico, "19700"], ["2031-05-17", e.nemotecnico, "4900"]), true));
    const con = await cajas(e);
    expect(resta(con, sin)).toEqual({
      c1: { liquidado: "-238.3", operado: "-238.3" },
      c2: { liquidado: "-538.3", operado: "-538.3" },
    });
    // La orden ficticia (compra de 1234,5 que liquida entre los cortes) separa liquidado de operado: la prueba no es vacía.
    expect(con.c1.operado.sub(con.c1.liquidado).toString()).toBe("-1234.5");
    expect(con.c2.operado.sub(con.c2.liquidado).toString()).toBe("0");
  });

  it("aplicar → deshacer → aplicar: la caja vuelve a la del primer aplicar, sin choque de claves; un deshacer repetido no inserta nada", async () => {
    const e = await especie();
    const d1 = await dividendo(e, "2031-03-18", "10000");
    const d2 = await dividendo(e, "2031-04-18", "20000");
    const contenido = csv(["2031-03-18", e.nemotecnico, "9761.7"], ["2031-04-18", e.nemotecnico, "19700"]);
    const base = await cajas(e);
    const carga1 = cargaDe(await correr(contenido, true));
    const tras1 = await cajas(e);
    expect(resta(tras1, base)).toEqual({ c1: { liquidado: "-238.3", operado: "-238.3" }, c2: { liquidado: "-538.3", operado: "-538.3" } });

    // Ensayo del deshacer: cuenta y no escribe.
    const antes = await escrituras();
    expect(await deshacerComision(db, { cargaId: carga1, email, aplicar: false })).toMatchObject({ modo: "ENSAYO", estado: "LISTO", conteos: { ajustes: 2, porCompensar: 2, yaCompensados: 0 } });
    expect(await escrituras()).toEqual(antes);
    expect((await db.cargaArchivo.findUniqueOrThrow({ where: { id: carga1 } })).estado).toBe("CARGADO");

    const desh = await deshacerComision(db, { cargaId: carga1, email, aplicar: true });
    expect(desh).toMatchObject({ modo: "APLICAR", estado: "APLICADO", conteos: { ajustes: 2, porCompensar: 2 } });
    const carga = await db.cargaArchivo.findUniqueOrThrow({ where: { id: carga1 } });
    expect(carga).toMatchObject({ estado: "REVERTIDO", revertidaPorId: duenoId });
    expect(carga.revertidaEn).not.toBeNull();
    expect(resta(await cajas(e), base)).toEqual({ c1: { liquidado: "0", operado: "0" }, c2: { liquidado: "0", operado: "0" } });
    expect(await total(d1.id)).toBe("0");
    expect(await total(d2.id)).toBe("0");
    const comp = (await ajustesDe(d1.id)).find((a) => a.motivo.startsWith("Deshace la carga"));
    expect(comp).toMatchObject({ fuente: "EXTRACTO", motivo: `Deshace la carga ${carga1} (ajuste ${(await ajustesDe(d1.id))[0]!.id})`, referenciaEvidencia: referencia(d1.id), creadoPorId: duenoId });
    expect(comp!.monto.toString()).toBe("238.3");
    expect(comp!.fecha.toISOString().slice(0, 10)).toBe("2031-03-18");

    // Un deshacer repetido no inserta nada.
    const fijo = await escrituras();
    expect(await deshacerComision(db, { cargaId: carga1, email, aplicar: true })).toMatchObject({ estado: "SIN_CAMBIOS", conteos: { ajustes: 2, porCompensar: 0, yaCompensados: 2 } });
    expect(await escrituras()).toEqual(fijo);

    // Aplicar el mismo archivo otra vez: sin choque con el índice único de fila_fuente, la caja igual a la del primer aplicar.
    const carga2 = cargaDe(await correr(contenido, true));
    expect(carga2).not.toBe(carga1);
    expect(resta(await cajas(e), base)).toEqual(resta(tras1, base));
    expect(await total(d1.id)).toBe("-238.3");
    expect(await total(d2.id)).toBe("-300");
    const llaves = await db.filaFuente.findMany({ where: { tipoFuente: TIPO_FUENTE, primeraCargaId: { in: [carga1, carga2] } }, select: { claveNatural: true } });
    expect(new Set(llaves.map((l) => l.claveNatural)).size).toBe(4);
    expect((await correr(contenido, true)).estado).toBe("SIN_CAMBIOS");
  });

  it("deshacer con un estimado debajo: el dividendo vuelve a su estimado (no a 0) y el CSV corregido se aplica", async () => {
    const e = await especie();
    const d = await dividendo(e, "2031-03-19", "10000");
    await planto(d.id, "2031-03-19", "-238", "INFERIDO");
    const carga1 = cargaDe(await correr(csv(["2031-03-19", e.nemotecnico, "9700"]), true));
    expect(await total(d.id)).toBe("-300");
    // Con el real ya cargado, un valor distinto es REAL_DIVERGENTE: se corrige deshaciendo primero.
    expect(await correr(csv(["2031-03-19", e.nemotecnico, "9650"]), true)).toMatchObject({ estado: "RECHAZADO", hallazgos: [{ codigo: "REAL_DIVERGENTE" }] });
    await deshacerComision(db, { cargaId: carga1, email, aplicar: true });
    expect(await total(d.id)).toBe("-238");
    cargaDe(await correr(csv(["2031-03-19", e.nemotecnico, "9650"]), true));
    expect(await total(d.id)).toBe("-350");
  });

  it("deshacer: una carga inexistente, de otro tipo o con otro correo se rechaza sin escribir", async () => {
    const antes = await escrituras();
    expect(await deshacerComision(db, { cargaId: "noexiste000000000000000", email, aplicar: true })).toMatchObject({ estado: "RECHAZADO", hallazgos: [{ linea: 0, codigo: "CARGA_NO_ENCONTRADA" }] });
    expect(await deshacerComision(db, { cargaId: cargaTrii, email, aplicar: true })).toMatchObject({ estado: "RECHAZADO", hallazgos: [{ codigo: "CARGA_NO_ENCONTRADA" }] });
    expect(await deshacerComision(db, { cargaId: cargaTrii, email: `otro-${corrida}@ejemplo.invalid`, aplicar: true })).toMatchObject({ estado: "RECHAZADO", hallazgos: [{ codigo: "USUARIO_NO_AUTORIZADO" }] });
    expect(await escrituras()).toEqual(antes);
    expect((await db.cargaArchivo.findUniqueOrThrow({ where: { id: cargaTrii } })).estado).toBe("CARGADO");
  });
});

describe("registrar-comision-dividendos · los disparadores de integridad con este tipo de fuente", () => {
  it("el dueño inserta la carga y la fila de REGISTRO_COMISION_DIVIDENDOS (lo hicieron las pruebas de arriba) e inv_app NO puede: la carga se rechaza", async () => {
    const e = await especie();
    await dividendo(e, "2031-08-01", "10000");
    cargaDe(await correr(csv(["2031-08-01", e.nemotecnico, "9761.7"]), true));
    let mensaje = "";
    await enRollbackComoApp(
      db,
      async () => undefined,
      async (tx) => {
        try {
          await tx.cargaArchivo.create({ data: { tipoFuente: TIPO_FUENTE, nombreArchivo: "x.csv", sha256: "b".repeat(64), estado: "CARGADO", cargadoPorId: duenoId } });
        } catch (error) {
          mensaje = error instanceof Error ? error.message : String(error);
        }
      },
    );
    expect(mensaje).toMatch(/solo se inserta una carga CARGADO de REGISTRO_DECRETOS/);
  });

  it("inv_app tampoco puede insertar un ajuste de caja (solo el dueño lo hace, por la vía B)", async () => {
    let mensaje = "";
    await enRollbackComoApp(
      db,
      async () => undefined,
      async (tx) => {
        try {
          await tx.ajusteCaja.create({ data: { fecha: dia("2031-08-02"), monto: dec("-1"), categoria: CATEGORIA, fuente: "EXTRACTO", motivo: "x", referenciaEvidencia: "dividendo:abc", creadoPorId: duenoId } });
        } catch (error) {
          mensaje = error instanceof Error ? error.message : String(error);
        }
      },
    );
    expect(mensaje).toMatch(/permission denied|denied|privilegio/i);
  });
});
