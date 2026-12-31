/** La parte de la batería de las relecturas y del borrado de lo vencido. */
import { beforeEach, expect, test } from "vitest";
import { ErrorTurnoPerdido, type LotePagina, type LoteRelectura, type PublicacionNueva } from "@/lectura/almacen";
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
import { SIN_RELECTURA } from "./sin-relectura";


export function contratoDeRelectura(fabrica: FabricaAlmacen) {
  let m: Montado;
  const releer = (lote: LoteRelectura) => m.almacen.guardarRelectura(uuid(1), lote);
  const cifrasDe = (xId: string) => [{ xId, leidaEn: INICIO, cifras: CIFRAS }];
  const seguidores = (n: number) => ({ dia: "2030-01-02", leidaEn: INICIO, seguidores: n });
  beforeEach(async () => {
    m = await montar(fabrica);
    await m.almacen.tomarTurno(uuid(1));
  });

  test("sin releer nada está vacía", async () => {
    expect(await m.almacen.leerRelectura()).toEqual(SIN_RELECTURA);
    expect((await m.volcar()).seguidores).toEqual([]);
  });

  test("cada dato cambia solo lo que trae", async () => {
    await releer({ horaHasta: INICIO });
    await releer({ dia: "2030-01-02" });
    await releer({ seguidoresDia: "2030-01-03" });
    await releer({ horaNoAntesDe: INICIO });
    await releer({});
    const dados = { horaHasta: INICIO, horaNoAntesDe: INICIO, dia: "2030-01-02", seguidoresDia: "2030-01-03" };
    const todo = { ...SIN_RELECTURA, ...dados };
    expect(await m.almacen.leerRelectura()).toEqual(todo);
    // Nulo la quita; no traerla la deja.
    await releer({ horaNoAntesDe: null });
    expect(await m.almacen.leerRelectura()).toEqual({ ...todo, horaNoAntesDe: null });
  });

  test("el acierto y la racha de cada una se guardan aparte; nulo quita la racha", async () => {
    const extras = {
      horaDia: "2030-01-02",
      horaAciertoEn: INICIO,
      horaSinAciertoDesde: "2030-01-02",
      diaAciertoEn: new Date(INICIO.getTime() + 1),
      diaSinAciertoDesde: "2030-01-03",
      seguidoresAciertoEn: new Date(INICIO.getTime() + 2),
      seguidoresSinAciertoDesde: "2030-01-04",
    };
    await releer(extras);
    await releer({});
    expect(await m.almacen.leerRelectura()).toEqual({ ...SIN_RELECTURA, ...extras });
    const sinRacha = { horaSinAciertoDesde: null, diaSinAciertoDesde: null, seguidoresSinAciertoDesde: null };
    await releer(sinRacha);
    expect(await m.almacen.leerRelectura()).toEqual({ ...SIN_RELECTURA, ...extras, ...sinRacha });
  });

  test("la pausa de lo propio se guarda entera, aparte de lo demás, y nulo la quita", async () => {
    const espera = {
      propioFallas: 3,
      propioHasta: new Date(INICIO.getTime() + 1_800_000),
      propioMotivo: "rechazo" as const,
      propioSinLeerDesde: INICIO,
    };
    await releer({ horaHasta: INICIO });
    await releer(espera);
    await releer({});
    expect(await m.almacen.leerRelectura()).toEqual({ ...SIN_RELECTURA, horaHasta: INICIO, ...espera });
    await releer({ extrasNoAntesDe: INICIO });
    expect((await m.almacen.leerRelectura()).extrasNoAntesDe).toEqual(INICIO);
    await releer({ extrasNoAntesDe: null });
    const libre = { propioFallas: 0, propioHasta: null, propioMotivo: null, propioSinLeerDesde: null };
    await releer(libre);
    expect(await m.almacen.leerRelectura()).toEqual({ ...SIN_RELECTURA, horaHasta: INICIO });
  });

  test("cada clave de la relectura se escribe y se lee: ninguna columna se queda por fuera", async () => {
    // El tipo obliga a ponerlas todas: una clave nueva no compila sin su valor aquí.
    const todas: Required<Omit<LoteRelectura, "cifras" | "seguidores">> = {
      horaHasta: INICIO,
      horaNoAntesDe: INICIO,
      horaDia: "2030-01-02",
      horaAciertoEn: INICIO,
      horaSinAciertoDesde: "2030-01-03",
      dia: "2030-01-04",
      diaAciertoEn: INICIO,
      diaSinAciertoDesde: "2030-01-05",
      seguidoresDia: "2030-01-06",
      seguidoresAciertoEn: INICIO,
      seguidoresSinAciertoDesde: "2030-01-07",
      propioFallas: 4,
      propioHasta: INICIO,
      propioMotivo: "caida",
      propioSinLeerDesde: INICIO,
      extrasNoAntesDe: INICIO,
    };
    await releer(todas);
    expect(await m.almacen.leerRelectura()).toEqual(todas);
  });

  test("todo o nada: si una cifra no entra, no queda ni la anotación ni las demás", async () => {
    await m.almacen.guardarPagina(uuid(1), m.lote({ nuevas: [nueva(1), nueva(2)] }));
    const mala = { xId: "2", leidaEn: INICIO, cifras: { ...CIFRAS, vistas: -1 } };
    const lote = { cifras: [...cifrasDe("1"), mala], horaHasta: INICIO, seguidores: seguidores(10) };
    await expect(releer(lote)).rejects.toThrow();
    expect(await m.almacen.leerRelectura()).toEqual(SIN_RELECTURA);
    const v = await m.volcar();
    expect([v.cifras, v.seguidores]).toEqual([[], []]);
  });

  test("anotar y perder el turno a la vez: gana uno solo", async () => {
    await m.almacen.guardarPagina(uuid(1), m.lote({ nuevas: [nueva(1)] }));
    m.avanzar(TURNO_MS + 1);
    const [anotado, tomado] = await Promise.allSettled([
      releer({ cifras: cifrasDe("1"), horaHasta: INICIO }),
      m.otraConexion().tomarTurno(uuid(2)),
    ]);
    const anoto = anotado.status === "fulfilled";
    expect(anoto).not.toBe(tomado.status === "fulfilled" && tomado.value);
    expect((await m.volcar()).cifras).toHaveLength(anoto ? 1 : 0);
    expect((await m.almacen.leerRelectura()).horaHasta).toEqual(anoto ? INICIO : null);
  });

  test("guardar la pausa y perder el turno a la vez: gana uno solo", async () => {
    const pausa = { fallas: 2, hasta: INICIO, motivo: "caida" as const };
    m.avanzar(TURNO_MS + 1);
    const [guardado, tomado] = await Promise.allSettled([
      m.almacen.estadoDeCiclo(uuid(1)).guardar({ pausa, freno: null }),
      m.otraConexion().tomarTurno(uuid(2)),
    ]);
    const guardo = guardado.status === "fulfilled";
    expect(guardo).not.toBe(tomado.status === "fulfilled" && tomado.value);
    expect((await m.almacen.estadoDeCiclo(uuid(1)).leer()).pausa.fallas).toBe(guardo ? 2 : 0);
  });

  test("agrega una fila de cifras por relectura, solo de lo guardado, sin tocar publicaciones ni fuentes", async () => {
    await m.almacen.guardarPagina(uuid(1), m.lote({ nuevas: [nueva(1)], cifras: cifrasDe("1") }));
    const antes = await m.volcar();
    const estado = await m.almacen.leerEstado("propias");
    await releer({ cifras: [...cifrasDe("1"), ...cifrasDe("2")] });
    const despues = await m.volcar();
    expect(despues.cifras).toEqual([...cifrasDe("1"), ...cifrasDe("1")]);
    expect([despues.filas, despues.terceros]).toEqual([antes.filas, antes.terceros]);
    expect(await m.almacen.leerEstado("propias")).toEqual(estado);
  });

  test("una cifra de seguidores por día: la primera manda", async () => {
    await releer({ seguidores: seguidores(10) });
    await releer({ seguidores: seguidores(11) });
    expect((await m.volcar()).seguidores).toEqual([seguidores(10)]);
  });

  test("quien no tiene el turno no anota ni guarda nada", async () => {
    await m.almacen.guardarPagina(uuid(1), m.lote({ nuevas: [nueva(1)] }));
    const lote = { cifras: cifrasDe("1"), horaHasta: INICIO, seguidores: seguidores(10) };
    await expect(m.almacen.guardarRelectura(uuid(2), lote)).rejects.toThrow(ErrorTurnoPerdido);
    expect(await m.almacen.leerRelectura()).toEqual(SIN_RELECTURA);
    const v = await m.volcar();
    expect([v.cifras, v.seguidores]).toEqual([[], []]);
  });

  test("anotar renueva el turno", async () => {
    m.avanzar(TURNO_MS - 1);
    await releer({ dia: "2030-01-02" });
    m.avanzar(TURNO_MS - 1);
    expect(await m.almacen.tomarTurno(uuid(2))).toBe(false);
  });

  const enSegundo = (n: number, segundos: number, base = nueva(n)): PublicacionNueva => {
    const creadaEn = new Date(INICIO.getTime() + segundos * 1_000);
    return { ...base, fila: { ...base.fila, creadaEn } } as PublicacionNueva;
  };

  test("las propias desde una fecha, incluida; ni menciones ni borradas; sin cifra, nula", async () => {
    const nuevas = [enSegundo(1, 0), enSegundo(2, 10), enSegundo(3, 20, mencionNueva(3)), enSegundo(4, 30)];
    await m.almacen.guardarPagina(uuid(1), m.lote({ nuevas }));
    await m.olvidar(clave(4), new Date(INICIO.getTime() + 60_000));
    const segunda = { creadaEn: new Date(INICIO.getTime() + 10_000), cifraEn: null };
    expect(await m.almacen.propiasDesde(segunda.creadaEn)).toEqual([segunda]);
    expect(await m.almacen.propiasDesde(INICIO)).toEqual([{ creadaEn: INICIO, cifraEn: null }, segunda]);
  });

  test("de cada una, la fecha de su cifra más nueva: de la lectura normal o de la relectura", async () => {
    const cifra = (xId: string, ms: number) => ({ xId, leidaEn: new Date(INICIO.getTime() + ms), cifras: CIFRAS });
    const cifradas = async () => (await m.almacen.propiasDesde(INICIO)).map((p) => p.cifraEn?.getTime() ?? null);
    const nuevas = [enSegundo(1, 0), enSegundo(2, 10)];
    await m.almacen.guardarPagina(uuid(1), m.lote({ nuevas, cifras: [cifra("1", 5_000)] }));
    expect(await cifradas()).toEqual([INICIO.getTime() + 5_000, null]);
    // Manda la mayor, no la última que se guardó.
    await releer({ cifras: [cifra("1", 9_000), cifra("2", 7_000)] });
    await releer({ cifras: [cifra("1", 6_000)] });
    expect(await cifradas()).toEqual([INICIO.getTime() + 9_000, INICIO.getTime() + 7_000]);
  });
}

export function contratoDelBorrado(fabrica: FabricaAlmacen) {
  let m: Montado;
  const en = (ms: number) => new Date(INICIO.getTime() + ms);
  const mencion = (n: number, venceMs: number) => mencionNueva(n, venceMs, venceMs + 10_000);
  const propia = (n: number, tercerosMs: number): PublicacionNueva => {
    const base = nueva(n);
    return { ...base, fila: { ...base.fila, origen: "propia" }, terceros: { ...base.terceros!, venceEn: en(tercerosMs) } };
  };
  const cifrasDe = (xId: string) => ({ xId, leidaEn: INICIO, cifras: CIFRAS });
  const guardar = (nuevas: readonly PublicacionNueva[], cifras: LotePagina["cifras"] = []) =>
    m.almacen.guardarPagina(uuid(1), m.lote({ nuevas, cifras }));
  const borrar = (maximo = 100) => m.almacen.borrarVencido(maximo);
  beforeEach(async () => {
    m = await montar(fabrica);
    await m.almacen.tomarTurno(uuid(1));
  });

  test("menciones vencidas con sus cifras; la que vence justo ahora ya venció y la de 1 ms después no", async () => {
    const cifras = ["1", "2", "3"].map(cifrasDe);
    await guardar([mencion(1, 500), mencion(2, 1_000), mencion(3, 1_001)], cifras);
    m.avanzar(1_000);
    expect(await borrar()).toEqual({ menciones: 2, terceros: 0, huellas: 0 });
    const v = await m.volcar();
    expect([await m.ids(), v.cifras.map((c) => c.xId), v.huellas.length]).toEqual([["3"], ["3"], 3]);
  });

  test("a una mención ya vencida y aún sin borrar no se le agregan cifras, ni con la página ni al releer", async () => {
    await guardar([mencion(1, 1_000), mencion(2, 1_001), propia(3, 1_000)]);
    m.avanzar(1_000);
    await guardar([], ["1", "2", "3"].map(cifrasDe));
    await m.almacen.guardarRelectura(uuid(1), { cifras: ["1", "2", "3"].map(cifrasDe) });
    expect((await m.volcar()).cifras.map((c) => c.xId).sort()).toEqual(["2", "2", "3", "3"]);
  });

  test("nunca las propias ni sus cifras; sí sus terceros y las huellas vencidas", async () => {
    await guardar([propia(1, 1_000), propia(2, 1_001)], [cifrasDe("1")]);
    await m.olvidar(clave(8), en(1_000));
    await m.olvidar(clave(9), en(1_001));
    m.avanzar(1_000);
    expect(await borrar()).toEqual({ menciones: 0, terceros: 1, huellas: 1 });
    const v = await m.volcar();
    expect([await m.ids(), v.cifras.length]).toEqual([["1", "2"], 1]);
    expect([v.terceros.map((t) => t.xId), v.huellas]).toEqual([["2"], [en(1_001)]]);
  });

  test("por lotes: como mucho ese máximo de cada clase en cada llamada", async () => {
    await guardar([1, 2, 3].map((n) => mencion(n, 1_000)).concat([4, 5, 6].map((n) => propia(n, 1_000))));
    for (const n of [7, 8, 9]) await m.olvidar(clave(n), en(1_000));
    m.avanzar(20_000);
    expect(await borrar(2)).toEqual({ menciones: 2, terceros: 2, huellas: 2 });
    expect(await borrar(2)).toEqual({ menciones: 1, terceros: 1, huellas: 2 });
    expect(await borrar(2)).toEqual({ menciones: 0, terceros: 0, huellas: 2 });
    expect(await m.ids()).toEqual(["4", "5", "6"]);
  });

  test("borrar no toca el estado de las fuentes ni de las relecturas", async () => {
    await guardar([mencion(1, 1_000)]);
    await m.almacen.guardarRelectura(uuid(1), { horaHasta: INICIO, dia: "2030-01-02" });
    const antes = [await m.almacen.leerEstado("propias"), await m.almacen.leerRelectura()];
    m.avanzar(1_000);
    await borrar();
    expect([await m.almacen.leerEstado("propias"), await m.almacen.leerRelectura()]).toEqual(antes);
  });

  test("lo borrado no vuelve mientras su huella siga vigente", async () => {
    await guardar([mencion(1, 1_000)]);
    m.avanzar(1_000);
    await borrar();
    await guardar([mencion(1, 500_000)]);
    expect(await m.ids()).toEqual([]);
  });

  test("con el turno en manos de otro borra igual, sin quitárselo ni renovarlo", async () => {
    await guardar([mencion(1, 1_000)]);
    await m.almacen.soltarTurno(uuid(1));
    await m.almacen.tomarTurno(uuid(2));
    m.avanzar(TURNO_MS - 1);
    expect((await borrar()).menciones).toBe(1);
    expect(await m.almacen.tomarTurno(uuid(3))).toBe(false);
    m.avanzar(1);
    expect(await m.almacen.tomarTurno(uuid(3))).toBe(true);
  });

  test("dos a la vez no fallan y cada cosa se cuenta una sola vez", async () => {
    await guardar([1, 2, 3].map((n) => mencion(n, 1_000)).concat([4, 5].map((n) => propia(n, 1_000))));
    m.avanzar(20_000);
    const [a, b] = await Promise.all([borrar(), m.otraConexion().borrarVencido(100)]);
    const suma = [a.menciones + b.menciones, a.terceros + b.terceros, a.huellas + b.huellas];
    expect(suma).toEqual([3, 2, 3]);
    expect(await m.ids()).toEqual(["4", "5"]);
  });

  test.each([["antes"], ["después"]])("a la vez que se guarda una página (borrado %s): las dos cosas quedan", async (orden) => {
    await guardar([mencion(1, 1_000)]);
    m.avanzar(1_000);
    const pagina = () => guardar([mencion(2, 500_000)]);
    const [a, b] = orden === "antes" ? [borrar, pagina] : [pagina, borrar];
    await Promise.all([a(), b()]);
    expect(await m.ids()).toEqual(["2"]);
  });
}
