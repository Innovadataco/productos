/**
 * Batería de contrato del almacén de lectura. Hoy corre contra el de memoria y mañana contra la base, con su
 * propia fábrica. Lo que la interfaz no deja ver (filas, borrados) lo da la fábrica.
 */
import { beforeEach, describe, expect, test } from "vitest";
import {
  ErrorTurnoPerdido,
  type Almacen,
  type CifraSeguidores,
  type ClaveDePublicacion,
  type FilaCifrada,
  type LotePagina,
  type LoteRelectura,
  type PublicacionNueva,
} from "@/lectura/almacen";
import { estadoInicial } from "@/lectura/recorrido";
import type { EstadoFuente, Fuente, RegistroTerceros } from "@/lectura/tipos";
import type { CifrasX } from "@/x/esquema";

export interface Volcado {
  readonly filas: readonly FilaCifrada[];
  readonly terceros: readonly RegistroTerceros[];
  readonly cifras: LotePagina["cifras"];
  readonly seguidores: readonly CifraSeguidores[];
}

export interface AlmacenDePrueba {
  readonly almacen: Almacen;
  volcar(): Promise<Volcado>;
  /** Borra la publicación y deja su huella hasta esa fecha, como hará la base. */
  olvidar(clave: ClaveDePublicacion, venceEn: Date): Promise<void>;
}

export type FabricaAlmacen = (o: { readonly ahora: () => Date; readonly turnoMs: number }) => Promise<AlmacenDePrueba>;

const TURNO_MS = 300_000;
const INICIO = new Date("2030-01-02T00:00:00.000Z");
const CIFRAS: CifrasX = { vistas: 5, meGusta: 4, reposts: 3, citas: 2, respuestas: 1 };
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const huella = (n: number) => Buffer.alloc(32, n);
const clave = (n: number): ClaveDePublicacion => ({ xId: String(n), huella: huella(n) });

function nueva(n: number, idFila = n): PublicacionNueva {
  return {
    fila: {
      id: uuid(idFila),
      xId: String(n),
      origen: "propia",
      autorXId: null,
      tipo: "respuesta",
      conversacionXId: null,
      respondeAXId: null,
      creadaEn: INICIO,
      venceEn: null,
      textoSobre: { v: 1, kid: "v1", iv: "aXY=", tag: "dGFn", ct: "Y3Q=" },
      llaveVersion: 1,
    },
    terceros: { xId: String(n), respondeAXId: "95", conversacionXId: "90", venceEn: new Date(INICIO.getTime() + 1_000) },
    huella: huella(n),
    huellaVenceEn: new Date(INICIO.getTime() + 60_000),
  };
}

async function montar(fabrica: FabricaAlmacen) {
  let ahora = INICIO;
  const p = await fabrica({ ahora: () => ahora, turnoMs: TURNO_MS });
  const lote = (cambios: Partial<LotePagina> = {}): LotePagina => ({
    estado: { ...estadoInicial("propias"), marca: "9" },
    nuevas: [],
    cifras: [],
    ...cambios,
  });
  const avanzar = (ms: number) => void (ahora = new Date(ahora.getTime() + ms));
  const ids = async () => (await p.volcar()).filas.map((f) => f.xId).sort();
  return { ...p, lote, avanzar, ids };
}
type Montado = Awaited<ReturnType<typeof montar>>;

function contratoDelTurno(fabrica: FabricaAlmacen) {
  let m: Montado;
  beforeEach(async () => void (m = await montar(fabrica)));

  test("mientras no vence, solo uno lo tiene", async () => {
    expect(await m.almacen.tomarTurno(uuid(1))).toBe(true);
    m.avanzar(TURNO_MS - 1);
    expect(await m.almacen.tomarTurno(uuid(2))).toBe(false);
  });

  test("vencido lo toma otro, y quien lo perdió no guarda ni lo suelta", async () => {
    await m.almacen.tomarTurno(uuid(1));
    m.avanzar(TURNO_MS + 1);
    expect(await m.almacen.tomarTurno(uuid(2))).toBe(true);
    await expect(m.almacen.guardarPagina(uuid(1), m.lote({ nuevas: [nueva(1)] }))).rejects.toThrow(ErrorTurnoPerdido);
    expect([await m.ids(), (await m.almacen.leerEstado("propias")).marca]).toEqual([[], null]);
    await m.almacen.soltarTurno(uuid(1));
    expect(await m.almacen.tomarTurno(uuid(3))).toBe(false);
  });

  test("guardar lo renueva", async () => {
    await m.almacen.tomarTurno(uuid(1));
    m.avanzar(TURNO_MS - 1);
    await m.almacen.guardarPagina(uuid(1), m.lote());
    m.avanzar(TURNO_MS - 1);
    expect(await m.almacen.tomarTurno(uuid(2))).toBe(false);
  });

  test("soltado, lo toma otro y el anterior ya no guarda", async () => {
    await m.almacen.tomarTurno(uuid(1));
    await m.almacen.soltarTurno(uuid(1));
    await expect(m.almacen.guardarPagina(uuid(1), m.lote())).rejects.toThrow(ErrorTurnoPerdido);
    expect(await m.almacen.tomarTurno(uuid(2))).toBe(true);
  });
}

function contratoDelGuardado(fabrica: FabricaAlmacen) {
  let m: Montado;
  const guardar = (cambios: Partial<LotePagina>) => m.almacen.guardarPagina(uuid(1), m.lote(cambios));
  const contar = async () => {
    const v = await m.volcar();
    return [v.filas.length, v.terceros.length, v.cifras.length];
  };
  beforeEach(async () => {
    m = await montar(fabrica);
    await m.almacen.tomarTurno(uuid(1));
  });

  test("una fuente sin leer tiene el estado inicial", async () => {
    expect(await m.almacen.leerEstado("menciones")).toEqual(estadoInicial("menciones"));
  });

  test("guarda filas, terceros, cifras y estado de una vez", async () => {
    await guardar({ nuevas: [nueva(1)], cifras: [{ xId: "1", leidaEn: INICIO, cifras: CIFRAS }] });
    expect(await contar()).toEqual([1, 1, 1]);
    expect((await m.almacen.leerEstado("propias")).marca).toBe("9");
    const conocidas = await m.almacen.consultar([clave(1), clave(2)]);
    expect([[...conocidas.presentes], [...conocidas.conHuella]]).toEqual([["1"], ["1"]]);
  });

  test("todo o nada: si una fila no entra, no queda nada", async () => {
    await expect(guardar({ nuevas: [nueva(1), nueva(2, 1)] })).rejects.toThrow();
    expect(await contar()).toEqual([0, 0, 0]);
    expect((await m.almacen.leerEstado("propias")).marca).toBeNull();
  });

  test("la que ya está no se duplica ni recrea terceros, pero suma cifras", async () => {
    const cifras = [{ xId: "1", leidaEn: INICIO, cifras: CIFRAS }];
    await guardar({ nuevas: [nueva(1)], cifras });
    // Ya vencida su huella (como nace en la historia vieja): quien lo impide es la fila.
    m.avanzar(60_000);
    await guardar({ nuevas: [nueva(1, 7)], cifras });
    expect(await contar()).toEqual([1, 1, 2]);
  });

  test("con huella vigente no entra, ni sus terceros ni sus cifras", async () => {
    await m.olvidar(clave(1), new Date(INICIO.getTime() + 1_000));
    await guardar({ nuevas: [nueva(1)], cifras: [{ xId: "1", leidaEn: INICIO, cifras: CIFRAS }] });
    expect(await contar()).toEqual([0, 0, 0]);
  });

  test("una huella vencida ya no cuenta", async () => {
    await m.olvidar(clave(1), new Date(INICIO.getTime() + 1_000));
    m.avanzar(1_000);
    expect([...(await m.almacen.consultar([clave(1)])).conHuella]).toEqual([]);
    await guardar({ nuevas: [nueva(1)] });
    expect(await m.ids()).toEqual(["1"]);
  });
}

const lleno = (fuente: Fuente, desde: "id" | "fecha"): EstadoFuente => ({
  fuente,
  marca: "9223372036854775807",
  marcaEn: new Date("2030-01-01T10:00:00.123Z"),
  recorrido: {
    desde: desde === "id" ? { tipo: "id", id: "41" } : { tipo: "fecha", fecha: new Date("2029-12-28T00:00:00.456Z") },
    porPagina: 100,
    cursor: "cursor-inventado",
    candidata: "43",
    recibidas: 700,
    iniciadoEn: new Date("2030-01-01T11:00:00.789Z"),
  },
  vueltas: 2,
  descartadas: 3,
  posibleHueco: true,
  historiaParcial: true,
});

function contratoDeIdaYVuelta(fabrica: FabricaAlmacen) {
  let m: Montado;
  beforeEach(async () => {
    m = await montar(fabrica);
    await m.almacen.tomarTurno(uuid(1));
  });

  test.each<["id" | "fecha"]>([["id"], ["fecha"]])("el estado vuelve entero en las dos fuentes (desde %s)", async (desde) => {
    for (const fuente of ["menciones", "propias"] as const) {
      await m.almacen.guardarPagina(uuid(1), m.lote({ estado: lleno(fuente, desde) }));
    }
    for (const fuente of ["menciones", "propias"] as const) {
      expect(await m.almacen.leerEstado(fuente)).toEqual(lleno(fuente, desde));
    }
  });

  test("la fila y sus terceros vuelven enteros", async () => {
    const base = nueva(1);
    const fila: FilaCifrada = {
      ...base.fila,
      origen: "mencion",
      autorXId: "200",
      conversacionXId: "90",
      respondeAXId: "95",
      venceEn: new Date("2030-01-05T00:00:00.321Z"),
      llaveVersion: 3,
    };
    await m.almacen.guardarPagina(uuid(1), m.lote({ nuevas: [{ ...base, fila }] }));
    const v = await m.volcar();
    expect([v.filas, v.terceros]).toEqual([[fila], [base.terceros]]);
  });

  test("el mismo id dos veces en un lote entra una vez", async () => {
    await m.almacen.guardarPagina(uuid(1), m.lote({ nuevas: [nueva(1), nueva(1, 2)] }));
    const v = await m.volcar();
    expect([v.filas.length, v.terceros.length]).toEqual([1, 1]);
  });

  test("el estado del ciclo lo escribe quien tiene el turno", async () => {
    const estado = { pausa: { fallas: 2, hasta: INICIO, motivo: "caida" as const }, freno: null };
    await m.almacen.estadoDeCiclo(uuid(1)).guardar(estado);
    const ajeno = m.almacen.estadoDeCiclo(uuid(2));
    await expect(ajeno.guardar({ ...estado, pausa: { fallas: 0, hasta: null, motivo: null } })).rejects.toThrow(
      ErrorTurnoPerdido,
    );
    expect(await ajeno.leer()).toEqual(estado);
  });
}

function contratoDeSimultaneos(fabrica: FabricaAlmacen) {
  let m: Montado;
  beforeEach(async () => void (m = await montar(fabrica)));

  test("tomar el turno a la vez: solo uno", async () => {
    const tomados = await Promise.all([1, 2, 3, 4].map((n) => m.almacen.tomarTurno(uuid(n))));
    expect(tomados.filter(Boolean)).toHaveLength(1);
  });

  test("guardar y perder el turno a la vez: gana uno solo", async () => {
    await m.almacen.tomarTurno(uuid(1));
    m.avanzar(TURNO_MS + 1);
    const [guardado, tomado] = await Promise.allSettled([
      m.almacen.guardarPagina(uuid(1), m.lote({ nuevas: [nueva(1)] })),
      m.almacen.tomarTurno(uuid(2)),
    ]);
    const guardo = guardado.status === "fulfilled";
    const tomo = tomado.status === "fulfilled" && tomado.value;
    expect(guardo).not.toBe(tomo);
    expect(await m.ids()).toEqual(guardo ? ["1"] : []);
  });

  test.each([["antes"], ["después"]])("olvidar a la vez que se guarda (%s): no queda", async (orden) => {
    await m.almacen.tomarTurno(uuid(1));
    const guardar = () => m.almacen.guardarPagina(uuid(1), m.lote({ nuevas: [nueva(1)] }));
    const olvidar = () => m.olvidar(clave(1), new Date(INICIO.getTime() + 60_000));
    await Promise.all(orden === "antes" ? [olvidar(), guardar()] : [guardar(), olvidar()]);
    const v = await m.volcar();
    expect([v.filas, v.terceros]).toEqual([[], []]);
  });
}

const SIN_RELECTURA = { horaHasta: null, dia: null, seguidoresDia: null };

function contratoDeRelectura(fabrica: FabricaAlmacen) {
  let m: Montado;
  const releer = (lote: LoteRelectura) => m.almacen.guardarRelectura(uuid(1), lote);
  const cifrasDe = (xId: string) => [{ xId, leidaEn: INICIO, cifras: CIFRAS }];
  const seguidores = (n: number) => ({ dia: "2030-01-02", leidaEn: INICIO, seguidores: n });
  beforeEach(async () => {
    m = await montar(fabrica);
    await m.almacen.tomarTurno(uuid(1));
  });

  test("sin releer nada está vacía", async () => {
    expect(await m.almacen.leerRelectura()).toEqual(SIN_RELECTURA);
    expect((await m.volcar()).seguidores).toEqual([]);
  });

  test("cada dato cambia solo lo que trae", async () => {
    await releer({ horaHasta: INICIO });
    await releer({ dia: "2030-01-02" });
    await releer({ seguidoresDia: "2030-01-03" });
    await releer({});
    expect(await m.almacen.leerRelectura()).toEqual({ horaHasta: INICIO, dia: "2030-01-02", seguidoresDia: "2030-01-03" });
  });

  test("agrega una fila de cifras por relectura, solo de lo guardado, sin tocar publicaciones ni fuentes", async () => {
    await m.almacen.guardarPagina(uuid(1), m.lote({ nuevas: [nueva(1)], cifras: cifrasDe("1") }));
    const antes = await m.volcar();
    const estado = await m.almacen.leerEstado("propias");
    await releer({ cifras: [...cifrasDe("1"), ...cifrasDe("2")] });
    const despues = await m.volcar();
    expect(despues.cifras).toEqual([...cifrasDe("1"), ...cifrasDe("1")]);
    expect([despues.filas, despues.terceros]).toEqual([antes.filas, antes.terceros]);
    expect(await m.almacen.leerEstado("propias")).toEqual(estado);
  });

  test("una cifra de seguidores por día: la primera manda", async () => {
    await releer({ seguidores: seguidores(10) });
    await releer({ seguidores: seguidores(11) });
    expect((await m.volcar()).seguidores).toEqual([seguidores(10)]);
  });

  test("quien no tiene el turno no anota ni guarda nada", async () => {
    await m.almacen.guardarPagina(uuid(1), m.lote({ nuevas: [nueva(1)] }));
    const lote = { cifras: cifrasDe("1"), horaHasta: INICIO, seguidores: seguidores(10) };
    await expect(m.almacen.guardarRelectura(uuid(2), lote)).rejects.toThrow(ErrorTurnoPerdido);
    expect(await m.almacen.leerRelectura()).toEqual(SIN_RELECTURA);
    const v = await m.volcar();
    expect([v.cifras, v.seguidores]).toEqual([[], []]);
  });

  test("anotar renueva el turno", async () => {
    m.avanzar(TURNO_MS - 1);
    await releer({ dia: "2030-01-02" });
    m.avanzar(TURNO_MS - 1);
    expect(await m.almacen.tomarTurno(uuid(2))).toBe(false);
  });

  test("las fechas de las propias desde una fecha, incluida; ni menciones ni borradas", async () => {
    const enSegundo = (n: number, segundos: number, origen: "propia" | "mencion" = "propia") => {
      const base = nueva(n);
      const creadaEn = new Date(INICIO.getTime() + segundos * 1_000);
      return { ...base, fila: { ...base.fila, origen, creadaEn } };
    };
    const nuevas = [enSegundo(1, 0), enSegundo(2, 10), enSegundo(3, 20, "mencion"), enSegundo(4, 30)];
    await m.almacen.guardarPagina(uuid(1), m.lote({ nuevas }));
    await m.olvidar(clave(4), new Date(INICIO.getTime() + 60_000));
    const fechas = await m.almacen.fechasDePropias(new Date(INICIO.getTime() + 10_000));
    expect(fechas).toEqual([new Date(INICIO.getTime() + 10_000)]);
    expect(await m.almacen.fechasDePropias(INICIO)).toHaveLength(2);
  });
}

export function contratoDelAlmacen(nombre: string, fabrica: FabricaAlmacen): void {
  describe(`contrato del almacén, ida y vuelta: ${nombre}`, () => contratoDeIdaYVuelta(fabrica));
  describe(`contrato del almacén, a la vez: ${nombre}`, () => contratoDeSimultaneos(fabrica));
  describe(`contrato del almacén, turno: ${nombre}`, () => contratoDelTurno(fabrica));
  describe(`contrato del almacén, guardado: ${nombre}`, () => contratoDelGuardado(fabrica));
  describe(`contrato del almacén, relecturas: ${nombre}`, () => contratoDeRelectura(fabrica));
}
