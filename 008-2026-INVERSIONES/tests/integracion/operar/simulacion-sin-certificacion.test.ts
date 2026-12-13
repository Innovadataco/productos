// D-039 fase 2 · Rojo 4b contra la base de PRUEBAS real: el dueño SIN ninguna certificación de caja vigente.
// `leerCaja` devuelve caja 0, corte null e id null; antes la fila citaba SIN_CERTIFICACION y la respuesta traía la caja. Ahora, dentro de una transacción que SE DESHACE al final (la prueba no deja certificaciones, ni
// la simulación guardada ni nada), la misma simulación del dueño con y sin certificación vigente da el MISMO resultado: la vista, `fila.resultado` y `tecnica.decision`, byte a byte, y la fila se guarda sin error
// (el INSERT corre de verdad). Control: la familia, con las mismas dos bases, SÍ cambia en `cajaAntes`, `cajaFuente` y `avisos`.
// Cómo se prepara la base: `SET LOCAL inv.reversion = 'on'` (el procedimiento de corrección que admiten los disparadores de solo inserción; precedente: limpiar-especies.ts) para vaciar o sembrar
// certificaciones DENTRO de la transacción; el rollback final las devuelve tal cual estaban. Datos inventados (.ficticio.).
import { Prisma, type PrismaClient } from "@prisma/client";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", async () => {
  const { PrismaClient: Cliente } = await import("@prisma/client");
  return { db: new Cliente() };
});

import { db } from "@/lib/db";
import { clienteDeLaFoto } from "@/ia/evaluacion/exportar/foto";
import type { RespuestaFamilia } from "@/app/operar/tipos-simulador";
import { reiniciarTurnoParaPruebas } from "@/app/proyecciones/turno";
import { importarArchivoTrii } from "@/importacion/trii/importar";
import { construirLotes } from "@/lotes/construir";
import { leerPedidoSimulacion } from "@/operar/pantalla/entrada";
import { reiniciarFrecuenciaSimulador } from "@/operar/pantalla/frecuencia";
import { simularEnServidor } from "@/operar/pantalla/simular-servidor";
import { armarPractica, respuestaDe } from "@/operar/pantalla/respuesta-simulacion";
import { simularYGuardar } from "@/operar/guardadas/simular-y-guardar";
import { clavesDelDueno, clavesDelPortafolioEn } from "@/operar/guardadas/claves-del-portafolio";
import { limpiarEspecies } from "../apoyo/limpiar-especies";
import { MAX_ELEMENTOS, MAX_NODOS, MAX_PROFUNDIDAD } from "@/operar/guardadas/claves-del-portafolio";
import { filaDeLaBase, medidaDelArbol } from "../apoyo/fila-del-detector";
import { OPCIONES_FILA_DUENO, OPCIONES_HTTP_DUENO } from "../../unit/operar/apoyo/esquema-dueno";

const corrida = Date.now().toString(36).toUpperCase().slice(-5);
const NEMO = `SK${corrida}`;
const DIA_MS = 86_400_000;
const D = (v: Prisma.Decimal.Value) => new Prisma.Decimal(v);
const ORD = "Fecha y hora,Símbolo de la acción,Tipo de orden,Estado,Acciones completadas,Acciones pendientes,Precio por acción,Total invertido,Valor comisión,Total estimado\n";
const AHORA = new Date("2027-12-31T15:00:00Z");
const CAJA_CON_CERTIFICACION = "90000000";

let duenoId = "";
let instrumentoId = "";
let cargaId = "";

/** Se lanza al final para deshacer la transacción de la prueba; lleva lo que se quiere sacar de ella. */
class Deshacer extends Error {
  constructor(readonly valor: unknown) {
    super("deshacer la transacción de la prueba");
  }
}
type Preparar = (tx: Prisma.TransactionClient) => Promise<void>;

/** Vacía las certificaciones (y lo que cuelga de ellas) DENTRO de la transacción: ninguna vigente. */
const sinCertificaciones: Preparar = async (tx) => {
  await tx.$executeRawUnsafe("SET LOCAL inv.reversion = 'on'");
  await tx.$executeRawUnsafe('DELETE FROM control_conciliacion');
  await tx.$executeRawUnsafe('DELETE FROM conciliacion');
  await tx.$executeRawUnsafe('DELETE FROM certificacion_posicion');
  await tx.$executeRawUnsafe('DELETE FROM certificacion_fondo');
  await tx.$executeRawUnsafe('DELETE FROM certificacion');
};
/** Lo mismo y, además, una certificación vigente con una caja grande y un corte posterior a cualquier otro. */
const conCertificacion: Preparar = async (tx) => {
  await sinCertificaciones(tx);
  const carga = await tx.cargaArchivo.create({ data: { tipoFuente: "AV_CERTIFICACION", nombreArchivo: `cert-${corrida}.ficticio.pdf`, sha256: "c".repeat(64), fechaCorte: new Date("2027-12-30T00:00:00Z"), estado: "CARGADO", cargadoPorId: duenoId } });
  await tx.certificacion.create({ data: { cargaId: carga.id, fechaCorte: new Date("2027-12-30T00:00:00Z"), saldoEfectivo: D(CAJA_CON_CERTIFICACION) } });
};

/** Corre `fn` con la base preparada, dentro de una transacción que siempre se deshace; devuelve lo que `fn` entregó. */
async function deshaciendo<T>(preparar: Preparar, fn: (tx: PrismaClient) => Promise<T>): Promise<T> {
  try {
    await db.$transaction(async (tx) => {
      await preparar(tx);
      throw new Deshacer(await fn(tx as unknown as PrismaClient));
    }, { timeout: 60_000 });
  } catch (error) {
    if (error instanceof Deshacer) return error.valor as T;
    throw error;
  }
  throw new Error("la transacción de la prueba no se deshizo");
}

const pedido = () => {
  const l = leerPedidoSimulacion({ instrumentoId, lado: "COMPRAR", cantidad: "10", precioLimite: "1.000", comisionista: "TRII", saldoComisionista: "", precioActual: "" });
  if (l === null || !l.ok) throw new Error("el pedido de la prueba no se leyó");
  return l.valor;
};

/** El dueño: `simularYGuardar` completo (lectura en la foto, INSERT real) con un `$transaction` que corre dentro de la transacción de la prueba y la deshace después del INSERT. */
async function comoDueno(preparar: Preparar) {
  return deshaciendo(preparar, async (tx) => {
    // `simularYGuardar` abre su propia transacción: este cliente entrega la de la prueba (ya preparada) en su `$transaction`; todo lo demás va a ella. La deshace `deshaciendo` al terminar.
    const reutiliza = new Proxy(tx, { get: (objetivo, clave) => (clave === "$transaction" ? async (cuerpo: (t: PrismaClient) => Promise<unknown>) => cuerpo(tx) : Reflect.get(objetivo, clave)) });
    const r = await simularYGuardar(reutiliza, duenoId, pedido(), AHORA);
    const filas = await tx.simulacionGuardada.findMany({ where: { usuarioId: duenoId }, orderBy: { numero: "desc" }, take: 1 });
    return { r, fila: filas[0] };
  });
}

/** La familia: la simulación sin guardar con su respuesta (práctico incluido), con la base preparada. */
async function comoFamilia(preparar: Preparar) {
  return deshaciendo(preparar, async (tx) => {
    const p = pedido();
    const hecha = await simularEnServidor(clienteDeLaFoto(tx), "u-familia-ficticia", p, { practico: true, ahora: AHORA });
    return respuestaDe(hecha, p, armarPractica(hecha, p, false).vista) as RespuestaFamilia;
  });
}

beforeAll(async () => {
  const base = (await db.$queryRaw<{ db: string }[]>`SELECT current_database() AS db`)[0]?.db ?? "";
  if (!base.endsWith("_test")) throw new Error(`Se negó a correr sobre «${base}»`);
  duenoId = (await db.usuario.create({ data: { email: `dueno-sk-${corrida}@ejemplo.invalid`, rol: "DUENO" } })).id;
  const filas = [
    `"14 dic 2027, 10:00 a. m.",${NEMO},Compra,Aprobado,100,0,1000.0,100000.0,150.0,100150.0`,
    `"15 dic 2027, 10:00 a. m.",${NEMO},Compra,Aprobado,50,0,1200.0,60000.0,90.0,60090.0`,
  ];
  const carga = await importarArchivoTrii(db, { nombreArchivo: "sk.ficticio.csv", contenido: new TextEncoder().encode(ORD + filas.join("\n") + "\n"), usuarioId: duenoId });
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

describe("Rojo 4b · el dueño sin ninguna certificación vigente (base real)", () => {
  it("la base de la prueba queda sin certificaciones vigentes dentro de la transacción (control de la preparación)", async () => {
    const vigentes = await deshaciendo(sinCertificaciones, (tx) => tx.certificacion.count({ where: { retiradaEn: null } }));
    expect(vigentes).toBe(0);
    const cajaGrande = await deshaciendo(conCertificacion, async (tx) => (await tx.certificacion.findFirstOrThrow({ where: { retiradaEn: null }, orderBy: { fechaCorte: "desc" } })).saldoEfectivo.toFixed(0));
    expect(cajaGrande).toBe(CAJA_CON_CERTIFICACION);
  }, 60_000);

  it("simularYGuardar del dueño guarda la fila sin certificación vigente, y el resultado y la decisión salen IGUALES a los de la simulación con certificación", async () => {
    const sin = await comoDueno(sinCertificaciones);
    const con = await comoDueno(conCertificacion);
    expect(sin.r.ok).toBe(true);
    expect(sin.fila).toBeDefined();
    expect(con.fila).toBeDefined();
    if (!sin.r.ok || !con.r.ok) return;
    expect(sin.r.guardada?.numero).toMatch(/^SIM-\d{6,}$/);
    // la vista que recibe el dueño y lo que guarda: idénticos, byte a byte
    expect(JSON.stringify(sin.r.vista)).toBe(JSON.stringify(con.r.vista));
    expect(JSON.stringify(sin.fila!.resultado)).toBe(JSON.stringify(con.fila!.resultado));
    const decision = (f: typeof sin.fila) => JSON.stringify((f!.resultado as { tecnica: { decision: unknown } }).tecnica.decision);
    expect(decision(sin.fila)).toBe(decision(con.fila));
    expect(decision(sin.fila)).toContain("secciones");
    // la fila no cita la caja: iguales también las versiones y la huella
    expect(JSON.stringify(sin.fila!.versiones)).toBe(JSON.stringify(con.fila!.versiones));
    expect(sin.fila!.huella).toBe(con.fila!.huella);
    expect((sin.fila!.versiones as { fuenteCaja: string }).fuenteCaja).toBe("NO_APLICA");
    expect(clavesDelDueno(filaDeLaBase(sin.fila!), OPCIONES_FILA_DUENO)).toEqual([]);
    expect(clavesDelDueno(sin.r, OPCIONES_HTTP_DUENO)).toEqual([]);
    // Una fila REAL del dueño queda lejos de los topes del detector (500 elementos por arreglo, 20.000 nodos, 12 niveles): no hay RangeError que atrapar.
    const medida = medidaDelArbol(filaDeLaBase(sin.fila!));
    expect(medida.maxArreglo, "el arreglo más largo").toBeLessThan(MAX_ELEMENTOS / 5);
    expect(medida.nodos, "nodos").toBeLessThan(MAX_NODOS / 10);
    expect(medida.profundidad, "profundidad").toBeLessThan(MAX_PROFUNDIDAD);
  }, 120_000);

  it("el control: la familia, con las mismas dos bases, SÍ cambia en `cajaAntes`, `cajaFuente` y `avisos`", async () => {
    const sin = await comoFamilia(sinCertificaciones);
    const con = await comoFamilia(conCertificacion);
    if (!sin.ok || !con.ok) throw new Error("la familia debía simular");
    expect(sin.vista.cajaAntes).toBe("$ 0");
    expect(con.vista.cajaAntes).toBe("$ 90.000.000");
    expect(sin.vista.cajaFuente).not.toBe(con.vista.cajaFuente);
    expect(JSON.stringify(sin.vista.avisos)).not.toBe(JSON.stringify(con.vista.avisos));
  }, 120_000);
});
