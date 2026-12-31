/**
 * Batería de contrato de la cola de análisis. Solo usa la interfaz y lo que la fábrica deja ver: hoy corre contra la
 * de memoria y mañana contra PostgreSQL. Las horas son de 2030 para no chocar con el reloj de la base.
 */
import { randomUUID } from "node:crypto";
import { describe, expect, test } from "vitest";
import type { Cierre, Cola, MencionTomada } from "@/analisis/cola";
import type { Siembra } from "./cola-memoria";

export interface Observada {
  readonly estado: string;
  readonly fallosPropios: number;
  readonly motivo: string | null;
  readonly proximoEn: Date | null;
}

export interface BancoDeCola {
  readonly cola: Cola;
  /** Dos clientes activos y sin menciones. */
  readonly clientes: readonly [string, string];
  sembrar(cliente: string, siembra: Siembra): Promise<string>;
  mirar(cliente: string, id: string): Promise<Observada>;
}

export type FabricaCola = () => Promise<BancoDeCola>;

const TURNO_MS = 180_000;
const T0 = Date.UTC(2030, 0, 1, 12);
const en = (segundos: number) => new Date(T0 + segundos * 1000);

const CLASIFICADA: Cierre = {
  tipo: "clasificada",
  etiquetas: { postura: "en_contra", tema: "otro", gravedad: "baja" },
  contexto: "no_aplica",
  sello: "sello inventado",
  modelo: "modelo-inventado",
  versionInstrucciones: "v0",
  duracionMs: 1,
};

async function montar(fabrica: FabricaCola) {
  const banco = await fabrica();
  const [uno, otro] = banco.clientes;
  const sembrar = (creada = 0, cliente = uno, vence = 3_600) =>
    banco.sembrar(cliente, { texto: "texto inventado", creadaEn: en(creada), venceEn: en(vence) });
  const tomar = (cuando: number, cliente = uno) =>
    banco.cola.tomar(cliente, { ahora: en(cuando), turnoMs: TURNO_MS });
  const exigir = async (cuando: number, cliente = uno): Promise<MencionTomada> => {
    const tomada = await tomar(cuando, cliente);
    if (!tomada) throw new Error("se esperaba una mención");
    return tomada;
  };
  const fallar = (t: MencionTomada, fallos: number, proximo: number, cuando: number) =>
    banco.cola.cerrar(uno, t.turnoId, { tipo: "fallo", fallosPropios: fallos, proximoEn: en(proximo) }, en(cuando));
  return { ...banco, uno, otro, sembrar, tomar, exigir, fallar };
}

function contratoDeToma(fabrica: FabricaCola) {
  test("lista los clientes", async () => {
    const m = await montar(fabrica);
    expect(await m.cola.clientes()).toEqual(expect.arrayContaining([m.uno, m.otro]));
  });

  test("entrega la más nueva y no la repite mientras tiene turno", async () => {
    const m = await montar(fabrica);
    const vieja = await m.sembrar(1);
    const nueva = await m.sembrar(2);
    expect((await m.exigir(10)).id).toBe(nueva);
    expect((await m.exigir(10)).id).toBe(vieja);
    expect(await m.tomar(10_000)).toBeNull();
  });

  test("la que ya falló va al final y solo con su plazo cumplido", async () => {
    const m = await montar(fabrica);
    const vieja = await m.sembrar(1);
    const fallada = await m.sembrar(2);
    expect(await m.fallar(await m.exigir(10), 1, 70, 11)).toBe(true);
    expect((await m.exigir(100)).id).toBe(vieja);
    expect((await m.exigir(100)).id).toBe(fallada);
  });

  test("antes de su plazo no se entrega", async () => {
    const m = await montar(fabrica);
    await m.sembrar();
    await m.fallar(await m.exigir(10), 1, 70, 11);
    expect(await m.tomar(69)).toBeNull();
    expect((await m.exigir(70)).fallosPropios).toBe(1);
  });

  test("no entrega la de otro cliente ni una vencida", async () => {
    const m = await montar(fabrica);
    await m.sembrar(0, m.otro);
    await m.sembrar(0, m.uno, 50);
    expect(await m.tomar(50)).toBeNull();
  });
}

function contratoDeCierre(fabrica: FabricaCola) {
  test.each<[string, Cierre, string, string | null]>([
    ["clasificada", CLASIFICADA, "clasificada", null],
    ["sin texto", { tipo: "sin_texto" }, "sin_texto", null],
    ["por revisar", { tipo: "por_revisar", motivo: "muy_larga" }, "por_revisar", "muy_larga"],
  ])("cerrada como %s, no vuelve a salir", async (_nombre, cierre, estado, motivo) => {
    const m = await montar(fabrica);
    const id = await m.sembrar();
    expect(await m.cola.cerrar(m.uno, (await m.exigir(10)).turnoId, cierre, en(11))).toBe(true);
    expect(await m.mirar(m.uno, id)).toMatchObject({ estado, motivo });
    expect(await m.tomar(1_000)).toBeNull();
  });

  test.each<[string, number, number]>([
    ["el turno venció", 3_600, 10 + TURNO_MS / 1000],
    ["la mención venció", 50, 50],
  ])("no escribe si %s", async (_nombre, vence, cuando) => {
    const m = await montar(fabrica);
    const id = await m.sembrar(0, m.uno, vence);
    const { turnoId } = await m.exigir(10);
    expect(await m.cola.cerrar(m.uno, turnoId, CLASIFICADA, en(cuando))).toBe(false);
    expect((await m.mirar(m.uno, id)).estado).toBe("pendiente");
  });

  test("no escribe con un turno ajeno, ni desde otro cliente, ni dos veces", async () => {
    const m = await montar(fabrica);
    await m.sembrar();
    const { turnoId } = await m.exigir(10);
    expect(await m.cola.cerrar(m.uno, randomUUID(), CLASIFICADA, en(11))).toBe(false);
    expect(await m.cola.cerrar(m.otro, turnoId, CLASIFICADA, en(11))).toBe(false);
    expect(await m.cola.cerrar(m.uno, turnoId, CLASIFICADA, en(11))).toBe(true);
    expect(await m.cola.cerrar(m.uno, turnoId, CLASIFICADA, en(12))).toBe(false);
  });

  test("soltar la devuelve sin contar, y con su motivo si lo trae", async () => {
    const m = await montar(fabrica);
    const id = await m.sembrar();
    const { turnoId } = await m.exigir(10);
    expect(await m.cola.soltar(m.uno, turnoId, { ahora: en(11), motivo: "sin_saldo" })).toBe(true);
    expect(await m.mirar(m.uno, id)).toMatchObject({ estado: "pendiente", fallosPropios: 0, motivo: "sin_saldo" });
    expect(await m.cola.soltar(m.uno, turnoId, { ahora: en(12) })).toBe(false);
    expect((await m.exigir(12)).id).toBe(id);
  });
}

function contratoDeTurnosVencidos(fabrica: FabricaCola) {
  test("un turno vivo no se barre, y uno vencido no se entrega sin barrer", async () => {
    const m = await montar(fabrica);
    await m.sembrar();
    await m.exigir(0);
    expect(await m.cola.barrerTurnosVencidos(m.uno, en(TURNO_MS / 1000 - 1))).toBe(0);
    expect(await m.tomar(1_000)).toBeNull();
    expect(await m.cola.barrerTurnosVencidos(m.uno, en(TURNO_MS / 1000))).toBe(1);
  });

  test("cada turno vencido cuenta un fallo, y al tercero queda por revisar", async () => {
    const m = await montar(fabrica);
    const id = await m.sembrar(0, m.uno, 100_000);
    for (const [intento, cuando] of [1_000, 2_000, 3_000].entries()) {
      await m.exigir(cuando);
      expect(await m.cola.barrerTurnosVencidos(m.uno, en(cuando + 500))).toBe(1);
      expect((await m.mirar(m.uno, id)).fallosPropios).toBe(intento + 1);
    }
    expect(await m.mirar(m.uno, id)).toMatchObject({ estado: "por_revisar", motivo: "falla_con_este_texto" });
  });
}

function contratoDeMarcas(fabrica: FabricaCola) {
  test("marca una sola pendiente del cliente y no cuenta", async () => {
    const m = await montar(fabrica);
    const ids = [await m.sembrar(1), await m.sembrar(2), await m.sembrar(3, m.otro)];
    await m.cola.marcarSinRespuesta(m.uno, en(10));
    const vistas = await Promise.all([m.mirar(m.uno, ids[0]!), m.mirar(m.uno, ids[1]!), m.mirar(m.otro, ids[2]!)]);
    expect(vistas.filter((v) => v.motivo === "modelo_no_responde")).toHaveLength(1);
    expect(vistas[2]?.motivo).toBeNull();
    expect(vistas.map((v) => v.fallosPropios)).toEqual([0, 0, 0]);
  });

  test("no marca una que ya venció", async () => {
    const m = await montar(fabrica);
    const id = await m.sembrar(1, m.uno, 50);
    await m.cola.marcarSinRespuesta(m.uno, en(50));
    expect((await m.mirar(m.uno, id)).motivo).toBeNull();
  });

  test("limpia la marca también de la que espera reintento, y no toca otros motivos", async () => {
    const m = await montar(fabrica);
    const esperando = await m.sembrar(2);
    await m.fallar(await m.exigir(10), 1, 9_000, 11);
    await m.cola.marcarSinRespuesta(m.uno, en(12));
    const sinSaldo = await m.sembrar(1);
    await m.cola.soltar(m.uno, (await m.exigir(13)).turnoId, { ahora: en(14), motivo: "sin_saldo" });
    await m.cola.limpiarSinRespuesta(m.uno);
    expect((await m.mirar(m.uno, esperando)).motivo).toBeNull();
    expect((await m.mirar(m.uno, sinSaldo)).motivo).toBe("sin_saldo");
  });
}

export function contratoDeLaCola(nombre: string, fabrica: FabricaCola): void {
  describe(`contrato de la cola: ${nombre}`, () => {
    contratoDeToma(fabrica);
    contratoDeCierre(fabrica);
    contratoDeTurnosVencidos(fabrica);
    contratoDeMarcas(fabrica);
  });
}
