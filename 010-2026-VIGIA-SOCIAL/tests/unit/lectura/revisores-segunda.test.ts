/** Segunda pasada: el borrado con ajustes inválidos, la espera de los extras recortada y la página de la pantalla. */
import { describe, expect, test } from "vitest";
import { estadoDeExtras } from "@/lectura/estado-extras";
import { datosDePantalla } from "@/lectura/para-pantalla";
import { estadoInicial } from "@/lectura/recorrido";
import { AJUSTES } from "./apoyo/ajustes";
import { entradas, montarCliente, type Opciones } from "./apoyo/montaje-cliente";
import { SIN_RELECTURA } from "./apoyo/sin-relectura";

const INICIO = new Date("2030-01-02T00:00:00.000Z");
const DIA_MIN = 24 * 60;
const enDias = (n: number, desde = INICIO) => new Date(desde.getTime() + n * DIA_MIN * 60_000);
const esPerfil = (u: URL) => u.pathname.endsWith("me");

describe("S7 · un ajuste inválido no detiene el borrado de lo vencido", () => {
  /** Una lectura buena y, cuatro días después, la mención ya vencida. */
  async function conVencida() {
    const m = montarCliente({ datos: { menciones: entradas(1, 0, INICIO), propias: [] } });
    await m.leer();
    m.ciclo.avanzar(4 * DIA_MIN);
    expect(await m.ids("mencion")).toEqual(["1"]);
    return m;
  }

  test.each<[string, Opciones["lectura"], number | undefined, RegExp]>([
    ["la retención no vale", { retencionTextoHoras: Number.NaN }, undefined, /retencionTextoHoras/],
    ["el plazo no cabe en el turno", undefined, 1_000, /turno/],
  ])("si %s, se borra y no se llama a X ni se reserva", async (_caso, lectura, turnoMs, motivo) => {
    const m = await conVencida();
    const antes = [m.x.peticiones.length, m.ciclo.apuntes.length];
    const d = m.deps();
    const almacen = { ...d.almacen, turnoMs: turnoMs ?? d.almacen.turnoMs };
    const ajustes = { ...d.ajustes, ...lectura };
    await expect(m.leerCon({ ...d, almacen, ajustes })).rejects.toThrow(motivo);
    expect(await m.ids("mencion")).toEqual([]);
    expect([m.x.peticiones.length, m.ciclo.apuntes.length]).toEqual(antes);
  });
});

describe("B9 · la espera de los extras nunca pasa de 24 h", () => {
  const limite = (segundos: number) => new Response("{}", { status: 429, headers: { "retry-after": String(segundos) } });
  const espera = async (m: ReturnType<typeof montarCliente>) =>
    (await m.memoria.almacen.leerRelectura()).extrasNoAntesDe;

  test("al escribirla: X pide tres días y se anota uno", async () => {
    const m = montarCliente({ dueno: false });
    m.x.desviar((_n, u) => (esPerfil(u) ? limite(3 * 86_400) : undefined));
    await m.leer();
    expect(await espera(m)).toEqual(enDias(1));
  });

  test("al leerla: una guardada a diez días se recorta, se guarda así y al día siguiente se vuelve a pedir", async () => {
    const m = montarCliente({ dueno: false });
    await m.memoria.almacen.tomarTurno("previo");
    await m.memoria.almacen.guardarRelectura("previo", { extrasNoAntesDe: enDias(10) });
    await m.memoria.almacen.soltarTurno("previo");
    await m.leer();
    expect(await espera(m)).toEqual(enDias(1));
    expect(m.x.peticiones.filter(esPerfil)).toHaveLength(0);
    m.ciclo.avanzar(DIA_MIN);
    await m.leer();
    expect(m.x.peticiones.filter(esPerfil)).toHaveLength(1);
  });
});

describe("N2 · el estado de los extras dice hasta cuándo esperan", () => {
  const de = (extrasNoAntesDe: Date | null) =>
    estadoDeExtras({ ...SIN_RELECTURA, extrasNoAntesDe }, INICIO).extrasNoAntesDe;

  test("recortada; vencida o sin ella, nada", () => {
    expect([de(enDias(10)), de(enDias(0.5)), de(enDias(-1)), de(null)]).toEqual([enDias(1), enDias(0.5), null, null]);
  });
});

describe("N1 · la página del sondeo cuenta en la pantalla solo con las propias achicadas", () => {
  const cuenta = { id: "7", esDuenoDeLaApp: false };
  const de = (porPagina: number | null) => {
    const recorrido =
      porPagina === null
        ? null
        : { desde: { tipo: "fecha" as const, fecha: INICIO }, porPagina, cursor: null, candidata: null,
            recibidas: 0, iniciadoEn: INICIO };
    const propias = { ...estadoInicial("propias"), recorrido };
    return datosDePantalla({ ajustes: AJUSTES, cuenta, propias }).lecturaPropia.porPagina;
  };

  test("sin recorrido o a su tamaño no cuenta; achicado, sí", () => {
    expect([de(null), de(AJUSTES.porPaginaHistoria), de(AJUSTES.porPaginaSondeo)]).toEqual([20, 20, 5]);
  });
});
