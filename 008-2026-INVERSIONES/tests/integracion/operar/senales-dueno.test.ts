// D-039 E2' A3 · las señales 1, 2, 3, 4, 6 y 7 en el camino del DUEÑO, de punta a punta (ruta → simularYGuardar → ensamblador → DTO → HTTP y jsonb) contra la base de PRUEBAS.
// Rojo primero: hoy el dueño no recibe ni guarda señales. Datos FICT. Casos: a) las 6 claves, todas sin umbral (INFORMATIVA o SIN_DATO), ausencia en la respuesta y en la fila; b) la frontera: una señal
// falsificada con spread no sale ni por HTTP ni al jsonb y SENALES queda degradada; c) si una señal o el lector fallan, 200, la fila se guarda y SENALES queda degradada (D9); d) TRII fijo (D6): «AV» da 400
// con ["comisionista"] y sin fila; e) 7 decimales en el precio: 400 en precioLimite (CANDADO: ya se cumple hoy); f) la familia no trae señales; g) la señal 1 se arma solo con la próxima ex de la especie,
// también SIN posición. Los doubles: la sesión, la base y, para b) y c), las señales PURAS envueltas con un interruptor (por defecto pasan al real).
// Forma (E2-CONTRATO v1.0): HTTP `{ ok, vista, senales: SenalesDueno | null, guardada? }` (al lado de `vista`; la familia no trae la clave); fila `resultado.senales = { version, lista, historia }` sin `color`, null si y solo si SENALES está degradada.
// Independiente del orden de los archivos: siembra SU tarifa TRII con la versión más nueva (la vigente es la de mayor versión) y la retira al final; no depende de que la tabla esté vacía ni de lo que sembraron otros.
// Deja filas de simulacion_guardada (solo inserción: no se borran). Nunca corre sobre otra base que *_test.
import { Prisma } from "@prisma/client";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const sesion = vi.hoisted(() => ({ actual: null as unknown }));
const modo = vi.hoisted(() => ({ forjarComision: false, forjarValor: false, inflarComision: false, dividendoLanza: false, tendenciaLanza: false, lectorLanza: false, lectorSql: false }));
/** Cuántas veces el camino real llamó al lector: prueba que el mock engancha la ruta real (si no, c) «el lector lanza» pasaría por nada). */
const llamadas = vi.hoisted(() => ({ lector: 0 }));
vi.mock("@/auth/sesion", () => ({ exigirSesionApi: async () => sesion.actual, exigirDuenoApi: async () => sesion.actual }));
vi.mock("@/lib/db", async () => {
  const { PrismaClient: Cliente } = await import("@prisma/client");
  return { db: new Cliente() };
});
vi.mock("@/operar/senales/comision", async (original) => {
  const real = await original<typeof import("@/operar/senales/comision")>();
  const { senalConUmbral, umbralDeFila } = await import("@/operar/senales/construir");
  return {
    ...real,
    senalComision: ((...a: Parameters<typeof real.senalComision>) => {
      const buena = real.senalComision(...a);
      // forjarComision: estado y color de aviso (lo que atrapa también la copia del DTO).
      if (modo.forjarComision) return { ...buena, estado: "AVISO", color: "ROJO" };
      // forjarValor: AVISO o SIN_AVISO (con umbral) con la forma de siempre y OTRO valor, armada a mano (no salió de un constructor): solo `validarSenal` la distingue.
      if (modo.forjarValor && buena.estado !== "SIN_DATO") return { ...buena, valor: { ...buena.valor, total: "123456.7890" } };
      // inflarComision: una señal legítima (sale del constructor) con un texto que lleva el bloque de señales a más de 4096 octetos.
      if (modo.inflarComision && buena.estado !== "SIN_DATO" && a[0].umbrales !== null) {
        return senalConUmbral("comision", { ...buena.valor, total: "9".repeat(5000) }, umbralDeFila(a[0].umbrales, "comision"), { numerador: new Prisma.Decimal(1), denominador: new Prisma.Decimal(100) });
      }
      return buena;
    }) as typeof real.senalComision,
  };
});
vi.mock("@/operar/senales/dividendo", async (original) => {
  const real = await original<typeof import("@/operar/senales/dividendo")>();
  return { ...real, senalDividendo: ((...a: Parameters<typeof real.senalDividendo>) => { if (modo.dividendoLanza) throw new RangeError("decreto inválido ficticio"); return real.senalDividendo(...a); }) as typeof real.senalDividendo };
});
vi.mock("@/operar/senales/tendencia", async (original) => {
  const real = await original<typeof import("@/operar/senales/tendencia")>();
  return { ...real, senalTendencia: ((...a: Parameters<typeof real.senalTendencia>) => { if (modo.tendenciaLanza) throw new RangeError("serie inválida ficticia"); return real.senalTendencia(...a); }) as typeof real.senalTendencia };
});
// El lector (src/operar/senales-servidor/leer-historia.ts, hoy en stub): el mock envuelve el real y cuenta las llamadas.
vi.mock("@/operar/senales-servidor/leer-historia", async (original) => {
  const real = await original<typeof import("@/operar/senales-servidor/leer-historia")>();
  return { ...real, leerCierresDeSenales: ((...a: Parameters<typeof real.leerCierresDeSenales>) => (llamadas.lector++, modo.lectorSql ? (a[0] as unknown as { $queryRawUnsafe: (q: string) => Promise<unknown> }).$queryRawUnsafe("SELECT * FROM tabla_ficticia_que_no_existe") : modo.lectorLanza ? Promise.reject(new Error("lector caído ficticio")) : real.leerCierresDeSenales(...a))) as typeof real.leerCierresDeSenales };
});

import { POST as simular } from "@/app/api/operar/simular/route";
import { db } from "@/lib/db";
import { ORIGENES_DESARROLLO } from "@/auth/origen";
import { reiniciarTurnoParaPruebas } from "@/app/proyecciones/turno";
import { ENCABEZADO_DECRETOS } from "@/datos-oficiales/decretos/csv";
import { importarDecretos } from "@/datos-oficiales/decretos/importar";
import { importarArchivoTrii } from "@/importacion/trii/importar";
import { construirLotes } from "@/lotes/construir";
import { reiniciarFrecuenciaSimulador } from "@/operar/pantalla/frecuencia";
import { exigirBaseDePruebas } from "../apoyo/base-de-pruebas";
import { limpiarEspecies } from "../apoyo/limpiar-especies";

const corrida = Date.now().toString(36).toUpperCase().slice(-5);
const NEMO = { sin: `FICT${corrida}S`, con: `FICT${corrida}P` } as const;
const ids = { sin: "", con: "" };
const AHORA = new Date("2027-12-31T15:00:00Z"); // 10:00 en Bogotá; el día de hoy es el 2027-12-31
const DIA_MS = 86_400_000;
const D = (v: Prisma.Decimal.Value) => new Prisma.Decimal(v);
const ORIGEN = ORIGENES_DESARROLLO[0]!;
const ORD = "Fecha y hora,Símbolo de la acción,Tipo de orden,Estado,Acciones completadas,Acciones pendientes,Precio por acción,Total invertido,Valor comisión,Total estimado\n";
const SEIS_CLAVES = ["dividendo", "comision", "no-perder", "ganancia-real", "tendencia", "puntas"];
const CON_UMBRAL = ["dividendo", "comision", "puntas"];
const FORJADO = /"(?:AVISO|SIN_AVISO|ROJO)"/;
const email = `dueno-sd-${corrida}@ejemplo.invalid`;
let duenoId = "";
let familiaId = "";
const cargas: string[] = [];
const versionesTarifa: number[] = [];

interface SenalFila { readonly clave: string; readonly estado: string; readonly umbral: unknown; readonly valor: unknown; readonly motivoSinDato: unknown }
interface SenalesFila { readonly version: string; readonly lista: readonly SenalFila[]; readonly historia: { readonly usados: number; readonly noVerificados: number } }
interface Cuerpo { readonly comisionista: string; readonly lado: string; readonly instrumentoId: string; readonly cantidad: string; readonly precioLimite: string; readonly [k: string]: string }

const cuerpoDe = (cambios: Partial<Cuerpo> & { instrumentoId: string }): Cuerpo => ({
  lado: "COMPRAR", cantidad: "10", precioLimite: "2.000", comisionista: "TRII", saldoComisionista: "", precioActual: "", puntaCompra: "1.990", puntaVenta: "2.010", puntaHora: "09:45", ...cambios,
});
async function pedir(cuerpo: Record<string, string>): Promise<Response> {
  reiniciarFrecuenciaSimulador();
  reiniciarTurnoParaPruebas();
  return simular(new Request(`${ORIGEN}/api/operar/simular`, { method: "POST", headers: { "content-type": "application/json", origin: ORIGEN }, body: JSON.stringify(cuerpo) }));
}
const comoDueno = () => { sesion.actual = { ok: true, usuario: { id: duenoId, email: "dueno@ejemplo.invalid", rol: "DUENO" } }; };
const comoFamilia = () => { sesion.actual = { ok: true, usuario: { id: familiaId, email: "familia@ejemplo.invalid", rol: "FAMILIA" } }; };
const filas = (usuarioId: string) => db.simulacionGuardada.count({ where: { usuarioId } });
const ultimaFila = () => db.simulacionGuardada.findFirstOrThrow({ where: { usuarioId: duenoId }, orderBy: { numero: "desc" } });
const resultadoDe = (fila: { resultado: unknown }) => fila.resultado as { senales?: SenalesFila | null; degradadas: { parte: string }[]; tecnica: unknown };
/** E2-CONTRATO §1: las señales viajan AL LADO de `vista`: `{ ok, vista, senales: SenalesDueno | null, guardada? }`; la clave nunca falta en el dueño. */
const senalesHttp = (cuerpoHttp: unknown): SenalesFila | null | undefined => (cuerpoHttp as { senales?: SenalesFila | null }).senales;

beforeAll(async () => {
  await exigirBaseDePruebas(db);
  const base = (await db.$queryRaw<{ db: string }[]>`SELECT current_database() AS db`)[0]?.db ?? "";
  if (!base.endsWith("_test")) throw new Error(`Se negó a correr sobre «${base}»`);
  duenoId = (await db.usuario.create({ data: { email, rol: "DUENO" } })).id;
  familiaId = (await db.usuario.create({ data: { email: `familia-sd-${corrida}@ejemplo.invalid`, rol: "FAMILIA" } })).id;
  // Una posición de 100 acciones en la especie «con» (para la venta).
  const carga = await importarArchivoTrii(db, {
    nombreArchivo: `sd-${corrida}.ficticio.csv`,
    contenido: new TextEncoder().encode(ORD + [
      `"14 dic 2027, 10:00 a. m.",${NEMO.con},Compra,Aprobado,100,0,1500.0,150000.0,375.0,150375.0`,
      // «Sin posición»: la especie la conoce el sistema por una compra y una venta ya cerradas (0 acciones hoy).
      `"13 dic 2027, 10:00 a. m.",${NEMO.sin},Compra,Aprobado,10,0,1000.0,10000.0,25.0,10025.0`,
      `"14 dic 2027, 11:00 a. m.",${NEMO.sin},Venta,Aprobado,10,0,1100.0,11000.0,27.0,10973.0`,
    ].join("\n") + "\n"),
    usuarioId: duenoId,
  });
  cargas.push(carga.cargaId);
  await construirLotes(db);
  for (const k of ["sin", "con"] as const) {
    ids[k] = (await db.instrumento.findFirst({ where: { nemotecnico: NEMO[k] } }))?.id ?? (await db.instrumento.create({ data: { tipo: "ACCION", nemotecnico: NEMO[k], nombre: `Especie ficticia ${k}` } })).id;
  }
  // 260 cierres de Yahoo (3 VERIFICADO) por especie, hasta el 30-dic-2027.
  const dias: Date[] = [];
  for (let d = new Date("2027-12-30T00:00:00Z"); dias.length < 260; d = new Date(d.getTime() - DIA_MS)) if (d.getUTCDay() % 6 !== 0) dias.unshift(d);
  for (const k of ["sin", "con"] as const) {
    await db.precioCierre.createMany({
      data: dias.map((fecha, j) => ({ instrumentoId: ids[k], fecha, precio: D((1900 + 0.4 * j + 4 * Math.sin(j)).toFixed(2)), fuente: "yahoo", estado: j % 100 === 5 ? ("VERIFICADO" as const) : ("NO_VERIFICADO" as const) })),
    });
  }
  // La tarifa de Trii (compra y venta): cifras ficticias, versión nueva.
  const ultima = (await db.tarifaComision.findFirst({ orderBy: { version: "desc" }, select: { version: true } }))?.version ?? 0;
  for (const [i, lado] of (["COMPRA", "VENTA"] as const).entries()) {
    versionesTarifa.push(ultima + 1 + i);
    await db.tarifaComision.create({ data: { version: ultima + 1 + i, comisionista: "TRII", lado, porcentaje: D("0.25"), minimoPorOrden: D("12500"), fijoPorOrden: D("0"), ivaPct: D("19"), otrosCargos: [], vigenteDesde: new Date("2027-01-11T00:00:00Z"), motivo: "Tarifa ficticia de la prueba", autorId: duenoId } });
  }
  // Un decreto FICT de la especie SIN posición, con la ex a 8 días (2028-01-08), en pesos.
  const fila = ["ORDINARIO", "2027-12-01", "1", "50", "COP", "DINERO", "2028-01-08", "2028-01-20", "https://www.bvc.com.co/ficticio/sd-1", "", ""];
  const r = await importarDecretos(db, { contenido: new TextEncoder().encode(`${ENCABEZADO_DECRETOS.join(",")}\n${[NEMO.sin, ...fila].join(",")}\n`), email, aplicar: true }, { ahora: AHORA });
  if (r.estado !== "APLICADO") throw new Error("el decreto ficticio no entró");
}, 180_000);

afterAll(async () => {
  // La tabla de tarifas es de solo inserción y otros archivos (la prueba de tamaño de C, «sin tarifa») dependen de no ver la mía: se retira con el procedimiento de corrección (inv.reversion), como limpiarEspecies.
  if (versionesTarifa.length > 0) {
    await db.$transaction(async (tx) => {
      await tx.$executeRawUnsafe("SET LOCAL inv.reversion = 'on'");
      await tx.$executeRawUnsafe(`DELETE FROM tarifa_comision WHERE version IN (${versionesTarifa.map(Number).join(", ")})`);
    });
  }
  // La especie «sin posición» tiene una venta: sus asignaciones a lotes (que limpiarEspecies no borra) se retiran antes, con el mismo procedimiento.
  const propias = Object.values(ids).filter((i) => /^[a-z0-9-]{1,64}$/.test(i)).map((i) => `'${i}'`).join(", ");
  if (propias !== "") {
    await db.$transaction(async (tx) => {
      await tx.$executeRawUnsafe("SET LOCAL inv.reversion = 'on'");
      await tx.$executeRawUnsafe(`DELETE FROM asignacion_venta WHERE "loteId" IN (SELECT id FROM lote WHERE "instrumentoId" IN (${propias}))`);
    });
  }
  const decretos = (await db.dividendoDecretado.findMany({ where: { instrumentoId: { in: Object.values(ids).filter((i) => i !== "") } }, select: { id: true } })).map((d) => d.id);
  await limpiarEspecies(db, { instrumentos: Object.values(ids).filter((i) => i !== ""), cargas, decretos });
  await db.$disconnect();
}, 120_000);

beforeEach(() => {
  vi.stubEnv("NODE_ENV", "development");
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(AHORA);
  Object.assign(modo, { forjarComision: false, forjarValor: false, inflarComision: false, dividendoLanza: false, tendenciaLanza: false, lectorLanza: false, lectorSql: false });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe("a) las seis señales del dueño: tres con umbral (con la fila vigente) y tres sin él", () => {
  it("COMPRA de una especie sin posición: las 6 claves en orden; 1, 2 y 7 con su umbral y AVISO o SIN_AVISO, el resto sin umbral; la fila cita la fila de umbrales usada; sin color en ninguna", async () => {
    comoDueno();
    const antes = await filas(duenoId);
    llamadas.lector = 0;
    const r = await pedir(cuerpoDe({ instrumentoId: ids.sin }));
    expect(r.status).toBe(200);
    const texto = await r.text();
    const http = JSON.parse(texto) as { ok: boolean };
    expect(http.ok, texto.slice(0, 400)).toBe(true);
    expect(await filas(duenoId)).toBe(antes + 1);
    const senales = resultadoDe(await ultimaFila()).senales;
    expect(senales).toBeDefined();
    expect(senales).not.toBeNull();
    expect(senales!.lista.map((s) => s.clave)).toEqual(SEIS_CLAVES);
    // T5b · la fila de umbrales con la que se calcularon las señales es la vigente, y la fila guardada la cita (id y versión, sin los valores)
    const vigente = await db.umbralSenalVersion.findFirstOrThrow({ orderBy: { version: "desc" }, select: { id: true, version: true } });
    expect((await ultimaFila()).versiones).toMatchObject({ veredicto: "veredicto-v6", senales: "senales-v2", umbrales: { id: vigente.id, version: vigente.version } });
    for (const s of senales!.lista) {
      if (CON_UMBRAL.includes(s.clave)) {
        expect(["AVISO", "SIN_AVISO"], s.clave).toContain(s.estado);
        expect(s.umbral, s.clave).not.toBeNull();
      } else {
        expect(["INFORMATIVA", "SIN_DATO"], s.clave).toContain(s.estado);
        expect(s.umbral, s.clave).toBeNull();
      }
      expect(s).not.toHaveProperty("color");
    }
    // lo que dicen los datos sembrados: 6 con 260 cierres, 1 con el decreto, 4 «no aplica» en compra, 7 con las puntas escritas
    const por = Object.fromEntries(senales!.lista.map((s) => [s.clave, s]));
    expect(por["tendencia"]).toMatchObject({ estado: "INFORMATIVA" });
    expect(["AVISO", "SIN_AVISO"]).toContain(por["dividendo"]!.estado);
    expect(["AVISO", "SIN_AVISO"]).toContain(por["comision"]!.estado);
    expect(["AVISO", "SIN_AVISO"]).toContain(por["puntas"]!.estado);
    expect(por["ganancia-real"]).toMatchObject({ estado: "INFORMATIVA", valor: { aplica: false, nota: "NO_APLICA_EN_COMPRA" } });
    expect(senales!.historia.usados).toBe(250);
    expect(senales!.historia.noVerificados).toBeLessThanOrEqual(250);
    expect(senales!.historia.noVerificados).toBeGreaterThan(0);
    // ausencia: el color no sale ni por HTTP ni a la fila (el estado AVISO sí: es lo que el dueño lee); la respuesta trae las mismas claves y estados
    expect(texto).not.toMatch(/ROJO|NEUTRO/);
    expect(JSON.stringify(senales)).not.toMatch(/ROJO|NEUTRO/);
    // E2-CONTRATO §1: la respuesta es espejo de la fila: `senales` del HTTP = `resultado.senales` (la misma copia)
    expect(http).toHaveProperty("senales");
    expect(senalesHttp(http)!.lista.map((s) => [s.clave, s.estado])).toEqual(senales!.lista.map((s) => [s.clave, s.estado]));
    expect(senalesHttp(http)).toEqual(senales);
    expect(llamadas.lector).toBe(1);
  });

  it("VENTA con posición: las mismas 6 claves (1, 2 y 7 con umbral, el resto sin él), y la señal 4 trae su ganancia", async () => {
    comoDueno();
    const r = await pedir(cuerpoDe({ instrumentoId: ids.con, lado: "VENDER", cantidad: "40", precioLimite: "2.000" }));
    expect(r.status).toBe(200);
    const senales = resultadoDe(await ultimaFila()).senales!;
    expect(senales.lista.map((s) => s.clave)).toEqual(SEIS_CLAVES);
    expect(senales.lista.every((s) => (CON_UMBRAL.includes(s.clave) ? s.umbral !== null && ["AVISO", "SIN_AVISO", "SIN_DATO"].includes(s.estado) : s.umbral === null && ["INFORMATIVA", "SIN_DATO"].includes(s.estado)))).toBe(true);
    const gr = senales.lista.find((s) => s.clave === "ganancia-real")!;
    expect(gr.estado).toBe("INFORMATIVA");
    expect(gr.valor).toMatchObject({ aplica: true });
  });

  it("CONTROL POSITIVO · la misma señal pura con una fila de umbrales sí da AVISO (el rojo existe: si el dueño no lo ve es porque no hay fila)", async () => {
    const { senalComision } = await vi.importActual<typeof import("@/operar/senales/comision")>("@/operar/senales/comision");
    const { tarifaTrii } = await import("../../unit/operar/senales/apoyo/tarifas.ficticio");
    const { FILA_FICTICIA } = await import("../../unit/operar/senales/apoyo/umbrales.ficticio");
    const s = senalComision({ lado: "COMPRA", cantidad: 98n, precio: D("15100"), tarifas: { COMPRA: tarifaTrii() }, umbrales: FILA_FICTICIA });
    expect(s.estado).toBe("AVISO");
  });
});

describe("b) la frontera: nada falsificado sale", () => {
  it("una señal con spread falsificado (`estado: AVISO, color: ROJO`) no sale por HTTP ni al jsonb; SENALES queda degradada y la fila se guarda", async () => {
    comoDueno();
    modo.forjarComision = true;
    const antes = await filas(duenoId);
    const r = await pedir(cuerpoDe({ instrumentoId: ids.sin }));
    expect(r.status).toBe(200);
    const texto = await r.text();
    expect(await filas(duenoId)).toBe(antes + 1);
    const fila = await ultimaFila();
    expect(texto).not.toMatch(FORJADO);
    expect(JSON.stringify(fila.resultado)).not.toMatch(FORJADO);
    expect(JSON.stringify(fila.resultado)).not.toMatch(/ROJO/);
    expect(resultadoDe(fila).degradadas.map((d) => d.parte)).toContain("SENALES");
    expect(resultadoDe(fila).senales ?? null).toBeNull();
    // E2-CONTRATO §1: degradada = `senales: null` en el HTTP, con la clave presente
    expect(JSON.parse(texto)).toHaveProperty("senales", null);
  });
});

describe("b2) la frontera de `validarSenal` (#3): una señal con otro valor, armada a mano, tampoco sale", () => {
  it("una comisión con el `total` cambiado y sin pasar por el constructor no sale por HTTP ni al jsonb; SENALES queda degradada y la fila se guarda", async () => {
    comoDueno();
    modo.forjarValor = true;
    const antes = await filas(duenoId);
    const r = await pedir(cuerpoDe({ instrumentoId: ids.sin }));
    expect(r.status).toBe(200);
    const texto = await r.text();
    expect(await filas(duenoId)).toBe(antes + 1);
    const fila = await ultimaFila();
    expect(texto).not.toContain("123456.7890");
    expect(JSON.stringify(fila.resultado)).not.toContain("123456.7890");
    expect(resultadoDe(fila).degradadas.map((d) => d.parte)).toContain("SENALES");
    expect(resultadoDe(fila).senales ?? null).toBeNull();
    expect(JSON.parse(texto)).toHaveProperty("senales", null);
  });
});

describe("b3) el tope de 4 KiB del bloque de señales, por el camino real (#4 b)", () => {
  it("un bloque de más de 4096 octetos (con una señal legítima de texto enorme) no sale ni se guarda: SENALES degradada, 200 y la fila se guarda", async () => {
    comoDueno();
    modo.inflarComision = true;
    const antes = await filas(duenoId);
    const r = await pedir(cuerpoDe({ instrumentoId: ids.sin }));
    expect(r.status).toBe(200);
    const texto = await r.text();
    expect(await filas(duenoId)).toBe(antes + 1);
    const fila = await ultimaFila();
    expect(texto).not.toContain("9".repeat(100));
    expect(JSON.stringify(fila.resultado)).not.toContain("9".repeat(100));
    expect(resultadoDe(fila).degradadas.map((d) => d.parte)).toContain("SENALES");
    expect(resultadoDe(fila).senales ?? null).toBeNull();
    expect(JSON.parse(texto)).toHaveProperty("senales", null);
  });
});

describe("c2) un error SQL real dentro del savepoint de SENALES (#4 a)", () => {
  it("el lector corre SQL inválido sobre la MISMA transacción: la transacción sigue sana (savepoint), 200, la fila se guarda y SENALES queda degradada", async () => {
    comoDueno();
    modo.lectorSql = true;
    llamadas.lector = 0;
    const antes = await filas(duenoId);
    const r = await pedir(cuerpoDe({ instrumentoId: ids.sin }));
    expect(r.status).toBe(200);
    const http = (await r.json()) as { ok: boolean; guardada?: { numero: string } };
    expect(llamadas.lector).toBeGreaterThanOrEqual(1);
    expect(http.ok).toBe(true);
    expect(http.guardada?.numero).toMatch(/^SIM-\d{6,}$/);
    expect(await filas(duenoId)).toBe(antes + 1);
    const resultado = resultadoDe(await ultimaFila());
    expect(resultado.degradadas.map((d) => d.parte)).toContain("SENALES");
    expect(resultado.senales ?? null).toBeNull();
    expect(resultado.tecnica).toBeDefined();
    expect(http).toHaveProperty("senales", null);
  });
});

describe("c) si una señal o el lector fallan: 200, la fila se guarda y SENALES queda degradada (D9)", () => {
  const casos: readonly (readonly [string, keyof typeof modo])[] = [
    ["el lector de historia lanza", "lectorLanza"],
    ["la señal 6 lanza (serie inválida)", "tendenciaLanza"],
    ["la señal 1 lanza (decreto inválido, B-6)", "dividendoLanza"],
  ];
  it.each(casos)("%s", async (_nombre, interruptor) => {
    comoDueno();
    modo[interruptor] = true;
    llamadas.lector = 0;
    const antes = await filas(duenoId);
    const r = await pedir(cuerpoDe({ instrumentoId: ids.sin }));
    expect(r.status).toBe(200);
    const http = (await r.json()) as { ok: boolean; guardada?: { numero: string } };
    if (interruptor === "lectorLanza") expect(llamadas.lector).toBeGreaterThanOrEqual(1); // el mock engancha el camino real
    expect(http.ok).toBe(true);
    expect(http.guardada?.numero).toMatch(/^SIM-\d{6,}$/);
    expect(await filas(duenoId)).toBe(antes + 1);
    const resultado = resultadoDe(await ultimaFila());
    expect(resultado.degradadas.map((d) => d.parte)).toContain("SENALES");
    expect(resultado.senales ?? null).toBeNull();
    expect(resultado.tecnica).toBeDefined(); // la simulación y la decisión siguen
    expect(http).toHaveProperty("senales", null); // la clave está y es null
  });
  it("CONTROL POSITIVO · sin interruptores la misma orden NO degrada SENALES", async () => {
    comoDueno();
    expect((await (await pedir(cuerpoDe({ instrumentoId: ids.sin }))).json()) as { ok: boolean }).toMatchObject({ ok: true });
    expect(resultadoDe(await ultimaFila()).degradadas.map((d) => d.parte)).not.toContain("SENALES");
  });
});

describe("d) TRII fijo para el dueño (D6)", () => {
  it("el dueño con «AV» recibe 400 con campos [\"comisionista\"] y no se crea fila", async () => {
    comoDueno();
    const antes = await filas(duenoId);
    const r = await pedir(cuerpoDe({ instrumentoId: ids.sin, comisionista: "AV" }));
    expect(r.status).toBe(400);
    expect(await r.json()).toMatchObject({ campos: ["comisionista"] });
    expect(await filas(duenoId)).toBe(antes);
  });
  it("CONTROL POSITIVO · con «TRII» la misma orden da 200 y una fila", async () => {
    comoDueno();
    const antes = await filas(duenoId);
    expect((await pedir(cuerpoDe({ instrumentoId: ids.sin, comisionista: "TRII" }))).status).toBe(200);
    expect(await filas(duenoId)).toBe(antes + 1);
  });
  it("la FAMILIA conserva «AV»: no se rechaza", async () => {
    comoFamilia();
    expect((await pedir(cuerpoDe({ instrumentoId: ids.sin, comisionista: "AV" }))).status).toBe(200);
  });
});

describe("e) CANDADO (verde desde el inicio: el contrato ya existe) · un precio con 7 decimales", () => {
  it("da 400 con campos [\"precioLimite\"], sin 500 y sin fila", async () => {
    comoDueno();
    const antes = await filas(duenoId);
    const r = await pedir(cuerpoDe({ instrumentoId: ids.sin, precioLimite: "2.000,0000001" }));
    expect(r.status).toBe(400);
    expect(await r.json()).toMatchObject({ campos: ["precioLimite"] });
    expect(await filas(duenoId)).toBe(antes);
  });
});

describe("f) la familia no trae señales", () => {
  it("la respuesta de la familia no lleva `senales` en ninguna parte y no se guarda fila", async () => {
    comoFamilia();
    const antes = await filas(duenoId);
    const r = await pedir(cuerpoDe({ instrumentoId: ids.sin }));
    expect(r.status).toBe(200);
    const texto = await r.text();
    expect(texto).not.toMatch(/"senales"/);
    expect(JSON.parse(texto)).not.toHaveProperty("senales");
    expect(await filas(duenoId)).toBe(antes);
  });
});

describe("g) la señal 1 sale de la próxima ex de la ESPECIE, también sin posición", () => {
  it("un decreto FICT de una especie sin posición da AVISO o SIN_AVISO (con su umbral) con la ex y los días", async () => {
    comoDueno();
    expect(await db.orden.count({ where: { instrumentoId: ids.sin, lado: "VENTA" } })).toBe(1); // comprada y vendida: 0 acciones hoy
    await pedir(cuerpoDe({ instrumentoId: ids.sin }));
    const d = resultadoDe(await ultimaFila()).senales!.lista.find((s) => s.clave === "dividendo")!;
    expect(["AVISO", "SIN_AVISO"]).toContain(d.estado);
    expect(d.umbral).not.toBeNull();
    expect(d.valor).toMatchObject({ fechaEx: "2028-01-08", dias: 8, moneda: "COP", valorPorAccion: "50", antesDeLaEx: "LO_RECIBE_SI_COMPRA_ANTES" });
  });
  it("una especie SIN decreto da SIN_DATO con motivo SIN_DECRETO", async () => {
    comoDueno();
    await pedir(cuerpoDe({ instrumentoId: ids.con }));
    const d = resultadoDe(await ultimaFila()).senales!.lista.find((s) => s.clave === "dividendo")!;
    expect(d).toMatchObject({ estado: "SIN_DATO", motivoSinDato: "SIN_DECRETO", valor: null });
  });
});

// ---------------------------------------------------------------------------------------------------------------------------------------------------------------
// ALTO-1 (pr-test-analyzer) · las cifras de la VENTA y de las señales, de punta a punta, derivadas A MANO. Especie propia «ven»: 100 acciones compradas a 1.500 con comisión de compra 375
// (total estimado 150.375 ⇒ costo promedio con comisión = 150.375 / 100 = 1.503,75) y un decreto FICT de 50 por acción, ex 8-ene-2028, pago 20-ene-2028 (hoy = 31-dic-2027).
// Tarifa FICT (la de este archivo, lado VENTA): 0,25 %, mínimo 12.500, fijo 0, IVA 19 %, sin otros cargos.
//
// VENTA de 40 a $ 2.000 ⇒ valor de la orden = 40 × 2.000 = 80.000.
//   · comisión (señal 2): max(0,25 % × 80.000 = 200; mínimo 12.500) + fijo 0 = 12.500; IVA = 19 % × 12.500 = 2.375; total = 14.875.  pct = 14.875 / 80.000 × 100 = 18,59375 %.
//   · ganancia real (señal 4): recibe neto = 80.000 − 14.875 = 65.125; costo de lo vendido = 40 × 1.503,75 = 60.150; ganancia = 65.125 − 60.150 = 4.975; costoPromedio = 1.503,75.
//   · no perder (señal 3): el menor tick p con 40 × p − 14.875 ≥ 60.150 (la comisión sigue en el mínimo: 0,25 % × 40 × p < 12.500) ⇒ 40 × p ≥ 75.025 ⇒ p ≥ 1.875,625; tick de 5 (precio < 5.000) ⇒ p = 1.880
//     (con 1.875: 75.000 < 75.025 no alcanza); distancia = (1.880 − 2.000) / 2.000 × 100 = −6 %.
//   · dividendo (señal 1): tenencia 100 ≥ 40 ⇒ total = 50 × 40 = 2.000; valor por acción 50; ex 2028-01-08; pago 2028-01-20; 8 días.
// (b) tenencia 30 < cantidad 40 (solo por el ensamblador: la ruta ya rechaza esa orden con VENTA_SUPERA_TENENCIA): el total del dividendo se recorta a lo que se tiene = 50 × 30 = 1.500 y las señales 3 y 4
//     dicen SIN_DATO «CANTIDAD_SOBRE_LO_TENIDO» (no inventan un costo de lo que no se tiene).
describe("e) ALTO-1 · la venta y las señales, con cifras derivadas a mano", () => {
  const NEMO_VEN = `FICT${corrida}V`;
  let idVen = "";
  let cargaVen = "";
  let decretoVen: string[] = [];
  const num = (v: unknown): number => Number(v);

  beforeAll(async () => {
    const carga = await importarArchivoTrii(db, {
      nombreArchivo: `sd-ven-${corrida}.ficticio.csv`,
      contenido: new TextEncoder().encode(ORD + `"14 dic 2027, 12:00 p. m.",${NEMO_VEN},Compra,Aprobado,100,0,1500.0,150000.0,375.0,150375.0\n`),
      usuarioId: duenoId,
    });
    cargaVen = carga.cargaId;
    await construirLotes(db);
    idVen = (await db.instrumento.findFirst({ where: { nemotecnico: NEMO_VEN } }))?.id ?? (await db.instrumento.create({ data: { tipo: "ACCION", nemotecnico: NEMO_VEN, nombre: "Especie ficticia ven" } })).id;
    const fila = ["ORDINARIO", "2027-12-01", "1", "50", "COP", "DINERO", "2028-01-08", "2028-01-20", "https://www.bvc.com.co/ficticio/sd-ven", "", ""];
    const r = await importarDecretos(db, { contenido: new TextEncoder().encode(`${ENCABEZADO_DECRETOS.join(",")}\n${[NEMO_VEN, ...fila].join(",")}\n`), email, aplicar: true }, { ahora: AHORA });
    if (r.estado !== "APLICADO") throw new Error("el decreto ficticio de «ven» no entró");
    decretoVen = (await db.dividendoDecretado.findMany({ where: { instrumentoId: idVen }, select: { id: true } })).map((d) => d.id);
  }, 120_000);
  afterAll(async () => {
    await limpiarEspecies(db, { instrumentos: [idVen].filter((i) => i !== ""), cargas: [cargaVen].filter((c) => c !== ""), decretos: decretoVen });
  }, 60_000);

  it("(a) VENTA de 40 de 100 a $ 2.000: comisión, ganancia real, precio para no perder y dividendo con las cifras de la cuenta a mano, en el HTTP y en la fila", async () => {
    comoDueno();
    const r = await pedir(cuerpoDe({ instrumentoId: idVen, lado: "VENDER", cantidad: "40", precioLimite: "2.000" }));
    expect(r.status).toBe(200);
    const http = senalesHttp(await r.json())!;
    for (const senales of [http, resultadoDe(await ultimaFila()).senales!]) {
      const por = (clave: string) => senales.lista.find((s) => s.clave === clave)! as { estado: string; valor: Record<string, unknown> };
      const comision = por("comision");
      expect(["AVISO", "SIN_AVISO"]).toContain(comision.estado);
      expect(num(comision.valor.total)).toBe(14875);
      expect(num(comision.valor.pct)).toBeCloseTo(18.59375, 8);
      const ganancia = por("ganancia-real");
      expect(ganancia.estado).toBe("INFORMATIVA");
      expect(ganancia.valor).toMatchObject({ aplica: true });
      expect(num(ganancia.valor.recibeNeto)).toBe(65125);
      expect(num(ganancia.valor.costoPromedio)).toBe(1503.75);
      expect(num(ganancia.valor.costoDeLoVendido)).toBe(60150);
      expect(num(ganancia.valor.ganancia)).toBe(4975);
      const noPerder = por("no-perder");
      expect(noPerder.estado).toBe("INFORMATIVA");
      expect(num(noPerder.valor.precio)).toBe(1880);
      expect(num(noPerder.valor.distanciaPct)).toBeCloseTo(-6, 8);
      const dividendo = por("dividendo");
      expect(["AVISO", "SIN_AVISO"]).toContain(dividendo.estado);
      expect(dividendo.valor).toMatchObject({ fechaEx: "2028-01-08", fechaPago: "2028-01-20", dias: 8, moneda: "COP" });
      expect(num(dividendo.valor.valorPorAccion)).toBe(50);
      expect(num(dividendo.valor.total)).toBe(2000);
    }
  });

  it("(b) tenencia 30 menor que la cantidad 40, por el ensamblador: el total del dividendo se recorta a lo que se tiene (50 × 30 = 1.500) y las señales 3 y 4 dicen SIN_DATO «CANTIDAD_SOBRE_LO_TENIDO»", async () => {
    const { senalesDelDueno } = await import("@/operar/senales-servidor/ensamblar");
    const { tarifa } = await import("../../unit/operar/tarifa/apoyo/tarifa.ficticio");
    const copia = await senalesDelDueno(db, {
      instrumentoId: idVen, nemotecnico: NEMO_VEN, lado: "VENTA", cantidad: 40n, precio: D("2000"), tenencia: 30n, hoy: new Date("2027-12-31T00:00:00Z"),
      tarifas: { COMPRA: tarifa({ lado: "COMPRA" }), VENTA: tarifa({ lado: "VENTA" }) }, calendario: { noHabiles: new Set<string>(), aniosCubiertos: new Set([2027, 2028]) },
      costo: { costoConComision: D("45112.5"), cantidad: 30n }, punta: null,
    });
    const por = (clave: string) => copia.lista.find((s) => s.clave === clave)! as unknown as { estado: string; valor: Record<string, unknown> | null; motivoSinDato: string | null };
    expect(["AVISO", "SIN_AVISO"]).toContain(por("dividendo").estado);
    expect(num(por("dividendo").valor!.total)).toBe(1500);
    expect(por("ganancia-real")).toMatchObject({ estado: "SIN_DATO", motivoSinDato: "CANTIDAD_SOBRE_LO_TENIDO", valor: null });
    expect(por("no-perder")).toMatchObject({ estado: "SIN_DATO", motivoSinDato: "CANTIDAD_SOBRE_LO_TENIDO", valor: null });
  });

  it("la ruta rechaza la venta de más de lo que se tiene (150 de 100): errores del formulario, sin fila y sin señales", async () => {
    comoDueno();
    const antes = await filas(duenoId);
    const r = await pedir(cuerpoDe({ instrumentoId: idVen, lado: "VENDER", cantidad: "150", precioLimite: "2.000" }));
    const http = (await r.json()) as { ok: boolean; errores?: unknown[]; senales?: unknown };
    expect(http.ok).toBe(false);
    expect(http.errores?.length).toBeGreaterThan(0);
    expect(http.senales).toBeUndefined();
    expect(await filas(duenoId)).toBe(antes);
  });
});

// ---------------------------------------------------------------------------------------------------------------------------------------------------------------
// Seguridad #5 · COMPRA del dueño de una especie conocida SIN posición (cerrada: comprada y vendida, 0 acciones hoy; `pantalla/leer.ts` trae las posiciones vivas y cerradas) y SIN decretos sembrados:
// 200, una fila con UNA sola especie y `cantidadAntes` «0», la señal 1 SIN_DATO con motivo SIN_DECRETO, y el dueño lee «decretos no cargados» (la señal pasa por la vista con la MISMA regla de posición de la pantalla,
// Simulador.tsx:148: la especie de la orden con `cantidadAntes` distinta de «0»). Hasta ahora ninguna prueba cubría una especie cerrada sin decreto (g: la cerrada trae decreto; la sin decreto trae posición).
describe("h) Seguridad #5 · especie cerrada y sin decretos", () => {
  const NEMO_CER = `FICT${corrida}C`;
  let idCer = "";
  let cargaCer = "";
  beforeAll(async () => {
    const carga = await importarArchivoTrii(db, {
      nombreArchivo: `sd-cer-${corrida}.ficticio.csv`,
      contenido: new TextEncoder().encode(ORD + [
        `"13 dic 2027, 09:00 a. m.",${NEMO_CER},Compra,Aprobado,10,0,1000.0,10000.0,25.0,10025.0`,
        `"14 dic 2027, 09:00 a. m.",${NEMO_CER},Venta,Aprobado,10,0,1100.0,11000.0,27.0,10973.0`,
      ].join("\n") + "\n"),
      usuarioId: duenoId,
    });
    cargaCer = carga.cargaId;
    await construirLotes(db);
    idCer = (await db.instrumento.findFirstOrThrow({ where: { nemotecnico: NEMO_CER } })).id;
  }, 120_000);
  afterAll(async () => {
    if (idCer === "") return;
    await db.$transaction(async (tx) => {
      await tx.$executeRawUnsafe("SET LOCAL inv.reversion = 'on'");
      await tx.$executeRawUnsafe(`DELETE FROM asignacion_venta WHERE "loteId" IN (SELECT id FROM lote WHERE "instrumentoId" = '${idCer.replace(/[^a-z0-9-]/g, "")}')`);
    });
    await limpiarEspecies(db, { instrumentos: [idCer], cargas: [cargaCer] });
  }, 60_000);

  it("COMPRA de la especie cerrada sin decretos: 200, una especie con cantidadAntes «0», dividendo SIN_DATO/SIN_DECRETO y el dueño lee «decretos no cargados»", async () => {
    comoDueno();
    expect(await db.orden.count({ where: { instrumentoId: idCer, lado: "VENTA" } })).toBe(1);
    expect(await db.dividendoDecretado.count({ where: { instrumentoId: idCer } })).toBe(0);
    const antes = await filas(duenoId);
    const r = await pedir(cuerpoDe({ instrumentoId: idCer }));
    expect(r.status).toBe(200);
    const http = (await r.json()) as { ok: boolean; vista: { especies: { nemotecnico: string; cantidadAntes: string }[] }; senales: SenalesFila | null };
    expect(http.ok).toBe(true);
    expect(await filas(duenoId)).toBe(antes + 1);
    // una sola especie y en cero, en la respuesta y en la fila
    expect(http.vista.especies).toHaveLength(1);
    expect(http.vista.especies[0]).toMatchObject({ nemotecnico: NEMO_CER, cantidadAntes: "0" });
    const tecnica = resultadoDe(await ultimaFila()).tecnica as { especies: { nemotecnico: string; cantidadAntes: string }[] };
    expect(tecnica.especies).toHaveLength(1);
    expect(tecnica.especies[0]).toMatchObject({ nemotecnico: NEMO_CER, cantidadAntes: "0" });
    const dividendo = http.senales!.lista.find((s) => s.clave === "dividendo")!;
    expect(dividendo).toMatchObject({ estado: "SIN_DATO", motivoSinDato: "SIN_DECRETO", valor: null });
    // lo que lee el dueño: la misma regla de posición de la pantalla (Simulador.tsx:148)
    const { aVistaSenales } = await import("@/app/operar/decision/vista-senales");
    const { SIN_ACCIONES } = await import("@/app/operar/sin-acciones");
    const conPosicion = http.vista.especies.some((e) => e.nemotecnico === NEMO_CER && e.cantidadAntes !== SIN_ACCIONES);
    expect(conPosicion).toBe(false);
    const vista = aVistaSenales(http.senales as never, conPosicion)!;
    expect(vista.sinDato).toContain("decretos no cargados");
    expect(vista.sinDato).not.toContain("sin decreto registrado");
  });
});

// ---------------------------------------------------------------------------------------------------------------------------------------------------------------
// La señal 1 en DÓLARES, a través del servidor (hasta ahora ninguna integración la cubría). Especie propia con 100 acciones y un decreto FICT en USD, ex 8-ene-2028 (hoy = 31-dic-2027), pago 20-ene-2028,
// valor por acción US$ 0,25. VENTA de 40 (menos que la tenencia): total = 0,25 × 40 = US$ 10, sobre las 40 acciones efectivas (min(cantidad, tenencia)); moneda «USD», SIN `cobra` (no hay cuenta de cobro en dólares).
// Una venta por MÁS de lo que se tiene no llega a la señal: la validación la rechaza (VENTA_SUPERA_TENENCIA, caso de «e»), así que no hay segunda orden posible por la ruta.
describe("i) la señal 1 en dólares sin convertir, por el servidor", () => {
  const NEMO_USD = `FICT${corrida}U`;
  let idUsd = "";
  let cargaUsd = "";
  let decretosUsd: string[] = [];
  beforeAll(async () => {
    const carga = await importarArchivoTrii(db, {
      nombreArchivo: `sd-usd-${corrida}.ficticio.csv`,
      contenido: new TextEncoder().encode(ORD + `"14 dic 2027, 01:00 p. m.",${NEMO_USD},Compra,Aprobado,100,0,1500.0,150000.0,375.0,150375.0\n`),
      usuarioId: duenoId,
    });
    cargaUsd = carga.cargaId;
    await construirLotes(db);
    idUsd = (await db.instrumento.findFirstOrThrow({ where: { nemotecnico: NEMO_USD } })).id;
    const fila = ["ORDINARIO", "2027-12-01", "1", "0.25", "USD", "DINERO", "2028-01-08", "2028-01-20", "https://www.bvc.com.co/ficticio/sd-usd", "", ""];
    const r = await importarDecretos(db, { contenido: new TextEncoder().encode(`${ENCABEZADO_DECRETOS.join(",")}\n${[NEMO_USD, ...fila].join(",")}\n`), email, aplicar: true }, { ahora: AHORA });
    if (r.estado !== "APLICADO") throw new Error(`el decreto USD ficticio no entró: ${JSON.stringify(r)}`);
    decretosUsd = (await db.dividendoDecretado.findMany({ where: { instrumentoId: idUsd }, select: { id: true } })).map((d) => d.id);
  }, 120_000);
  afterAll(async () => {
    await limpiarEspecies(db, { instrumentos: [idUsd].filter((i) => i !== ""), cargas: [cargaUsd].filter((c) => c !== ""), decretos: decretosUsd });
  }, 60_000);

  it("VENTA de 40 de 100: 200, la señal 1 (con umbral) en USD sin `cobra`, con `acciones` 40 y total = valorPorAccion × acciones; la fila guarda la misma señal y la vista dice «en dólares y sin convertir»", async () => {
    comoDueno();
    const r = await pedir(cuerpoDe({ instrumentoId: idUsd, lado: "VENDER", cantidad: "40", precioLimite: "2.000" }));
    expect(r.status).toBe(200);
    const http = (await r.json()) as { ok: boolean; senales: SenalesFila | null };
    expect(http.ok).toBe(true);
    const dividendoDe = (s: SenalesFila) => s.lista.find((x) => x.clave === "dividendo")! as { estado: string; valor: Record<string, unknown> };
    const d = dividendoDe(http.senales!);
    expect(["AVISO", "SIN_AVISO"]).toContain(d.estado);
    expect(d.valor).toMatchObject({ moneda: "USD", fechaEx: "2028-01-08", fechaPago: "2028-01-20", dias: 8, acciones: "40" });
    expect(d.valor).not.toHaveProperty("cobra");
    expect(D(String(d.valor.valorPorAccion)).mul(String(d.valor.acciones)).eq(D(String(d.valor.total)))).toBe(true);
    expect(D(String(d.valor.total)).eq(10)).toBe(true);
    // la fila v5 guarda y lee la misma señal
    expect(dividendoDe(resultadoDe(await ultimaFila()).senales!)).toEqual(d);
    // lo que lee el dueño: la línea dice que es en dólares y sin convertir (el resto del texto está en revisión)
    const { aVistaSenales } = await import("@/app/operar/decision/vista-senales");
    const linea = aVistaSenales(http.senales as never, true)!.lineas.find((l) => l.clave === "dividendo")!;
    expect(linea.texto).toContain("en dólares y sin convertir");
  });
});
