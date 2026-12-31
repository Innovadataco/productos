/** Hasta qué fecha se pide una cronología. No se sabe si X toma `end_time` como excluyente. */
import { describe, expect, test } from "vitest";
import { ErrorXConfiguracion } from "@/x/errores";
import { conversacion, menciones, publicacionesPropias, type OpcionesLectura } from "@/x/leer";
import type { Lector } from "@/x/lectura";
import { hoja, montarLector, recoger } from "./apoyo/leer-montaje";

const cuenta = { cuentaPropia: { id: "7" } };
const desdeFecha = new Date("2029-12-30T08:15:42.987Z");
const hastaFecha = new Date("2029-12-30T09:15:42.987Z");
const propias = (l: Lector, o?: OpcionesLectura) => publicacionesPropias(l, "7", o);

async function enviado(o: OpcionesLectura, leer = propias) {
  const x = montarLector([hoja(["1"])], cuenta);
  await recoger(leer(x.lector, o));
  return x.consulta();
}

describe("hastaFecha", () => {
  test.each([
    ["con milisegundos", "2029-12-30T09:15:42.987Z", "2029-12-30T09:15:43Z"],
    ["en punto", "2029-12-30T09:15:42.000Z", "2029-12-30T09:15:43Z"],
  ])("%s va como end_time del segundo siguiente, para incluirla aunque X lo excluya", async (_caso, fecha, fin) => {
    expect((await enviado({ hastaFecha: new Date(fecha) })).end_time).toBe(fin);
  });

  test("con desdeFecha van las dos", async () => {
    const consulta = await enviado({ desdeFecha, hastaFecha });
    expect([consulta.start_time, consulta.end_time]).toEqual(["2029-12-30T08:15:42Z", "2029-12-30T09:15:43Z"]);
  });

  test("sin hastaFecha no se manda end_time", async () => {
    expect(await enviado({ desdeFecha })).not.toHaveProperty("end_time");
  });

  test("se repite en cada página", async () => {
    const x = montarLector([hoja(["2"], "a"), hoja(["1"])], cuenta);
    await recoger(propias(x.lector, { hastaFecha }));
    expect([x.consulta(0).end_time, x.consulta(1).end_time]).toEqual(["2029-12-30T09:15:43Z", "2029-12-30T09:15:43Z"]);
  });

  test("también en menciones", async () => {
    const consulta = await enviado({ hastaFecha }, (l, o) => menciones(l, "7", o));
    expect(consulta.end_time).toBe("2029-12-30T09:15:43Z");
  });

  test.each<[string, OpcionesLectura]>([
    ["en el futuro", { hastaFecha: new Date("2099-01-01T00:00:00.000Z") }],
    ["anterior al mínimo de X", { hastaFecha: new Date("2000-01-01T00:00:00.000Z") }],
    ["inválida", { hastaFecha: new Date("nada") }],
    ["anterior a desdeFecha", { desdeFecha: hastaFecha, hastaFecha: desdeFecha }],
    ["junto a desdeId", { desdeId: "5", hastaFecha }],
  ])("%s no sale ni reserva", async (_caso, o) => {
    const x = montarLector([], cuenta);
    await expect(propias(x.lector, o).next()).rejects.toThrow(ErrorXConfiguracion);
    expect([x.apuntes, x.peticiones]).toEqual([[], []]);
  });

  test("en la conversación no se admite", async () => {
    const x = montarLector([], cuenta);
    await expect(conversacion(x.lector, "7", "reciente", "propio", { hastaFecha }).next()).rejects.toThrow(ErrorXConfiguracion);
  });
});
