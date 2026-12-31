/** Cuando solo fallan las cifras o los seguidores, las menciones siguen y la pantalla lo sabe. */
import { describe, expect, test } from "vitest";
import type { Almacen, LoteRelectura } from "@/lectura/almacen";
import { estadoDeExtras } from "@/lectura/estado-extras";
import { leerCliente } from "@/lectura/leer-cliente";
import { ErrorXCancelado } from "@/x/errores";
import { CON_RELECTURAS, montarCliente } from "./apoyo/montaje-cliente";

const INICIO = Date.parse("2030-01-02T00:00:00.000Z");
const en = (dia: number, hora = 0) => new Date(INICIO + ((dia - 1) * 24 + hora) * 3_600_000);
const json = (c: unknown, s = 200) => new Response(JSON.stringify(c), { status: s });
const conCifras = (l: LoteRelectura) => (l.cifras?.length ?? 0) > 0;
const conSeguidores = (l: LoteRelectura) => l.seguidores !== undefined;
const roto = (a: Almacen, cual: (l: LoteRelectura) => boolean): Almacen => ({
  ...a,
  guardarRelectura: async (turno, lote) => {
    if (cual(lote)) throw new Error("no entra");
    return a.guardarRelectura(turno, lote);
  },
});

function montar(dueno = true) {
  const propias: { id: string; autorId: string; creadaEn: Date; texto: string }[] = [];
  const m = montarCliente({ lectura: CON_RELECTURAS, dueno, datos: { menciones: [], propias } });
  const irA = (fecha: Date) => m.ciclo.avanzar((fecha.getTime() - m.ciclo.ahora().getTime()) / 60_000);
  const publicar = (n = 1) => {
    for (let i = n; i > 0; i -= 1) {
      const creadaEn = new Date(m.ciclo.ahora().getTime() - 60_000 - i * 1_000);
      propias.push({ id: String(3_000 + propias.length), autorId: "7", creadaEn, texto: "inventado" });
    }
  };
  const leer = async (almacen: Almacen = m.memoria.almacen) => {
    const r = await m.leer(almacen);
    expect(r).toMatchObject({ resultado: "ciclo", ciclo: { resultado: "leido" } });
  };
  /** A las 0 h publica y se lee; a las 2 h toca la de la hora. */
  const dia = async (n: number, almacen?: Almacen, publica = true) => {
    irA(en(n));
    if (publica) publicar();
    await leer(almacen);
    irA(en(n, 2));
    await leer(almacen);
  };
  const relectura = () => m.memoria.almacen.leerRelectura();
  const extras = async () => estadoDeExtras(await relectura(), m.ciclo.ahora());
  return { ...m, irA, publicar, leer, dia, relectura, extras, rota: (c = conCifras) => roto(m.memoria.almacen, c) };
}

describe.each([true, false])("cifras que no se pueden escribir, dueña %s", (dueno) => {
  test("dos días: menciones bien, sin pausa y con aviso; el primer acierto lo quita", async () => {
    const m = montar(dueno);
    await m.dia(1, m.rota());
    expect((await m.extras()).avisoCifras).toBe(false);
    await m.dia(2, m.rota());
    expect(await m.extras()).toMatchObject({ avisoCifras: true, cifrasAlDiaHasta: null, avisoSeguidores: false });
    expect([m.ciclo.estado().pausa.fallas, m.ciclo.estado().freno]).toEqual([0, null]);
    await m.dia(3);
    expect(await m.extras()).toMatchObject({ avisoCifras: false, cifrasAlDiaHasta: en(3, 2) });
  });

  test("un solo día fallando, aunque se intente varias veces: sin aviso", async () => {
    const m = montar(dueno);
    await m.dia(1, m.rota());
    for (const hora of [9, 16, 23]) {
      m.irA(en(1, hora));
      await m.leer(m.rota());
      expect((await m.extras()).avisoCifras).toBe(false);
    }
  });

  test("fallas en días no seguidos: sin aviso", async () => {
    const m = montar(dueno);
    await m.dia(1, m.rota());
    await m.dia(3, m.rota());
    expect((await m.extras()).avisoCifras).toBe(false);
  });
});

describe("el acierto y la racha", () => {
  test("las dos relecturas anotan su intento y su acierto", async () => {
    const m = montar();
    await m.dia(1);
    expect(await m.relectura()).toMatchObject({
      horaDia: "2030-01-02",
      horaAciertoEn: en(1, 2),
      horaSinAciertoDesde: null,
      diaAciertoEn: en(1),
      diaSinAciertoDesde: null,
    });
  });

  test("solo la diaria rota dos días: avisa aunque la de la hora acierte", async () => {
    const m = montar();
    const rota = m.rota((l) => l.diaAciertoEn !== undefined);
    await m.dia(1, rota);
    await m.dia(2, rota);
    expect(await m.extras()).toMatchObject({ avisoCifras: true, cifrasAlDiaHasta: en(2, 2) });
  });

  test("sin aviso, una cortada que sí trajo cifras tampoco es acierto", async () => {
    const m = montar(false);
    let n = 0;
    const data = [{ id: "3000", author_id: "7", created_at: "2030-01-01T23:59:00Z", text: "inventado" }];
    const sinFin = () => json({ data, meta: { result_count: 1, next_token: `q${n++}` } });
    m.x.desviar((_i, u) => (u.searchParams.has("end_time") ? sinFin() : undefined));
    await m.dia(1);
    expect(await m.relectura()).toMatchObject({ horaAciertoEn: null, horaSinAciertoDesde: "2030-01-02" });
  });

  test("una diaria vacía con más por delante no es acierto: no se guardó nada", async () => {
    const m = montar();
    const vacia = () => json({ data: [], meta: { result_count: 0, next_token: "q" } });
    m.x.desviar((_i, u) => (u.searchParams.get("max_results") === "80" ? vacia() : undefined));
    await m.dia(1);
    expect(await m.relectura()).toMatchObject({ diaAciertoEn: null, diaSinAciertoDesde: "2030-01-02" });
  });

  test("una relectura a la hora cortada no es acierto", async () => {
    const m = montar(false);
    let n = 0;
    const sinFin = () => json({ data: [], meta: { result_count: 0, next_token: `q${n++}` } });
    m.x.desviar((_i, u) => (u.searchParams.has("end_time") ? sinFin() : undefined));
    await m.dia(1);
    await m.dia(2);
    expect(await m.extras()).toMatchObject({ avisoCifras: true, cifrasAlDiaHasta: null });
  });

  test("la hora que cubrió la diaria también es acierto de la hora", async () => {
    const m = montar();
    await m.dia(1, m.rota());
    m.irA(en(2));
    m.publicar();
    await m.leer(m.rota());
    m.irA(en(2, 23));
    await m.memoria.almacen.tomarTurno("otro");
    await m.memoria.almacen.guardarRelectura("otro", { dia: "2030-01-01" });
    await m.memoria.almacen.soltarTurno("otro");
    const antes = m.x.peticiones.length;
    await m.leer();
    expect(m.x.peticiones.slice(antes).filter((u) => u.searchParams.has("end_time"))).toEqual([]);
    expect(await m.relectura()).toMatchObject({ horaAciertoEn: en(2, 23), horaSinAciertoDesde: null });
    expect((await m.extras()).avisoCifras).toBe(false);
  });

  test("sin nada que releer no se anota intento", async () => {
    const m = montar(false);
    await m.dia(1, undefined, false);
    expect(await m.relectura()).toMatchObject({ horaDia: null, horaSinAciertoDesde: null, dia: null });
  });

  test("una racha sin intentos recientes no deja el aviso para siempre", async () => {
    const m = montar(false);
    await m.dia(1, m.rota());
    await m.dia(2, m.rota());
    await m.dia(3, undefined, false);
    expect((await m.extras()).avisoCifras).toBe(true);
    await m.dia(4, undefined, false);
    expect((await m.extras()).avisoCifras).toBe(false);
  });

  test("borrar lo leído lo deja como nuevo", async () => {
    const m = montar();
    const nuevo = await m.relectura();
    await m.dia(1, m.rota());
    await m.dia(2, m.rota());
    const { horaDia, dia, seguidoresDia } = await m.relectura();
    await m.memoria.borrarLoLeido();
    // Lo ya intentado hoy se conserva: borrar no da otro intento de pago.
    expect(await m.relectura()).toEqual({ ...nuevo, horaDia, dia, seguidoresDia });
    expect(await m.extras()).toMatchObject({ avisoCifras: false, cifrasAlDiaHasta: null, seguidoresAlDiaHasta: null });
  });

  test.each<[string, (u: URL) => boolean]>([
    ["la diaria", (u) => u.searchParams.get("max_results") === "80"],
    ["los seguidores", (u) => u.pathname.endsWith("me")],
  ])("apagar en plena llamada de %s y acertar al día siguiente: sin aviso", async (_c, cual) => {
    const m = montar();
    m.publicar();
    const corte = new AbortController();
    m.x.desviar((_n, u) => {
      if (!cual(u)) return undefined;
      corte.abort();
      return json({}, 500);
    });
    const d = m.deps();
    await expect(leerCliente({ ...d, x: { ...d.x, senal: corte.signal } })).rejects.toThrow(ErrorXCancelado);
    m.x.desviar(() => undefined);
    await m.dia(2);
    expect(await m.extras()).toMatchObject({ avisoCifras: false, avisoSeguidores: false });
  });
});

describe("seguidores que no se pueden escribir", () => {
  const sinDato = (_n: number, u: URL) =>
    u.pathname.endsWith("me") ? json({ data: { id: "7", username: "inventada", name: "Cuenta" } }) : undefined;

  test("dos días: menciones bien, sin pausa y con aviso; el primer acierto lo quita", async () => {
    const m = montar();
    await m.dia(1, m.rota(conSeguidores));
    expect((await m.extras()).avisoSeguidores).toBe(false);
    await m.dia(2, m.rota(conSeguidores));
    expect(await m.extras()).toMatchObject({ avisoSeguidores: true, seguidoresAlDiaHasta: null, avisoCifras: false });
    expect(m.ciclo.estado().pausa.fallas).toBe(0);
    await m.dia(3);
    expect(await m.extras()).toMatchObject({ avisoSeguidores: false, seguidoresAlDiaHasta: en(3) });
  });

  test("fallas en días no seguidos: sin aviso", async () => {
    const m = montar();
    await m.dia(1, m.rota(conSeguidores));
    await m.dia(3, m.rota(conSeguidores));
    expect((await m.extras()).avisoSeguidores).toBe(false);
  });

  test("que X no los entregue corta la racha, sin mover al día hasta", async () => {
    const m = montar();
    await m.dia(1);
    await m.dia(2, m.rota(conSeguidores));
    m.x.desviar(sinDato);
    await m.dia(3);
    expect(await m.relectura()).toMatchObject({ seguidoresSinAciertoDesde: null, seguidoresAciertoEn: en(1) });
    expect((await m.extras()).avisoSeguidores).toBe(false);
  });
});

describe("con el aviso de la hora encendido", () => {
  const deLaHora = (u: URL) => u.searchParams.has("end_time");

  /** Dos días fallando y `n` publicadas al empezar el tercero. */
  async function enAviso(n: number) {
    const m = montar(false);
    await m.dia(1, m.rota());
    await m.dia(2, m.rota());
    m.irA(en(3));
    m.publicar(n);
    await m.leer();
    const pedidas = () => m.x.peticiones.filter(deLaHora).length;
    const alas = async (dia: number, hora: number, almacen?: Almacen) => {
      const antes = pedidas();
      m.irA(en(dia, hora));
      await m.leer(almacen);
      return pedidas() - antes;
    };
    return { ...m, alas };
  }

  test("un intento por día UTC, de una sola página", async () => {
    const m = await enAviso(60);
    const rota = m.rota();
    const hechas = [];
    for (const hora of [2, 9, 16, 23]) hechas.push(await m.alas(3, hora, rota));
    expect(hechas).toEqual([1, 0, 0, 0]);
    m.publicar(60);
    await m.leer(rota);
    expect([await m.alas(4, 2, rota), await m.alas(4, 9, rota)]).toEqual([1, 0]);
  });

  test("con 60 pendientes, guardar la página apaga el aviso sin adelantar, y el siguiente lee completo", async () => {
    const m = await enAviso(60);
    const antes = (await m.relectura()).horaHasta;
    expect(await m.alas(3, 2)).toBe(1);
    expect(await m.relectura()).toMatchObject({ horaHasta: antes, horaAciertoEn: en(3, 2), horaSinAciertoDesde: null });
    expect(await m.extras()).toMatchObject({ avisoCifras: false, cifrasAlDiaHasta: en(3, 2) });
    // La espera puesta antes de llamar sigue: no se piden más veces que sin el aviso.
    expect(await m.alas(3, 7)).toBe(0);
    // Y solo las 40 que faltan.
    expect(await m.alas(3, 8)).toBe(2);
    expect((await m.relectura()).horaHasta).toEqual(en(3, 7));
  });

  test("si cabe en una página, el acierto adelanta y vuelve al ritmo normal", async () => {
    const m = await enAviso(3);
    expect(await m.alas(3, 2)).toBe(1);
    expect((await m.relectura()).horaHasta).toEqual(en(3, 1));
    m.publicar();
    await m.leer();
    expect(await m.alas(3, 4)).toBe(1);
  });

  test("una página vacía con más por delante no es acierto: no se guardó nada", async () => {
    const m = await enAviso(3);
    const vacia = () => json({ data: [], meta: { result_count: 0, next_token: "q" } });
    m.x.desviar((_n, u) => (deLaHora(u) ? vacia() : undefined));
    await m.alas(3, 2);
    expect((await m.extras()).avisoCifras).toBe(true);
    expect((await m.relectura()).horaAciertoEn).toBeNull();
  });
});
