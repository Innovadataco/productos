// DIV-USD · los dividendos decretados en USD (un decreto en USD) contra la base de PRUEBAS, de punta a punta con datos FICTICIOS:
// - un decreto en USD (de una especie FICTICIA) se guarda por el CSV y por el formulario, se lee y se muestra SIN convertir;
// - todas las cuentas en pesos quedan IGUALES con y sin el decreto en USD: el cruce, los próximos, el panel de /dividendos, el motor
//   de proyecciones y la hoja de vida (cada lector de pesos filtra DECRETOS_EN_PESOS: tests/unit/datos-oficiales/decretos/lecturas-en-pesos.candado.test.ts);
// - el cruce con lo cobrado: un pago de Trii (en pesos) de un decreto en USD no queda SIN_DECRETO ni se compara: EN_USD;
// - la CHECK/enum: COP y USD entran, EUR no (tests/integracion/reglas-datos-oficiales.test.ts).
// La base se comparte: todo se filtra por las especies de esta corrida. Fechas de diciembre de 2027 (el calendario sembrado).
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ENCABEZADO_DECRETOS } from "@/datos-oficiales/decretos/csv";
import { leerHistorial } from "@/datos-oficiales/decretos/historial";
import { importarDecretos } from "@/datos-oficiales/decretos/importar";
import { recalcularTrasDecreto } from "@/datos-oficiales/decretos/recalcular-tras";
import { coberturaTrii, leerDecretos, leerProximos, leerProximosEnUsd, proximosEnUsdEnFoto } from "@/datos-oficiales/decretos/leer";
import { registrarDecreto } from "@/datos-oficiales/decretos/registrar";
import { leerFechasDeDecretos } from "@/datos-oficiales/decretos/vigentes";
import { leerEntradaPanel } from "@/dividendos/leer";
import { importarArchivoTrii } from "@/importacion/trii/importar";
import { enSoloLectura } from "@/conciliacion/leer";
import { leerEspecie } from "@/operar/hoja/leer";
import { leerEntradas } from "@/proyecciones/leer";

const db = new PrismaClient();
const corrida = Date.now().toString(36).toUpperCase().slice(-5);
const nemo = { p: `UP${corrida}`, m: `UM${corrida}` };
const email = `dueno-usd-${corrida}@ejemplo.invalid`;
const HOY = new Date("2027-12-31T00:00:00Z");
const AHORA = new Date("2027-12-31T15:00:00Z");
const dia = (iso: string) => new Date(`${iso}T00:00:00Z`);
const bytes = (t: string) => new TextEncoder().encode(t);
const ORD = "Fecha y hora,Símbolo de la acción,Tipo de orden,Estado,Acciones completadas,Acciones pendientes,Precio por acción,Total invertido,Valor comisión,Total estimado\n";
const DIV = "Fecha y hora,Ticker,Estado,Valor total\n";
const REF = "https://www.bvc.com.co/ficticio/div-usd";
const ids: Record<string, string> = {};
let duenoId = "";

/** especie,tipo,fecha_anuncio,cuota,valor_por_accion,moneda,forma,fecha_ex,fecha_pago,referencia,anulada,nota */
const fila = (especie: string, moneda: string, cuota: number, valor: string, ex: string, pago: string, anuncio = "2027-11-17", forma = "DINERO") =>
  [especie, "ORDINARIO", anuncio, String(cuota), valor, moneda, forma, ex, pago, `${REF}-${cuota}`, "", ""].join(",");
const registrar = (filas: readonly string[], aplicar = true) =>
  importarDecretos(db, { contenido: bytes(`${ENCABEZADO_DECRETOS.join(",")}\n${filas.join("\n")}\n`), email, aplicar }, { ahora: AHORA, recalcular: recalcularTrasDecreto });
const deP = <T extends { readonly instrumentoId: string }>(l: readonly T[]) => l.filter((x) => x.instrumentoId === ids["p"]);

/** Todo lo que sale en pesos de la especie P, de cada lector: lo que NO debe cambiar al sumar decretos en USD. */
async function cifrasEnPesosDeP() {
  const lectura = await leerDecretos(db, HOY, dia("2027-12-01"));
  const panel = await leerEntradaPanel(db, HOY);
  const proyeccion = (await leerEntradas(db, HOY)).posiciones.flatMap((p) => (p.tipo === "ACCION" && p.instrumentoId === ids["p"] ? [p.decretos] : []));
  const hoja = await leerEspecie(db, { rol: "DUENO" }, ids["p"]!, HOY);
  return {
    cruce: deP(lectura.cruce.filas).filter((f) => f.estado !== "EN_USD"),
    proximos: deP(lectura.proximos),
    proximosSueltos: deP(await leerProximos(db, HOY)),
    panelDecretos: deP(panel.decretos),
    proyeccion,
    hoja: hoja === null ? null : { proximos: hoja.proximos, pagosPendientes: hoja.pagosPendientes, decretos: hoja.decretos },
  };
}

beforeAll(async () => {
  const base = (await db.$queryRaw<{ db: string }[]>`SELECT current_database() AS db`)[0]?.db ?? "";
  if (!base.endsWith("_test")) throw new Error(`Se negó a correr sobre «${base}»`);
  duenoId = (await db.usuario.create({ data: { email, rol: "DUENO" } })).id;
  const imp = (nombre: string, t: string) => importarArchivoTrii(db, { nombreArchivo: nombre, contenido: bytes(t), usuarioId: duenoId });
  await imp("o.ficticio.csv", ORD + [
    `"2 dic 2027, 10:00 a. m.",${nemo.p},Compra,Aprobado,1237,0,10.37,12827.69,7.13,12834.82`,
    `"2 dic 2027, 10:00 a. m.",${nemo.m},Compra,Aprobado,311,0,23.71,7373.81,7.13,7380.94`,
  ].join("\n") + "\n");
  await imp("d.ficticio.csv", `${DIV}2027-12-16,${nemo.p},,4613.27\n2027-12-20,${nemo.m},,1000.5\n`);
  ids["p"] = (await db.instrumento.findFirstOrThrow({ where: { nemotecnico: nemo.p } })).id;
  ids["m"] = (await db.instrumento.findFirstOrThrow({ where: { nemotecnico: nemo.m } })).id;
  // P: sus decretos en PESOS (uno cobrado y uno por venir). M (la especie ficticia en USD): solo decretos en USD, se registran después.
  const r = await registrar([
    fila(nemo.p, "COP", 1, "4.291731", "2027-12-09", "2027-12-14"),
    fila(nemo.p, "COP", 2, "3.719413", "2028-01-12", "2028-01-19", "2027-12-15"),
  ]);
  if (r.estado !== "APLICADO") throw new Error(`no se registraron los decretos en pesos: ${JSON.stringify(r)}`);
});

afterAll(async () => {
  await db.$disconnect();
});

let antes: Awaited<ReturnType<typeof cifrasEnPesosDeP>>;

describe("guardar un decreto en USD", () => {
  it("el CSV con moneda USD se aplica: queda USD, con su valor EXACTO (6 decimales), sin convertir ni tocar nada más", async () => {
    antes = await cifrasEnPesosDeP();
    expect(antes.cruce.length).toBeGreaterThan(0);
    expect(antes.proximos.length).toBeGreaterThan(0);
    const r = await registrar([
      fila(nemo.m, "USD", 1, "0.123456", "2027-12-09", "2027-12-14"),
      fila(nemo.m, "USD", 2, "0.2", "2028-01-12", "2028-01-19", "2027-12-15"),
      // Un decreto en USD de la especie P, con ex futura: la especie ya tiene decretos en pesos.
      fila(nemo.p, "USD", 3, "0.2", "2028-02-02", "2028-02-09", "2027-12-16"),
    ]);
    expect(r).toMatchObject({ estado: "APLICADO", conteos: { filas: 3, nuevos: 3 } });
    const deM = await db.dividendoDecretado.findMany({ where: { instrumentoId: ids["m"]! }, orderBy: { cuota: "asc" } });
    expect(deM.map((g) => [g.cuota, g.moneda, g.valorPorAccion.toFixed(6), g.version])).toEqual([[1, "USD", "0.123456", 1], [2, "USD", "0.200000", 1]]);
    const usdDeP = await db.dividendoDecretado.findMany({ where: { instrumentoId: ids["p"]!, moneda: "USD" } });
    expect(usdDeP.map((g) => [g.cuota, g.valorPorAccion.toFixed(6)])).toEqual([[3, "0.200000"]]);
  });

  it("el CSV con una moneda que no es COP ni USD, o con acciones en especie, no escribe nada", async () => {
    const contar = () => db.dividendoDecretado.count();
    const antesN = await contar();
    for (const malo of [fila(nemo.m, "EUR", 5, "1", "2028-03-01", "2028-03-08"), fila(nemo.m, "USD", 5, "1", "2028-03-01", "2028-03-08", "2027-11-17", "ACCIONES")]) {
      expect(await registrar([malo])).toMatchObject({ estado: "RECHAZADO" });
    }
    expect(await contar()).toBe(antesN);
  });

  it("el formulario guarda USD por el mismo camino único, con el autor y el valor tal cual", async () => {
    const r = await registrarDecreto(db, {
      especie: nemo.m, tipo: "EXTRAORDINARIO", fechaAnuncio: "2027-12-20", moneda: "USD", referencia: "sfc:ficticio-usd-form", nota: null,
      cuotas: [{ cuota: 1, valorPorAccion: "0,05", fechaEx: "2028-02-10", fechaPago: "2028-02-17", versionBase: 0, anulada: false, nota: null }],
    }, { autorId: duenoId, ahora: AHORA });
    expect(r).toMatchObject({ estado: "APLICADO" });
    const g = await db.dividendoDecretado.findFirstOrThrow({ where: { instrumentoId: ids["m"]!, tipo: "EXTRAORDINARIO" } });
    expect([g.moneda, g.valorPorAccion.toFixed(6), g.registradoPorId]).toEqual(["USD", "0.050000", duenoId]);
  });

  it("cambiar la moneda de un decreto guardado (mismo valor) es la versión siguiente, con la anterior retirada", async () => {
    const r = await registrar([fila(nemo.m, "COP", 2, "0.2", "2028-01-12", "2028-01-19", "2027-12-15")]);
    expect(r).toMatchObject({ estado: "APLICADO", conteos: { versiones: 1 } });
    const v = await db.dividendoDecretado.findMany({ where: { instrumentoId: ids["m"]!, cuota: 2, tipo: "ORDINARIO" }, orderBy: { version: "asc" } });
    expect(v.map((x) => [x.version, x.moneda, x.reemplazadoEn !== null])).toEqual([[1, "USD", true], [2, "COP", false]]);
    // y se devuelve a USD para el resto de las pruebas
    expect(await registrar([fila(nemo.m, "USD", 2, "0.2", "2028-01-12", "2028-01-19", "2027-12-15")])).toMatchObject({ estado: "APLICADO", conteos: { versiones: 1 } });
  });

  it("el historial (D1) lee la moneda de cada versión", async () => {
    const h = (await leerHistorial(db)).filter((v) => v.instrumentoId === ids["m"]);
    expect(h.length).toBeGreaterThan(0);
    expect(h.find((v) => v.cuota === 1 && v.tipo === "ORDINARIO")).toMatchObject({ moneda: "USD" });
    expect(h.filter((v) => v.cuota === 2).map((v) => [v.version, v.moneda])).toEqual([[1, "USD"], [2, "COP"], [3, "USD"]]);
  });
});

describe("la cuenta en pesos NO cambia con decretos en USD", () => {
  it("el cruce, los próximos, el panel, el motor de proyecciones y la hoja de la especie P son idénticos con y sin su decreto en USD", async () => {
    const despues = await cifrasEnPesosDeP();
    expect(despues).toEqual(antes);
  });

  it("los decretos en USD no entran en ninguno de esos lectores", async () => {
    const lectura = await leerDecretos(db, HOY, dia("2027-12-01"));
    expect(lectura.proximos.filter((p) => p.instrumentoId === ids["m"])).toEqual([]);
    const panel = await leerEntradaPanel(db, HOY);
    expect(panel.decretos.filter((d) => d.instrumentoId === ids["m"])).toEqual([]);
    const proy = (await leerEntradas(db, HOY)).posiciones.flatMap((p) => (p.tipo === "ACCION" && p.instrumentoId === ids["m"] ? p.decretos : []));
    expect(proy).toEqual([]);
    const hoja = await leerEspecie(db, { rol: "DUENO" }, ids["m"]!, HOY);
    expect(hoja!.proximos).toEqual([]);
    expect(hoja!.decretos).toEqual([]);
  });
});

describe("se leen y se muestran sin convertir", () => {
  it("los próximos en USD: valor y bruto en dólares exactos (0,2 × 311 = 62,2), con la tenencia y sin tocar los de pesos", async () => {
    const usd = (await leerProximosEnUsd(db, HOY)).filter((p) => p.instrumentoId === ids["m"] || p.instrumentoId === ids["p"]);
    const m = usd.find((p) => p.instrumentoId === ids["m"] && p.cuota === 2)!;
    expect([m.moneda, m.valorPorAccionUsd.toFixed(6), m.tenencia, m.brutoEstimadoUsd!.toFixed(6)]).toEqual(["USD", "0.200000", 311n, "62.200000"]);
    expect(usd.map((p) => p.moneda)).toEqual(usd.map(() => "USD"));
    const enFoto = await enSoloLectura(db, (tx) => proximosEnUsdEnFoto(tx, HOY, ids["m"]));
    expect(enFoto.map((p) => [p.tipo, p.cuota])).toEqual([["ORDINARIO", 2], ["EXTRAORDINARIO", 1]]);
  });

  it("el cruce: el decreto en USD cuyo pago de Trii (en pesos) llegó no es SIN_DECRETO ni se compara: EN_USD (o REVISAR si las cargas no cubren la ex), sin bruto esperado ni diferencia", async () => {
    const cubierto = await coberturaTrii(db);
    const f = (await leerDecretos(db, HOY, dia("2027-12-01"))).cruce.filas.filter((x) => x.instrumentoId === ids["m"]);
    // Las cargas de esta corrida son de hoy (antes de la ex de 2027): con ellas, la ex no está cubierta y el grupo es REVISAR por eso; nunca RECIBIDO ni SIN_DECRETO.
    const cubre = cubierto !== null && cubierto >= dia("2027-12-09");
    expect(f.map((x) => [x.estado, x.motivos])).toEqual([cubre ? ["EN_USD", []] : ["REVISAR", ["CARGA_NO_CUBRE_LA_EX"]]]);
    expect(f[0]!.decretos[0]).toMatchObject({ moneda: "USD", tenenciaAntesDeLaEx: 311n });
    expect(f[0]!.decretos[0]!.bruto.toFixed(6)).toBe("38.394816");
    expect([f[0]!.brutoEsperado, f[0]!.diferenciaBrutoNeto]).toEqual([null, null]);
    expect(f[0]!.netoRecibido!.toFixed(2)).toBe("1000.50");
  });

  it("el panel de /dividendos lee los decretos en USD aparte (con su valor), y los de pesos no los incluyen", async () => {
    const panel = await leerEntradaPanel(db, HOY);
    const usd = panel.decretosEnUsd.filter((d) => d.instrumentoId === ids["m"]);
    expect(usd.map((d) => d.valorPorAccionUsd.toFixed(6)).sort()).toEqual(["0.050000", "0.123456", "0.200000"]);
  });

  it("la hoja de la especie lee los próximos y pagos pendientes en USD aparte", async () => {
    const hoja = await leerEspecie(db, { rol: "DUENO" }, ids["m"]!, HOY);
    expect(hoja!.proximosUsd.map((p) => `${p.moneda} ${p.valorPorAccionUsd.toFixed(6)}`).sort()).toEqual(["USD 0.050000", "USD 0.200000"]);
    expect(hoja!.pagosPendientesUsd).toEqual([]);
  });

  it("las fechas de los decretos (para la tenencia de un pago de Trii) incluyen los de USD: es solo una fecha, no una cifra", async () => {
    const r = await leerFechasDeDecretos(db, new Map([[ids["m"]!, { desde: dia("2027-12-14"), hasta: dia("2027-12-14") }]]));
    expect(r.map((x) => x.instrumentoId)).toEqual([ids["m"]]);
    expect(r[0]!.fechaEx).toEqual(dia("2027-12-09"));
  });
});

describe("una especie con SOLO decretos en USD", () => {
  it("el panel de /dividendos la lee con su nemotécnico (no queda el «?»), aunque no tenga lotes, cobros ni dividendos de Yahoo", async () => {
    const solo = `US${corrida}`;
    const inst = await db.instrumento.create({ data: { tipo: "ACCION", nemotecnico: solo, nombre: "Especie ficticia solo en USD" } });
    expect(await registrar([fila(solo, "USD", 1, "0.3", "2027-12-09", "2027-12-14")])).toMatchObject({ estado: "APLICADO" });
    const panel = await leerEntradaPanel(db, HOY);
    expect(panel.decretosEnUsd.filter((d) => d.instrumentoId === inst.id)).toHaveLength(1);
    expect(panel.nemotecnicos.get(inst.id)).toBe(solo);
  });
});
