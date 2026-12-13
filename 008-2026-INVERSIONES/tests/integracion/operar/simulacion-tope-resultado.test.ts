// D-038 R8b → D-039 fase 1 → arreglo del margen · ANTES (R8b) era la PRUEBA DE CARACTERIZACIÓN del GUARDIÁN DE LA APP: 16 reglas LIBRE de 2000 caracteres (el máximo del CHECK de `detalle`) en el plan vigente
// del dueño hacían pasar el `resultado` de 65536 octetos y la ruta fallaba cerrado (TOPE_RESULTADO). AHORA (letra A de la compuerta 1) el resultado del DUEÑO ya no trae el texto del plan, así que el MISMO
// escenario deja de pasar del tope: 200, una fila nueva, sin el detalle de ninguna regla y sin línea de «tope» en el registro. Que el guardián siga cerrando (la app cuenta como Postgres, y el borde de
// 65536/65537) lo cubren simulacion-paridad-octetos.test.ts y las unitarias de la fila (tests/unit/operar/guardadas/fila.test.ts).
// La prueba es DIFERENCIAL: antes de D-039 fase 2 el peso del resultado del dueño dependía del portafolio que hubiera en la base compartida (`tecnica.especies` llevaba una entrada de unos 150 octetos por cada especie con posición); desde la fase 2 `tecnica.especies` trae solo la especie operada y esa dependencia desapareció (la mide simulacion-tamano-portafolio.test.ts), pero la prueba sigue siendo diferencial: un
// margen fijo (antes TOPES_JSONB.resultado / 2) no vale. La referencia es la MISMA simulación sin reglas (fila A) y luego con las 16 (fila B), con la base en el mismo estado: la diferencia de octetos debe ser
// menor que TOLERANCIA_OCTETOS, y B además queda bajo el tope real. Deja DOS filas de simulacion_guardada (solo inserción: no se borran).
// Datos inventados. Sembrado como simulaciones-guardadas.test.ts, con su propia especie y su propio plan (se limpian al final).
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
import { construirLotes } from "@/lotes/construir";
import { clavesDelPlanEn } from "@/operar/guardadas/claves-del-plan";
import { octetosJsonb, TOPES_JSONB } from "@/operar/guardadas/fila";
import { reiniciarFrecuenciaSimulador } from "@/operar/pantalla/frecuencia";
import { limpiarEspecies } from "../apoyo/limpiar-especies";
import { limpiarPlan } from "../apoyo/limpiar-plan";

const corrida = Date.now().toString(36).toUpperCase().slice(-5);
const NEMO = `TR${corrida}`;
const DIA_MS = 86_400_000;
const D = (v: Prisma.Decimal.Value) => new Prisma.Decimal(v);
const ORD = "Fecha y hora,Símbolo de la acción,Tipo de orden,Estado,Acciones completadas,Acciones pendientes,Precio por acción,Total invertido,Valor comisión,Total estimado\n";
const AHORA = new Date("2027-12-31T15:00:00Z");
const ORIGEN = ORIGENES_DESARROLLO[0]!;
/** Con 16 reglas LIBRE de 2000 caracteres el resultado real ya pasa de 65536 octetos (medido en R8c: 13 reglas bastan); el máximo permitido es MAX_REGLAS = 100. */
const REGLAS = 16;
const LARGO_DETALLE = 2000;
/** Absorbe que el número SIM gane un dígito; lo medido es 0, y una regla filtrada pesa más de 2000. */
const TOLERANCIA_OCTETOS = 200;
const detalle = (i: number): string => `Regla ficticia ${i} del plan de prueba. `.repeat(100).slice(0, LARGO_DETALLE).trimEnd().padEnd(LARGO_DETALLE, "x");

let duenoId = "";
let instrumentoId = "";
let cargaId = "";
let planId = "";

beforeAll(async () => {
  const base = (await db.$queryRaw<{ db: string }[]>`SELECT current_database() AS db`)[0]?.db ?? "";
  if (!base.endsWith("_test")) throw new Error(`Se negó a correr sobre «${base}»`);
  duenoId = (await db.usuario.create({ data: { email: `dueno-tr-${corrida}@ejemplo.invalid`, rol: "DUENO" } })).id;
  const filas = [
    `"14 dic 2027, 10:00 a. m.",${NEMO},Compra,Aprobado,100,0,1000.0,100000.0,150.0,100150.0`,
    `"15 dic 2027, 10:00 a. m.",${NEMO},Compra,Aprobado,50,0,1200.0,60000.0,90.0,60090.0`,
  ];
  const carga = await importarArchivoTrii(db, { nombreArchivo: "tr.ficticio.csv", contenido: new TextEncoder().encode(ORD + filas.join("\n") + "\n"), usuarioId: duenoId });
  cargaId = carga.cargaId;
  await construirLotes(db);
  instrumentoId = (await db.instrumento.findFirstOrThrow({ where: { nemotecnico: NEMO } })).id;
  const dias: Date[] = [];
  for (let d = new Date("2019-01-02T00:00:00Z"); dias.length < 420; d = new Date(d.getTime() + DIA_MS)) if (d.getUTCDay() % 6 !== 0) dias.push(d);
  await db.precioCierre.createMany({
    data: dias.map((fecha, j) => ({ instrumentoId, fecha, precio: D((1237.41 + 0.37 * j + 5.3 * Math.sin(j)).toFixed(2)), fuente: "yahoo", estado: "NO_VERIFICADO" as const, traidoEn: new Date("2027-12-30T02:00:00Z") })),
  });
  const ultima = (await db.planVersion.aggregate({ _max: { version: true } }))._max.version ?? 0;
  planId = (await db.planVersion.create({ data: { version: ultima + 1, vigenteDesde: new Date("2027-12-01T00:00:00Z"), motivo: "ficticio", aprobadaPorId: duenoId } })).id;
  // El plan nace SIN reglas: la prueba mide primero esa fila (A) y después inserta las 16 (las tablas son de solo inserción).
}, 120_000);

afterAll(async () => {
  await limpiarPlan(db, planId === "" ? [] : [planId]);
  await limpiarEspecies(db, { instrumentos: instrumentoId === "" ? [] : [instrumentoId], cargas: cargaId === "" ? [] : [cargaId] });
  await db.$disconnect();
}, 120_000);

beforeEach(() => {
  vi.stubEnv("NODE_ENV", "development");
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(AHORA);
  reiniciarFrecuenciaSimulador();
  reiniciarTurnoParaPruebas();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("el plan ya no infla el resultado del dueño (antes: más de 64 KiB y falla cerrado)", () => {
  const cuerpo = () => ({ instrumentoId, lado: "COMPRAR", cantidad: "10", precioLimite: "1.000", comisionista: "TRII", saldoComisionista: "", precioActual: "" });
  /** El mismo POST del dueño: 200, ok, número SIM y UNA fila nueva (la última), que devuelve. */
  async function simularYLeerFila(): Promise<{ vista: { reglas?: unknown }; fila: NonNullable<Awaited<ReturnType<typeof db.simulacionGuardada.findFirst>>> }> {
    reiniciarFrecuenciaSimulador();
    reiniciarTurnoParaPruebas();
    const filasAntes = await db.simulacionGuardada.count({ where: { usuarioId: duenoId } });
    const r = await simular(new Request(`${ORIGEN}/api/operar/simular`, { method: "POST", headers: { "content-type": "application/json", origin: ORIGEN }, body: JSON.stringify(cuerpo()) }));
    expect(r.status).toBe(200);
    const c = (await r.json()) as { ok: boolean; guardada?: { numero: string }; vista: { reglas?: unknown } };
    expect(c.ok).toBe(true);
    expect(c.guardada?.numero).toMatch(/^SIM-\d{6,}$/);
    expect(await db.simulacionGuardada.count({ where: { usuarioId: duenoId } })).toBe(filasAntes + 1);
    const fila = await db.simulacionGuardada.findFirstOrThrow({ where: { usuarioId: duenoId }, orderBy: { numero: "desc" } });
    return { vista: c.vista, fila };
  }

  it(`con ${REGLAS} reglas LIBRE de ${LARGO_DETALLE} caracteres en el plan: 200, una fila nueva, bajo el tope real, sin el texto de las reglas y con el mismo peso que sin reglas`, async () => {
    sesion.actual = { ok: true, usuario: { id: duenoId, email: "dueno@ejemplo.invalid", rol: "DUENO" } };
    const registro = vi.spyOn(console, "error").mockImplementation(() => undefined);
    // Control, sin reglas: la fila A, la referencia del peso con la base en este estado.
    expect(await db.reglaPlan.count({ where: { planVersionId: planId, instrumentoId } })).toBe(0);
    const sin = await simularYLeerFila();
    const octetosA = octetosJsonb(sin.fila.resultado as object);
    // Las 16 reglas entran al plan vigente (control positivo: el conteo da 16) y se repite el mismo POST: la fila B.
    await db.reglaPlan.createMany({
      data: Array.from({ length: REGLAS }, (_, i) => ({ planVersionId: planId, instrumentoId, condicion: "LIBRE" as const, nivel: null, accion: "VENDER" as const, detalle: detalle(i) })),
    });
    expect(await db.reglaPlan.count({ where: { planVersionId: planId, instrumentoId } })).toBe(REGLAS);
    const con = await simularYLeerFila();
    expect(con.vista.reglas).toBeUndefined();
    expect(con.fila.id).not.toBe(sin.fila.id);
    const resultado = con.fila.resultado as object;
    const octetosB = octetosJsonb(resultado);
    expect(octetosB, `B pesa ${octetosB} octetos (el tope es ${TOPES_JSONB.resultado})`).toBeLessThan(TOPES_JSONB.resultado);
    expect(JSON.stringify(resultado)).not.toContain("Regla ficticia");
    expect(clavesDelPlanEn(con.fila)).toEqual([]);
    // Diferencial: las 16 reglas no mueven el peso de la fila (ni siquiera lo que pesaría una fuga sin texto, como ids o contadores).
    expect(Math.abs(octetosB - octetosA), `A=${octetosA} B=${octetosB} diferencia=${octetosB - octetosA} octetos`).toBeLessThan(TOLERANCIA_OCTETOS);
    expect(registro.mock.calls.map((x) => x.join(" ")).filter((l) => /tope/.test(l))).toEqual([]);
  }, 60_000);
});
