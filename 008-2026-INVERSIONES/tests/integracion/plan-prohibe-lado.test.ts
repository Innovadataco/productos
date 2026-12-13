// Integración · las acciones del plan por lado (NO_COMPRAR, NO_VENDER, NO_TOCAR) contra la base de PRUEBAS: el enum las acepta, una versión
// del plan las guarda, `leerReglas` las devuelve y el motor (estadoDelPlan + veredicto) da NO por regla dura con el texto de la regla.
// Datos inventados (FICTICIA-*, .ficticio.), 2027. Una versión nueva del plan por corrida (las versiones no retroceden).
import { Prisma, PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { estadoDelPlan } from "@/operar/decision/plan";
import { veredicto } from "@/operar/decision/veredicto";
import { leerReglas } from "@/plan/lectura";
import { crearVersionPlan } from "@/plan/versiones";
import { reglasAfectadas } from "@/operar/simulador/reglas";
import type { OperacionSimulada, ReglaSimulada } from "@/operar/simulador/tipos";
import { sumarDias } from "@/plan/fechas";
import { fechaEnBogota } from "@/precios/horario";

const db = new PrismaClient();
const corrida = Date.now().toString(36).toUpperCase().slice(-5);
const HOY = fechaEnBogota(new Date());
let instA = "";
let instB = "";
let planId = "";
let duenoId = "";
let reglas: ReglaSimulada[] = [];

beforeAll(async () => {
  const nombre = (await db.$queryRaw<{ db: string }[]>`SELECT current_database() AS db`)[0]?.db ?? "";
  if (!nombre.endsWith("_test")) throw new Error(`Se negó a correr sobre «${nombre}»: solo bases *_test`);
  const dueno = await db.usuario.create({ data: { email: `dueno-prohibe-${corrida.toLowerCase()}@ejemplo.invalid`, rol: "DUENO" } });
  duenoId = dueno.id;
  instA = (await db.instrumento.create({ data: { tipo: "ACCION", nemotecnico: `PRA${corrida}`, nombre: "FICTICIA-A (ficticia)" } })).id;
  instB = (await db.instrumento.create({ data: { tipo: "ACCION", nemotecnico: `PRB${corrida}`, nombre: "FICTICIA-B (ficticia)" } })).id;
  const ultima = await db.planVersion.findFirst({ orderBy: { vigenteDesde: "desc" } });
  const desde = ultima && ultima.vigenteDesde > HOY ? ultima.vigenteDesde : HOY;
  const v = await crearVersionPlan(db, {
    vigenteDesde: desde, motivo: "Plan ficticio de las reglas por lado", autorId: dueno.id,
    reglas: [
      { instrumentoId: instA, condicion: "NINGUNA", nivel: null, accion: "NO_COMPRAR", cantidad: null, plazoHasta: null, detalle: "FICTICIA-A: no comprar más (ficticia)" },
      { instrumentoId: instB, condicion: "NINGUNA", nivel: null, accion: "NO_VENDER", cantidad: null, plazoHasta: null, detalle: "FICTICIA-B: mantener (ficticia)" },
      { instrumentoId: instB, condicion: "CIERRE_BAJO", nivel: "6137", accion: "VENDER", cantidad: null, plazoHasta: null, detalle: "FICTICIA-B: vender si cae (ficticia)" },
      { instrumentoId: null, condicion: "MONTO_ORDEN_BAJO", nivel: "4837000", accion: "COMPRAR", cantidad: null, plazoHasta: null, detalle: "Mínimo de $ 4,8 M (ficticia)" },
    ],
  }, { hoy: desde });
  planId = v.id;
  const filas = await leerReglas(db, planId);
  reglas = filas.map((r) => ({ id: r.id, instrumentoId: r.instrumentoId, condicion: r.condicion, nivel: r.nivel, accion: r.accion, cantidad: r.cantidad, plazoHasta: r.plazoHasta, detalle: r.detalle }));
});
afterAll(async () => {
  await db.$disconnect();
});

const plan = (op: OperacionSimulada) => {
  const valor = op.precioLimite.mul(op.cantidad.toString());
  return estadoDelPlan({ reglasAfectadas: reglasAfectadas(reglas, op, valor, HOY) }, reglas, op, HOY);
};
const orden = (c: Partial<OperacionSimulada>): OperacionSimulada => ({ instrumentoId: instA, lado: "COMPRAR", cantidad: 1000n, precioLimite: new Prisma.Decimal(6137), ...c });

describe("las acciones por lado, de la base al veredicto", () => {
  it("la base guarda y devuelve NO_COMPRAR y NO_VENDER con su texto", () => {
    expect(reglas.map((r) => r.accion).sort()).toEqual(["COMPRAR", "NO_COMPRAR", "NO_VENDER", "VENDER"]);
  });
  it("FICTICIA-A: comprar da NO por NO_COMPRAR con el texto de la regla; vender no", () => {
    const p = plan(orden({}));
    expect(p.estado).toBe("PLAN_PROHIBE");
    expect(p.prohibiciones.map((x) => x.texto)).toEqual(["FICTICIA-A: no comprar más (ficticia)"]);
    expect(plan(orden({ lado: "VENDER" })).prohibiciones).toEqual([]);
  });
  it("FICTICIA-B: vender con el cierre bajo el nivel (condicional VENDER que se cumple) no es NO; sobre el nivel sí", () => {
    expect(plan(orden({ instrumentoId: instB, lado: "VENDER", precioLimite: new Prisma.Decimal(5000) })).prohibiciones).toEqual([]);
    expect(plan(orden({ instrumentoId: instB, lado: "VENDER", precioLimite: new Prisma.Decimal(7000) })).prohibiciones).toHaveLength(1);
  });
  it("el mínimo del portafolio frena una compra chica de FICTICIA-B y el veredicto cita la regla", () => {
    const p = plan(orden({ instrumentoId: instB, cantidad: 1000n, precioLimite: new Prisma.Decimal(2000) }));
    expect(p.minimo.estado).toBe("MENOR_QUE_MINIMO");
    const v = veredicto({ lado: "COMPRAR", sinTarifa: true, decision: null, gananciaRealizada: null, dividendo: { tipo: "SIN_DECRETO" }, plan: p }, 0.5);
    expect(v.veredicto).toBe("NO");
    expect(v.motivos[0]).toMatchObject({ codigo: "MENOR_QUE_MINIMO", nivel: "4837000" });
  });
  it("el veredicto de la compra de FICTICIA-A cita la prohibición y gana sobre SIN VEREDICTO", () => {
    const v = veredicto({ lado: "COMPRAR", sinTarifa: true, decision: null, gananciaRealizada: null, dividendo: { tipo: "SIN_DECRETO" }, plan: plan(orden({ precioLimite: new Prisma.Decimal(6137) })) }, 0.5);
    expect(v.veredicto).toBe("NO");
    expect(v.motivos.some((m) => m.codigo === "PLAN_PROHIBE")).toBe(true);
  });
  it("la base no deja que una DECISIÓN tenga acción NO_COMPRAR, NO_VENDER o NO_TOCAR (CHECK decision_accion_no_prohibe_chk); NO_ACTUAR sí", async () => {
    const datos = { planVersionId: planId, instrumentoId: instA, cantidad: 1n, motivo: "Decisión ficticia", decididaPorId: duenoId, fechaDecision: HOY };
    for (const accion of ["NO_COMPRAR", "NO_VENDER", "NO_TOCAR"] as const) {
      await expect(db.decision.create({ data: { ...datos, accion } }), accion).rejects.toThrow(/decision_accion_no_prohibe_chk/);
    }
    await expect(db.decision.create({ data: { ...datos, accion: "NO_ACTUAR" } })).resolves.toMatchObject({ accion: "NO_ACTUAR" });
  });
  it("usa sumarDias solo para fijar el día (la versión no retrocede)", () => {
    expect(sumarDias(HOY, 1) > HOY).toBe(true);
  });
});
