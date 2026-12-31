/**
 * Batería de contrato del almacén de lectura. Hoy corre contra el de memoria y mañana contra la base, con su
 * propia fábrica. Lo que la interfaz no deja ver (filas, borrados) lo da la fábrica.
 */
import { beforeEach, describe, expect, test } from "vitest";
import { ErrorTurnoPerdido, type FilaCifrada, type LotePagina } from "@/lectura/almacen";
import { estadoInicial } from "@/lectura/recorrido";
import type { EstadoFuente, Fuente } from "@/lectura/tipos";
import {
  CIFRAS,
  clave,
  INICIO,
  mencionNueva,
  montar,
  nueva,
  TURNO_MS,
  uuid,
  type FabricaAlmacen,
  type Montado,
} from "./contrato-base";
import { contratoDeBorrarLoLeido } from "./contrato-borrar-lo-leido";
import { contratoDeRelectura, contratoDelBorrado } from "./contrato-relectura";

export type { AlmacenDePrueba, FabricaAlmacen, Volcado } from "./contrato-base";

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
    expect([[...conocidas.presentes], [...conocidas.conHuella]]).toEqual([["1"], []]);
  });

  test("una propia no deja huella; una mención sí, con su plazo", async () => {
    await guardar({ nuevas: [nueva(1), mencionNueva(2)] });
    expect((await m.volcar()).huellas).toEqual([mencionNueva(2).huellaVenceEn]);
    expect([...(await m.almacen.consultar([clave(1), clave(2)])).conHuella]).toEqual(["2"]);
  });

  test("todo o nada: si una fila no entra, no queda nada", async () => {
    await expect(guardar({ nuevas: [nueva(1), nueva(2, 1)] })).rejects.toThrow();
    expect(await contar()).toEqual([0, 0, 0]);
    expect((await m.almacen.leerEstado("propias")).marca).toBeNull();
  });

  test("las apartadas se cuentan con su página: si la página no entra, el conteo tampoco", async () => {
    const estado = { ...estadoInicial("propias"), apartadas: 2 };
    await expect(guardar({ estado, nuevas: [nueva(1), nueva(2, 1)] })).rejects.toThrow();
    expect((await m.almacen.leerEstado("propias")).apartadas).toBe(0);
    await guardar({ estado, nuevas: [nueva(1)] });
    expect((await m.almacen.leerEstado("propias")).apartadas).toBe(2);
  });

  test("la que ya está no se duplica ni recrea terceros, pero suma cifras", async () => {
    const cifras = [{ xId: "1", leidaEn: INICIO, cifras: CIFRAS }];
    await guardar({ nuevas: [nueva(1)], cifras });
    // Sin huella: quien lo impide es la fila.
    await guardar({ nuevas: [nueva(1, 7)], cifras });
    expect(await contar()).toEqual([1, 1, 2]);
  });

  test("con huella vigente no entra, ni sus terceros ni sus cifras", async () => {
    await m.olvidar(clave(1), new Date(INICIO.getTime() + 1_000));
    await guardar({ nuevas: [nueva(1)], cifras: [{ xId: "1", leidaEn: INICIO, cifras: CIFRAS }] });
    expect(await contar()).toEqual([0, 0, 0]);
  });

  test("olvidar borra también sus cifras", async () => {
    await guardar({ nuevas: [nueva(1), nueva(2)], cifras: ["1", "2"].map((xId) => ({ xId, leidaEn: INICIO, cifras: CIFRAS })) });
    await m.olvidar(clave(1), new Date(INICIO.getTime() + 1_000));
    expect((await m.volcar()).cifras.map((c) => c.xId)).toEqual(["2"]);
  });

  test("reinsertada sobre una huella vencida, la huella nace con el plazo nuevo", async () => {
    await m.olvidar(clave(1), new Date(INICIO.getTime() + 1_000));
    m.avanzar(2_000);
    await guardar({ nuevas: [mencionNueva(1)] });
    expect((await m.volcar()).huellas).toEqual([mencionNueva(1).huellaVenceEn]);
    expect([...(await m.almacen.consultar([clave(1)])).conHuella]).toEqual(["1"]);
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
  marca: "1234567890123456789",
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
  apartadas: 2,
  posibleHueco: true,
  dudosoHasta: new Date("2030-01-01T09:00:00.321Z"),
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

  test("una página saltada queda anotada aunque la fuente ya tuviera su fila", async () => {
    const estado = lleno("menciones", "id");
    await m.almacen.guardarPagina(uuid(1), m.lote({ estado: { ...estado, dudosoHasta: null } }));
    expect((await m.almacen.leerEstado("menciones")).dudosoHasta).toBeNull();
    await m.almacen.guardarPagina(uuid(1), m.lote({ estado }));
    expect((await m.almacen.leerEstado("menciones")).dudosoHasta).toEqual(estado.dudosoHasta);
  });

  test("la fila y sus terceros vuelven enteros", async () => {
    const base = nueva(1);
    const fila: FilaCifrada = {
      ...base.fila,
      origen: "mencion",
      autorXId: "200",
      conversacionXId: "90",
      respondeAXId: "95",
      venceEn: new Date(INICIO.getTime() + 3 * 86_400_000 + 321),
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
    const tomados = await Promise.all([1, 2, 3, 4].map((n) => m.otraConexion().tomarTurno(uuid(n))));
    expect(tomados.filter(Boolean)).toHaveLength(1);
  });

  test("guardar y perder el turno a la vez: gana uno solo", async () => {
    await m.almacen.tomarTurno(uuid(1));
    m.avanzar(TURNO_MS + 1);
    const [guardado, tomado] = await Promise.allSettled([
      m.almacen.guardarPagina(uuid(1), m.lote({ nuevas: [nueva(1)] })),
      m.otraConexion().tomarTurno(uuid(2)),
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

export function contratoDelAlmacen(nombre: string, fabrica: FabricaAlmacen): void {
  describe(`contrato del almacén, ida y vuelta: ${nombre}`, () => contratoDeIdaYVuelta(fabrica));
  describe(`contrato del almacén, a la vez: ${nombre}`, () => contratoDeSimultaneos(fabrica));
  describe(`contrato del almacén, turno: ${nombre}`, () => contratoDelTurno(fabrica));
  describe(`contrato del almacén, guardado: ${nombre}`, () => contratoDelGuardado(fabrica));
  describe(`contrato del almacén, relecturas: ${nombre}`, () => contratoDeRelectura(fabrica));
  describe(`contrato del almacén, borrado: ${nombre}`, () => contratoDelBorrado(fabrica));
  describe(`contrato del almacén, borrar lo leído: ${nombre}`, () => contratoDeBorrarLoLeido(fabrica));
}
