/** La parte de la batería de borrar todo lo leído, también con una lectura en curso. */
import { beforeEach, expect, test } from "vitest";
import { ErrorTurnoPerdido } from "@/lectura/almacen";
import { estadoInicial } from "@/lectura/recorrido";
import {
  CIFRAS,
  clave,
  INICIO,
  mencionNueva,
  montar,
  nueva,
  uuid,
  type FabricaAlmacen,
  type Montado,
} from "./contrato-base";
import { SIN_RELECTURA } from "./sin-relectura";

const PAUSA = { pausa: { fallas: 2, hasta: INICIO, motivo: "caida" as const }, freno: { dia: "2030-01-02", sondeos: 1, proximo: INICIO } };

/** La pausa de lo propio, la espera de los extras y lo ya intentado hoy no son de lo leído. */
const QUEDAN = {
  horaDia: "2030-01-02",
  dia: "2030-01-02",
  seguidoresDia: "2030-01-02",
  propioFallas: 3,
  propioHasta: INICIO,
  propioMotivo: "caida" as const,
  propioSinLeerDesde: INICIO,
  extrasNoAntesDe: INICIO,
};

export function contratoDeBorrarLoLeido(fabrica: FabricaAlmacen) {
  let m: Montado;
  const cifras = [{ xId: "1", leidaEn: INICIO, cifras: CIFRAS }];
  const seguidores = { dia: "2030-01-02", leidaEn: INICIO, seguidores: 9 };
  beforeEach(async () => {
    m = await montar(fabrica);
    await m.almacen.tomarTurno(uuid(1));
    await m.almacen.guardarPagina(uuid(1), m.lote({ nuevas: [nueva(1), mencionNueva(2)], cifras }));
    await m.almacen.guardarRelectura(uuid(1), { horaHasta: INICIO, horaNoAntesDe: INICIO, dia: "2030-01-02" });
    await m.almacen.guardarRelectura(uuid(1), { seguidoresDia: "2030-01-02", seguidores });
    await m.almacen.guardarRelectura(uuid(1), { horaSinAciertoDesde: "2030-01-02", diaAciertoEn: INICIO });
    await m.almacen.guardarRelectura(uuid(1), QUEDAN);
    await m.almacen.estadoDeCiclo(uuid(1)).guardar(PAUSA);
  });

  test("no queda nada de lo leído ni por dónde se iba", async () => {
    await m.borrarLoLeido();
    const v = await m.volcar();
    expect([v.filas, v.terceros, v.cifras, v.seguidores]).toEqual([[], [], [], []]);
    expect(await m.almacen.leerEstado("propias")).toEqual(estadoInicial("propias"));
    expect(await m.almacen.leerRelectura()).toEqual({ ...SIN_RELECTURA, ...QUEDAN });
    expect(await m.almacen.propiasDesde(INICIO)).toEqual([]);
  });

  test("quedan las huellas, la pausa y el freno", async () => {
    await m.olvidar(clave(1), new Date(INICIO.getTime() + 60_000));
    const antes = (await m.volcar()).huellas;
    await m.borrarLoLeido();
    expect((await m.volcar()).huellas).toEqual(antes);
    expect(antes).toHaveLength(2);
    expect(await m.almacen.estadoDeCiclo(uuid(1)).leer()).toEqual(PAUSA);
  });

  test("toma el turno: quien leía no guarda nada después, y otro puede tomarlo", async () => {
    await m.borrarLoLeido();
    const pagina = m.almacen.guardarPagina(uuid(1), m.lote({ nuevas: [nueva(3)] }));
    await expect(pagina).rejects.toThrow(ErrorTurnoPerdido);
    await expect(m.almacen.guardarRelectura(uuid(1), { dia: "2030-01-03" })).rejects.toThrow(ErrorTurnoPerdido);
    await expect(m.almacen.estadoDeCiclo(uuid(1)).guardar(PAUSA)).rejects.toThrow(ErrorTurnoPerdido);
    expect([await m.ids(), (await m.almacen.leerRelectura()).dia]).toEqual([[], "2030-01-02"]);
    expect(await m.almacen.tomarTurno(uuid(2))).toBe(true);
  });

  test.each([["antes"], ["después"]])("a la vez que se guarda una página (borrado %s): no queda nada", async (orden) => {
    const guardar = () => m.otraConexion().guardarPagina(uuid(1), m.lote({ nuevas: [nueva(3)] }));
    const borrar = () => m.borrarLoLeido();
    const [a, b] = orden === "antes" ? [borrar, guardar] : [guardar, borrar];
    await Promise.allSettled([a(), b()]);
    expect(await m.ids()).toEqual([]);
    expect(await m.almacen.leerEstado("propias")).toEqual(estadoInicial("propias"));
  });
}
