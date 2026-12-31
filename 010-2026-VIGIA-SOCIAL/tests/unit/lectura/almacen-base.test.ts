/**
 * El almacén sobre la base, con una transacción simulada: qué pide, en qué orden y cómo lee lo que vuelve. Que el
 * SQL haga lo que dice lo prueba `tests/integracion/lectura-almacen.test.ts` con las mismas baterías.
 */
import { describe, expect, test } from "vitest";
import { ErrorTurnoPerdido } from "@/lectura/almacen";
import { crearAlmacenBase } from "@/lectura/almacen-base";
import { ErrorRespuestaDeLectura } from "@/lectura/base-filas";
import { estadoInicial } from "@/lectura/recorrido";
import { CIFRAS, clave, INICIO, mencionNueva, nueva, uuid } from "./apoyo/contrato-base";
import { SIN_RELECTURA } from "./apoyo/sin-relectura";
import { baseSimulada } from "./apoyo/transaccion-simulada";

const montar = (responder?: Parameters<typeof baseSimulada>[0]) => {
  const base = baseSimulada(responder);
  return Object.assign(base, { almacen: crearAlmacenBase({ clienteId: "inventado", enTransaccion: base.enTransaccion, ahora: () => INICIO, turnoMs: 1_000 }) });
};
const lote = { estado: estadoInicial("propias"), nuevas: [], cifras: [] };
const TURNO = /UPDATE lectura_cliente SET turno_vence_en/;

describe("el turno", () => {
  test.each([[1, true], [0, false]])("tomarlo: con %i fila cambiada, %s", async (filas, esperado) => {
    const m = montar((sql) => (/SET turno_id/.test(sql) ? filas : 1));
    expect(await m.almacen.tomarTurno(uuid(1))).toBe(esperado);
    expect(m.sentencias[0]).toMatch(/pg_advisory_xact_lock/);
    expect(m.valores()).toContain(new Date(INICIO.getTime() + 1_000).toISOString());
  });

  test("soltar solo toca el propio", async () => {
    const m = montar();
    await m.almacen.soltarTurno(uuid(1));
    expect(m.sentencias.at(-1)).toMatch(/SET turno_id = NULL.*WHERE turno_id =/);
  });

  test.each([
    ["una página", (a: ReturnType<typeof montar>["almacen"]) => a.guardarPagina(uuid(1), lote)],
    ["una relectura", (a: ReturnType<typeof montar>["almacen"]) => a.guardarRelectura(uuid(1), { dia: "2030-01-02" })],
    ["la pausa", (a: ReturnType<typeof montar>["almacen"]) =>
      a.estadoDeCiclo(uuid(1)).guardar({ pausa: { fallas: 0, hasta: null, motivo: null }, freno: null })],
  ])("sin turno, guardar %s falla y no escribe nada más", async (_caso, guardar) => {
    const m = montar((sql) => (TURNO.test(sql) ? 0 : 1));
    await expect(guardar(m.almacen)).rejects.toThrow(ErrorTurnoPerdido);
    expect(m.sentencias[0]).toMatch(/pg_advisory_xact_lock/);
    expect(m.sentencias.at(-1)).toMatch(TURNO);
  });
});

describe("guardar una página", () => {
  test("terceros y huella solo de las filas que entraron", async () => {
    const [dentro, fuera] = [mencionNueva(2), nueva(1)];
    const m = montar((sql) => (/INSERT INTO publicacion \(/.test(sql) ? [{ id: dentro.fila.id }] : 1));
    await m.almacen.guardarPagina(uuid(1), { ...lote, nuevas: [dentro, fuera] });
    expect(m.sentencias.filter((s) => /INSERT INTO publicacion_tercero/.test(s))).toEqual([]);
    expect(m.de(/INSERT INTO publicacion_huella/)).toContain(dentro.huella.toString("hex"));
    expect(m.de(/INSERT INTO publicacion_huella/)).not.toContain(fuera.huella.toString("hex"));
  });

  test("una propia que entra guarda sus terceros y ninguna huella", async () => {
    const propia = nueva(1);
    const m = montar((sql) => (/INSERT INTO publicacion \(/.test(sql) ? [{ id: propia.fila.id }] : 1));
    await m.almacen.guardarPagina(uuid(1), { ...lote, nuevas: [propia] });
    expect(m.de(/INSERT INTO publicacion_tercero/)).toContain('"responde_a":"95"');
    expect(m.sentencias.filter((s) => /^(INSERT INTO|DELETE FROM) publicacion_huella/.test(s))).toEqual([]);
  });

  test("las cifras van en la misma transacción, antes del estado", async () => {
    const m = montar();
    await m.almacen.guardarPagina(uuid(1), { ...lote, cifras: [{ xId: "1", leidaEn: INICIO, cifras: CIFRAS }] });
    const orden = (patron: RegExp) => m.sentencias.findIndex((s) => patron.test(s));
    expect(orden(/publicacion_cifras/)).toBeGreaterThan(orden(TURNO));
    expect(orden(/INSERT INTO lectura_fuente/)).toBeGreaterThan(orden(/publicacion_cifras/));
    expect(m.transacciones()).toBe(1);
  });
});

describe("escribir el recorrido", () => {
  const recorrido = { porPagina: 5, cursor: "c", candidata: "43", recibidas: 7, iniciadoEn: INICIO };

  test.each([
    [{ tipo: "id", id: "41" } as const, ["41", null]],
    [{ tipo: "fecha", fecha: INICIO } as const, [null, INICIO.toISOString()]],
  ])("desde %o va en su columna y la otra queda nula", async (desde, columnas) => {
    const m = montar();
    const estado = { ...estadoInicial("propias"), recorrido: { ...recorrido, desde } };
    await m.almacen.guardarPagina(uuid(1), { ...lote, estado });
    const valores = m.valores();
    const i = valores.indexOf("propias");
    // fuente, marca, marcaEn, desde_id, desde_fecha, por_pagina
    expect(valores.slice(i + 3, i + 6)).toEqual([...columnas, 5]);
  });
});

const FUENTE = {
  marca: "41", marca_en: INICIO, por_pagina: null, desde_id: null, desde_fecha: null, cursor: null, candidata: null,
  recibidas: null, iniciado_en: null, vueltas: 1, descartadas: 2, apartadas: 3, posible_hueco: true, dudoso_hasta: INICIO,
  historia_parcial: false,
};

describe("leer lo guardado", () => {
  test("sin filas, los estados iniciales", async () => {
    const m = montar(() => []);
    expect(await m.almacen.leerEstado("menciones")).toEqual(estadoInicial("menciones"));
    expect(await m.almacen.leerRelectura()).toEqual(SIN_RELECTURA);
  });

  test("una fuente con y sin recorrido", async () => {
    let fila: Record<string, unknown> = FUENTE;
    const m = montar(() => [fila]);
    const base = { fuente: "propias", marca: "41", marcaEn: INICIO, vueltas: 1, descartadas: 2, apartadas: 3, posibleHueco: true,
      dudosoHasta: INICIO, historiaParcial: false };
    expect(await m.almacen.leerEstado("propias")).toEqual({ ...base, recorrido: null });
    const comun = { porPagina: 5, cursor: null, candidata: "43", recibidas: 7, iniciadoEn: INICIO };
    fila = { ...FUENTE, por_pagina: 5, candidata: "43", recibidas: 7, iniciado_en: INICIO, desde_id: "9" };
    expect((await m.almacen.leerEstado("propias")).recorrido).toEqual({ ...comun, desde: { tipo: "id", id: "9" } });
    fila = { ...fila, desde_id: null, desde_fecha: INICIO };
    expect((await m.almacen.leerEstado("propias")).recorrido?.desde).toEqual({ tipo: "fecha", fecha: INICIO });
  });

  test.each([[{ vueltas: "1" }], [{ marca: 4 }], [{ marca_en: "ayer" }], [{ posible_hueco: null }]])(
    "un dato que no se entiende no se inventa: %o",
    async (malo) => {
      const m = montar(() => [{ ...FUENTE, ...malo }]);
      await expect(m.almacen.leerEstado("propias")).rejects.toThrow(ErrorRespuestaDeLectura);
    },
  );

  test("la relectura vuelve con sus once datos", async () => {
    const m = montar(() => [{ relectura_hora_hasta: INICIO, relectura_hora_no_antes_de: null, hora_dia: "2030-01-02",
      hora_acierto_en: null, hora_sin_acierto_desde: null, relectura_dia: "2030-01-03", dia_acierto_en: INICIO,
      dia_sin_acierto_desde: null, seguidores_dia: null, seguidores_acierto_en: null, seguidores_sin_acierto_desde: null }]);
    expect(await m.almacen.leerRelectura()).toEqual(
      { ...SIN_RELECTURA, horaHasta: INICIO, horaDia: "2030-01-02", dia: "2030-01-03", diaAciertoEn: INICIO },
    );
  });

  test("conocidas: por id y por huella vigente", async () => {
    const m = montar((sql) => (/FROM publicacion_huella/.test(sql) ? [{ huella: clave(2).huella.toString("hex") }] : [{ x_id: "1" }]));
    const c = await m.almacen.consultar([clave(1), clave(2)]);
    expect([[...c.presentes], [...c.conHuella]]).toEqual([["1"], ["2"]]);
  });

  test("propias desde una fecha, con la hora de su cifra más nueva", async () => {
    const m = montar(() => [{ creada_en: INICIO, cifra_en: null }]);
    expect(await m.almacen.propiasDesde(INICIO)).toEqual([{ creadaEn: INICIO, cifraEn: null }]);
  });
});

describe("escribir la relectura y borrar", () => {
  test("solo viaja lo que trae; nulo viaja como nulo", async () => {
    const m = montar();
    await m.almacen.guardarRelectura(uuid(1), { horaNoAntesDe: null, seguidores: { dia: "2030-01-02", leidaEn: INICIO, seguidores: 3 } });
    expect(m.de(/UPDATE lectura_cliente SET \(relectura_hora_hasta/)).toContain('{"relectura_hora_no_antes_de":null}');
    expect(m.sentencias.some((s) => /INSERT INTO cuenta_seguidores.*DO NOTHING/.test(s))).toBe(true);
  });

  test("un lote de borrado: cuántas de cada clase, sin turno ni bloqueo que espere", async () => {
    const filas = [2, 1, 0];
    const m = montar((sql) => (/DELETE/.test(sql) ? (filas.shift() ?? 0) : 1));
    expect(await m.almacen.borrarVencido(2)).toEqual({ menciones: 2, terceros: 1, huellas: 0 });
    expect(m.sentencias).toHaveLength(3);
    for (const s of m.sentencias) expect(s).toMatch(/FOR UPDATE SKIP LOCKED/);
  });
});
