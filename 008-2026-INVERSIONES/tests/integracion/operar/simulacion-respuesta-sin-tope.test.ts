// D-038 R8c · opción C contra la base de PRUEBAS real: la respuesta ya no tiene tope de tamaño. Una respuesta de más de 16 KiB con un bloque de decisión de menos de 6 KiB lleva la
// decisión a la pantalla, y la fila guarda la decisión DENTRO de la técnica (`decisionEnviada: true`, `decisionNoEnviada: null`) y pasa el CHECK `simulacion_guardada_tamano_chk`
// (insert real, no un doble). D-039 fase 1: antes la respuesta pasaba de 16 KiB con 2 reglas LIBRE de 2000 caracteres del plan; el plan ya no entra al resultado del dueño, así que
// la vista del dueño se infla con un relleno de 20 KiB (doble de `aVistaDueno` desde D-039 fase 2; antes, de `aVistaPractica`). Datos inventados.
// La tabla es de solo inserción: la fila de esta prueba se queda.
import { Prisma } from "@prisma/client";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const sesion = vi.hoisted(() => ({ actual: null as unknown }));
vi.mock("@/auth/sesion", () => ({ exigirSesionApi: async () => sesion.actual, exigirDuenoApi: async () => sesion.actual }));
// R8d · B5: se captura el resultado que la app insertó de verdad (el mismo objeto que viaja a Prisma) para medirlo con `octetosJsonb` y compararlo con la base.
const insertada = vi.hoisted(() => ({ fila: null as null | { entradas: object; precio: object; versiones: object; resultado: object } }));
vi.mock("@/operar/guardadas/guardar", async (original) => {
  const real = await original<typeof import("@/operar/guardadas/guardar")>();
  return { ...real, insertarSimulacion: ((tx, fila, usuarioId) => { insertada.fila = fila; return real.insertarSimulacion(tx, fila, usuarioId); }) as typeof real.insertarSimulacion };
});
const RELLENO_BYTES = 20 * 1024;
// D-039 fase 2: el dueño ya no recibe ni guarda la vista práctica: lo que se infla con 20 KiB es la vista del dueño (`aVistaDueno`, el único doble: la base, la ruta, la transacción, la fila y el CHECK son los reales).
vi.mock("@/app/operar/serializar-dueno", async (importar) => {
  const real = await importar<typeof import("@/app/operar/serializar-dueno")>();
  return { ...real, aVistaDueno: (...a: Parameters<typeof real.aVistaDueno>) => (() => { const v = real.aVistaDueno(...a); return { ...v, notas: [...v.notas, "x".repeat(RELLENO_BYTES)] }; })() as never };
});
vi.mock("@/lib/db", async () => {
  const { PrismaClient: Cliente } = await import("@prisma/client");
  return { db: new Cliente() };
});

import { POST as simular } from "@/app/api/operar/simular/route";
import { db } from "@/lib/db";
import { ORIGENES_DESARROLLO } from "@/auth/origen";
import { clavesDelPlanEn } from "@/operar/guardadas/claves-del-plan";
import { octetosJsonb } from "@/operar/guardadas/fila";
import { reiniciarTurnoParaPruebas } from "@/app/proyecciones/turno";
import { importarArchivoTrii } from "@/importacion/trii/importar";
import { construirLotes } from "@/lotes/construir";
import { reiniciarFrecuenciaSimulador } from "@/operar/pantalla/frecuencia";
import { limpiarEspecies } from "../apoyo/limpiar-especies";

const corrida = Date.now().toString(36).toUpperCase().slice(-5);
const NEMO = `TS${corrida}`;
const DIA_MS = 86_400_000;
const D = (v: Prisma.Decimal.Value) => new Prisma.Decimal(v);
const ORD = "Fecha y hora,Símbolo de la acción,Tipo de orden,Estado,Acciones completadas,Acciones pendientes,Precio por acción,Total invertido,Valor comisión,Total estimado\n";
const AHORA = new Date("2027-12-31T15:00:00Z");
const ORIGEN = ORIGENES_DESARROLLO[0]!;

let duenoId = "";
let instrumentoId = "";
let cargaId = "";

beforeAll(async () => {
  const base = (await db.$queryRaw<{ db: string }[]>`SELECT current_database() AS db`)[0]?.db ?? "";
  if (!base.endsWith("_test")) throw new Error(`Se negó a correr sobre «${base}»`);
  duenoId = (await db.usuario.create({ data: { email: `dueno-ts-${corrida}@ejemplo.invalid`, rol: "DUENO" } })).id;
  const filas = [
    `"14 dic 2027, 10:00 a. m.",${NEMO},Compra,Aprobado,100,0,1000.0,100000.0,150.0,100150.0`,
    `"15 dic 2027, 10:00 a. m.",${NEMO},Compra,Aprobado,50,0,1200.0,60000.0,90.0,60090.0`,
  ];
  const carga = await importarArchivoTrii(db, { nombreArchivo: "ts.ficticio.csv", contenido: new TextEncoder().encode(ORD + filas.join("\n") + "\n"), usuarioId: duenoId });
  cargaId = carga.cargaId;
  await construirLotes(db);
  instrumentoId = (await db.instrumento.findFirstOrThrow({ where: { nemotecnico: NEMO } })).id;
  const dias: Date[] = [];
  for (let d = new Date("2019-01-02T00:00:00Z"); dias.length < 420; d = new Date(d.getTime() + DIA_MS)) if (d.getUTCDay() % 6 !== 0) dias.push(d);
  await db.precioCierre.createMany({
    data: dias.map((fecha, j) => ({ instrumentoId, fecha, precio: D((1237.41 + 0.37 * j + 5.3 * Math.sin(j)).toFixed(2)), fuente: "yahoo", estado: "NO_VERIFICADO" as const, traidoEn: new Date("2027-12-30T02:00:00Z") })),
  });
}, 120_000);

afterAll(async () => {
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

describe("la respuesta de más de 16 KiB lleva la decisión y la fila real la guarda enviada", () => {
  it("200 con la decisión «con cifras», `decisionEnviada: true`, sin copia aparte y la fila dentro del CHECK de tamaño", async () => {
    sesion.actual = { ok: true, usuario: { id: duenoId, email: "dueno@ejemplo.invalid", rol: "DUENO" } };
    const cuerpo = { instrumentoId, lado: "COMPRAR", cantidad: "10", precioLimite: "1.000", comisionista: "TRII", saldoComisionista: "", precioActual: "" };
    const r = await simular(new Request(`${ORIGEN}/api/operar/simular`, { method: "POST", headers: { "content-type": "application/json", origin: ORIGEN }, body: JSON.stringify(cuerpo) }));
    expect(r.status).toBe(200);
    const texto = await r.text();
    const c = JSON.parse(texto) as { ok: boolean; vista: { decision?: Record<string, unknown> }; guardada?: { numero: string } };
    // La respuesta pasa de los antiguos 16 KiB (con el relleno de la vista práctica, de sobra) y la decisión va igual.
    expect(Buffer.byteLength(texto, "utf8")).toBeGreaterThan(16 * 1024);
    expect(Buffer.byteLength(JSON.stringify(c.vista.decision), "utf8")).toBeLessThan(6 * 1024);
    expect(c.vista.decision).toBeDefined();
    expect(c.vista.decision).toHaveProperty("secciones");
    expect(c.vista.decision).not.toHaveProperty("veredicto");
    expect(c.guardada?.numero).toMatch(/^SIM-\d{6,}$/);
    const fila = await db.simulacionGuardada.findFirstOrThrow({ where: { usuarioId: duenoId }, orderBy: { numero: "desc" } });
    const resultado = fila.resultado as { decisionEnviada: boolean; decisionNoEnviada: unknown; tecnica: { decision?: unknown } };
    expect(resultado.decisionEnviada).toBe(true);
    expect(resultado.decisionNoEnviada).toBeNull();
    expect(resultado.tecnica.decision).toHaveProperty("secciones");
    // R8d · B5: lo que mide la base (octet_length del texto del jsonb, el del CHECK) es EXACTAMENTE lo que cuenta la app sobre lo que insertó, en las cuatro columnas jsonb.
    const medida = await db.$queryRaw<{ entradas: number; precio: number; versiones: number; resultado: number }[]>`
      SELECT octet_length(entradas::text)::int AS entradas, octet_length(precio::text)::int AS precio, octet_length(versiones::text)::int AS versiones, octet_length(resultado::text)::int AS resultado
      FROM simulacion_guardada WHERE id = ${fila.id}`;
    expect(insertada.fila).not.toBeNull();
    expect(clavesDelPlanEn(insertada.fila)).toEqual([]);
    // (`clavesDelPortafolioEn` no se usa aquí: el relleno de la prueba es una nota larga y el detector la marcaría como nota fuera de la lista; lo cubren simulaciones-guardadas y simulacion-sin-certificacion.)
    // El relleno va en `notas` (una clave del DTO cerrado del dueño, que sí se copia): una clave ajena ya no entraría a la fila.
    expect(medida[0]!.resultado).toBeGreaterThan(8 * 1024);
    expect(medida[0]!.resultado).toBeLessThanOrEqual(65536);
    expect(medida[0]).toEqual({
      entradas: octetosJsonb(insertada.fila!.entradas),
      precio: octetosJsonb(insertada.fila!.precio),
      versiones: octetosJsonb(insertada.fila!.versiones),
      resultado: octetosJsonb(insertada.fila!.resultado),
    });
  }, 60_000);
});
