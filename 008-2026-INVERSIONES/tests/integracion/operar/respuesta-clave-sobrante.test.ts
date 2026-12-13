// Seguridad #1 (E2') · `simularYGuardar` comprueba EN EJECUCIÓN que la respuesta del dueño no trae claves que no son suyas (`clavesSobrantes` contra `ESQUEMA_RESPUESTA_DUENO`), ANTES del INSERT
// y dentro de la transacción: si sobra una clave, rechazo con mensaje fijo (que no cita lo recibido) por el camino de error de siempre (500 «no se guardó») y CERO filas nuevas.
// El mock de `aVistaDueno` agrega una clave de más solo cuando el interruptor está en alto. Control: sin interruptor, 200 y una fila. Contra la base de PRUEBAS; deja filas de simulacion_guardada (solo inserción). Datos FICT.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const sesion = vi.hoisted(() => ({ actual: null as unknown }));
const modo = vi.hoisted(() => ({ claveDeMas: false }));
vi.mock("@/auth/sesion", () => ({ exigirSesionApi: async () => sesion.actual, exigirDuenoApi: async () => sesion.actual }));
vi.mock("@/lib/db", async () => {
  const { PrismaClient: Cliente } = await import("@prisma/client");
  return { db: new Cliente() };
});
vi.mock("@/app/operar/serializar-dueno", async (original) => {
  const real = await original<typeof import("@/app/operar/serializar-dueno")>();
  return { ...real, aVistaDueno: ((...a: Parameters<typeof real.aVistaDueno>) => (modo.claveDeMas ? { ...real.aVistaDueno(...a), intrusoFicticio: "x" } : real.aVistaDueno(...a))) as typeof real.aVistaDueno };
});

import { POST as simular } from "@/app/api/operar/simular/route";
import { db } from "@/lib/db";
import { ORIGENES_DESARROLLO } from "@/auth/origen";
import { reiniciarTurnoParaPruebas } from "@/app/proyecciones/turno";
import { importarArchivoTrii } from "@/importacion/trii/importar";
import { construirLotes } from "@/lotes/construir";
import { reiniciarFrecuenciaSimulador } from "@/operar/pantalla/frecuencia";
import { limpiarEspecies } from "../apoyo/limpiar-especies";

const corrida = Date.now().toString(36).toUpperCase().slice(-5);
const NEMO = `FICT${corrida}K`;
const ORIGEN = ORIGENES_DESARROLLO[0]!;
const ORD = "Fecha y hora,Símbolo de la acción,Tipo de orden,Estado,Acciones completadas,Acciones pendientes,Precio por acción,Total invertido,Valor comisión,Total estimado\n";
let duenoId = "";
let instrumentoId = "";
let cargaId = "";

const filas = () => db.simulacionGuardada.count({ where: { usuarioId: duenoId } });
async function pedir(): Promise<Response> {
  sesion.actual = { ok: true, usuario: { id: duenoId, email: "dueno@ejemplo.invalid", rol: "DUENO" } };
  reiniciarFrecuenciaSimulador();
  reiniciarTurnoParaPruebas();
  return simular(new Request(`${ORIGEN}/api/operar/simular`, { method: "POST", headers: { "content-type": "application/json", origin: ORIGEN }, body: JSON.stringify({ instrumentoId, lado: "COMPRAR", cantidad: "10", precioLimite: "2.000", comisionista: "TRII", saldoComisionista: "", precioActual: "" }) }));
}

beforeAll(async () => {
  const base = (await db.$queryRaw<{ db: string }[]>`SELECT current_database() AS db`)[0]?.db ?? "";
  if (!base.endsWith("_test")) throw new Error(`Se negó a correr sobre «${base}»`);
  duenoId = (await db.usuario.create({ data: { email: `dueno-ks-${corrida}@ejemplo.invalid`, rol: "DUENO" } })).id;
  const carga = await importarArchivoTrii(db, { nombreArchivo: `ks-${corrida}.ficticio.csv`, contenido: new TextEncoder().encode(ORD + `"14 dic 2027, 10:00 a. m.",${NEMO},Compra,Aprobado,100,0,1500.0,150000.0,375.0,150375.0\n`), usuarioId: duenoId });
  cargaId = carga.cargaId;
  await construirLotes(db);
  instrumentoId = (await db.instrumento.findFirstOrThrow({ where: { nemotecnico: NEMO } })).id;
}, 120_000);
afterAll(async () => {
  await limpiarEspecies(db, { instrumentos: [instrumentoId].filter((i) => i !== ""), cargas: [cargaId].filter((c) => c !== "") });
  await db.$disconnect();
}, 120_000);
beforeEach(() => {
  vi.stubEnv("NODE_ENV", "development");
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2027-12-31T15:00:00Z"));
  modo.claveDeMas = false;
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("la respuesta del dueño no sale con claves de más (clavesSobrantes en ejecución)", () => {
  it("CONTROL · sin clave de más: 200 y una fila", async () => {
    const antes = await filas();
    const r = await pedir();
    expect(r.status).toBe(200);
    expect(await filas()).toBe(antes + 1);
  });
  it("con una clave de más en la vista: rechazo por el camino de error de siempre (500, «no se guardó»), sin citar la clave ni lo recibido, y CERO filas nuevas", async () => {
    modo.claveDeMas = true;
    const antes = await filas();
    const r = await pedir();
    expect(r.status).toBe(500);
    const texto = await r.text();
    expect(texto).not.toContain("intrusoFicticio");
    expect(texto).toContain("no se guardó");
    expect(await filas()).toBe(antes);
    // el registro lleva solo el nombre del error, nunca la clave sobrante
    expect(vi.mocked(console.error).mock.calls.flat().join(" ")).not.toContain("intrusoFicticio");
  });
});
