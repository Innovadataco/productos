// D-039 fase 2 · E1 · lo que guarda el DUEÑO es EXACTO ante el tamaño del portafolio. Jelk decidió (07-12) que el simulador es un ejercicio por acción, «independientemente del portafolio»; antes la fila
// guardaba la caja, el portafolio antes y después, la concentración y `tecnica.especies` (unos 150 octetos por especie con posición): la spec midió 9.494 octetos con 10 especies y 15.493 con 50
// (ESPECIFICACION-SENALES-SIMULADOR-D039.md §1d). Esta prueba lo afirma EXACTO (decisión de Fábrica, 07-12 18:26), no «no pesa más».
// La medida es DIFERENCIAL (la base _test trae especies de otras pruebas): fila A = el dueño simula con 10 especies propias con posición; fila B = la misma simulación tras sembrar 40 más en OTRA carga.
// Se exige: (1) los octetos de CADA UNO de los 4 jsonb (entradas, precio, versiones, resultado) iguales en A y en B; (2) el diff clave por clave dentro de esos 4 jsonb, VACÍO (id, numero y creadaEn son columnas y
// quedan fuera); (3) `tecnica.decision` idéntica; (4) el texto de la comisión idéntico. Control positivo: la respuesta de la FAMILIA (que sí lleva el portafolio) crece de A a B; sin él, un portafolio que no
// llegara a la base haría pasar la prueba por nada.
// Las especies son SIN escisión (escenarios-especie.ts:52 arma la historia de la especie con sus cierres; una escisión la alteraría): solo compras, sin decretos ni escisiones.
// SIN excepciones (E2', D7, spec l.236): el valor de la comisión del dueño ya no sale de la tasa histórica de todas las especies sino de la señal 2 (la tarifa TRII); se QUITÓ el marcador
// VALOR_COMISION_NEUTRO y la prueba compara el valor tal cual. DOS pruebas, en este orden (la tabla de tarifas es de solo inserción y global): 1) SIN tarifa TRII, 10 → 50 especies: es el rojo de E2' (hoy «$ 97» contra «$ 31»; con D7, «sin dato» igual en A y en B).
// 2) CON una tarifa TRII ficticia sembrada (compra y venta, vigente desde 2031-06-01), 50 → 90 especies: BAJO 1, el valor de la comisión es TEXTO en A y en B (si fuera null en las dos, la igualdad no probaría nada). En las dos, BAJO 2: el cuerpo HTTP del dueño de A y el de B se
// comparan con `diferencias` (menos `guardada`, que trae el número y la hora de cada fila y por eso difiere por diseño).
// Deja CUATRO filas de simulacion_guardada (solo inserción: no se borran). Nunca corre sobre la base e2e: beforeAll se niega si la base no termina en _test. Datos inventados.
import { Prisma } from "@prisma/client";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const sesion = vi.hoisted(() => ({ actual: null as unknown }));
vi.mock("@/auth/sesion", () => ({ exigirSesionApi: async () => sesion.actual, exigirDuenoApi: async () => sesion.actual }));
vi.mock("@/lib/db", async () => {
  const { PrismaClient: Cliente } = await import("@prisma/client");
  return { db: new Cliente() };
});

import { POST as simular } from "@/app/api/operar/simular/route";
import { db } from "@/lib/db";
import { ORIGENES_DESARROLLO } from "@/auth/origen";
import { reiniciarTurnoParaPruebas } from "@/app/proyecciones/turno";
import { importarArchivoTrii } from "@/importacion/trii/importar";
import { ENCABEZADO_DECRETOS } from "@/datos-oficiales/decretos/csv";
import { importarDecretos } from "@/datos-oficiales/decretos/importar";
import { recalcularTrasDecreto } from "@/datos-oficiales/decretos/recalcular-tras";
import { construirLotes } from "@/lotes/construir";
import { octetosJsonb } from "@/operar/guardadas/fila";
import { reiniciarFrecuenciaSimulador } from "@/operar/pantalla/frecuencia";
import { limpiarEspecies } from "../apoyo/limpiar-especies";
import { exigirBaseDePruebas } from "../apoyo/base-de-pruebas";

const corrida = Date.now().toString(36).toUpperCase().slice(-5);
const PREFIJO = `TP${corrida}`;
const nemo = (i: number): string => `${PREFIJO}${String(i).padStart(2, "0")}`;
const ESPECIES_A = 10;
const ESPECIES_EXTRA = 40;
const OPERADA = nemo(0);
const DIA_MS = 86_400_000;
const D = (v: Prisma.Decimal.Value) => new Prisma.Decimal(v);
const ORD = "Fecha y hora,Símbolo de la acción,Tipo de orden,Estado,Acciones completadas,Acciones pendientes,Precio por acción,Total invertido,Valor comisión,Total estimado\n";
/**
 * INDEPENDIENTE DEL ORDEN de los archivos de integración (corren en secuencia sobre la misma base, en un orden que no se fija) y de las tarifas que siembran los demás:
 * - Prueba 1 (sin tarifa): el día es ANTERIOR a toda tarifa TRII que siembre cualquier archivo. La más vieja es la de tarifa-comision.test.ts (vigente desde 2021-03-17); senales-dueno.test.ts siembra 2027-01-11 y reglas-base y guardian-esquema no siembran ninguna
 *   (grep de `tarifaComision.create`, `crearVersionTarifa` y `vigenteDesde` en tests/integracion, 08-12). La tabla es de solo inserción: no se puede vaciar, así que el día se coloca antes de todas.
 *   Las órdenes sembradas van fechadas en dic-2022 (el calendario de la BVC de la base cubre 2022 a 2027; un año sin calendario deja la orden «por verificar»), posteriores al día de la prueba 1: no importa, la compra del dueño solo mira lo que ya tiene.
 * - Prueba 2 (con tarifa): la tarifa sembrada rige desde 2031-06-01 y la prueba corre el 2031-06-30. Ninguna otra prueba simula en 2031, así que la tarifa no cambia lo que ven las demás (las pruebas con día de 2027 siguen sin verla).
 */
const AHORA_SIN_TARIFA = new Date("2020-12-31T15:00:00Z");
const AHORA_CON_TARIFA = new Date("2031-06-30T15:00:00Z");
const VIGENTE_DESDE_TARIFA = new Date("2031-06-01T00:00:00Z");
let ahora = AHORA_SIN_TARIFA;
const ORIGEN = ORIGENES_DESARROLLO[0]!;
interface ComisionDueno { readonly valor?: unknown; readonly texto?: unknown }
const comisionDe = (resultado: unknown): ComisionDueno => ((resultado as { tecnica?: { comision?: ComisionDueno } }).tecnica?.comision ?? {}) as ComisionDueno;

let duenoId = "";
let familiaId = "";
let instrumentoId = "";
const cargas: string[] = [];

/** Una carga de archivo con una compra por especie (distintas cantidades y precios, para que cada posición pese lo suyo). */
async function sembrarEspecies(desde: number, hasta: number, nombreArchivo: string): Promise<void> {
  const filas: string[] = [];
  for (let i = desde; i < hasta; i++) {
    const cant = 10 + i;
    const precio = 1000 + 13 * i;
    filas.push(`"14 dic 2022, 10:00 a. m.",${nemo(i)},Compra,Aprobado,${cant},0,${precio}.0,${cant * precio}.0,150.0,${cant * precio + 150}.0`);
  }
  const carga = await importarArchivoTrii(db, { nombreArchivo, contenido: new TextEncoder().encode(ORD + filas.join("\n") + "\n"), usuarioId: duenoId });
  cargas.push(carga.cargaId);
  await construirLotes(db);
}

/**
 * Una tarifa TRII ficticia por lado (la tabla es de SOLO inserción y global: la vigente es la de mayor versión con «vigente desde» hasta el día). Rige desde 2031-06-01 y la prueba 2 corre el 2031-06-30:
 * no cambia lo que ven las otras pruebas, que simulan en 2027 o antes. Las dos filas quedan en la base _test, como las filas guardadas.
 */
async function sembrarTarifaTrii(): Promise<void> {
  const base = (await db.tarifaComision.findFirst({ orderBy: { version: "desc" }, select: { version: true } }))?.version ?? 0;
  const comunes = { comisionista: "TRII", porcentaje: D("0.2731"), minimoPorOrden: D("7.13"), fijoPorOrden: D("1.37"), ivaPct: D("17.31"), otrosCargos: [], vigenteDesde: VIGENTE_DESDE_TARIFA, motivo: "Tarifa ficticia de la prueba de tamaño", autorId: duenoId };
  await db.tarifaComision.create({ data: { ...comunes, version: base + 1, lado: "COMPRA" } });
  await db.tarifaComision.create({ data: { ...comunes, version: base + 2, lado: "VENTA" } });
}

beforeAll(async () => {
  await exigirBaseDePruebas(db);
  const base = (await db.$queryRaw<{ db: string }[]>`SELECT current_database() AS db`)[0]?.db ?? "";
  if (!base.endsWith("_test")) throw new Error(`Se negó a correr sobre «${base}»`);
  duenoId = (await db.usuario.create({ data: { email: `dueno-tp-${corrida}@ejemplo.invalid`, rol: "DUENO" } })).id;
  familiaId = (await db.usuario.create({ data: { email: `familia-tp-${corrida}@ejemplo.invalid`, rol: "FAMILIA" } })).id;
  await sembrarEspecies(0, ESPECIES_A, "tp-a.ficticio.csv");
  instrumentoId = (await db.instrumento.findFirstOrThrow({ where: { nemotecnico: OPERADA } })).id;
  const dias: Date[] = [];
  for (let d = new Date("2019-01-02T00:00:00Z"); dias.length < 420; d = new Date(d.getTime() + DIA_MS)) if (d.getUTCDay() % 6 !== 0) dias.push(d);
  await db.precioCierre.createMany({
    data: dias.map((fecha, j) => ({ instrumentoId, fecha, precio: D((1237.41 + 0.37 * j + 5.3 * Math.sin(j)).toFixed(2)), fuente: "yahoo", estado: "NO_VERIFICADO" as const, traidoEn: new Date("2020-12-30T02:00:00Z") })),
  });
}, 120_000);

afterAll(async () => {
  const instrumentos = (await db.instrumento.findMany({ where: { nemotecnico: { startsWith: PREFIJO } }, select: { id: true } })).map((i) => i.id);
  await limpiarEspecies(db, { instrumentos, cargas });
  await db.$disconnect();
}, 120_000);

beforeEach(() => {
  vi.stubEnv("NODE_ENV", "development");
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(ahora);
  reiniciarFrecuenciaSimulador();
  reiniciarTurnoParaPruebas();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

/** Cada ruta hoja de un jsonb (claves y posiciones de arreglo) con su texto exacto; un objeto o arreglo vacío es una hoja. */
function hojas(valor: unknown, ruta: string, salida: Map<string, string>): void {
  if (Array.isArray(valor)) {
    if (valor.length === 0) salida.set(ruta, "[]");
    valor.forEach((v, i) => hojas(v, `${ruta}[${i}]`, salida));
  } else if (valor !== null && typeof valor === "object") {
    const claves = Object.keys(valor);
    if (claves.length === 0) salida.set(ruta, "{}");
    for (const k of claves) hojas((valor as Record<string, unknown>)[k], `${ruta}.${k}`, salida);
  } else salida.set(ruta, JSON.stringify(valor ?? null));
}
/** Las rutas hoja en que dos jsonb difieren (también si la clave está de un solo lado): con su valor en A y en B. Vacío = iguales clave por clave. */
function diferencias(nombre: string, a: unknown, b: unknown): string[] {
  const ha = new Map<string, string>();
  const hb = new Map<string, string>();
  hojas(a, nombre, ha);
  hojas(b, nombre, hb);
  return [...new Set([...ha.keys(), ...hb.keys()])].sort().filter((r) => ha.get(r) !== hb.get(r)).map((r) => `${r}: A=${ha.get(r) ?? "(ausente)"} B=${hb.get(r) ?? "(ausente)"}`);
}

describe("lo que guarda el dueño es exacto ante el portafolio (10 → 50 especies)", () => {
  const cuerpo = () => ({ instrumentoId, lado: "COMPRAR", cantidad: "10", precioLimite: "1.000", comisionista: "TRII", saldoComisionista: "", precioActual: "" });
  const pedir = () => simular(new Request(`${ORIGEN}/api/operar/simular`, { method: "POST", headers: { "content-type": "application/json", origin: ORIGEN }, body: JSON.stringify(cuerpo()) }));

  /** El POST del dueño: 200, ok y UNA fila nueva (la última), con los octetos de sus cuatro jsonb. */
  async function comoDueno() {
    sesion.actual = { ok: true, usuario: { id: duenoId, email: "dueno@ejemplo.invalid", rol: "DUENO" } };
    reiniciarFrecuenciaSimulador();
    reiniciarTurnoParaPruebas();
    const antes = await db.simulacionGuardada.count({ where: { usuarioId: duenoId } });
    const r = await pedir();
    expect(r.status).toBe(200);
    const http = (await r.json()) as { ok: boolean; guardada?: Record<string, unknown> };
    expect(http.ok).toBe(true);
    // `guardada` (número y hora de la fila) difiere por diseño entre A y B: se comprueba su forma y se compara el resto del cuerpo.
    expect(Object.keys(http.guardada ?? {}).sort()).toEqual(["fecha", "fechaHora", "numero"]);
    const { guardada: _guardada, ...cuerpoHttp } = http;
    expect(await db.simulacionGuardada.count({ where: { usuarioId: duenoId } })).toBe(antes + 1);
    const fila = await db.simulacionGuardada.findFirstOrThrow({ where: { usuarioId: duenoId }, orderBy: { numero: "desc" } });
    const jsonb = { entradas: fila.entradas as object, precio: fila.precio as object, versiones: fila.versiones as object, resultado: fila.resultado as object };
    const octetos = { entradas: octetosJsonb(jsonb.entradas), precio: octetosJsonb(jsonb.precio), versiones: octetosJsonb(jsonb.versiones), resultado: octetosJsonb(jsonb.resultado) };
    return { fila, http: cuerpoHttp, comisionTexto: comisionDe(fila.resultado).texto, comisionValor: comisionDe(fila.resultado).valor, jsonb, octetos, decision: JSON.stringify((fila.resultado as { tecnica?: { decision?: unknown } }).tecnica?.decision ?? null) };
  }

  /** El POST de la familia: la respuesta tal cual, en octetos (no guarda nada). */
  async function comoFamilia(): Promise<number> {
    sesion.actual = { ok: true, usuario: { id: familiaId, email: "familia@ejemplo.invalid", rol: "FAMILIA" } };
    reiniciarFrecuenciaSimulador();
    reiniciarTurnoParaPruebas();
    const r = await pedir();
    expect(r.status).toBe(200);
    return Buffer.byteLength(await r.text(), "utf8");
  }

  /** Hasta `n` especies con posición (las que falten, en una carga nueva). */
  async function asegurarEspecies(n: number): Promise<void> {
    const hay = await db.instrumento.count({ where: { nemotecnico: { startsWith: PREFIJO } } });
    if (hay < n) await sembrarEspecies(hay, n, `tp-${hay}-${n}.ficticio.csv`);
    expect(await db.instrumento.count({ where: { nemotecnico: { startsWith: PREFIJO } } }), `las ${n} especies de la prueba tienen posición`).toBe(Math.max(hay, n));
  }

  type Dueno = Awaited<ReturnType<typeof comoDueno>>;
  /** Lo del dueño es EXACTO entre dos tamaños de portafolio: texto y valor de la comisión, cuerpo HTTP, octetos y claves de los 4 jsonb y decisión. */
  function exigirIguales(a: Dueno, b: Dueno): void {
    expect(b.fila.id).not.toBe(a.fila.id);
    // El texto de la comisión no cuenta las órdenes de todas las especies («con N órdenes de compra»): igual en A y en B.
    expect(typeof a.comisionTexto, "la fila trae tecnica.comision.texto").toBe("string");
    expect(b.comisionTexto, `texto de la comisión A=«${String(a.comisionTexto)}» B=«${String(b.comisionTexto)}»`).toBe(a.comisionTexto);
    // El valor de la comisión, tal cual (sin marcador): D7 lo saca de la señal 2.
    expect(b.comisionValor, `valor de la comisión A=«${String(a.comisionValor)}» B=«${String(b.comisionValor)}»`).toBe(a.comisionValor);
    // BAJO 2 · el cuerpo HTTP del dueño es igual en A y en B, hoja por hoja.
    const difsHttp = diferencias("http", a.http, b.http);
    expect(difsHttp, `hojas distintas en el cuerpo HTTP del dueño entre A y B:\n${difsHttp.join("\n")}`).toEqual([]);
    for (const k of ["entradas", "precio", "versiones", "resultado"] as const) expect(b.octetos[k], `${k}: A=${a.octetos[k]} B=${b.octetos[k]} octetos`).toBe(a.octetos[k]);
    // El diff clave por clave dentro de los 4 jsonb, vacío (id, numero y creadaEn son columnas y quedan fuera).
    const difs = (["entradas", "precio", "versiones", "resultado"] as const).flatMap((k) => diferencias(k, a.jsonb[k], b.jsonb[k]));
    expect(difs, `hojas distintas entre A y B:\n${difs.join("\n")}`).toEqual([]);
    expect(a.decision).not.toBe("null");
    expect(b.decision).toBe(a.decision);
  }

  // 1) SIN tarifa TRII en la base: el rojo de E2' (sin VALOR_COMISION_NEUTRO). Hoy el valor sale de la tasa histórica de todas las especies («$ 97» con 10 contra «$ 31» con 50); con D7 sale de la señal 2 y,
  // sin tarifa, queda igual («sin dato») en A y en B. Va PRIMERO: la tabla de tarifas es de solo inserción, y la prueba 2 la siembra.
  it(`sin tarifa, con ${ESPECIES_A} y con ${ESPECIES_A + ESPECIES_EXTRA} especies con posición, la fila del dueño es exacta (octetos y claves de los 4 jsonb) y su decisión es la misma; la respuesta de la familia sí crece`, async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    ahora = AHORA_SIN_TARIFA;
    vi.setSystemTime(ahora);
    expect(await db.tarifaComision.count({ where: { comisionista: "TRII", vigenteDesde: { lte: AHORA_SIN_TARIFA } } }), "ninguna tarifa TRII rige el 2020-12-31 (la más vieja que siembra un archivo es del 2021-03-17)").toBe(0);
    const antes = await db.lote.count({ where: { instrumento: { nemotecnico: { startsWith: PREFIJO } } } });
    expect(antes).toBeGreaterThanOrEqual(ESPECIES_A);
    const a = await comoDueno();
    const familiaA = await comoFamilia();
    await asegurarEspecies(ESPECIES_A + ESPECIES_EXTRA);
    const b = await comoDueno();
    const familiaB = await comoFamilia();
    // Control positivo: el portafolio sí pesa en lo que ve la familia.
    expect(familiaB, `familia A=${familiaA} B=${familiaB}`).toBeGreaterThan(familiaA);
    exigirIguales(a, b);
  }, 120_000);

  // 2) CON tarifa TRII sembrada (BAJO 1): el valor de la comisión es TEXTO en A y en B. Si fuera null en las dos, la igualdad no probaría nada. Con 50 y con 90 especies.
  it("con una tarifa TRII sembrada, el valor de la comisión es texto en A y en B, y la fila y el cuerpo HTTP del dueño siguen exactos (50 → 90 especies)", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    await asegurarEspecies(ESPECIES_A + ESPECIES_EXTRA);
    await sembrarTarifaTrii();
    ahora = AHORA_CON_TARIFA;
    vi.setSystemTime(ahora);
    const a = await comoDueno();
    await asegurarEspecies(ESPECIES_A + 2 * ESPECIES_EXTRA);
    const b = await comoDueno();
    expect(typeof a.comisionValor, "fila A: tecnica.comision.valor es texto").toBe("string");
    expect(typeof b.comisionValor, "fila B: tecnica.comision.valor es texto").toBe("string");
    exigirIguales(a, b);
  }, 120_000);
});

// ---------------------------------------------------------------------------------------------------------------------------------------------------------------
// MEDIO (pr-test-analyzer) · el tamaño en la VENTA: la misma exactitud, con un decreto FICT en la especie operada (la señal 1 y la 4 tienen número). Especies PROPIAS (prefijo TQ): A = la operada y 9 más con posición;
// B = la misma venta tras sembrar 40 especies más (+40, no «50 contra 10» absolutos: la base _test trae las TP de arriba). Ni la fila, ni la respuesta HTTP, ni los octetos de los 4 jsonb crecen, y las señales 1 y 4 salen iguales.
// Cuentas a mano (tarifa FICT sembrada arriba: 0,2731 % mín. 7,13 + fijo 1,37, IVA 17,31 %): VENTA de 5 a $ 1.000 = 5.000; comisión = 5.000 × 0,2731 % = 13,655 (> mín.) + 1,37 = 15,025; IVA = 15,025 × 17,31 % = 2,6008; total 17,6258.
// Recibe neto = 5.000 − 17,6258 = 4.982,3742; costo de lo vendido = 5 × (10.000 + 150) / 10 = 5.075; ganancia = −92,6258. Dividendo: 5 × 50 = 250.
describe("MEDIO · la venta con un decreto en la especie: la fila y la respuesta no crecen con el portafolio (A → A + 40 especies)", () => {
  const PREFIJO_Q = `TQ${corrida}`;
  const nemoQ = (i: number): string => `${PREFIJO_Q}${String(i).padStart(2, "0")}`;
  const cargasQ: string[] = [];
  let decretosQ: string[] = [];
  let idQ = "";

  async function sembrarQ(desde: number, hasta: number, nombreArchivo: string): Promise<void> {
    const filas: string[] = [];
    for (let i = desde; i < hasta; i++) {
      const cant = 10 + i;
      const precio = 1000 + 13 * i;
      filas.push(`"14 dic 2022, 10:00 a. m.",${nemoQ(i)},Compra,Aprobado,${cant},0,${precio}.0,${cant * precio}.0,150.0,${cant * precio + 150}.0`);
    }
    const carga = await importarArchivoTrii(db, { nombreArchivo, contenido: new TextEncoder().encode(ORD + filas.join("\n") + "\n"), usuarioId: duenoId });
    cargasQ.push(carga.cargaId);
    await construirLotes(db);
  }

  beforeAll(async () => {
    await sembrarQ(0, 10, `tq-a-${corrida}.ficticio.csv`);
    idQ = (await db.instrumento.findFirstOrThrow({ where: { nemotecnico: nemoQ(0) } })).id;
    const fila = ["ORDINARIO", "2031-06-01", "1", "50", "COP", "DINERO", "2031-07-10", "2031-07-20", "https://www.bvc.com.co/ficticio/tq-1", "", ""];
    const r = await importarDecretos(db, { contenido: new TextEncoder().encode(`${ENCABEZADO_DECRETOS.join(",")}\n${[nemoQ(0), ...fila].join(",")}\n`), email: `dueno-tp-${corrida}@ejemplo.invalid`, aplicar: true }, { ahora: AHORA_CON_TARIFA, recalcular: recalcularTrasDecreto });
    if (r.estado !== "APLICADO") throw new Error("el decreto ficticio de la prueba de tamaño no entró");
    decretosQ = (await db.dividendoDecretado.findMany({ where: { instrumentoId: idQ }, select: { id: true } })).map((d) => d.id);
  }, 120_000);
  afterAll(async () => {
    const instrumentos = (await db.instrumento.findMany({ where: { nemotecnico: { startsWith: PREFIJO_Q } }, select: { id: true } })).map((i) => i.id);
    await limpiarEspecies(db, { instrumentos, cargas: cargasQ, decretos: decretosQ });
  }, 120_000);

  async function vender() {
    sesion.actual = { ok: true, usuario: { id: duenoId, email: "dueno@ejemplo.invalid", rol: "DUENO" } };
    vi.setSystemTime(AHORA_CON_TARIFA);
    reiniciarFrecuenciaSimulador();
    reiniciarTurnoParaPruebas();
    const antes = await db.simulacionGuardada.count({ where: { usuarioId: duenoId } });
    const r = await simular(new Request(`${ORIGEN}/api/operar/simular`, { method: "POST", headers: { "content-type": "application/json", origin: ORIGEN }, body: JSON.stringify({ instrumentoId: idQ, lado: "VENDER", cantidad: "5", precioLimite: "1.000", comisionista: "TRII", saldoComisionista: "", precioActual: "" }) }));
    expect(r.status).toBe(200);
    const http = (await r.json()) as { ok: boolean; guardada?: unknown; senales: { lista: { clave: string; estado: string; valor: Record<string, unknown> | null }[] } | null };
    expect(http.ok).toBe(true);
    expect(http.senales).not.toBeNull();
    expect(await db.simulacionGuardada.count({ where: { usuarioId: duenoId } })).toBe(antes + 1);
    const fila = await db.simulacionGuardada.findFirstOrThrow({ where: { usuarioId: duenoId }, orderBy: { numero: "desc" } });
    const { guardada: _guardada, ...cuerpoHttp } = http;
    const jsonb = { entradas: fila.entradas as object, precio: fila.precio as object, versiones: fila.versiones as object, resultado: fila.resultado as object };
    return { http: cuerpoHttp, jsonb, octetos: Object.fromEntries(Object.entries(jsonb).map(([k, v]) => [k, octetosJsonb(v)])), senales: http.senales!.lista };
  }

  it("la fila (octetos y claves de los 4 jsonb) y el cuerpo HTTP de la venta son exactos con +40 especies; las señales 1 y 4 salen iguales y con la cifra de la cuenta a mano", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    await sembrarTarifaTrii();
    const a = await vender();
    await sembrarQ(10, 50, `tq-b-${corrida}.ficticio.csv`);
    const b = await vender();
    for (const k of ["entradas", "precio", "versiones", "resultado"] as const) expect(b.octetos[k], `${k}: A=${a.octetos[k]} B=${b.octetos[k]} octetos`).toBe(a.octetos[k]);
    const difs = (["entradas", "precio", "versiones", "resultado"] as const).flatMap((k) => diferencias(k, (a.jsonb as Record<string, unknown>)[k], (b.jsonb as Record<string, unknown>)[k]));
    expect(difs, `hojas distintas entre A y B:\n${difs.join("\n")}`).toEqual([]);
    const difsHttp = diferencias("http", a.http, b.http);
    expect(difsHttp, `hojas distintas en el cuerpo HTTP entre A y B:\n${difsHttp.join("\n")}`).toEqual([]);
    // E3' T5a parte 2 (cambio por spec, D-039 E3'): desde T3 el dividendo ya no es INFORMATIVA; con la fila de umbrales y el decreto ficticio sale AVISO (medido el 09-12 en inversiones_test).
    const ESTADO_ESPERADO = { dividendo: "AVISO", "ganancia-real": "INFORMATIVA" } as const;
    for (const clave of ["dividendo", "ganancia-real"] as const) {
      const sa = a.senales.find((x) => x.clave === clave)!;
      const sb = b.senales.find((x) => x.clave === clave)!;
      expect(sa.estado, `la señal ${clave} tiene valor en A`).toBe(ESTADO_ESPERADO[clave]);
      expect(sb).toEqual(sa);
    }
    expect(Number(a.senales.find((x) => x.clave === "dividendo")!.valor!.total)).toBe(250);
    expect(Number(a.senales.find((x) => x.clave === "ganancia-real")!.valor!.ganancia)).toBeCloseTo(-92.6258, 4);
  }, 180_000);
});
