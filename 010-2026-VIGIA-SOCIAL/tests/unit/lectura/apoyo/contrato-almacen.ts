/**
 * Batería de contrato del almacén de lectura. Hoy corre contra el de memoria y mañana contra la base, con su
 * propia fábrica. Lo que la interfaz no deja ver (filas, borrados) lo da la fábrica.
 */
import { beforeEach, describe, expect, test } from "vitest";
import {
  ErrorTurnoPerdido,
  type Almacen,
  type ClaveDePublicacion,
  type FilaCifrada,
  type LotePagina,
  type PublicacionNueva,
} from "@/lectura/almacen";
import { estadoInicial } from "@/lectura/recorrido";
import type { CifrasX } from "@/x/esquema";

export interface Volcado {
  readonly filas: readonly FilaCifrada[];
  readonly terceros: readonly { readonly xId: string }[];
  readonly cifras: readonly { readonly xId: string }[];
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

export function contratoDelAlmacen(nombre: string, fabrica: FabricaAlmacen): void {
  describe(`contrato del almacén, turno: ${nombre}`, () => contratoDelTurno(fabrica));
  describe(`contrato del almacén, guardado: ${nombre}`, () => contratoDelGuardado(fabrica));
}
