// «Mi plan» (R3) contra la base de PRUEBAS: guardar una especie o los generales crea UNA versión nueva desde la vigente.
//  - por especie: solo cambia la especie elegida; lo demás (otras especies, generales, lo que no cabe en una fila) se copia tal cual;
//  - las reglas vencidas no se copian y las versiones viejas, sus reglas y sus decisiones quedan donde estaban;
//  - 409 PLAN_CAMBIO si otra versión entró en medio; PLAN_PROGRAMADO si hay una versión que todavía no rige;
//  - una fila «por definir» se rechaza y no escribe nada;
//  - la ruta: la familia 403, sin sesión 401, Origin ajeno 403, datos malos 400 con campo y código; el dueño 201.
// Datos inventados. Las versiones de la cadena del plan salen de la última (nunca antes de 2023); la única con la fecha de
// de la ruta usa un reloj fijo después de la última). Al final se borran las versiones que esta prueba creó (menos la primera, que
// una decisión cita), con el procedimiento de corrección que usan las demás pruebas (limpiar-plan.ts), para no mover la cadena.
import { Prisma, PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { ORIGENES_DESARROLLO } from "@/auth/origen";
import { MENSAJE_SOLO_LECTURA } from "@/auth/respuestas";
import { firmarToken } from "@/auth/token";
import { sumarDias } from "@/plan/fechas";
import { registrarDecision } from "@/plan/decisiones";
import { estadoDelPlan } from "@/operar/decision/plan";
import { guardarMiPlan } from "@/plan/mi-plan/guardar";
import { leerReglasDeVersion } from "@/plan/mi-plan/leer-reglas";
import { leerEspecie } from "@/plan/mi-plan/propuesta";
import { ladosQueEmpiezanAFrenar } from "@/plan/mi-plan/empieza-a-frenar";
import { reglasQueSeQuitan } from "@/plan/mi-plan/se-quita";
import type { DatosRegla } from "@/plan/validar";
import type { PedidoMiPlan } from "@/plan/mi-plan/leer-pedido";
import type { FilaEspecie } from "@/plan/mi-plan/tipos";
import { crearVersionPlan } from "@/plan/versiones";
import { ErrorPlan } from "@/plan/errores";
import { activarTotp } from "./auth-totp-ayudas";
import { limpiarPlan } from "./apoyo/limpiar-plan";

vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));
vi.mock("next/navigation", () => ({
  redirect: (destino: string) => {
    throw new Error(`REDIRECT ${destino}`);
  },
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
}));

import { POST as postMiPlan } from "@/app/api/plan/mi-plan/route";

const db = new PrismaClient();
const corrida = Date.now().toString(36).toLowerCase().slice(-6);
const SECRETO = "m".repeat(32);
const CLAVE = new TextEncoder().encode(SECRETO);
const HASH = `$2b$12$${"h".repeat(53)}`;
const ORIGEN = ORIGENES_DESARROLLO[0]!;
const iso = (d: Date) => d.toISOString().slice(0, 10);
let base = new Date("2023-03-20T00:00:00.000Z");
let duenoId = "";
let familiaId = "";
let tokenDueno = "";
let tokenFamilia = "";
let instA = "";
let instB = "";
let v0 = { id: "", version: 0, reglaA: "" };
const creadas: string[] = [];
const guardar = async (...a: Parameters<typeof guardarMiPlan>) => {
  const v = await guardarMiPlan(...a);
  creadas.push(v.id);
  return v;
};

async function cuenta(rol: "DUENO" | "FAMILIA") {
  const u = await db.usuario.create({ data: { email: `mi-plan-${corrida}-${rol.toLowerCase()}@ejemplo.invalid`, rol, claveHash: HASH } });
  await activarTotp(db, u.id, new Date());
  return u;
}

const pedidoHttp = (cuerpo: unknown, token: string | null, origen: string = ORIGEN) =>
  new Request(`${ORIGEN}/api/plan/mi-plan`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: origen, ...(token ? { cookie: `__Host-sesion=${token}` } : {}) },
    body: JSON.stringify(cuerpo),
  });

const huella = async () => [await db.planVersion.count(), await db.reglaPlan.count()];
const ultima = async () => db.planVersion.findFirstOrThrow({ orderBy: { version: "desc" } });
type Fila = (string | null)[];
const ordenar = (filas: Fila[]): Fila[] => [...filas].sort((a, b) => (JSON.stringify(a) < JSON.stringify(b) ? -1 : 1));
const reglasDe = async (planVersionId: string): Promise<Fila[]> =>
  ordenar((await db.reglaPlan.findMany({ where: { planVersionId } })).map((r) => [r.instrumentoId === instA ? "A" : r.instrumentoId === instB ? "B" : r.instrumentoId, r.accion, r.condicion, r.nivel?.toString() ?? null, r.plazoHasta ? iso(r.plazoHasta) : null, r.detalle]));

const fila = (c: Partial<FilaEspecie> = {}): FilaEspecie => ({ especieId: instA, comprar: "SI", vender: "SI", soloSi: null, hasta: null, hastaPorDefinir: false, nota: "", ...c });
const porEspecie = (versionBase: number, f: FilaEspecie): PedidoMiPlan => ({ versionBase, especie: f.especieId, filas: [f], generales: null });
const hoyDe = (dias: number) => sumarDias(base, dias);
const captura = async (p: Promise<unknown>) => p.then(() => null, (e: unknown) => (e instanceof ErrorPlan ? e : (() => { throw e; })()));

// Ayudas de las pruebas de H1 y de «Guardar todo»: una especie nueva con sus reglas sembradas sobre una copia de lo vigente.
const cond = (inst: string, accion: "VENDER" | "COMPRAR", condicion: "CIERRE_BAJO" | "CIERRE_SOBRE", nivel: string, cantidad: bigint | null = null): DatosRegla => ({ instrumentoId: inst, condicion, nivel, accion, cantidad, plazoHasta: null, detalle: `${accion} ${condicion} ${nivel} (ficticia)` });
const prohibe = (inst: string, accion: "NO_VENDER" | "NO_COMPRAR"): DatosRegla => ({ instrumentoId: inst, condicion: "NINGUNA", nivel: null, accion, cantidad: null, plazoHasta: null, detalle: "Mi plan: prohibición" });
let n = 0;
/** Una especie nueva con sus reglas sembradas (se copia lo vigente): cada prueba usa la suya. */
async function sembrar(extra: (id: string) => DatosRegla[]): Promise<{ id: string; hoy: Date }> {
  const id = (await db.instrumento.create({ data: { tipo: "ACCION", nemotecnico: `MPH${corrida.toUpperCase()}${n++}`, nombre: "Acción ficticia de H1" } })).id;
  const previa = await ultima();
  const hoy = hoyDe(16);
  const copiadas = await leerReglasDeVersion(db, previa.id);
  const v = await crearVersionPlan(db, { vigenteDesde: hoy, motivo: "Siembra ficticia de H1", autorId: duenoId, reglas: [...copiadas, ...extra(id)] }, { hoy, ultimaEsperada: previa.version });
  creadas.push(v.id);
  return { id, hoy };
}
const estado = async (id: string, lado: "VENDER" | "COMPRAR", precio: string, hoy: Date) => {
  const reglas = await db.reglaPlan.findMany({ where: { planVersionId: (await ultima()).id } });
  return estadoDelPlan({ reglasAfectadas: [] } as never, reglas as never, { instrumentoId: id, lado, cantidad: 10n, precioLimite: new Prisma.Decimal(precio) } as never, hoy).estado;
};
const releer = async (id: string, hoy: Date) => leerEspecie(id, await leerReglasDeVersion(db, (await ultima()).id), hoy);


beforeAll(async () => {
  const nombre = (await db.$queryRaw<{ db: string }[]>`SELECT current_database() AS db`)[0]?.db ?? "";
  if (!nombre.endsWith("_test")) throw new Error(`Se negó a correr sobre «${nombre}»: solo bases *_test`);
  process.env.AUTH_SECRET = SECRETO;
  vi.stubEnv("NODE_ENV", "development");
  const dueno = await cuenta("DUENO");
  duenoId = dueno.id;
  tokenDueno = await firmarToken({ sub: dueno.id, sesionVersion: 1 }, CLAVE, Date.now());
  familiaId = (await cuenta("FAMILIA")).id;
  tokenFamilia = await firmarToken({ sub: familiaId, sesionVersion: 1 }, CLAVE, Date.now());
  instA = (await db.instrumento.create({ data: { tipo: "ACCION", nemotecnico: `MPA${corrida.toUpperCase()}`, nombre: "Acción ficticia A de Mi plan" } })).id;
  instB = (await db.instrumento.create({ data: { tipo: "ACCION", nemotecnico: `MPB${corrida.toUpperCase()}`, nombre: "Acción ficticia B de Mi plan" } })).id;
  const ult = await db.planVersion.findFirst({ orderBy: { version: "desc" } });
  if (ult && ult.vigenteDesde >= base) base = sumarDias(ult.vigenteDesde, 1);
  const creada = await crearVersionPlan(
    db,
    {
      vigenteDesde: base,
      motivo: "Plan ficticio de la prueba de Mi plan",
      autorId: duenoId,
      reglas: [
        { instrumentoId: instA, condicion: "NINGUNA", nivel: null, accion: "NO_ACTUAR", cantidad: null, plazoHasta: null, detalle: "No tocar — ficticio" },
        { instrumentoId: instA, condicion: "MONTO_ORDEN_BAJO", nivel: "50000", accion: "NO_ACTUAR", cantidad: null, plazoHasta: null, detalle: "mínimo propio de la especie (ficticio)" },
        { instrumentoId: instB, condicion: "NINGUNA", nivel: null, accion: "NO_VENDER", cantidad: null, plazoHasta: null, detalle: "Mi plan: no vender." },
        { instrumentoId: instB, condicion: "NINGUNA", nivel: null, accion: "NO_COMPRAR", cantidad: null, plazoHasta: sumarDias(base, 5), detalle: "Mi plan: no comprar." },
        { instrumentoId: null, condicion: "MONTO_ORDEN_BAJO", nivel: "100000", accion: "NO_ACTUAR", cantidad: null, plazoHasta: null, detalle: "Mínimo por orden: $ 100.000" },
      ],
    },
    { hoy: base },
  );
  const reglaA = await db.reglaPlan.findFirstOrThrow({ where: { planVersionId: creada.id, instrumentoId: instA, accion: "NO_ACTUAR", condicion: "NINGUNA" } });
  v0 = { id: creada.id, version: creada.version, reglaA: reglaA.id };
});

afterAll(async () => {
  await limpiarPlan(db, creadas);
  vi.unstubAllEnvs();
  await db.$disconnect();
});

describe("guardarMiPlan · por especie", () => {
  it("cambia solo la especie elegida; copia lo demás, quita lo vencido y deja intacta la versión vieja", async () => {
    const vieja = await reglasDe(v0.id);
    const hoy = hoyDe(10);
    const creada = await guardar(db, duenoId, porEspecie(v0.version, fila({ comprar: "NO", vender: "SOLO_SI", soloSi: { tipo: "PRECIO", sentido: "BAJO", nivel: "1250.5", cantidad: "300" }, hasta: iso(hoyDe(40)), nota: "revisar en junio" })), { hoy });
    expect(creada.version).toBe(v0.version + 1);
    const v = await db.planVersion.findUniqueOrThrow({ where: { version: creada.version } });
    expect([iso(v.vigenteDesde), v.aprobadaPorId, v.motivo.startsWith("Mi plan: ")]).toEqual([iso(hoy), duenoId, true]);
    expect(await reglasDe(v.id)).toEqual(
      ordenar([
        ["A", "NO_TOCAR", "NINGUNA", null, iso(hoyDe(40)), "Mi plan: no comprar ni vender."],
        ["A", "VENDER", "CIERRE_BAJO", "1250.5", iso(hoyDe(40)), "Vender si el precio de su orden es menor o igual que $ 1.250,5: 300 acciones."],
        ["A", "NO_ACTUAR", "LIBRE", null, null, "revisar en junio"],
        ["A", "NO_ACTUAR", "MONTO_ORDEN_BAJO", "50000", null, "mínimo propio de la especie (ficticio)"],
        ["B", "NO_VENDER", "NINGUNA", null, null, "Mi plan: no vender."],
        [null, "NO_ACTUAR", "MONTO_ORDEN_BAJO", "100000", null, "Mínimo por orden: $ 100.000"],
      ]),
    );
    // La vieja no cambió: su «No tocar» y la regla de B que vencía siguen ahí.
    expect(await reglasDe(v0.id)).toEqual(vieja);
    expect(vieja).toHaveLength(5);
  });

  it("409 PLAN_CAMBIO con la versión base vieja, y no escribe nada", async () => {
    const antes = await huella();
    const e = await captura(guardarMiPlan(db, duenoId, porEspecie(v0.version, fila({ nota: "otra pestaña" })), { hoy: hoyDe(11) }));
    expect(e?.codigo).toBe("PLAN_CAMBIO");
    expect(await huella()).toEqual(antes);
  });

  it("una fila «por definir» se rechaza con su campo y no escribe nada", async () => {
    const antes = await huella();
    const e = await captura(guardarMiPlan(db, duenoId, porEspecie((await ultima()).version, fila({ comprar: null, hastaPorDefinir: true })), { hoy: hoyDe(11) }));
    expect(e?.codigo).toBe("DATOS_INVALIDOS");
    expect(e?.errores.map((x) => `${x.campo}:${x.codigo}`)).toEqual(["filas[0].comprar:FILA_POR_DEFINIR", "filas[0].hasta:FILA_POR_DEFINIR"]);
    expect(await huella()).toEqual(antes);
  });

  it("B5 · un «Hasta» viejo sin «No» ni «solo si» no rechaza la fila (no rige nada)", async () => {
    const hoy = hoyDe(11);
    const e = await captura(guardar(db, duenoId, porEspecie((await ultima()).version, fila({ especieId: instB, comprar: "SI", vender: "NO", hasta: iso(sumarDias(hoy, -3)), nota: "con fecha vieja" })), { hoy }));
    expect(e?.errores.map((x) => `${x.campo}:${x.codigo}`)).toEqual(["filas[0].hasta:PLAZO_ANTES_DE_LA_VIGENCIA"]);
    await guardar(db, duenoId, porEspecie((await ultima()).version, fila({ especieId: instB, comprar: "SI", vender: "SI", hasta: iso(sumarDias(hoy, -3)), nota: "sin prohibición" })), { hoy });
    const reglas = await reglasDe((await ultima()).id);
    expect(reglas.filter((r) => r[0] === "B").map((r) => r.slice(1))).toEqual([["NO_ACTUAR", "LIBRE", null, null, "sin prohibición"]]);
  });

  it("una especie que no existe, 404; y quien no es el dueño, AUTOR_NO_AUTORIZADO sin leer ni escribir", async () => {
    const antes = await huella();
    const v = (await ultima()).version;
    expect((await captura(guardarMiPlan(db, duenoId, porEspecie(v, fila({ especieId: "no-existe-ficticia" })), { hoy: hoyDe(11) })))?.codigo).toBe("INSTRUMENTO_INEXISTENTE");
    expect((await captura(guardarMiPlan(db, familiaId, porEspecie(v, fila()), { hoy: hoyDe(11) })))?.codigo).toBe("AUTOR_NO_AUTORIZADO");
    expect(await huella()).toEqual(antes);
  });

  it("una decisión vieja sigue atada a su versión y a su regla", async () => {
    const d = await registrarDecision(db, { fechaDecision: base, instrumentoId: instA, accion: "NO_ACTUAR", cantidad: 10n, reglaId: v0.reglaA, motivo: "Decisión ficticia sobre la versión vieja", autorId: duenoId }, { hoy: base });
    expect(d.planVersionId).toBe(v0.id);
    await guardar(db, duenoId, porEspecie((await ultima()).version, fila({ vender: "NO" })), { hoy: hoyDe(12) });
    const despues = await db.decision.findUniqueOrThrow({ where: { id: d.id }, select: { planVersionId: true, reglaId: true } });
    expect(despues).toEqual({ planVersionId: v0.id, reglaId: v0.reglaA });
  });
});

describe("guardarMiPlan · generales", () => {
  it("guarda el mínimo, las excepciones y «sin tope»; las especies quedan como estaban", async () => {
    const previa = await ultima();
    const delaEspecie = (await reglasDe(previa.id)).filter((r) => r[0] !== null);
    const creada = await guardar(db, duenoId, { versionBase: previa.version, especie: null, filas: [], generales: { minimo: "120000", excepciones: ["una venta total"], sinTopeDePeso: true } }, { hoy: hoyDe(13) });
    const nueva = await reglasDe((await db.planVersion.findUniqueOrThrow({ where: { version: creada.version } })).id);
    expect(nueva.filter((r) => r[0] !== null)).toEqual(delaEspecie);
    expect(ordenar(nueva.filter((r) => r[0] === null).map((r) => [r[1]!, r[2]!, r[3]!, r[5]!]))).toEqual(
      ordenar([
        ["NO_ACTUAR", "LIBRE", null, "Excepción al mínimo: una venta total"],
        ["NO_ACTUAR", "MONTO_ORDEN_BAJO", "120000", "Mínimo por orden: $ 120.000"],
        ["NO_ACTUAR", "LIBRE", null, "Sin tope de peso por especie."],
      ]),
    );
    expect((await db.planVersion.findUniqueOrThrow({ where: { version: creada.version } })).motivo).toBe("Mi plan: reglas generales");
  });
});

describe("guardarMiPlan · H1 · una regla conservada no anula el «No» ni el «solo si» de la fila", () => {
  it("venta: con VENDER·CIERRE_SOBRE 1200 conservada, «Vender: No» da PLAN_PROHIBE a una venta a 1300; y al releer la fila dice No", async () => {
    const { id, hoy } = await sembrar((i) => [cond(i, "VENDER", "CIERRE_SOBRE", "1200", 50n)]);
    expect(await estado(id, "VENDER", "1300", hoy)).toBe("EN_REGLA");
    expect((await releer(id, hoy)).fila).toMatchObject({ comprar: "SI", vender: "SI" });
    await guardar(db, duenoId, porEspecie((await ultima()).version, fila({ especieId: id, vender: "NO" })), { hoy });
    expect(await estado(id, "VENDER", "1300", hoy)).toBe("PLAN_PROHIBE");
    const l = await releer(id, hoy);
    expect(l.fila).toMatchObject({ comprar: "SI", vender: "NO", soloSi: null });
    expect(l.conservadas).toEqual([]);
  });

  it("compra: con COMPRAR·CIERRE_BAJO 480 conservada, «Comprar: No» da PLAN_PROHIBE a una compra a 400", async () => {
    const { id, hoy } = await sembrar((i) => [cond(i, "COMPRAR", "CIERRE_BAJO", "480")]);
    expect(await estado(id, "COMPRAR", "400", hoy)).toBe("EN_REGLA");
    await guardar(db, duenoId, porEspecie((await ultima()).version, fila({ especieId: id, comprar: "NO" })), { hoy });
    expect(await estado(id, "COMPRAR", "400", hoy)).toBe("PLAN_PROHIBE");
    expect((await releer(id, hoy)).fila).toMatchObject({ comprar: "NO", vender: "SI" });
  });

  it("una condicional vieja y la nueva no conviven: queda la que el dueño guardó y al releer la fila la muestra", async () => {
    const { id, hoy } = await sembrar((i) => [cond(i, "VENDER", "CIERRE_SOBRE", "1200", 50n)]);
    const nueva = fila({ especieId: id, vender: "SOLO_SI", soloSi: { tipo: "PRECIO", sentido: "SOBRE", nivel: "1300", cantidad: null } });
    await guardar(db, duenoId, porEspecie((await ultima()).version, nueva), { hoy });
    const reglas = (await leerReglasDeVersion(db, (await ultima()).id)).filter((r) => r.instrumentoId === id);
    expect(reglas.map((r) => `${r.accion}|${r.condicion}|${r.nivel}`).sort()).toEqual(["NO_VENDER|NINGUNA|null", "VENDER|CIERRE_SOBRE|1300"]);
    expect((await releer(id, hoy)).fila).toMatchObject({ vender: "SOLO_SI", soloSi: { tipo: "PRECIO", sentido: "SOBRE", nivel: "1300", cantidad: null } });
    expect(await estado(id, "VENDER", "1250", hoy)).toBe("PLAN_PROHIBE");
  });

  it("«Se quita»: lo que dice la pantalla (reglasQueSeQuitan) es exactamente lo que el servidor deja de escribir", async () => {
    const { id, hoy } = await sembrar((i) => [prohibe(i, "NO_VENDER"), cond(i, "VENDER", "CIERRE_SOBRE", "1200", 50n)]);
    const previa = await ultima();
    const vigentes = await leerReglasDeVersion(db, previa.id);
    const nueva = fila({ especieId: id, vender: "NO" });
    const dicho = reglasQueSeQuitan(id, vigentes, hoy, nueva).map((r) => r.detalle);
    expect(dicho).toHaveLength(1);
    const creada = await guardar(db, duenoId, porEspecie(previa.version, nueva), { hoy });
    const despues = await leerReglasDeVersion(db, creada.id);
    const borradas = vigentes.filter((r) => r.instrumentoId === id && !despues.some((d) => d.instrumentoId === id && d.accion === r.accion && d.condicion === r.condicion && d.nivel === r.nivel));
    expect(borradas.map((r) => r.detalle)).toEqual(dicho);
    // Lo que no se dijo no se tocó: las demás especies quedan como estaban.
    expect(despues.filter((d) => d.instrumentoId !== id).length).toBe(vigentes.filter((r) => r.instrumentoId !== id).length);
  });

  it("«Empieza a frenar»: lo que dice la línea es el cambio real de estadoDelPlan (EN_REGLA → PLAN_PROHIBE) en ese lado", async () => {
    const noActuar = (i: string, detalle: string): DatosRegla => ({ instrumentoId: i, condicion: "NINGUNA", nivel: null, accion: "NO_ACTUAR", cantidad: null, plazoHasta: null, detalle });
    const casos: ReadonlyArray<readonly [string, Partial<FilaEspecie>, string[]]> = [
      ["Mantener hasta su dividendo (ficticio)", { vender: "NO" }, ["VENTA"]],
      ["No tocar — ficticio", { comprar: "NO", vender: "NO" }, ["COMPRA", "VENTA"]],
      ["No tocar — ficticio", {}, []],
    ];
    for (const [texto, cambios, esperado] of casos) {
      const { id, hoy } = await sembrar((i) => [noActuar(i, texto)]);
      const previa = await ultima();
      const vigentes = await leerReglasDeVersion(db, previa.id);
      const nueva = fila({ especieId: id, ...cambios });
      const dicho = ladosQueEmpiezanAFrenar(id, vigentes, hoy, nueva);
      expect(dicho).toEqual(esperado);
      const antes = { COMPRAR: await estado(id, "COMPRAR", "100", hoy), VENDER: await estado(id, "VENDER", "100", hoy) };
      expect(antes).toEqual({ COMPRAR: "EN_REGLA", VENDER: "EN_REGLA" });
      await guardar(db, duenoId, porEspecie(previa.version, nueva), { hoy });
      const despues = { COMPRAR: await estado(id, "COMPRAR", "100", hoy), VENDER: await estado(id, "VENDER", "100", hoy) };
      const reales = (["COMPRAR", "VENDER"] as const).filter((l) => despues[l] === "PLAN_PROHIBE").map((l) => (l === "COMPRAR" ? "COMPRA" : "VENTA"));
      expect(reales).toEqual(dicho);
    }
  });

  it("dos condicionales distintas del mismo lado: la especie es de solo lectura, guardarla sola da ESPECIE_SOLO_TECNICO y no escribe nada", async () => {
    const { id, hoy } = await sembrar((i) => [prohibe(i, "NO_VENDER"), cond(i, "VENDER", "CIERRE_SOBRE", "1200", 50n), cond(i, "VENDER", "CIERRE_BAJO", "900")]);
    const antes = await huella();
    for (const f of [fila({ especieId: id, vender: "NO" }), fila({ especieId: id, vender: "SOLO_SI", soloSi: { tipo: "PRECIO", sentido: "SOBRE", nivel: "1300", cantidad: null } })]) {
      const e = await captura(guardarMiPlan(db, duenoId, porEspecie((await ultima()).version, f), { hoy }));
      expect([e?.codigo, e?.errores.map((x) => `${x.campo}:${x.codigo}`)]).toEqual(["ESPECIE_SOLO_TECNICO", ["filas[0]:ESPECIE_SOLO_TECNICO"]]);
    }
    expect(await huella()).toEqual(antes);
  });
});

describe("guardarMiPlan · «Guardar todo»: UNA versión con todas las filas y los generales", () => {
  const todo = (versionBase: number, filas: FilaEspecie[], generales = { minimo: "130000", excepciones: ["una venta total"], sinTopeDePeso: false }): PedidoMiPlan => ({ versionBase, especie: null, filas, generales });
  const deEspecie = async (id: string, planVersionId: string) => (await reglasDe(planVersionId)).filter((r) => r[0] === id);

  it("un clic crea UNA versión con las N reglas esperadas; lo conservado queda intacto y lo demás no se toca", async () => {
    const a = await sembrar((i) => [{ instrumentoId: i, condicion: "MONTO_ORDEN_BAJO", nivel: "50000", accion: "NO_ACTUAR", cantidad: null, plazoHasta: null, detalle: "mínimo propio (ficticio)" }, cond(i, "VENDER", "CIERRE_SOBRE", "1200", 50n)]);
    const b = await sembrar((i) => [prohibe(i, "NO_COMPRAR")]);
    const previa = await ultima();
    const antes = [await db.planVersion.count(), await db.reglaPlan.count()];
    const otras = (await reglasDe(previa.id)).filter((r) => r[0] !== a.id && r[0] !== b.id && r[0] !== null);
    const creada = await guardar(db, duenoId, todo(previa.version, [
      fila({ especieId: a.id, comprar: "NO", vender: "SOLO_SI", soloSi: { tipo: "PRECIO", sentido: "BAJO", nivel: "900", cantidad: null }, nota: "validado" }),
      fila({ especieId: b.id, comprar: "SI", vender: "NO", hasta: iso(hoyDe(40)) }),
    ]), { hoy: a.hoy });
    expect(await db.planVersion.count()).toBe(antes[0]! + 1);
    expect((await db.planVersion.findUniqueOrThrow({ where: { version: creada.version } })).motivo).toBe("Mi plan: validación completa");
    const nueva = await db.planVersion.findUniqueOrThrow({ where: { version: creada.version } });
    expect(await deEspecie(a.id, nueva.id)).toEqual(ordenar([
      [a.id, "NO_TOCAR", "NINGUNA", null, null, "Mi plan: no comprar ni vender."],
      [a.id, "VENDER", "CIERRE_BAJO", "900", null, "Vender si el precio de su orden es menor o igual que $ 900: todas."],
      [a.id, "NO_ACTUAR", "LIBRE", null, null, "validado"],
      [a.id, "NO_ACTUAR", "MONTO_ORDEN_BAJO", "50000", null, "mínimo propio (ficticio)"],
    ]));
    expect(await deEspecie(b.id, nueva.id)).toEqual([[b.id, "NO_VENDER", "NINGUNA", null, iso(hoyDe(40)), "Mi plan: no vender."]]);
    expect((await reglasDe(nueva.id)).filter((r) => r[0] !== a.id && r[0] !== b.id && r[0] !== null)).toEqual(otras);
    expect(ordenar((await reglasDe(nueva.id)).filter((r) => r[0] === null).map((r) => [r[1]!, r[2]!, r[3]!, r[5]!]))).toEqual(
      ordenar([["NO_ACTUAR", "MONTO_ORDEN_BAJO", "130000", "Mínimo por orden: $ 130.000"], ["NO_ACTUAR", "LIBRE", null, "Excepción al mínimo: una venta total"]]),
    );
  });

  it("una fila «por definir» y una versión base vieja rechazan TODO y no escriben nada", async () => {
    const a = await sembrar(() => []);
    const d = await sembrar(() => []);
    const v = (await ultima()).version;
    const antes = await huella();
    const porDefinir = await captura(guardarMiPlan(db, duenoId, todo(v, [fila({ especieId: a.id, vender: "NO" }), fila({ especieId: d.id, comprar: null })]), { hoy: a.hoy }));
    expect(porDefinir?.errores.map((x) => `${x.campo}:${x.codigo}`)).toEqual(["filas[1].comprar:FILA_POR_DEFINIR"]);
    expect((await captura(guardarMiPlan(db, duenoId, todo(v - 1, [fila({ especieId: a.id })]), { hoy: a.hoy })))?.codigo).toBe("PLAN_CAMBIO");
    expect((await captura(guardarMiPlan(db, duenoId, todo(v, [fila({ especieId: "no-existe-ficticia" })]), { hoy: a.hoy })))?.codigo).toBe("INSTRUMENTO_INEXISTENTE");
    expect(await huella()).toEqual(antes);
  });

  it("una especie de solo lectura queda IDÉNTICA en «Guardar todo» (mismo conjunto y mismo veredicto) y la otra fila sí se guarda", async () => {
    const c = await sembrar((i) => [prohibe(i, "NO_VENDER"), cond(i, "VENDER", "CIERRE_SOBRE", "1200", 50n), cond(i, "VENDER", "CIERRE_BAJO", "900")]);
    const d = await sembrar(() => []);
    const previa = await ultima();
    const antes = await deEspecie(c.id, previa.id);
    const veredictoAntes = [await estado(c.id, "VENDER", "1300", c.hoy), await estado(c.id, "VENDER", "1000", c.hoy), await estado(c.id, "VENDER", "500", c.hoy)];
    const creada = await guardar(db, duenoId, todo(previa.version, [fila({ especieId: c.id, vender: "NO" }), fila({ especieId: d.id, comprar: "NO" })]), { hoy: c.hoy });
    expect(await deEspecie(c.id, creada.id)).toEqual(antes);
    expect([await estado(c.id, "VENDER", "1300", c.hoy), await estado(c.id, "VENDER", "1000", c.hoy), await estado(c.id, "VENDER", "500", c.hoy)]).toEqual(veredictoAntes);
    expect(await deEspecie(d.id, creada.id)).toEqual([[d.id, "NO_COMPRAR", "NINGUNA", null, null, "Mi plan: no comprar."]]);
  });

  it("por la ruta: un POST crea una sola versión (201) y la familia recibe 403", async () => {
    const previa = await ultima();
    const a = await sembrar(() => []);
    const base = (await ultima()).version;
    const ahora = new Date(sumarDias((await ultima()).vigenteDesde, 1).getTime() + 15 * 3_600_000);
    const antes = (await db.planVersion.count());
    vi.useFakeTimers({ toFake: ["Date"], now: ahora });
    try {
      const token = await firmarToken({ sub: duenoId, sesionVersion: 1 }, CLAVE, Date.now());
      const cuerpo = { versionBase: base, especie: null, filas: [{ especie: a.id, comprar: "NO", vender: "SI", soloSi: null, hasta: "", hastaPorDefinir: false, nota: "" }], generales: { minimo: "", excepciones: [], sinTopeDePeso: true } };
      const familia = await firmarToken({ sub: familiaId, sesionVersion: 1 }, CLAVE, Date.now());
      expect((await postMiPlan(pedidoHttp(cuerpo, familia))).status).toBe(403);
      expect(await db.planVersion.count()).toBe(antes);
      const r = await postMiPlan(pedidoHttp(cuerpo, token));
      expect([r.status, await r.json()]).toEqual([201, { version: base + 1 }]);
      creadas.push((await db.planVersion.findUniqueOrThrow({ where: { version: base + 1 } })).id);
      expect(await db.planVersion.count()).toBe(antes + 1);
    } finally {
      vi.useRealTimers();
    }
    expect(previa.version).toBeLessThan(base + 1);
  });
});

describe("guardarMiPlan · una versión programada bloquea el guardado", () => {
  it("PLAN_PROGRAMADO (409) y no escribe nada", async () => {
    const previa = await ultima();
    const programada = await crearVersionPlan(db, { vigenteDesde: hoyDe(20), motivo: "Programada ficticia", autorId: duenoId, reglas: [{ instrumentoId: instB, condicion: "NINGUNA", nivel: null, accion: "NO_VENDER", cantidad: null, plazoHasta: null, detalle: "Mi plan: no vender." }] }, { hoy: hoyDe(14), ultimaEsperada: previa.version });
    creadas.push(programada.id);
    const antes = await huella();
    const e = await captura(guardarMiPlan(db, duenoId, porEspecie(programada.version, fila({ nota: "no debe guardarse" })), { hoy: hoyDe(15) }));
    expect(e?.codigo).toBe("PLAN_PROGRAMADO");
    expect(await huella()).toEqual(antes);
  });
});

describe("POST /api/plan/mi-plan · la ruta", () => {
  const cuerpo = (versionBase: number, f: Record<string, unknown> = {}) => ({
    versionBase,
    especie: instA,
    filas: [{ comprar: "SI", vender: "NO", soloSi: null, hasta: "", hastaPorDefinir: false, nota: "desde la ruta", ...f }],
    generales: null,
  });

  it("la familia: 403 «Solo lectura», sin caché, y la base no cambia", async () => {
    const antes = await huella();
    const r = await postMiPlan(pedidoHttp(cuerpo((await ultima()).version), tokenFamilia));
    expect(r.status).toBe(403);
    expect(r.headers.get("cache-control")).toBe("no-store");
    expect(await r.json()).toEqual({ error: MENSAJE_SOLO_LECTURA });
    expect(await huella()).toEqual(antes);
  });

  it("sin sesión, 401; con un Origin ajeno, 403 antes de mirar la sesión; la base no cambia", async () => {
    const antes = await huella();
    expect((await postMiPlan(pedidoHttp(cuerpo(1), null))).status).toBe(401);
    expect((await postMiPlan(pedidoHttp(cuerpo(1), tokenDueno, "https://otro.ejemplo.invalid"))).status).toBe(403);
    expect(await huella()).toEqual(antes);
  });

  it("datos malos: 400 con el campo y el código, nunca el valor; la base no cambia", async () => {
    const antes = await huella();
    const r = await postMiPlan(pedidoHttp(cuerpo((await ultima()).version, { vender: "SOLO_SI", soloSi: { tipo: "PRECIO", sentido: "BAJO", nivel: "1.5", cantidad: "" } }), tokenDueno));
    expect(r.status).toBe(400);
    const json = await r.json();
    expect(json.campos).toEqual([{ campo: "filas[0].soloSi.nivel", codigo: "NIVEL_NO_RECONOCIDO" }]);
    expect(JSON.stringify(json)).not.toContain("1.5");
    const porDefinir = await postMiPlan(pedidoHttp(cuerpo((await ultima()).version, { comprar: null }), tokenDueno));
    expect(porDefinir.status).toBe(400);
    expect((await porDefinir.json()).campos).toEqual([{ campo: "filas[0].comprar", codigo: "FILA_POR_DEFINIR" }]);
    expect(await huella()).toEqual(antes);
  });

  it("el dueño guarda (201 con el número de la versión); con la base vieja, 409 PLAN_CAMBIO", async () => {
    // La ruta usa el reloj del servidor: se fija el día después de la última versión (la cadena del plan ya pasó por hoy).
    const previa = await ultima();
    const ahora = new Date(sumarDias(previa.vigenteDesde, 1).getTime() + 15 * 3_600_000);
    vi.useFakeTimers({ toFake: ["Date"], now: ahora });
    try {
      const token = await firmarToken({ sub: duenoId, sesionVersion: 1 }, CLAVE, Date.now());
      const r = await postMiPlan(pedidoHttp(cuerpo(previa.version), token));
      expect(r.status).toBe(201);
      expect(await r.json()).toEqual({ version: previa.version + 1 });
      const nueva = await db.planVersion.findUniqueOrThrow({ where: { version: previa.version + 1 } });
      creadas.push(nueva.id);
      expect([nueva.aprobadaPorId, iso(nueva.vigenteDesde)]).toEqual([duenoId, iso(sumarDias(previa.vigenteDesde, 1))]);
      const vieja = await postMiPlan(pedidoHttp(cuerpo(previa.version), token));
      expect(vieja.status).toBe(409);
      expect(await vieja.json()).toMatchObject({ codigo: "PLAN_CAMBIO" });
    } finally {
      vi.useRealTimers();
    }
  });
});
