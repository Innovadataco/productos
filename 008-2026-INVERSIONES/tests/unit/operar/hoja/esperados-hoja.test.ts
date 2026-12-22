// @vitest-environment jsdom
// INV-SPEC-18 · F4 (ROJO) · los movimientos esperados en la hoja de vida de /operar. Dos mitades:
//  1) LA CARGA (`cargarHoja` con una base falsa de solo lectura): el esperado se une al próximo por id Y versión de su decreto; con otro id u otra versión, `esperado` es null; un
//     esperado vigente de otra versión del decreto no se pinta; la vista sigue siendo texto y no pasa de TOPE_BYTES_VISTA_HOJA con muchos próximos; y quien no es dueño NO llega a leer:
//     `esperadosDeLaHoja` se llama solo tras `datosDeHoja` (que exige al dueño) y nunca si ésta lanza o devuelve un error.
//  2) EL DOM (`DividendosHoja`): dentro del plegable «Dividendos» (que nace cerrado), «Esperado» (ETIQUETA_ESPERADO_HOJA, a secas) junto a la «Estimado» bruta de siempre, las
//     etiquetas como `hoja-chip`, y NADA con la clase de las cifras grandes de la hoja. Con retención por confirmar nunca dice «neto».
// SUPUESTOS (a confirmar en el verde): `ProximoVista.esperado: EsperadoVista | null` (siempre presente, null si no hay); `esperadosDeLaHoja(db, datos, hoy)` en
// src/app/operar/hoja/esperados.ts lo llama `cargarHoja`; la unión usa `unirConDecreto` con los decretos vigentes leídos de la base. NOTA para el verde: tests/unit/operar/hoja/cargar-hoja.test.ts
// pasa `DB = {}`; cuando `cargarHoja` lea los esperados esa prueba deberá darle una base falsa (o doblar `@/app/operar/hoja/esperados`) o `esperadosDeLaHoja` tolerar el fallo.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
import { D, dia, decretoHoja, proximo } from "./ficticio";
import { analisisDe, datosCompletos, HOY, ID } from "./apoyo-vista.ficticio";
import { decreto as decretoDeEsperado } from "../../esperados/apoyo";
import { dolares, NOTA_USD_SIN_CONVERTIR } from "@/datos-oficiales/decretos/moneda";
import { PROVISIONAL_SIN_TRM, RETENCION_POR_CONFIRMAR, RETENCION_ESTIMADA_NOTA, SIN_CIFRA } from "@/esperados/textos";
import { fecha } from "@/app/tablero/formato";
import { armarVistaDividendos } from "@/app/operar/hoja/vista-plegables";
import { DividendosHoja } from "@/app/operar/hoja/PlegablesHoja";
import { bytesDeLaVista, TOPE_BYTES_VISTA_HOJA } from "@/app/operar/hoja/tope";
import type { ProximoVista } from "@/app/operar/hoja/tipos-vista";
import type { EstadoHoja } from "@/app/operar/hoja/vista";
import { prohibidasEn } from "../informe/lenguaje";
import {
  aprendidaEnPesos, baseFalsa, filaDeBase, fuenteDe, guardado, noEsTexto, textoNuevo, type EsperadoGuardadoF4,
} from "../../dividendos/apoyo/esperados.ficticio";

// ───────────── Dobles de la carga (como cargar-hoja.test.ts; NO se dobla esperados.ts) ─────────────
const m = vi.hoisted(() => ({ datosDeHoja: vi.fn(), conTurno: vi.fn(), leerVigentesDelDia: vi.fn(), leerAnalisis: vi.fn() }));
vi.mock("@/app/operar/hoja/datos", () => ({ datosDeHoja: m.datosDeHoja }));
vi.mock("@/app/proyecciones/turno", () => ({ conTurno: m.conTurno }));
vi.mock("@/precios/intradia/vigente", () => ({ leerVigentesDelDia: m.leerVigentesDelDia }));
vi.mock("@/app/operar/hoja/analisis", () => ({ leerAnalisisDelPortafolio: m.leerAnalisis }));

import { cargarHoja } from "@/app/operar/hoja/cargar";

const AHORA = new Date("2027-06-15T20:30:00Z");
const ANUNCIO = dia("2027-05-01");

/** El decreto vigente tal como lo lee la base (y como lo ve la hoja): el de datosCompletos, con su id, su versión y sus fechas. */
const decretoFila = (c: Record<string, unknown> = {}) =>
  decretoDeEsperado({ id: "dec-1", instrumentoId: ID, fechaAnuncio: ANUNCIO, valorPorAccion: D(25), fechaEx: dia("2027-07-08"), fechaPago: dia("2027-07-20"), version: 1, ...c } as never);

/** Un esperado coherente con ese decreto: 60 acciones × 25 = 1.500, sin retención conocida. */
const esperadoDe = (c: Partial<EsperadoGuardadoF4> = {}): EsperadoGuardadoF4 =>
  guardado({
    instrumentoId: ID, fechaAnuncio: ANUNCIO, cuota: 1, decretoId: "dec-1", decretoVersion: 1, valorPorAccion: D(25), fechaDerecho: dia("2027-07-08"), fechaPago: dia("2027-07-20"),
    cantidad: 60n, bruto: D(1500), brutoCop: D("1500.00"), netoCop: D("1500.00"), ...c,
  });

interface Escenario {
  readonly proximos?: ReturnType<typeof proximo>[];
  readonly decretosHoja?: ReturnType<typeof decretoHoja>[];
  readonly decretosBase?: ReturnType<typeof decretoFila>[];
  readonly esperados?: EsperadoGuardadoF4[];
}

/** Los datos de la hoja de un escenario (por omisión, un próximo `dec-1` en su versión 1) y la fijación del doble de `datosDeHoja`. */
function prepararDatos(e: Escenario = {}) {
  const proximos = e.proximos ?? [proximo({ id: "dec-1", version: 1, referenciaOficial: "sfc:FICT-1" })];
  const decretos = e.decretosHoja ?? proximos.map((p) => decretoHoja({ id: p.id, version: p.version, fechaAnuncio: p.fechaAnuncio, cuota: p.cuota, fechaEx: p.fechaEx, fechaPago: p.fechaPago, referenciaOficial: "sfc:FICT-1" }));
  m.datosDeHoja.mockResolvedValue({ tipo: "OK", valor: datosCompletos({ proximos, decretos }) });
  return proximos;
}

async function cargar(e: Escenario = {}) {
  const proximos = prepararDatos(e);
  const base = baseFalsa({
    esperados: (e.esperados ?? []).map(filaDeBase),
    decretos: e.decretosBase ?? proximos.map((p) => decretoFila({ id: p.id, version: p.version, fechaAnuncio: p.fechaAnuncio, cuota: p.cuota, fechaEx: p.fechaEx, fechaPago: p.fechaPago })),
  });
  const estado: EstadoHoja = await cargarHoja(base.db, { usuarioId: "u-dueno", especie: ID, hoy: HOY, ahora: AHORA });
  return { estado, base };
}

function proximosDe(estado: EstadoHoja): readonly (ProximoVista & { esperado?: unknown })[] {
  if (estado.tipo !== "OK") throw new Error(`la hoja debía cargar: ${JSON.stringify(estado)}`);
  if (estado.vista.dividendos.tipo !== "OK") throw new Error("la hoja debía traer dividendos");
  return estado.vista.dividendos.proximos;
}

beforeEach(() => {
  vi.restoreAllMocks();
  for (const f of Object.values(m)) f.mockReset();
  m.leerVigentesDelDia.mockResolvedValue([{ id: "b1", instante: AHORA, precio: D(12.5), secuencia: 0 }]);
  m.leerAnalisis.mockResolvedValue({ tipo: "OK", valor: analisisDe() });
  m.conTurno.mockImplementation(async (_k: string, _t: number, tarea: () => Promise<unknown>) => ({ ok: true, valor: await tarea() }));
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

describe("controles positivos (la carga de hoy, sin esperados)", () => {
  it("la base falsa contesta lo que se le pide y deja la cuenta de consultas", async () => {
    const { db, modelos, llamadas } = baseFalsa({ esperados: [filaDeBase(esperadoDe())] });
    const r = await (db as unknown as { movimientoEsperado: { findMany(a: unknown): Promise<unknown[]> } }).movimientoEsperado.findMany({ where: { reemplazadoEn: null, instrumentoId: { in: [ID] } } });
    expect(r).toHaveLength(1);
    expect(modelos.movimientoEsperado.findMany).toHaveBeenCalledTimes(1);
    expect(llamadas()).toBe(1);
    expect(() => (db as unknown as { usuario: { delete(): void } }).usuario.delete()).toThrow(/consulta inesperada/);
  });

  it("la carga normal da su vista con un próximo y sin tocar nada de esperados en la vista", async () => {
    m.datosDeHoja.mockResolvedValue({ tipo: "OK", valor: datosCompletos() });
    const estado = await cargarHoja(baseFalsa().db, { usuarioId: "u-dueno", especie: ID, hoy: HOY, ahora: AHORA });
    expect(proximosDe(estado)).toHaveLength(1);
  });

  it("el esperado de las fábricas es coherente con el decreto (60 × 25 = 1.500) y la clave es la de su clave natural", () => {
    const e = esperadoDe();
    expect(e.bruto?.toString()).toBe("1500");
    expect(e.clave).toMatch(/^[0-9a-f]{64}$/);
    expect(esperadoDe({ cuota: 2 }).clave).not.toBe(e.clave);
  });
});

describe("la unión con el próximo: por id Y por versión del decreto", () => {
  it("un esperado de su decreto (mismo id, misma versión): el próximo lo trae, en texto, con su fecha de pago y sus acciones", async () => {
    const { estado } = await cargar({ esperados: [esperadoDe()] });
    const p = proximosDe(estado)[0]!;
    expect(p.esperado).not.toBeNull();
    expect(p.esperado).toMatchObject({ fechaPago: fecha("2027-07-20"), vencido: false });
    expect((p.esperado as { acciones: string }).acciones).toContain("60");
    expect(p.esperado).toEqual(expect.objectContaining({ etiquetas: expect.arrayContaining([RETENCION_POR_CONFIRMAR]) }));
  });

  it("sin esperados guardados: el próximo trae `esperado: null` (no se omite ni es undefined) y lo demás de la vista no cambia", async () => {
    const { estado } = await cargar();
    const p = proximosDe(estado)[0]!;
    expect(p.esperado).toBeNull();
    expect(p.estimado).toMatch(/bruto \(estimado, con 60 acciones\)/);
  });

  it("el esperado apunta a la versión 2 del decreto y el próximo es la 1: no se une (null)", async () => {
    const { estado } = await cargar({ esperados: [esperadoDe({ decretoVersion: 2 })] });
    expect(proximosDe(estado)[0]!.esperado).toBeNull();
  });

  it("el decreto vigente ya es la versión 2 (el próximo la muestra) y el esperado sigue en la 1: no se une (null)", async () => {
    const { estado } = await cargar({
      proximos: [proximo({ id: "dec-1", version: 2, referenciaOficial: "sfc:FICT-1" })],
      esperados: [esperadoDe({ decretoVersion: 1 })],
    });
    expect(proximosDe(estado)[0]!.esperado).toBeNull();
  });

  it("el esperado apunta a OTRO decreto (id ajeno): no se une (null)", async () => {
    const { estado } = await cargar({ esperados: [esperadoDe({ decretoId: "dec-otro" })] });
    expect(proximosDe(estado)[0]!.esperado).toBeNull();
  });

  it("dos próximos, un solo esperado: cada uno trae el suyo o null, sin cruzarse", async () => {
    const dos = [
      proximo({ id: "dec-1", version: 1, cuota: 1, referenciaOficial: "sfc:FICT-1" }),
      proximo({ id: "dec-2", version: 1, cuota: 2, fechaAnuncio: dia("2027-05-02"), fechaEx: dia("2027-09-08"), fechaPago: dia("2027-09-20"), referenciaOficial: "sfc:FICT-2" }),
    ];
    const { estado } = await cargar({ proximos: dos, esperados: [esperadoDe()] });
    const porClave = new Map(proximosDe(estado).map((p) => [p.clave, p.esperado]));
    expect(porClave.get("dec-1") ?? null).not.toBeNull();
    expect(porClave.get("dec-2")).toBeNull();
  });

  it("la vista sigue siendo solo texto (sin Decimal, Date ni bigint) y se puede serializar", async () => {
    const { estado } = await cargar({ esperados: [esperadoDe(aprendidaEnPesos({ retencionCop: D("120.00"), netoCop: D("1380.00") }))] });
    expect(noEsTexto(estado)).toEqual([]);
    expect(() => JSON.stringify(estado)).not.toThrow();
  });

  it("solo se lee de la especie de la hoja: el `where` de la lectura de esperados trae el id de la especie", async () => {
    const { base } = await cargar({ esperados: [esperadoDe()] });
    const donde = base.modelos.movimientoEsperado.findMany.mock.calls.map((c) => JSON.stringify((c[0] as { where?: unknown } | undefined)?.where ?? {}));
    expect(donde.length).toBeGreaterThan(0);
    for (const d of donde) expect(d).toContain(ID);
  });
});

describe("el tope de bytes con el máximo de próximos", () => {
  const N = 60;
  const proximos = Array.from({ length: N }, (_, k) =>
    proximo({ id: `dec-${k}`, version: 1, cuota: (k % 12) + 1, fechaAnuncio: new Date(Date.UTC(2027, 4, 1 + k)), fechaEx: new Date(Date.UTC(2027, 6, 1 + k)), fechaPago: new Date(Date.UTC(2027, 7, 1 + k)), referenciaOficial: `sfc:FICT-${k}` }));
  const esperados = proximos.map((p) =>
    esperadoDe({ decretoId: p.id, fechaAnuncio: p.fechaAnuncio, cuota: p.cuota, fechaDerecho: p.fechaEx, fechaPago: p.fechaPago, ...(p.cuota % 2 === 0 ? aprendidaEnPesos({ retencionCop: D("120.00"), netoCop: D("1380.00") }) : {}) }));

  it("con 60 próximos, cada uno con su esperado: la hoja carga (no pasa el tope), cada próximo lo trae y la vista pesa poco más que sin ellos", async () => {
    const sin = await cargar({ proximos });
    const con = await cargar({ proximos, esperados });
    if (con.estado.tipo !== "OK" || sin.estado.tipo !== "OK") throw new Error(`debía cargar: ${JSON.stringify(con.estado)}`);
    for (const p of proximosDe(con.estado)) expect(p.esperado ?? null, p.clave).not.toBeNull();
    const extra = bytesDeLaVista(con.estado.vista) - bytesDeLaVista(sin.estado.vista);
    expect(bytesDeLaVista(con.estado.vista)).toBeLessThan(TOPE_BYTES_VISTA_HOJA);
    expect(extra / N, "bytes que suma cada esperado").toBeLessThan(2048);
  });
});

describe("la familia y el dueño sin sesión no llegan a leer esperados", () => {
  const base = () => baseFalsa({ esperados: [filaDeBase(esperadoDe())], decretos: [decretoFila()] });
  const pedir = (b: ReturnType<typeof base>) => cargarHoja(b.db, { usuarioId: "u-familiar", especie: ID, hoy: HOY, ahora: AHORA });

  it("datosDeHoja lanza (la redirección a /ingresar y el 404 de la familia): se propaga y la base de esperados no se toca", async () => {
    const siguiente = Object.assign(new Error("NEXT_NOT_FOUND"), { digest: "NEXT_HTTP_ERROR_FALLBACK;404" });
    m.datosDeHoja.mockRejectedValue(siguiente);
    const b = base();
    await expect(pedir(b)).rejects.toBe(siguiente);
    expect(b.llamadas()).toBe(0);
  });

  it.each(["ESPECIE_NO_ENCONTRADA", "LECTURA_FALLIDA"] as const)("datosDeHoja da %s: ninguna consulta de esperados", async (codigo) => {
    m.datosDeHoja.mockResolvedValue({ tipo: "ERROR", codigo });
    const b = base();
    expect(await pedir(b)).toEqual({ tipo: "ERROR", codigo });
    expect(b.llamadas()).toBe(0);
  });

  it("sin especie elegida: tampoco", async () => {
    const b = base();
    expect(await cargarHoja(b.db, { usuarioId: "u", especie: undefined, hoy: HOY, ahora: AHORA })).toEqual({ tipo: "SIN_ELEGIR" });
    expect(b.llamadas()).toBe(0);
  });

  it("con el dueño: la primera consulta de esperados ocurre DESPUÉS de datosDeHoja", async () => {
    m.datosDeHoja.mockResolvedValue({ tipo: "OK", valor: datosCompletos() });
    const b = base();
    await pedir(b);
    const primera = Math.min(...Object.values(b.modelos).flatMap((x) => x.findMany.mock.invocationCallOrder));
    expect(Number.isFinite(primera)).toBe(true);
    expect(primera).toBeGreaterThan(m.datosDeHoja.mock.invocationCallOrder[0]!);
  });

  it("el código: cargar.ts llama esperadosDeLaHoja una vez y DESPUÉS de datosDeHoja; esperados.ts es solo del servidor, solo lee y no abre otra puerta a la hoja", () => {
    const cargarTs = fuenteDe("app/operar/hoja/cargar.ts");
    const llamadas = cargarTs.match(/esperadosDeLaHoja\s*\(/g) ?? [];
    expect(llamadas).toHaveLength(1);
    expect(cargarTs.search(/datosDeHoja\s*\(/)).toBeLessThan(cargarTs.search(/esperadosDeLaHoja\s*\(/));
    const esperados = fuenteDe("app/operar/hoja/esperados.ts");
    expect(esperados.trimStart()).toMatch(/^import "server-only";/);
    expect(esperados).toMatch(/export (async )?function esperadosDeLaHoja\s*\(/);
    expect(esperados).not.toMatch(/\.\s*(create|createMany|update|updateMany|upsert|delete|deleteMany)\s*\(|\$executeRaw|\$queryRawUnsafe/);
    expect(esperados).not.toMatch(/@\/operar\/hoja\/leer|yahoo/i);
  });
});

// ───────────── Degradación: si los esperados no se pueden leer, la hoja sale igual ─────────────
// La hoja es del dueño y los esperados son un extra (como el precio de Yahoo): un fallo de SU lectura no tumba la hoja. Cada próximo trae `esperado: null`, el resto de la
// hoja es idéntico al de una carga sin fallo, el registro lleva UN código en mayúsculas (nunca el mensaje, la URL, ids ni valores) y lo que no es de esperados SÍ se propaga.
describe("degradación: un fallo de la lectura de esperados", () => {
  const MENSAJE = "connect ECONNREFUSED postgresql://usuario:clave@db.invalid:5438/x";
  const SUELTO = "secreto-suelto-fict";
  const PROHIBIDO_EN_REGISTRO = ["ECONNREFUSED", "postgresql", "usuario", "clave", "db.invalid", "5438", "dec-1", ID, "1500", "1.500", MENSAJE, SUELTO];
  const CODIGO = /^[A-Z][A-Z0-9_]+$/;

  /** Una base cuya lectura de `movimientoEsperado` falla de la manera que diga `lectura`; lo demás (decretos, instrumento) contesta normal. */
  function baseQueFalla(lectura: () => unknown) {
    const normal = baseFalsa({ decretos: [decretoFila()] });
    const findMany = vi.fn(lectura);
    const db = { movimientoEsperado: { findMany }, dividendoDecretado: normal.modelos.dividendoDecretado, instrumento: normal.modelos.instrumento } as never;
    return { db, findMany };
  }
  const pedir = (db: never) => cargarHoja(db, { usuarioId: "u-dueno", especie: ID, hoy: HOY, ahora: AHORA });
  /** El estado sin el campo `esperado` de cada próximo: lo demás de la hoja. */
  function sinEsperado(estado: EstadoHoja): unknown {
    if (estado.tipo !== "OK" || estado.vista.dividendos.tipo !== "OK") throw new Error(`la hoja debía cargar: ${JSON.stringify(estado)}`);
    const proximos = estado.vista.dividendos.proximos.map((p) => { const { esperado: _esperado, ...resto } = p as ProximoVista & { esperado?: unknown }; return resto; });
    return { ...estado, vista: { ...estado.vista, dividendos: { ...estado.vista.dividendos, proximos } } };
  }
  const registro = (): string[] =>
    [console.error, console.warn, console.log, console.info, console.debug].flatMap((f) => vi.mocked(f).mock.calls.map((args) => JSON.stringify(args)));
  const codigosEnElRegistro = (): string[] =>
    vi.mocked(console.error).mock.calls.flatMap((args) => args.map(String).join(" ").split(/[\s[\]():,]+/).filter((t) => CODIGO.test(t)));

  const FALLOS: readonly (readonly [string, () => unknown])[] = [
    ["un Error con una URL de base en el mensaje (rechazo)", () => Promise.reject(new Error(MENSAJE))],
    ["un Error lanzado de forma síncrona", () => { throw new Error(MENSAJE); }],
    ["un texto lanzado (throw \"…\")", () => { throw SUELTO; }],
    ["un rechazo con un texto", () => Promise.reject(SUELTO)],
    ["un rechazo sin valor (undefined)", () => Promise.reject(undefined)],
  ];

  beforeEach(() => {
    for (const f of ["warn", "log", "info", "debug"] as const) vi.spyOn(console, f).mockImplementation(() => undefined);
  });

  it("control: una corrida sin fallo no registra nada y dos corridas dan la misma hoja (la comparación de abajo es estable)", async () => {
    const a = await cargar({ esperados: [esperadoDe()] });
    const b = await cargar({ esperados: [esperadoDe()] });
    expect(sinEsperado(a.estado)).toEqual(sinEsperado(b.estado));
    expect(registro()).toEqual([]);
  });

  it.each(FALLOS)("con %s: la hoja carga, cada próximo trae esperado null y lo demás es idéntico al de la corrida sin fallo", async (_nombre, lectura) => {
    const sinFallo = (await cargar({ esperados: [esperadoDe()] })).estado;
    m.datosDeHoja.mockReset();
    prepararDatos();
    const { db, findMany } = baseQueFalla(lectura);
    const estado = await pedir(db);
    expect(findMany, "la hoja debía intentar leer los esperados").toHaveBeenCalled();
    const proximos = proximosDe(estado);
    expect(proximos.length).toBeGreaterThan(0);
    for (const p of proximos) expect(p.esperado, p.clave).toBe(null);
    expect(sinEsperado(estado)).toEqual(sinEsperado(sinFallo));
  });

  it.each(FALLOS)("con %s: se registra UN código en mayúsculas y nada del mensaje, la URL, «clave», ids ni valores; nada por log, warn, info ni debug", async (_nombre, lectura) => {
    prepararDatos();
    await pedir(baseQueFalla(lectura).db);
    expect(vi.mocked(console.error)).toHaveBeenCalled();
    expect(codigosEnElRegistro(), `registro: ${registro().join(" | ")}`).toHaveLength(1);
    expect(codigosEnElRegistro()[0]).toMatch(CODIGO);
    const todo = registro().join("\n");
    for (const x of PROHIBIDO_EN_REGISTRO) expect(todo, `el registro no puede decir «${x}»`).not.toContain(x);
    for (const f of [console.warn, console.log, console.info, console.debug]) expect(f).not.toHaveBeenCalled();
  });

  it("la vista que sale no filtra el mensaje ni el valor lanzado", async () => {
    prepararDatos();
    for (const [, lectura] of FALLOS) {
      const texto = JSON.stringify(await pedir(baseQueFalla(lectura).db));
      for (const x of [MENSAJE, SUELTO, "ECONNREFUSED", "postgresql", "db.invalid"]) expect(texto).not.toContain(x);
    }
  });

  it("la degradación es SOLO de esperados: si falla `datosDeHoja` el error se propaga (rechaza la promesa) y no se lee ningún esperado", async () => {
    const { db, findMany } = baseQueFalla(() => Promise.reject(new Error(MENSAJE)));
    m.datosDeHoja.mockRejectedValue(new Error("falla de la hoja"));
    await expect(pedir(db)).rejects.toThrow("falla de la hoja");
    const siguiente = Object.assign(new Error("NEXT_NOT_FOUND"), { digest: "NEXT_HTTP_ERROR_FALLBACK;404" });
    m.datosDeHoja.mockRejectedValue(siguiente);
    await expect(pedir(db)).rejects.toBe(siguiente);
    expect(findMany).not.toHaveBeenCalled();
  });

  it("la lectura de la proyección o del análisis que falla NO se confunde con la de esperados: un error de armado sigue siendo LECTURA_FALLIDA de toda la hoja", async () => {
    prepararDatos();
    m.conTurno.mockRejectedValue(new Error(MENSAJE));
    const estado = await pedir(baseQueFalla(() => Promise.resolve([])).db);
    expect(estado).toEqual({ tipo: "ERROR", codigo: "LECTURA_FALLIDA" });
  });

  it("un familiar o el dueño sin sesión siguen sin llegar a leer esperados, también cuando la lectura fallaría: ni se intenta ni se registra", async () => {
    const { db, findMany } = baseQueFalla(() => Promise.reject(new Error(MENSAJE)));
    m.datosDeHoja.mockResolvedValue({ tipo: "ERROR", codigo: "ESPECIE_NO_ENCONTRADA" });
    expect(await pedir(db)).toEqual({ tipo: "ERROR", codigo: "ESPECIE_NO_ENCONTRADA" });
    m.datosDeHoja.mockRejectedValue(Object.assign(new Error("NEXT_NOT_FOUND"), { digest: "NEXT_HTTP_ERROR_FALLBACK;404" }));
    await expect(pedir(db)).rejects.toThrow("NEXT_NOT_FOUND");
    expect(findMany).not.toHaveBeenCalled();
    expect(registro()).toEqual([]);
  });
});

// ───────────── El DOM ─────────────

const raiz = (markup: string): HTMLElement => {
  const el = document.createElement("div");
  el.innerHTML = markup;
  return el;
};
const texto = (el: Element | null | undefined) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();

interface EsperadoVistaHoja {
  clave: string; especie: string; cuota: string; fechaEx: string; fechaPago: string; acciones: string; bruto: string | null; retencion: string | null; neto: string | null;
  calculado: string; etiquetas: string[]; vencido: boolean;
}
const fila = (c: Partial<EsperadoVistaHoja> = {}): EsperadoVistaHoja => ({
  clave: "k1", especie: "FICTICIA-A", cuota: "1", fechaEx: "8-jul-2027", fechaPago: "20-jul-2027", acciones: "60", bruto: "$ 1.500", retencion: null, neto: "$ 1.500",
  calculado: "CALCULADO-FICT 14-jun-2027", etiquetas: [RETENCION_POR_CONFIRMAR], vencido: false, ...c,
});

function pintar(esperado: EsperadoVistaHoja | null): HTMLElement {
  const d = armarVistaDividendos(datosCompletos());
  if (d.tipo !== "OK") throw new Error("la fábrica debía traer dividendos");
  const conEsperado = { ...d, proximos: d.proximos.map((p, i) => (i === 0 ? { ...p, esperado } : p)) };
  return raiz(renderToStaticMarkup(createElement(DividendosHoja, { d: conEsperado as never })));
}
const bloque = (el: HTMLElement) => el.querySelector<HTMLElement>("[data-decreto]")!;
const rotuloEsperado = (b: HTMLElement) => [...b.querySelectorAll("dt")].find((dt) => texto(dt) === textoNuevo("ETIQUETA_ESPERADO_HOJA"));

describe("DividendosHoja · controles positivos (lo de hoy)", () => {
  it("el plegable «Dividendos» nace cerrado y el próximo trae su «Estimado» bruta", () => {
    const el = pintar(null);
    const plegable = el.querySelector("details[data-plegable=dividendos]")!;
    expect(plegable.hasAttribute("open")).toBe(false);
    expect([...bloque(el).querySelectorAll("dt")].map((dt) => texto(dt))).toEqual(expect.arrayContaining(["Estimado"]));
  });
});

describe("DividendosHoja · el esperado dentro del plegable", () => {
  it("«Esperado» (ETIQUETA_ESPERADO_HOJA) junto a «Estimado», en el mismo desglose del próximo y dentro del plegable «Dividendos»", () => {
    const el = pintar(fila());
    const b = bloque(el);
    const dt = rotuloEsperado(b);
    expect(dt, "falta el rótulo «Esperado»").toBeDefined();
    expect(dt!.closest("details[data-plegable=dividendos]")).not.toBeNull();
    expect(dt!.closest("dl")).toBe([...b.querySelectorAll("dt")].find((x) => texto(x) === "Estimado")!.closest("dl"));
    expect(el.querySelector("details[data-plegable=dividendos]")!.hasAttribute("open")).toBe(false);
  });

  it("el rótulo es «Esperado» a secas: no «Esperado (neto)» ni nada con «neto»", () => {
    const dt = rotuloEsperado(bloque(pintar(fila())))!;
    expect(texto(dt)).toBe("Esperado");
    expect(texto(dt)).not.toMatch(/neto/i);
  });

  it("su valor está en el dd del rótulo, y las etiquetas y «calculado» a la vista del próximo, las etiquetas como `hoja-chip`", () => {
    const f = fila({ etiquetas: [RETENCION_POR_CONFIRMAR, "ETIQUETA-FICT-2"] });
    const b = bloque(pintar(f));
    const dd = rotuloEsperado(b)!.parentElement!.querySelector("dd")!;
    expect(texto(dd)).toContain(f.neto!);
    const chips = [...b.querySelectorAll(".hoja-chip")].map((c) => texto(c));
    for (const e of f.etiquetas) expect(chips, e).toContain(e);
    expect(texto(b)).toContain(f.calculado);
  });

  it("con un esperado, el plegable trae la aclaratoria de las dos cifras («Estimado» y «Esperado»), una sola vez y fuera de las cifras grandes", () => {
    const el = pintar(fila());
    const nota = textoNuevo("NOTA_HOJA_DOS_CIFRAS");
    const p = [...el.querySelectorAll("p")].filter((x) => texto(x).includes(nota));
    expect(p, "una sola aclaratoria").toHaveLength(1);
    expect(p[0]!.closest("details[data-plegable=dividendos]")).not.toBeNull();
    expect(p[0]!.className).not.toMatch(/cifra|chip/);
  });

  it("el «Estimado» bruto de siempre sigue donde estaba", () => {
    const b = bloque(pintar(fila()));
    const estimado = [...b.querySelectorAll("dt")].find((dt) => texto(dt) === "Estimado")!.parentElement!.querySelector("dd")!;
    expect(texto(estimado)).toMatch(/bruto \(estimado, con 60 acciones\)/);
  });

  it("con retención por confirmar, nada del esperado dice «neto»", () => {
    const b = bloque(pintar(fila()));
    expect(texto(b)).toContain(RETENCION_POR_CONFIRMAR);
    expect(texto(b)).not.toMatch(/neto/i);
  });

  it("con retención estimada, la fila dice de dónde sale (la nota del último pago)", () => {
    const b = bloque(pintar(fila({ retencion: "$ 150", neto: "$ 1.350", etiquetas: [RETENCION_ESTIMADA_NOTA] })));
    expect(texto(b)).toContain(RETENCION_ESTIMADA_NOTA);
    expect(texto(rotuloEsperado(b)!.parentElement!.querySelector("dd"))).toContain("$ 1.350");
  });

  it("USD sin TRM: el dd trae el bruto en dólares y nunca «$ 0»", () => {
    const b = bloque(pintar(fila({ bruto: dolares("15"), neto: "—", retencion: null, etiquetas: [RETENCION_POR_CONFIRMAR] })));
    const dd = texto(rotuloEsperado(b)!.parentElement!.querySelector("dd"));
    expect(dd).toContain(dolares("15"));
    expect(dd).not.toMatch(/\$ 0(?![\d.,])/);
  });

  it("lo vencido lo dice (ETIQUETA_VENCIDO) como una etiqueta más", () => {
    const b = bloque(pintar(fila({ vencido: true, etiquetas: [RETENCION_POR_CONFIRMAR, textoNuevo("ETIQUETA_VENCIDO")] })));
    expect([...b.querySelectorAll(".hoja-chip")].map((c) => texto(c))).toContain(textoNuevo("ETIQUETA_VENCIDO"));
  });

  it("NO es una cifra grande: ningún elemento del próximo lleva la clase de las cifras de la hoja ni su marca", () => {
    const b = bloque(pintar(fila()));
    expect(b.querySelector(".hoja-cifra, .hoja-cifras, [data-cifra]")).toBeNull();
    const dd = rotuloEsperado(b)!.parentElement!;
    for (const x of [dd, ...dd.querySelectorAll("*")]) expect(x.getAttribute("class") ?? "", x.tagName).not.toMatch(/cifra|grande/);
  });

  it("el texto de la etiqueta en el HTML no se interpreta: es texto de React", () => {
    const b = bloque(pintar(fila({ etiquetas: ["<img src=x onerror=1>"], calculado: "<b>x</b>" })));
    expect(b.querySelector("img, script")).toBeNull();
    expect(texto(b)).toContain("<img src=x onerror=1>");
    expect(texto(b)).toContain("<b>x</b>");
  });

  it("sin esperado (null): no aparece el rótulo ni nada de lo suyo", () => {
    const b = bloque(pintar(null));
    expect(rotuloEsperado(b)).toBeUndefined();
    expect(texto(b)).not.toContain("CALCULADO-FICT");
    expect(texto(b)).not.toContain(RETENCION_POR_CONFIRMAR);
  });

  it("nada de lo pintado da consejo, promete frescura diaria ni nombra comandos", () => {
    const t = texto(pintar(fila({ etiquetas: [RETENCION_POR_CONFIRMAR, textoNuevo("ETIQUETA_VENCIDO")], vencido: true })));
    expect(prohibidasEn(t)).toEqual([]);
    expect(t).not.toMatch(/cada d[ií]a|diari[oa]|se actualiza solo|en tiempo real|recalcular-esperados|\bCLI\b|launchd|cargar/i);
  });
});

// ───────────── Arreglos de pantalla de F4 (ROJO): el chip «neto de retención» (code-review MEDIO-1 y BAJO-2), la salvedad de dólares dentro del <dd> (BAJO-9) y el registro de descartes (seguridad BAJO-3) ─────────────
// CONTRATO DEL VERDE: (5) sin neto en pesos (neto «—», bruto en dólares) la hoja NO pinta el chip «neto de retención» aunque la etiqueta sea retención estimada o por defecto, y el serializador (esperados-vista.test.ts)
// no emite esas notas de retención; (6) en esa misma fila el <dd> de «Esperado» es `<valor en USD> · <NOTA_USD_SIN_CONVERTIR>`; (8) un descarte deja UN console.warn `[esperados] DESCARTADOS CODIGO=n …`, solo códigos y conteos.
const textoDelDd = (b: HTMLElement) => texto(rotuloEsperado(b)!.parentElement!.querySelector("dd"));
const chipsDe = (b: HTMLElement) => [...b.querySelectorAll(".hoja-chip")].map((c) => texto(c));
const CHIP_NETO = "neto de retención";
const usdSinTrmFila = (c: Partial<EsperadoVistaHoja> = {}) =>
  fila({ bruto: dolares("15"), neto: SIN_CIFRA, retencion: null, etiquetas: [NOTA_USD_SIN_CONVERTIR, PROVISIONAL_SIN_TRM, RETENCION_POR_CONFIRMAR], ...c });

describe("DividendosHoja · el chip «neto de retención» solo sale sobre un neto en pesos", () => {
  it("control (hoy): con retención estimada y un neto en pesos, el chip «neto de retención» SÍ sale, junto a la nota de retención estimada", () => {
    const b = bloque(pintar(fila({ retencion: "$ 150", neto: "$ 1.350", etiquetas: [RETENCION_ESTIMADA_NOTA] })));
    expect(chipsDe(b)).toContain(CHIP_NETO);
    expect(chipsDe(b)).toContain(RETENCION_ESTIMADA_NOTA);
  });

  it("control (hoy): con retención por defecto y un neto en pesos, el chip también sale", () => {
    const b = bloque(pintar(fila({ retencion: "$ 105", neto: "$ 1.395", etiquetas: [textoNuevo("RETENCION_POR_DEFECTO_NOTA")] })));
    expect(chipsDe(b)).toContain(CHIP_NETO);
  });

  it.each(["retención estimada (aprendida)", "retención por defecto"])("neto «—» y bruto en dólares con %s: NO hay chip «neto de retención» y el dd no dice «neto»", (nombre) => {
    const nota: string = nombre.includes("estimada") ? RETENCION_ESTIMADA_NOTA : textoNuevo("RETENCION_POR_DEFECTO_NOTA");
    const b = bloque(pintar(usdSinTrmFila({ etiquetas: [NOTA_USD_SIN_CONVERTIR, PROVISIONAL_SIN_TRM, nota] })));
    expect(chipsDe(b)).not.toContain(CHIP_NETO);
    expect(texto(b)).not.toMatch(/neto de retenci[óo]n/i);
    expect(textoDelDd(b)).not.toMatch(/neto/i);
  });
});

describe("DividendosHoja · USD sin TRM: la salvedad va DENTRO del <dd> de «Esperado»", () => {
  it("control: la constante dice «en USD, no se convierte» (fijada a mano)", () => {
    expect(NOTA_USD_SIN_CONVERTIR).toBe("en USD, no se convierte");
  });

  it("el dd es `<valor en USD> · <NOTA_USD_SIN_CONVERTIR>` y nunca «$ 0»", () => {
    const dd = textoDelDd(bloque(pintar(usdSinTrmFila())));
    expect(dd).toBe(`${dolares("15")} · ${NOTA_USD_SIN_CONVERTIR}`);
    expect(dd).toContain(dolares("15"));
    expect(dd).toContain(NOTA_USD_SIN_CONVERTIR);
    expect(dd).not.toMatch(/\$ 0(?![\d.,])/);
  });

  it("la salvedad sigue a la vista como chip (no se quita de las etiquetas) y «Estimado» (en pesos) no cambia", () => {
    const b = bloque(pintar(usdSinTrmFila()));
    expect(chipsDe(b)).toContain(NOTA_USD_SIN_CONVERTIR);
    expect(texto([...b.querySelectorAll("dt")].find((dt) => texto(dt) === "Estimado")!.parentElement!.querySelector("dd"))).toMatch(/bruto \(estimado, con 60 acciones\)/);
  });

  it("con un neto en pesos el dd NO lleva la salvedad: solo la cifra", () => {
    const dd = textoDelDd(bloque(pintar(fila({ neto: "$ 1.500" }))));
    expect(dd).toBe("$ 1.500");
    expect(dd).not.toContain(NOTA_USD_SIN_CONVERTIR);
  });
});

describe("la carga registra los descartes: solo códigos y conteos, ningún id, clave ni valor", () => {
  const FORMATO = /^\[esperados\] DESCARTADOS( [A-Z_]+=\d+)+$/;
  let aviso: MockInstance<typeof console.warn>;
  beforeEach(() => {
    aviso = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    for (const f of ["log", "info", "debug"] as const) vi.spyOn(console, f).mockImplementation(() => undefined);
  });
  const todo = (): string => [console.error, console.warn, console.log, console.info, console.debug].flatMap((f) => vi.mocked(f).mock.calls.map((a) => JSON.stringify(a))).join("\n");

  it("control: un esperado coherente con su decreto no deja ningún console.warn", async () => {
    await cargar({ esperados: [esperadoDe()] });
    expect(aviso).not.toHaveBeenCalled();
  });

  it("control: sin esperados guardados tampoco hay aviso", async () => {
    await cargar();
    expect(aviso).not.toHaveBeenCalled();
  });

  it("un esperado de otra versión del decreto se descarta: UN console.warn con el formato fijo y la hoja sale igual", async () => {
    const { estado } = await cargar({ esperados: [esperadoDe({ decretoVersion: 2 })] });
    expect(estado.tipo).toBe("OK");
    expect(aviso).toHaveBeenCalledTimes(1);
    const args = aviso.mock.calls[0]!;
    expect(args).toHaveLength(1);
    expect(String(args[0])).toMatch(FORMATO);
  });

  it("lo registrado no trae ids, claves, valores ni nombres sembrados", async () => {
    const e = esperadoDe({ decretoVersion: 2 });
    await cargar({ esperados: [e] });
    expect(aviso).toHaveBeenCalledTimes(1);
    const registro = todo();
    for (const x of [e.clave, "dec-1", ID, "1500", "1.500", "1.500,00", "60", "2027-07", "sfc:FICT-1", String(e.instrumentoId)]) expect(registro, `el registro no puede decir «${x}»`).not.toContain(x);
  });

  it("dos descartes de la misma especie siguen siendo UN solo console.warn (con el conteo)", async () => {
    const dos = [
      proximo({ id: "dec-1", version: 1, cuota: 1, referenciaOficial: "sfc:FICT-1" }),
      proximo({ id: "dec-2", version: 1, cuota: 2, fechaAnuncio: dia("2027-05-02"), fechaEx: dia("2027-09-08"), fechaPago: dia("2027-09-20"), referenciaOficial: "sfc:FICT-2" }),
    ];
    await cargar({ proximos: dos, esperados: [esperadoDe({ decretoVersion: 2 }), esperadoDe({ decretoId: "dec-2", cuota: 2, fechaAnuncio: dia("2027-05-02"), decretoVersion: 2, fechaDerecho: dia("2027-09-08"), fechaPago: dia("2027-09-20") })] });
    expect(aviso).toHaveBeenCalledTimes(1);
    expect(String(aviso.mock.calls[0]![0])).toMatch(FORMATO);
    expect(String(aviso.mock.calls[0]![0])).toMatch(/=2\b/);
  });
});
