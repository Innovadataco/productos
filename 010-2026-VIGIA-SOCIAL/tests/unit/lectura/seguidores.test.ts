/** La cifra diaria de seguidores de la cuenta propia: conector real contra un X de mentira. */
import { describe, expect, test } from "vitest";
import type { Almacen } from "@/lectura/almacen";
import { leerSeguidores } from "@/lectura/seguidores";
import { ErrorXTokenNoAceptado } from "@/x/errores";
import type { Opciones } from "./apoyo/montaje-cliente";
import { montarPieza } from "./apoyo/montaje-extras";

const AHORA = new Date("2030-01-02T00:00:00.000Z");
const json = (c: unknown, s = 200) => new Response(JSON.stringify(c), { status: s });
const conSeguidores = (seguidores: number | null) => ({ datos: { menciones: [], propias: [], seguidores } });

async function montar(o: Opciones = {}) {
  const m = await montarPieza(o);
  const leer = async (almacen?: Almacen) => leerSeguidores(await m.piezaDeps(almacen), m.contador());
  const filas = async () => (await m.memoria.volcar()).seguidores;
  return { ...m, leerSeguidores: leer, filas };
}

describe("seguidores", () => {
  test("una vez al día UTC, con la hora en que se leyó", async () => {
    const m = await montar();
    await m.leerSeguidores();
    m.ciclo.avanzar(24 * 60 - 1);
    await m.memoria.almacen.tomarTurno("turno-inventado");
    await m.leerSeguidores();
    expect(m.x.peticiones.map((u) => u.pathname)).toEqual(["/2/users/me"]);
    expect(await m.filas()).toEqual([{ dia: "2030-01-02", leidaEn: AHORA, seguidores: 1_234 }]);
    m.ciclo.avanzar(1);
    await m.leerSeguidores();
    expect((await m.filas()).map((f) => f.dia)).toEqual(["2030-01-02", "2030-01-03"]);
  });

  test("cero seguidores es una cifra", async () => {
    const m = await montar(conSeguidores(0));
    await m.leerSeguidores();
    expect((await m.filas()).map((f) => f.seguidores)).toEqual([0]);
  });

  test("si X no la entrega no crea fila ni repite la llamada", async () => {
    const m = await montar(conSeguidores(null));
    await m.leerSeguidores();
    await m.leerSeguidores();
    expect([await m.filas(), m.x.peticiones.length]).toEqual([[], 1]);
  });

  test("si la llamada falla, ese día no se repite ni reintenta", async () => {
    const m = await montar();
    m.x.desviar(() => json({}, 500));
    await m.leerSeguidores();
    expect(m.lineas.join("")).toContain("ErrorXNoDisponible");
    await m.leerSeguidores();
    expect([await m.filas(), m.x.peticiones.length]).toEqual([[], 1]);
  });

  test("si el proceso muere con la llamada en vuelo, el intento ya está anotado", async () => {
    const m = await montar();
    let anotadoAlLlamar: string | null = null;
    m.x.desviar(async () => {
      anotadoAlLlamar = (await m.memoria.almacen.leerRelectura()).seguidoresDia;
      return undefined;
    });
    await m.leerSeguidores();
    expect(anotadoAlLlamar).toBe("2030-01-02");
  });

  test("si no se puede anotar, no se llama", async () => {
    const m = await montar();
    const roto: Almacen = { ...m.memoria.almacen, guardarRelectura: async () => Promise.reject(new Error("no entra")) };
    await m.leerSeguidores(roto);
    expect(m.x.peticiones).toHaveLength(0);
  });

  test("la cifra de otra cuenta no se guarda", async () => {
    const m = await montar();
    const data = { id: "8", username: "otra", name: "Otra", public_metrics: { followers_count: 9 } };
    m.x.desviar(() => json({ data }));
    await m.leerSeguidores();
    expect(m.lineas.join("")).toContain("ErrorXRespuestaInvalida");
    expect(await m.filas()).toEqual([]);
  });

  test("un token rechazado se renueva y se reintenta una vez", async () => {
    const m = await montar();
    m.x.desviar((n) => (n === 1 ? json({}, 401) : undefined));
    await m.leerSeguidores();
    expect([m.permiso.pedidos, m.x.peticiones.length, (await m.filas()).length]).toEqual([["1"], 2, 1]);
  });

  test("un token que sigue rechazado sí sube", async () => {
    const m = await montar();
    m.x.desviar(() => json({}, 401));
    await expect(m.leerSeguidores()).rejects.toThrow(ErrorXTokenNoAceptado);
  });
});
