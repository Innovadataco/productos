/** Si la escritura falla a mitad, la siguiente relectura no vuelve a pagar lo que ya se guardó. */
import { describe, expect, test } from "vitest";
import type { Almacen, LoteRelectura } from "@/lectura/almacen";
import { leerCifras } from "@/lectura/leer-cifras";
import { fuenteCon } from "./apoyo/ajustes";
import { CON_RELECTURAS, entradas } from "./apoyo/montaje-cliente";
import { montarPieza, TURNO } from "./apoyo/montaje-extras";
import type { Entrada } from "./apoyo/x-cronologia";

const AHORA = new Date("2030-01-02T00:00:00.000Z");
const HORA_MS = 3_600_000;

/** `n` propias ya guardadas sin cifra, una por segundo desde `AHORA`; ids de 2001 en adelante. */
async function montar(n: number) {
  const propias: Entrada[] = entradas(n, 2_000, new Date(AHORA.getTime() + HORA_MS), "7").map((e, i) => ({
    ...e,
    creadaEn: new Date(AHORA.getTime() + i * 1_000),
  }));
  const m = await montarPieza({ lectura: CON_RELECTURAS, dueno: false, datos: { menciones: [], propias } });
  const sobre = m.cifrador.cifrarTexto("11111111-1111-4111-8111-000000000000", "inventado");
  const nuevas = propias.map((e, i) => ({
    fila: {
      id: `11111111-1111-4111-8111-${String(i).padStart(12, "0")}`,
      xId: e.id,
      origen: "propia" as const,
      autorXId: null,
      tipo: "original" as const,
      conversacionXId: null,
      respondeAXId: null,
      creadaEn: e.creadaEn,
      venceEn: null,
      textoSobre: sobre,
      llaveVersion: 1,
    },
    terceros: null,
    huella: m.cifrador.huella(e.id),
    huellaVenceEn: null,
  }));
  const estado = fuenteCon("propias", { marca: "9000", marcaEn: AHORA });
  await m.memoria.almacen.guardarPagina(TURNO, { estado, nuevas, cifras: [] });
  const releerTras = async (horas: number, almacen?: Almacen) => {
    m.ciclo.avanzar(horas * 60);
    await m.memoria.almacen.tomarTurno(TURNO);
    const antes = m.x.entregas.length;
    await leerCifras(await m.piezaDeps(almacen), m.contador());
    return m.x.entregas.slice(antes).map((e) => e.recursos);
  };
  const conCifra = async () => (await m.memoria.volcar()).cifras.map((c) => c.xId).sort();
  return { ...m, propias, releerTras, conCifra };
}

const fallando = (a: Almacen, cual: (l: LoteRelectura) => boolean): Almacen => ({
  ...a,
  guardarRelectura: async (turno, lote) => {
    if (cual(lote)) throw new Error("no entra");
    return a.guardarRelectura(turno, lote);
  },
});
const ids = (desde: number, hasta: number) => Array.from({ length: hasta - desde + 1 }, (_, i) => String(desde + i));

describe("retomar donde falló", () => {
  test("tras fallar la segunda página, se piden solo las que quedaron sin cifra", async () => {
    const m = await montar(60);
    let paginas = 0;
    const almacen = fallando(m.memoria.almacen, (l) => l.cifras !== undefined && ++paginas === 2);
    expect(await m.releerTras(2, almacen)).toEqual([20, 20]);
    expect(await m.releerTras(6)).toEqual([20, 20]);
    expect(m.x.entregas.at(-2)!.url.searchParams.get("end_time")).toBe("2030-01-02T00:00:40Z");
    expect(await m.conCifra()).toEqual(ids(2_001, 2_060));
  });

  test("una borrada en X no queda pendiente ni se vuelve a pedir", async () => {
    const m = await montar(2);
    m.propias.splice(1, 1);
    expect(await m.releerTras(2)).toEqual([1]);
    expect(await m.releerTras(6)).toEqual([]);
    expect((await m.memoria.almacen.leerRelectura()).horaHasta).not.toBeNull();
  });

  test("una cifra que la base rechaza siempre frena su página y las más viejas, no las ya guardadas", async () => {
    const m = await montar(60);
    const almacen = fallando(m.memoria.almacen, (l) => l.cifras?.some((c) => c.xId === "2030") ?? false);
    expect(await m.releerTras(2, almacen)).toEqual([20, 20]);
    expect(await m.releerTras(6, almacen)).toEqual([20]);
    expect(await m.releerTras(6, almacen)).toEqual([20]);
    expect(await m.conCifra()).toEqual(ids(2_041, 2_060));
    // Pasadas las 24 h no se pide más: las de esa página y las más viejas se quedan sin su cifra de la hora.
    expect(await m.releerTras(11, almacen)).toEqual([]);
  });
});
