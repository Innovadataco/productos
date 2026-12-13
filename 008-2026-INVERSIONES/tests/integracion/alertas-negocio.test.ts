// El último negocio de la meta de Yahoo en las alertas, contra la base de PRUEBAS y con los privilegios EXACTOS de inv_alertas
// (apoyo/rol-alertas.ts): leerEntrada lee precio_negocio solo con las columnas que le da privilegios.sql, elige el más fresco entre
// la barra y el negocio, y una especie sin barras pero con negocio de hoy tiene precio y procedencia. Datos inventados (especies
// propias de la corrida y un plan propio); el reloj entra por `ahora`, a las 12:20 de hoy en Colombia.
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { leerEntrada } from "@/alertas/leer-entrada";
import { fechaEnBogota } from "@/precios/horario";
import { limpiarEspecies } from "./apoyo/limpiar-especies";
import { limpiarPlan } from "./apoyo/limpiar-plan";
import { conRolAlertas, type RolAlertas } from "./apoyo/rol-alertas";

const db = new PrismaClient();
const corrida = Date.now().toString(36).toUpperCase().slice(-5);
const HOY = fechaEnBogota(new Date());
const MS_HORA = 3_600_000;
/** Una hora de HOY en Colombia (UTC-5), con segundos. */
const hoyCot = (h: number, m: number, s = 0): Date => new Date(HOY.getTime() + 5 * MS_HORA + h * MS_HORA + m * 60_000 + s * 1000);
const AHORA = hoyCot(12, 20);

let rol: RolAlertas;
let duenoId = "";
let idPlan = "";
const especies: string[] = [];

async function especie(sufijo: string): Promise<string> {
  const id = (await db.instrumento.create({ data: { tipo: "ACCION", nemotecnico: `FICTICIAW${sufijo}${corrida}`, nombre: "Ficticia SA", activo: true } })).id;
  especies.push(id);
  await db.reglaPlan.create({ data: { planVersionId: idPlan, instrumentoId: id, condicion: "CIERRE_BAJO", nivel: 1000, accion: "NO_ACTUAR", detalle: "ficticio" } });
  return id;
}
const negocio = (instrumentoId: string, instante: Date, precio: string) => db.precioNegocio.create({ data: { instrumentoId, instante, precio, fuente: "yahoo:negocio" } });
const barra = (instrumentoId: string, instante: Date, precio: string) => db.precioIntradia.create({ data: { instrumentoId, instante, precio, fuente: "yahoo", conRetraso: true } });
const de = async (id: string, intradiaActivo = true) => {
  const r = await leerEntrada(rol.cliente, AHORA, intradiaActivo);
  return { intradia: r.entrada.especies.find((e) => e.instrumentoId === id)?.intradia, procedencia: r.procedencia.get(id)?.intradia };
};

beforeAll(async () => {
  const base = (await db.$queryRaw<{ db: string }[]>`SELECT current_database() AS db`)[0]?.db ?? "";
  if (!base.endsWith("_test")) throw new Error(`Se negó a correr sobre «${base}»: solo bases *_test`);
  duenoId = (await db.usuario.create({ data: { email: `dueno-alertas-negocio-${corrida.toLowerCase()}@ejemplo.invalid`, rol: "DUENO" } })).id;
  const ultima = (await db.planVersion.findFirst({ orderBy: { version: "desc" }, select: { version: true } }))?.version ?? 0;
  idPlan = (await db.planVersion.create({ data: { version: ultima + 1, vigenteDesde: new Date("2026-01-05T00:00:00Z"), motivo: "ficticio", aprobadaPorId: duenoId } })).id;
  rol = await conRolAlertas(db, "pg_signal_backend");
}, 60_000);

afterAll(async () => {
  await rol?.soltar();
  await limpiarPlan(db, [idPlan]);
  await limpiarEspecies(db, { instrumentos: especies, cargas: [] });
  await db.$disconnect();
});

describe("leerEntrada · el último negocio de la meta, con los privilegios de inv_alertas", () => {
  it("el cliente es de verdad el rol restringido y lee precio_negocio solo por las columnas permitidas", async () => {
    expect(await rol.usuario()).toBe("pg_signal_backend");
    await expect(rol.cliente.$queryRawUnsafe('SELECT "instrumentoId", instante, precio, fuente, "traidoEn" FROM precio_negocio LIMIT 1')).resolves.toBeDefined();
    await expect(rol.cliente.$queryRawUnsafe("SELECT id FROM precio_negocio LIMIT 1")).rejects.toThrow(/permission denied|42501/i);
    await expect(rol.cliente.$executeRawUnsafe(`DELETE FROM precio_negocio WHERE false`)).rejects.toThrow(/permission denied|42501/i);
  });

  it("FICTICIA sin barras y con negocio de hoy tiene precio y procedencia (con retraso)", async () => {
    const id = await especie("A");
    const fila = await negocio(id, hoyCot(11, 47, 23), "990");
    const { intradia, procedencia } = await de(id);
    expect(intradia).toMatchObject({ instante: hoyCot(11, 47, 23), conRetraso: true });
    expect(String(intradia?.precio)).toBe("990");
    expect(procedencia).toEqual({ instante: hoyCot(11, 47, 23), traidoEn: fila.traidoEn, fuente: "yahoo:negocio" });
  });

  it("con el interruptor apagado no se lee", async () => {
    const id = await especie("B");
    await negocio(id, hoyCot(11, 47, 23), "990");
    expect((await de(id, false)).intradia).toBeNull();
  });

  it("gana el más fresco: el negocio sobre una barra más vieja, y la barra sobre un negocio más viejo", async () => {
    const a = await especie("C");
    await barra(a, hoyCot(11, 30), "1000");
    await negocio(a, hoyCot(11, 47, 23), "990");
    expect((await de(a)).procedencia?.fuente).toBe("yahoo:negocio");
    const b = await especie("D");
    await barra(b, hoyCot(11, 50), "1000");
    await negocio(b, hoyCot(11, 47, 23), "990");
    const r = await de(b);
    expect(r.procedencia?.fuente).toBe("yahoo");
    expect(String(r.intradia?.precio)).toBe("1000");
  });

  it("un negocio de otro día no se lee; uno posterior a ahora tampoco, y no deja a la especie sin su dato anterior", async () => {
    const a = await especie("E");
    await negocio(a, new Date(hoyCot(11, 47).getTime() - 24 * MS_HORA), "990");
    expect((await de(a)).intradia).toBeNull();
    const b = await especie("F");
    await negocio(b, hoyCot(11, 40), "1000");
    await negocio(b, hoyCot(12, 30), "990");
    const r = await de(b);
    expect(String(r.intradia?.precio)).toBe("1000");
    expect(r.intradia?.instante).toEqual(hoyCot(11, 40));
  });
});
