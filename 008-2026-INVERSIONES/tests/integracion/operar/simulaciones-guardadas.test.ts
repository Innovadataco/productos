// D-038 R5 · «Simular» del dueño guarda en la MISMA transacción, contra la base de PRUEBAS (criterios 2 a 6 de la spec). Sembrado como
// tests/integracion/simulador-costo-con-comision.test.ts: una especie ficticia con órdenes de dic-2027 y 420 cierres de 2019-2020, y un plan de 2027
// con reglas de CIERRE y de MONTO_ORDEN_BAJO. Todo se busca por el nemotécnico y los usuarios de ESTA corrida.
// La tabla no admite DELETE ni TRUNCATE (ni salida en el disparador): las filas de esta prueba se quedan; la base de integración se recrea por corrida
// y la FK de usuario es RESTRICT, así que los usuarios que dejaron filas tampoco se borran. Sí se limpian la especie y el plan sembrados.
//  2. dos «Simular» seguidos dan n y n+1.
//  3. si la escritura falla (un guardar que lanza, o un rol sin INSERT), NO queda fila, no hay número y no hay resultado.
//  4. (D-039 fase 1, letras A, D y G) la caja es SIEMPRE la certificada (el saldo escrito se rechaza con 400 y no deja fila) y el plan NO entra a lo que se guarda del
//     dueño: ni reglas, ni «Su plan dice», ni veredicto, ni la frase del plan del análisis. Control positivo: la familia, con el mismo plan, SÍ recibe sus reglas.
//  5. la fila trae las entradas, el precio usado con su fuente y sus horas de la base, las versiones, las dos pestañas, la semilla y la huella (recalculada = guardada).
//  6. la familia simula sin dejar fila.
import { Prisma, type PrismaClient } from "@prisma/client";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const sesion = vi.hoisted(() => ({ actual: null as unknown }));
const forzar = vi.hoisted(() => ({ falla: false }));
vi.mock("@/auth/sesion", () => ({ exigirSesionApi: async () => sesion.actual, exigirDuenoApi: async () => sesion.actual }));
vi.mock("@/lib/db", async () => {
  const { PrismaClient: Cliente } = await import("@prisma/client");
  return { db: new Cliente() };
});
vi.mock("@/operar/guardadas/guardar", async (importar) => {
  const real = await importar<typeof import("@/operar/guardadas/guardar")>();
  return { ...real, insertarSimulacion: (...a: Parameters<typeof real.insertarSimulacion>) => (forzar.falla ? Promise.reject(new Error("DETAIL: falla forzada con el saldo 777")) : real.insertarSimulacion(...a)) };
});

import { POST as simular } from "@/app/api/operar/simular/route";
import { db } from "@/lib/db";
import { ORIGENES_DESARROLLO } from "@/auth/origen";
import { esVistaDueno, type RespuestaSimulacion } from "@/app/operar/tipos-simulador";
import { reiniciarTurnoParaPruebas } from "@/app/proyecciones/turno";
import { importarArchivoTrii } from "@/importacion/trii/importar";
import { construirLotes } from "@/lotes/construir";
import { leerPedidoSimulacion } from "@/operar/pantalla/entrada";
import { reiniciarFrecuenciaSimulador } from "@/operar/pantalla/frecuencia";
import { clavesDelPlanEn } from "@/operar/guardadas/claves-del-plan";
import { clavesDelDueno, clavesDelPortafolioEn } from "@/operar/guardadas/claves-del-portafolio";
import { huellaSimulacion } from "@/operar/guardadas/huella";
import { GuardadoIncierto, simularYGuardar } from "@/operar/guardadas/simular-y-guardar";
import { limpiarEspecies } from "../apoyo/limpiar-especies";
import { MAX_ELEMENTOS, MAX_NODOS, MAX_PROFUNDIDAD } from "@/operar/guardadas/claves-del-portafolio";
import { filaDeLaBase, medidaDelArbol } from "../apoyo/fila-del-detector";
import { OPCIONES_FILA_DUENO, OPCIONES_HTTP_DUENO } from "../../unit/operar/apoyo/esquema-dueno";
import { limpiarPlan } from "../apoyo/limpiar-plan";
import { exigirBaseDePruebas } from "../apoyo/base-de-pruebas";
import { conRolSimulaciones } from "../apoyo/rol-simulaciones";

const corrida = Date.now().toString(36).toUpperCase().slice(-5);
const NEMO = `SG${corrida}`;
const DIA_MS = 86_400_000;
const D = (v: Prisma.Decimal.Value) => new Prisma.Decimal(v);
const ORD = "Fecha y hora,Símbolo de la acción,Tipo de orden,Estado,Acciones completadas,Acciones pendientes,Precio por acción,Total invertido,Valor comisión,Total estimado\n";
const AHORA = new Date("2027-12-31T15:00:00Z");
const ORIGEN = ORIGENES_DESARROLLO[0]!;
const NO_SE_GUARDO = "La simulación no se guardó. Intente de nuevo.";
const NIVEL_MONTO = "10000";
const NIVEL_CIERRE = "1000";

let duenoId = "";
let familiaId = "";
let instrumentoId = "";
let cargaId = "";
let planId = "";
const usuarios: string[] = [];

let contador = 0;
async function usuarioNuevo(etiqueta: string, rol: "DUENO" | "FAMILIA" = "DUENO"): Promise<string> {
  contador += 1;
  const id = (await db.usuario.create({ data: { email: `${etiqueta}-${contador}-sg-${corrida}@ejemplo.invalid`, rol } })).id;
  usuarios.push(id);
  return id;
}
const filasDe = (usuarioId: string) => db.simulacionGuardada.findMany({ where: { usuarioId }, orderBy: { numero: "asc" } });
const total = () => db.simulacionGuardada.count();
/** La secuencia del número, en texto (sin pelear con BigInt). `is_called` falso: todavía no se ha usado ningún número. */
const secuencia = async () => (await db.$queryRaw<{ ultimo: string; usada: boolean }[]>`SELECT last_value::text AS ultimo, is_called AS usada FROM simulacion_guardada_numero_seq`)[0]!;
/** Cuántos números ha entregado la secuencia: 0 si no se ha usado, y `last_value` si sí. */
const numerosUsados = async (): Promise<bigint> => {
  const { ultimo, usada } = await secuencia();
  return usada ? BigInt(ultimo) : 0n;
};

type Cuerpo = Record<string, string>;
const cuerpo = (cambios: Cuerpo = {}): Cuerpo => ({ instrumentoId, lado: "COMPRAR", cantidad: "10", precioLimite: "1.000", comisionista: "TRII", saldoComisionista: "", precioActual: "", ...cambios });
function pedidoDe(cambios: Cuerpo = {}) {
  const leido = leerPedidoSimulacion(cuerpo(cambios));
  if (leido === null || !leido.ok) throw new Error("el pedido de la prueba no se leyó");
  return leido.valor;
}
const peticion = (c: Cuerpo, origen = ORIGEN) =>
  new Request(`${ORIGEN}/api/operar/simular`, { method: "POST", headers: { "content-type": "application/json", origin: origen }, body: JSON.stringify(c) });
const comoDueno = (id: string) => (sesion.actual = { ok: true, usuario: { id, email: `dueno@ejemplo.invalid`, rol: "DUENO" } });
const comoFamilia = (id: string) => (sesion.actual = { ok: true, usuario: { id, email: `familia@ejemplo.invalid`, rol: "FAMILIA" } });

type Ok = Extract<RespuestaSimulacion, { readonly ok: true }>;
/** La decisión que se CALCULÓ: la que fue a la pantalla o, si no cupo en el tope de tamaño (D8), la que quedó guardada como no enviada. */
/** Guarda `esVistaDueno`: la vista de la familia no trae `decision` ni `condiciones`; si llega esa, la prueba cae. */
const vistaDueno = (r: Ok) => {
  if (!esVistaDueno(r.vista)) throw new Error("La respuesta no trae la vista del dueño");
  return r.vista;
};
const decisionCalculadaDe = (r: Ok, resultado: unknown): unknown => (resultado as { decisionNoEnviada: unknown }).decisionNoEnviada ?? vistaDueno(r).decision;
const ok = (r: RespuestaSimulacion): Ok => {
  if (!r.ok) throw new Error(`se esperaba una simulación válida y llegó: ${r.errores.join(" | ")}`);
  return r;
};

beforeAll(async () => {
  await exigirBaseDePruebas(db);
  const base = (await db.$queryRaw<{ db: string }[]>`SELECT current_database() AS db`)[0]?.db ?? "";
  if (!base.endsWith("_test")) throw new Error(`Se negó a correr sobre «${base}»`);
  duenoId = await usuarioNuevo("dueno");
  familiaId = await usuarioNuevo("familia", "FAMILIA");
  const filas = [
    `"14 dic 2027, 10:00 a. m.",${NEMO},Compra,Aprobado,100,0,1000.0,100000.0,150.0,100150.0`,
    `"15 dic 2027, 10:00 a. m.",${NEMO},Compra,Aprobado,50,0,1200.0,60000.0,90.0,60090.0`,
  ];
  const carga = await importarArchivoTrii(db, { nombreArchivo: "sg.ficticio.csv", contenido: new TextEncoder().encode(ORD + filas.join("\n") + "\n"), usuarioId: duenoId });
  cargaId = carga.cargaId;
  await construirLotes(db);
  instrumentoId = (await db.instrumento.findFirstOrThrow({ where: { nemotecnico: NEMO } })).id;
  // 420 ruedas de lunes a viernes desde el 2-ene-2019: historia de sobra para los datos y las proyecciones de la especie.
  const dias: Date[] = [];
  for (let d = new Date("2019-01-02T00:00:00Z"); dias.length < 420; d = new Date(d.getTime() + DIA_MS)) if (d.getUTCDay() % 6 !== 0) dias.push(d);
  await db.precioCierre.createMany({
    data: dias.map((fecha, j) => ({ instrumentoId, fecha, precio: D((1237.41 + 0.37 * j + 5.3 * Math.sin(j)).toFixed(2)), fuente: "yahoo", estado: "NO_VERIFICADO" as const, traidoEn: new Date("2027-12-30T02:00:00Z") })),
  });
  // El plan de 2027: un mínimo por orden de $ 10.000 (de portafolio) y «no comprar por debajo de $ 1.000» de la especie.
  const ultima = (await db.planVersion.aggregate({ _max: { version: true } }))._max.version ?? 0;
  planId = (await db.planVersion.create({ data: { version: ultima + 1, vigenteDesde: new Date("2027-12-01T00:00:00Z"), motivo: "ficticio", aprobadaPorId: duenoId } })).id;
  await db.reglaPlan.create({ data: { planVersionId: planId, instrumentoId: null, condicion: "MONTO_ORDEN_BAJO", nivel: NIVEL_MONTO, accion: "NO_ACTUAR", detalle: "ficticio" } });
  await db.reglaPlan.create({ data: { planVersionId: planId, instrumentoId, condicion: "CIERRE_BAJO", nivel: NIVEL_CIERRE, accion: "NO_COMPRAR", detalle: "ficticio" } });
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
  forzar.falla = false;
  reiniciarFrecuenciaSimulador();
  reiniciarTurnoParaPruebas();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("criterio 2 · el número", () => {
  it("dos «Simular» seguidos del dueño por la ruta dan n y n+1, con la fecha de la fila (COT)", async () => {
    comoDueno(duenoId);
    const g: { numero: string; fecha: string; fechaHora: string }[] = [];
    for (let i = 0; i < 2; i++) {
      const r = await simular(peticion(cuerpo({ cantidad: String(5 + i) })));
      expect(r.status).toBe(200);
      const c = (await r.json()) as { ok: boolean; guardada: (typeof g)[number] };
      expect(c.ok).toBe(true);
      g.push(c.guardada);
    }
    const n = g.map((x) => Number(x.numero.replace("SIM-", "")));
    expect(g[0]!.numero).toMatch(/^SIM-\d{6,}$/);
    expect(n[1]).toBe(n[0]! + 1);
    const filas = await filasDe(duenoId);
    expect(filas.filter((f) => f.numero === BigInt(n[0]!) || f.numero === BigInt(n[1]!))).toHaveLength(2);
    // La fecha de la pantalla es la de la fila: la hora la puso la base (no el reloj de la app, que aquí es de 2027).
    const fila = filas.find((f) => f.numero === BigInt(n[1]!))!;
    const cot = new Date(fila.creadaEn.getTime() - 5 * 3_600_000);
    expect(g[1]!.fechaHora.startsWith(cot.toISOString().slice(0, 16))).toBe(true);
    expect(g[1]!.fechaHora.endsWith("-05:00")).toBe(true);
  });
});

describe("criterio 3 · si falla la escritura no queda nada", () => {
  it("un guardar que lanza: 500 con el mensaje exacto, sin vista ni número, y ninguna fila", async () => {
    const id = await usuarioNuevo("falla");
    comoDueno(id);
    const antes = await total();
    const registro = vi.spyOn(console, "error").mockImplementation(() => undefined);
    forzar.falla = true;
    const r = await simular(peticion(cuerpo()));
    expect(r.status).toBe(500);
    const texto = await r.text();
    expect(JSON.parse(texto)).toEqual({ error: NO_SE_GUARDO });
    expect(texto).not.toMatch(/vista|guardada|SIM-/);
    expect(registro.mock.calls.flat().join(" ")).not.toMatch(/DETAIL|777/);
    expect(await total()).toBe(antes);
    expect(await filasDe(id)).toHaveLength(0);
    // Pasada la falla, el mismo usuario guarda normal: nada quedó a medias.
    forzar.falla = false;
    reiniciarFrecuenciaSimulador();
    expect((await simular(peticion(cuerpo()))).status).toBe(200);
    expect(await filasDe(id)).toHaveLength(1);
  });

  it("D-038 ALTO-1 · una falla DESPUÉS del INSERT real, dentro de la MISMA transacción, la deshace: GuardadoIncierto y ninguna fila del usuario", async () => {
    class FallaInyectada extends Error {}
    const id = await usuarioNuevo("atomica");
    // Un `db` envoltorio: la transacción real corre la función completa (INSERT incluido) y luego lanza ANTES del COMMIT.
    const transaccion = (fn: (tx: Prisma.TransactionClient) => Promise<unknown>, opciones?: object) =>
      db.$transaction(async (tx) => {
        await fn(tx);
        throw new FallaInyectada("falla tras el INSERT");
      }, opciones);
    // Todo lo demás va al `db` real: si el escritor usara el `db` en vez del `tx`, su INSERT iría por fuera de la transacción y quedaría.
    const envoltorio = new Proxy(db, { get: (objetivo, nombre) => (nombre === "$transaction" ? transaccion : Reflect.get(objetivo, nombre)) }) as PrismaClient;
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const antes = await total();
    const numerosAntes = await numerosUsados();
    const error = await simularYGuardar(envoltorio, id, pedidoDe(), AHORA).then(
      () => null,
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(GuardadoIncierto);
    expect(await filasDe(id)).toHaveLength(0);
    expect(await total()).toBe(antes);
    // Un BIGSERIAL no se devuelve: `nextval` no es transaccional, así que el ROLLBACK deshace la fila pero NO el número. Que la secuencia avance EXACTAMENTE uno prueba que el
    // INSERT SÍ corrió dentro de la transacción que luego se deshizo. Un escritor que no hubiera insertado (por ejemplo, porque la guarda lo rechazó) dejaría la secuencia quieta.
    expect(await numerosUsados()).toBe(numerosAntes + 1n);
    // Control positivo: sin la falla inyectada, la misma simulación SÍ deja su fila.
    ok(await simularYGuardar(db, id, pedidoDe({ cantidad: "11" }), AHORA));
    expect(await filasDe(id)).toHaveLength(1);
  }, 60_000);

  it("un rol SIN INSERT: el control positivo guarda; sin INSERT, la simulación lanza y no queda fila ni número", async () => {
    const id = await usuarioNuevo("sininsert");
    const rol = await conRolSimulaciones(db);
    try {
      // inv_app emulado con los GRANT de privilegios.sql; para simular necesita leer lo que lee la app (SELECT del esquema).
      await db.$executeRawUnsafe(`GRANT SELECT ON ALL TABLES IN SCHEMA public TO ${rol.emulado}`);
      expect(await rol.usuario()).toBe(rol.emulado);
      const conInsert = await simularYGuardar(rol.cliente, id, pedidoDe(), AHORA);
      expect(ok(conInsert).guardada?.numero).toMatch(/^SIM-\d{6,}$/);
      expect(await filasDe(id)).toHaveLength(1);

      await db.$executeRawUnsafe(`REVOKE INSERT ON TABLE public.simulacion_guardada FROM ${rol.emulado}`);
      const antes = await total();
      vi.spyOn(console, "error").mockImplementation(() => undefined);
      await expect(simularYGuardar(rol.cliente, id, pedidoDe({ cantidad: "11" }), AHORA)).rejects.toThrow(/42501/);
      expect(await total()).toBe(antes);
      expect(await filasDe(id)).toHaveLength(1);
    } finally {
      await rol.soltar();
    }
  }, 60_000);
});

describe("criterio 6 · la familia simula sin guardar", () => {
  it("la ruta responde 200 sin `guardada` ni decisión, y no deja fila (ni de ella ni de nadie)", async () => {
    comoFamilia(familiaId);
    const antes = await total();
    const r = await simular(peticion(cuerpo()));
    expect(r.status).toBe(200);
    const c = (await r.json()) as { ok: boolean; vista: Record<string, unknown>; guardada?: unknown };
    expect(c.ok).toBe(true);
    expect(c).not.toHaveProperty("guardada");
    expect(c.vista).not.toHaveProperty("decision");
    expect(c.vista).not.toHaveProperty("condiciones");
    expect(await total()).toBe(antes);
    expect(await filasDe(familiaId)).toHaveLength(0);
  });

  it("y un Origin ajeno da 403 sin tocar la base, sea cual sea el rol", async () => {
    comoDueno(duenoId);
    const antes = await total();
    expect((await simular(peticion(cuerpo(), "https://ajeno.invalid"))).status).toBe(403);
    expect(await total()).toBe(antes);
  });
});

describe("criterio 5 · lo que trae la fila", () => {
  async function guardarYLeer(cambios: Cuerpo) {
    const id = await usuarioNuevo("fila");
    const r = ok(await simularYGuardar(db, id, pedidoDe(cambios), AHORA));
    const filas = await filasDe(id);
    expect(filas).toHaveLength(1);
    expect(r.guardada?.numero).toBe(`SIM-${String(filas[0]!.numero).padStart(6, "0")}`);
    return { r, fila: filas[0]!, id };
  }

  it("precio vacío: ULTIMO_CIERRE con la fecha y el traidoEn de la base; las entradas, las versiones, las dos pestañas, la semilla y la huella", async () => {
    const { r, fila } = await guardarYLeer({});
    const precio = fila.precio as Record<string, unknown>;
    const cierre = await db.precioCierre.findFirstOrThrow({ where: { instrumentoId }, orderBy: { fecha: "desc" } });
    expect(fila.fuentePrecio).toBe("ULTIMO_CIERRE");
    expect(fila.precioUsado?.toFixed()).toBe(cierre.precio.toFixed());
    expect(precio).toMatchObject({ fuente: "ULTIMO_CIERRE", fechaCierre: cierre.fecha.toISOString().slice(0, 10), traidoEn: cierre.traidoEn.toISOString(), instanteBarra: null, origenYahoo: null });
    expect(fila).toMatchObject({ instrumentoId, nemotecnico: NEMO, lado: "COMPRAR", cantidad: 10n, comisionista: "TRII", semilla: 46133, trayectorias: 2000, formato: "simulacion-guardada-v1" });
    expect(fila.precioLimite.toFixed()).toBe("1000");
    expect(fila.saldo).toBeNull();
    const entradas = fila.entradas as { recibidas: Record<string, string>; saldo: string | null; punta: unknown };
    expect(entradas.recibidas).toMatchObject({ instrumentoId, lado: "COMPRAR", cantidad: "10", precioLimite: "1.000", comisionista: "TRII", saldoComisionista: "", precioActual: "" });
    expect(entradas.saldo).toBeNull();
    expect(entradas.punta).toBeNull();
    const versiones = fila.versiones as Record<string, unknown>;
    expect(versiones).toMatchObject({ hoy: "2027-12-31", instanteCalculo: AHORA.toISOString(), plan: null, reproduccion: { semilla: 46133, trayectorias: 2000 } });
    expect(versiones["motor"]).toMatch(/^(local|[0-9a-f]{40})$/);
    // D-039 fase 2 (G2): la fila del dueño no cita la caja: NO_APLICA, sin id ni corte de certificación.
    expect(versiones["fuenteCaja"]).toBe("NO_APLICA");
    expect(versiones).not.toHaveProperty("certificacionId");
    expect(versiones).not.toHaveProperty("fechaCorte");
    expect(versiones["veredicto"]).toBe("veredicto-v6");
    // D-039 fase 2: lo guardado es lo que recibió el dueño (su vista), sin la pestaña práctica ni nada del portafolio.
    const resultado = fila.resultado as { practica: unknown; tecnica: Record<string, unknown>; decisionEnviada: boolean; decisionNoEnviada: unknown; degradadas: unknown[] };
    expect(resultado.practica).toBeNull();
    expect(resultado.tecnica).toEqual(JSON.parse(JSON.stringify(r.vista)));
    expect(clavesDelDueno(filaDeLaBase(fila), OPCIONES_FILA_DUENO)).toEqual([]);
    expect(clavesDelDueno(r, OPCIONES_HTTP_DUENO)).toEqual([]);
    // Una fila REAL del dueño queda lejos de los topes del detector (500 elementos por arreglo, 20.000 nodos, 12 niveles): no hay RangeError que atrapar.
    const medida = medidaDelArbol(filaDeLaBase(fila));
    expect(medida.maxArreglo, "el arreglo más largo").toBeLessThan(MAX_ELEMENTOS / 5);
    expect(medida.nodos, "nodos").toBeLessThan(MAX_NODOS / 10);
    expect(medida.profundidad, "profundidad").toBeLessThan(MAX_PROFUNDIDAD);
    expect(resultado.tecnica["condiciones"]).toBe(vistaDueno(r).condiciones);
    // D8: la decisión (calculada siempre) o va a la pantalla, o queda guardada marcada como no enviada; nunca se pierde.
    expect(resultado.decisionEnviada).toBe(resultado.decisionNoEnviada === null);
    expect(decisionCalculadaDe(r, fila.resultado)).toHaveProperty("secciones");
    expect(resultado.degradadas).toEqual([]);
    // La huella recalculada desde la fila leída de la base es la guardada.
    expect(huellaSimulacion({ formato: fila.formato, entradas: fila.entradas as never, precio: fila.precio as never, versiones: fila.versiones as never })).toBe(fila.huella);
  });

  it("precio escrito sin puntero: ESCRITO_TRII, sin horas de Yahoo", async () => {
    const { fila } = await guardarYLeer({ precioActual: "1.234" });
    expect(fila.fuentePrecio).toBe("ESCRITO_TRII");
    expect(fila.precioUsado?.toFixed()).toBe("1234");
    expect(fila.precio).toMatchObject({ fuente: "ESCRITO_TRII", instanteBarra: null, fechaCierre: null, avisoYahoo: null });
  });

  it("precio con el puntero de una barra de Yahoo que coincide: YAHOO, con el instante y el traidoEn de la BASE", async () => {
    const instante = new Date("2027-12-31T14:30:00.000Z");
    const barra = await db.precioIntradia.create({ data: { instrumentoId, instante, precio: D("1500"), fuente: "yahoo", conRetraso: true } });
    const { fila } = await guardarYLeer({ precioActual: "1.500", instanteYahoo: instante.toISOString() });
    expect(fila.fuentePrecio).toBe("YAHOO");
    expect(fila.precio).toMatchObject({ fuente: "YAHOO", precio: "1500", instanteBarra: instante.toISOString(), traidoEn: barra.traidoEn.toISOString(), origenYahoo: "BARRA", avisoYahoo: null });
  });

  it("el puntero de una barra cuyo precio NO coincide: ESCRITO_TRII con el aviso, y la simulación no falla", async () => {
    const { fila } = await guardarYLeer({ precioActual: "1.777", instanteYahoo: "2027-12-31T14:30:00.000Z" });
    expect(fila.fuentePrecio).toBe("ESCRITO_TRII");
    expect(fila.precio).toMatchObject({ fuente: "ESCRITO_TRII", avisoYahoo: "YAHOO_NO_COINCIDE" });
  });

  it("D-039 fase 2 · la punta ignorada deja en `punta` solo su motivo y lo escrito queda SOLO en `recibidas`; la leída, con su hora", async () => {
    const mala = await guardarYLeer({ puntaCompra: "texto-libre-xyz", puntaVenta: "1.005", puntaHora: "" });
    const entradas = mala.fila.entradas as { punta: unknown; recibidas: Record<string, string> };
    expect(entradas.punta).toEqual({ estado: "IGNORADA", motivo: "NO_VALIDA" });
    expect(entradas.recibidas).toMatchObject({ puntaCompra: "texto-libre-xyz", puntaVenta: "1.005", puntaHora: "" });
    expect(JSON.stringify({ ...(mala.fila.entradas as object), recibidas: {} })).not.toContain("texto-libre-xyz");
    expect(JSON.stringify({ precio: mala.fila.precio, versiones: mala.fila.versiones, resultado: mala.fila.resultado })).not.toContain("texto-libre-xyz");
    const buena = await guardarYLeer({ puntaCompra: "995", puntaVenta: "1.005", puntaHora: "10:35" });
    expect((buena.fila.entradas as { punta: unknown }).punta).toEqual({ estado: "OK", compra: "995", venta: "1005", hora: "10:35" });
  });

  it("D8: si la decisión calculada no cabe en su bloque, la pantalla recibe PASA_DEL_TOPE y la fila guarda la calculada marcada", async () => {
    const id = await usuarioNuevo("d8");
    const r = ok(await simularYGuardar(db, id, pedidoDe({ lado: "VENDER", cantidad: "40", precioLimite: "1.300" }), AHORA, { decisionMaxBytes: 200 }));
    expect(vistaDueno(r).decision).toEqual({ sinCifras: "PASA_DEL_TOPE" });
    const fila = (await filasDe(id))[0]!;
    const resultado = fila.resultado as { decisionEnviada: boolean; decisionNoEnviada: { cifras?: unknown[]; secciones?: unknown[] } | null };
    expect(resultado.decisionEnviada).toBe(false);
    expect(resultado.decisionNoEnviada).toMatchObject({ cifras: expect.any(Array), secciones: expect.any(Array) });
  });

  it("un error de formulario del dueño (especie que no existe) no deja fila ni número", async () => {
    const id = await usuarioNuevo("errores");
    const r = await simularYGuardar(db, id, pedidoDe({ instrumentoId: "no-existe-sg" }), AHORA);
    expect(r.ok).toBe(false);
    expect(r).not.toHaveProperty("guardada");
    expect(await filasDe(id)).toHaveLength(0);
  });
});

// ---- D-038 R5b (D6) · el rótulo del precio en la pantalla del dueño sigue la fuente VERIFICADA, la misma de la fila ----
describe("R5b · la pantalla dice lo mismo que la fila, para cada fuente del precio", () => {
  let instrumentoSinCierre = "";
  let cargaSinCierre = "";
  const NEMO_SC = `SC${corrida}`;
  const USA_ESCRITO = /escrit|trii Pro|escribió/i;

  beforeAll(async () => {
    // Una segunda especie con una compra y SIN ningún cierre: con el precio vacío su fuente es SIN_CIERRE.
    const filas = [`"14 dic 2027, 10:00 a. m.",${NEMO_SC},Compra,Aprobado,10,0,1000.0,10000.0,15.0,10015.0`];
    const carga = await importarArchivoTrii(db, { nombreArchivo: "sc.ficticio.csv", contenido: new TextEncoder().encode(ORD + filas.join("\n") + "\n"), usuarioId: duenoId });
    cargaSinCierre = carga.cargaId;
    await construirLotes(db);
    instrumentoSinCierre = (await db.instrumento.findFirstOrThrow({ where: { nemotecnico: NEMO_SC } })).id;
  }, 120_000);
  afterAll(async () => {
    await limpiarEspecies(db, { instrumentos: instrumentoSinCierre === "" ? [] : [instrumentoSinCierre], cargas: cargaSinCierre === "" ? [] : [cargaSinCierre] });
  }, 120_000);

  /** Guarda y devuelve lo que ve el dueño (D-039 fase 2: sus notas y la línea de condiciones; ya no trae pestaña práctica), junto a la fila. */
  async function pantallaYFila(cambios: Cuerpo) {
    const id = await usuarioNuevo("rotulo");
    const r = ok(await simularYGuardar(db, id, pedidoDe(cambios), AHORA));
    const fila = (await filasDe(id))[0]!;
    expect(r.vista).not.toHaveProperty("practico");
    const rotulos = JSON.stringify({ notas: r.vista.notas, condiciones: vistaDueno(r).condiciones });
    return { r, fila, notas: r.vista.notas ?? [], rotulos, condiciones: vistaDueno(r).condiciones ?? "" };
  }

  it("YAHOO: la barra verificada rotula las dos pestañas con su hora, la condición dice lo mismo y no queda ningún «escrito»", async () => {
    const instante = new Date("2027-12-31T14:31:00.000Z");
    await db.precioIntradia.create({ data: { instrumentoId, instante, precio: D("1500"), fuente: "yahoo", conRetraso: true } });
    const { fila, notas, condiciones, rotulos } = await pantallaYFila({ precioActual: "1.500", instanteYahoo: instante.toISOString() });
    expect(fila.fuentePrecio).toBe("YAHOO");
    expect(notas[0]).toMatch(/^Valorado con el precio de Yahoo de las 09:31: \$ 1\.500, no con el cierre del /);
    expect(notas.join("\n")).toContain("el precio de Yahoo solo cuenta en el valor de partida");
    expect(condiciones).toContain("(Yahoo, 31-dic-2027 09:31 COT)");
    expect(rotulos).not.toMatch(USA_ESCRITO);
  });

  it("YAHOO de otro día: la fecha y la hora de la barra, no la hora de la simulación", async () => {
    const instante = new Date("2027-12-30T19:05:00.000Z");
    await db.precioIntradia.create({ data: { instrumentoId, instante, precio: D("1480"), fuente: "yahoo", conRetraso: true } });
    const { fila, notas, condiciones } = await pantallaYFila({ precioActual: "1.480", instanteYahoo: instante.toISOString() });
    expect(fila.fuentePrecio).toBe("YAHOO");
    expect(notas[0]).toMatch(/^Valorado con el precio de Yahoo del 30-dic-2027 14:05 COT: /);
    expect(condiciones).toContain("(Yahoo, 30-dic-2027 14:05 COT)");
  });

  it("ESCRITO_TRII: igual que hoy, con la hora de la simulación (y sin Yahoo)", async () => {
    const { fila, notas, condiciones, rotulos } = await pantallaYFila({ precioActual: "1.234" });
    expect(fila.fuentePrecio).toBe("ESCRITO_TRII");
    expect(notas[0]).toMatch(/^Valorado con el precio escrito: \$ 1\.234 \(trii Pro\), no con el cierre del /);
    expect(condiciones).toContain("(escrito por usted en trii Pro)");
    expect(rotulos).not.toMatch(/precio de Yahoo/i);
  });

  it("un puntero de Yahoo que NO coincide cae a ESCRITO_TRII, y la pantalla lo dice igual que la fila (nunca «Yahoo»)", async () => {
    const { fila, notas, condiciones, rotulos } = await pantallaYFila({ precioActual: "1.777", instanteYahoo: "2027-12-31T14:30:00.000Z" });
    expect(fila.fuentePrecio).toBe("ESCRITO_TRII");
    expect(notas[0]).toMatch(/^Valorado con el precio escrito: /);
    expect(condiciones).toContain("(escrito por usted en trii Pro)");
    expect(rotulos).not.toMatch(/precio de Yahoo/i);
  });

  it("ULTIMO_CIERRE: ni «escrito» ni «Yahoo» como precio; la condición dice el cierre", async () => {
    const { fila, notas, condiciones, rotulos } = await pantallaYFila({});
    expect(fila.fuentePrecio).toBe("ULTIMO_CIERRE");
    // G1: sin precio escrito el dueño ya no recibe la nota de valoración (hablaba de la caja y de las demás especies): no hay notas.
    expect(notas).toEqual([]);
    expect(condiciones).toContain("(último cierre del ");
    expect(rotulos).not.toMatch(USA_ESCRITO);
    expect(rotulos).not.toMatch(/precio de Yahoo/i);
  });

  it("SIN_CIERRE: sin precio usado; ni «escrito» ni «Yahoo» como precio", async () => {
    const { fila, notas, condiciones, rotulos } = await pantallaYFila({ instrumentoId: instrumentoSinCierre });
    expect(fila.fuentePrecio).toBe("SIN_CIERRE");
    expect(notas).toEqual([]);
    expect(condiciones).toContain("sin precio usado");
    expect(rotulos).not.toMatch(USA_ESCRITO);
    expect(rotulos).not.toMatch(/precio de Yahoo/i);
  });
});

// ---- criterio 4 · la caja certificada y el plan fuera de lo que se guarda ----
describe("criterio 4 (D-039) · sin saldo escrito y sin plan en lo que se guarda", () => {
  // El desglose esperado, a mano, de la tarifa propia (0,2731 %, mínimo 7,13, fijo 1,37, IVA 17,31 %, sin otros cargos):
  //   10 × 1.000 = 10.000: 0,2731 % = 27,31 (> mínimo) + 1,37 = 28,68; IVA 28,68 × 17,31 % = 4,964508; total 33,644508 → 33,6445 → $ 33,64; 33,6445 / 10.000 = 0,336 % → 0,34 %.
  //   10 × 999,99 = 9.999,90: 27,3097269 + 1,37 = 28,6797269; IVA 4,9644607; total 33,6441876 → 33,6442 → $ 33,64; 0,336 % → 0,34 %.
  //   10 × 1.000,01 = 10.000,10: 27,3102731 + 1,37 = 28,6802731; IVA 4,9645553; total 33,6448284 → 33,6448 → $ 33,64; 0,336 % → 0,34 %.
  const CASOS: readonly (readonly [string, Cuerpo, string | null])[] = [
    ["compra con el precio límite EN el nivel de la regla de cierre y el valor de la orden EN el umbral del monto mínimo (10 × $ 1.000)", { cantidad: "10", precioLimite: "1.000" }, "orden $ 10.000 + comisión $ 33,64 (0,34 %)"],
    ["compra un centavo DEBAJO de ambos (precio 999,99: toca la regla de cierre y queda por debajo del monto mínimo)", { cantidad: "10", precioLimite: "999,99" }, "orden $ 9.999,9 + comisión $ 33,64 (0,34 %)"],
    ["compra un centavo ENCIMA de ambos (precio 1.000,01: no toca ni la de cierre ni la del monto)", { cantidad: "10", precioLimite: "1.000,01" }, "orden $ 10.000,1 + comisión $ 33,64 (0,34 %)"],
    ["venta de 40 acciones (el equilibrio y la decisión de venta)", { lado: "VENDER", cantidad: "40", precioLimite: "1.300" }, null],
  ];
  const TEXTOS_DEL_PLAN = /Su plan|Su regla|Plan vigente desde|Mínimo por orden|Plazo mínimo|no venda antes|"veredicto"/;
  // La tabla de tarifas es de solo inserción: lo que se siembra aquí se queda en la base. Por eso la tarifa nace con la vigencia MÁS TARDÍA posible para no mover a las otras pruebas: rige desde el día del AHORA de este
  // criterio (2027-12-31), así que no toca el 2020-12-31 de «sin tarifa» (simulacion-tamano-portafolio: count = 0), ni el 2021 de tarifa-comision, ni el 2031 de la prueba de tamaño (esa siembra la suya, de mayor versión).
  beforeAll(async () => {
    const ultima = (await db.tarifaComision.findFirst({ orderBy: { version: "desc" }, select: { version: true } }))?.version ?? 0;
    const propia = await db.tarifaComision.create({
      data: { version: ultima + 1, comisionista: "TRII", lado: "COMPRA", porcentaje: D("0.2731"), minimoPorOrden: D("7.13"), fijoPorOrden: D("1.37"), ivaPct: D("17.31"), otrosCargos: [], vigenteDesde: new Date("2027-12-31T00:00:00Z"), motivo: "Tarifa ficticia del criterio 4", autorId: duenoId },
    });
    // Precondición dura: la que rige para la COMPRA TRII al AHORA es la propia (la de mayor versión con vigenteDesde hasta ese día), sea cual sea el estado en que estaba la base.
    const rige = await db.tarifaComision.findFirst({ where: { comisionista: "TRII", lado: "COMPRA", vigenteDesde: { lte: AHORA } }, orderBy: { version: "desc" }, select: { id: true } });
    expect(rige?.id, "la tarifa TRII de COMPRA que rige el 2027-12-31 es la que sembró el criterio 4").toBe(propia.id);
  });
  it.each(CASOS)("%s: la fila del dueño no trae nada del plan, y la decisión es la de las líneas del boceto", async (_nombre, cambios, desglose) => {
    const id = await usuarioNuevo("sinplan");
    const r = ok(await simularYGuardar(db, id, pedidoDe(cambios), AHORA));
    const fila = (await filasDe(id))[0]!;
    // lo que recibe el dueño: sin reglas ni «Su plan dice»
    expect(r.vista).not.toHaveProperty("reglas");
    expect(r.vista).not.toHaveProperty("practico");
    const decision = decisionCalculadaDe(r, fila.resultado) as { cifras: { clave: string }[]; secciones: { clave: string }[] };
    // D5 (E2'): el detalle del dueño ya no trae «equilibrio» (lo dice la señal 3) ni la punta (la 7); «dividendo» solo queda con «Dividendo por cobrar» y sus variantes «por verificar» (decisión del Líder, 08-12 11:09),
    // y esta base no trae pagos pendientes. Lo que D5 saca no se borra: queda como prueba de que ya no sale, en lo que recibe el dueño y en lo que se guarda.
    expect(decision.secciones.map((x) => x.clave)).toEqual(["probabilidad"]);
    expect(decision.secciones.map((x) => x.clave)).not.toContain("equilibrio");
    expect(decision).not.toHaveProperty("punta");
    expect(JSON.stringify(fila.resultado)).not.toMatch(/"clave": ?"equilibrio"|"punta"/);
    // Dependencia de orden ANTERIOR a E3' (no es un cambio por spec): este caso FIJA su propio estado (la tarifa TRII de COMPRA sembrada arriba, que rige al AHORA) y no depende de lo que dejen otras pruebas
    // en la base: la COMPRA lleva su línea «desglose» con el contenido calculado a mano de ESA tarifa; la VENTA nunca la lleva (su «Recibe» no la usa).
    expect(decision.cifras.map((x) => x.clave)).toEqual(cambios.lado === "VENDER" ? ["recibe", "ganancia", "escenario"] : ["paga", "desglose", "no-perder", "escenario"]);
    if (desglose !== null) expect(decision.cifras.find((x) => x.clave === "desglose")).toMatchObject({ texto: desglose });
    // lo que guarda: lo mismo, sin ninguna clave del plan
    expect(clavesDelPlanEn(fila)).toEqual([]);
    expect((fila.versiones as { plan: unknown }).plan).toBeNull();
    expect(JSON.stringify(fila.resultado)).not.toMatch(TEXTOS_DEL_PLAN);
    // la caja es la certificada y el saldo no existe
    expect(fila.saldo).toBeNull();
    expect((fila.versiones as { fuenteCaja: string }).fuenteCaja).toBe("NO_APLICA");
    expect(clavesDelDueno(filaDeLaBase(fila), OPCIONES_FILA_DUENO)).toEqual([]);
    expect((fila.versiones as { veredicto: string }).veredicto).toBe("veredicto-v6");
    expect(fila.formato).toBe("simulacion-guardada-v1");
    expect(huellaSimulacion({ formato: fila.formato, entradas: fila.entradas as never, precio: fila.precio as never, versiones: fila.versiones as never })).toBe(fila.huella);
  }, 90_000);

  it("CONTROL POSITIVO: el plan SÍ está en juego (existe en la base) y la familia, con la misma orden, SÍ recibe sus reglas; el dueño no", async () => {
    const id = await usuarioNuevo("conplan");
    const r = ok(await simularYGuardar(db, id, pedidoDe({ cantidad: "10", precioLimite: "999,99" }), AHORA));
    // La v3 del dueño trae el plan en null (aunque el plan existe en la base)…
    expect(await db.planVersion.count({ where: { id: planId } })).toBe(1);
    expect((((await filasDe(id))[0]!).versiones as { plan: unknown }).plan).toBeNull();
    comoFamilia(familiaId);
    reiniciarTurnoParaPruebas();
    const c = (await (await simular(peticion(cuerpo({ cantidad: "10", precioLimite: "999,99" })))).json()) as { ok: boolean; vista: { reglas?: { texto: string }[]; practico?: { suPlan?: unknown } } };
    expect(c.ok).toBe(true);
    expect(c.vista.reglas).toHaveLength(2);
    expect(JSON.stringify(c.vista.reglas)).toContain("1.000");
    expect(c.vista.practico?.suPlan).toBeDefined();
    expect(r.vista).not.toHaveProperty("reglas");
  }, 90_000);

  it("el detector muerde: una fila con las claves del plan (la vieja) las marca, la nueva no", async () => {
    const id = await usuarioNuevo("detector");
    ok(await simularYGuardar(db, id, pedidoDe({}), AHORA));
    const nueva = (await filasDe(id))[0]!.resultado as Record<string, unknown>;
    expect(clavesDelPlanEn(nueva)).toEqual([]);
    expect(clavesDelPlanEn(nueva, { plan: { id: "x" } })).toEqual(["versiones.plan"]);
    expect(clavesDelPlanEn({ ...nueva, tecnica: { ...(nueva["tecnica"] as object), reglas: [] } })).toEqual(["tecnica.reglas"]);
  });

  it("un saldo escrito ya no existe: el pedido no se lee, la ruta responde 400 con el campo y no deja fila ni número", async () => {
    expect(leerPedidoSimulacion(cuerpo({ saldoComisionista: "90.000.000" }))).toMatchObject({ ok: false });
    const id = await usuarioNuevo("saldo400");
    comoDueno(id);
    const antes = await total();
    const usados = await numerosUsados();
    const r = await simular(peticion(cuerpo({ saldoComisionista: "90.000.000" })));
    expect(r.status).toBe(400);
    expect(((await r.json()) as { campos: string[] }).campos).toEqual(["saldoComisionista"]);
    expect(await total()).toBe(antes);
    expect(await numerosUsados()).toBe(usados);
    expect(await filasDe(id)).toHaveLength(0);
  });
});
