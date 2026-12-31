import { describe, expect, test } from "vitest";
import { relecturasQueTocan, type SituacionRelectura } from "@/lectura/relectura";
import { AHORA, AJUSTES, DIA, HORA, hace } from "./apoyo/ajustes";

type Cambios = Partial<Omit<SituacionRelectura, "propias"> & { propias: readonly Date[] }>;
/** Con la cifra tomada nada más publicarse, salvo que la prueba diga otra cosa. */
const alPublicarse = (creadaEn: Date) => ({ creadaEn, cifraEn: creadaEn });
const situacion = ({ propias = [hace(2 * HORA)], ...cambios }: Cambios = {}): SituacionRelectura => ({
  ahora: AHORA,
  esDuenoDeLaApp: true,
  horaHasta: null,
  dia: "2030-01-10",
  ...cambios,
  propias: propias.map(alPublicarse),
});
const tocan = (cambios: Cambios = {}, a = AJUSTES) => relecturasQueTocan(situacion(cambios), a);

describe("relectura a la hora", () => {
  test("desde la propia más vieja que ya cumplió 60 minutos, página de 20", () => {
    const propias = [hace(10 * 60_000), hace(HORA), hace(3 * HORA), hace(2 * HORA)];
    expect(tocan({ propias })).toEqual([
      {
        tipo: "hora",
        desdeFecha: hace(3 * HORA),
        hastaFecha: hace(HORA),
        porPagina: 20,
        topePaginas: 2,
        horaHasta: hace(HORA),
      },
    ]);
  });

  test.each<[string, Cambios]>([
    ["ninguna cumplió la hora", { propias: [hace(HORA - 1)] }],
    ["ya se releyeron", { horaHasta: hace(HORA) }],
    ["solo hay muy viejas", { propias: [hace(24 * HORA)] }],
    ["no hay propias", { propias: [] }],
  ])("no toca si %s", (_caso, cambios) => {
    expect(tocan(cambios)).toEqual([]);
  });

  test("también sin constancia de dueña", () => {
    expect(tocan({ esDuenoDeLaApp: undefined }).map((r) => r.tipo)).toEqual(["hora"]);
  });
});

describe("relectura a la hora con muchas pendientes", () => {
  // La más vieja hace 3 h; el resto, repartidas después y todas con la hora cumplida.
  const varias = (n: number) => [hace(3 * HORA), ...Array.from({ length: n - 1 }, (_, i) => hace(2 * HORA - i * 1_000))];

  // La página no crece: es lo que se arriesga en cada petición si se corta.
  test.each([
    [20, 2],
    [21, 3],
    [101, 7],
  ])("%i propias desde la pendiente: páginas de 20 y hasta %i", (n, topePaginas) => {
    expect(tocan({ propias: varias(n) })[0]).toMatchObject({ desdeFecha: hace(3 * HORA), porPagina: 20, topePaginas });
  });

  test("las que aún no cumplen la hora no se piden ni cuentan", () => {
    const frescas = Array.from({ length: 50 }, (_, i) => hace(HORA - 1 - i));
    expect(tocan({ propias: [...frescas, hace(2 * HORA)] })[0]).toMatchObject({
      hastaFecha: hace(2 * HORA),
      topePaginas: 2,
    });
  });

  test("las anteriores a la pendiente más vieja no cuentan", () => {
    const antiguas = Array.from({ length: 50 }, () => hace(5 * HORA));
    expect(tocan({ propias: [...antiguas, hace(2 * HORA)], horaHasta: hace(4 * HORA) })[0]).toMatchObject({
      topePaginas: 2,
    });
  });
});

describe("pendiente de la hora: sin una cifra tomada con una hora o más", () => {
  const con = (horas: number, tras: number | null) => ({
    creadaEn: hace(horas * HORA),
    cifraEn: tras === null ? null : new Date(hace(horas * HORA).getTime() + tras),
  });
  const enHora = (propias: SituacionRelectura["propias"]) =>
    relecturasQueTocan({ ...situacion(), propias }, AJUSTES);

  test.each([
    ["sin ninguna cifra", null, ["hora"]],
    ["con cifra de justo antes de la hora", HORA - 1, ["hora"]],
    ["con cifra de justo a la hora", HORA, []],
    ["con cifra de mucho después", 2 * HORA, []],
  ])("%s", (_caso, tras, tipos) => {
    expect(enHora([con(3, tras)]).map((r) => r.tipo)).toEqual(tipos);
  });

  test("pide solo hasta la pendiente más nueva, y anota hasta el corte", () => {
    const [r] = enHora([con(5, 0), con(3, 0), con(2, 2 * HORA)]);
    expect(r).toMatchObject({ desdeFecha: hace(5 * HORA), hastaFecha: hace(3 * HORA), horaHasta: hace(HORA) });
  });

  test("las que ya la tienen no marcan el rango, pero dentro de él cuentan para que quepan", () => {
    const tardias = Array.from({ length: 30 }, () => con(2, 2 * HORA));
    const [r] = enHora([con(4, 2 * HORA), con(3, 0), ...tardias, con(1.5, 0)]);
    expect(r).toMatchObject({ desdeFecha: hace(3 * HORA), hastaFecha: hace(1.5 * HORA), topePaginas: 3 });
  });
});

describe("relectura diaria", () => {
  const vistas = { horaHasta: hace(HORA), dia: "2030-01-09" };

  test("una vez por día UTC: últimos 8 días, una página de 80", () => {
    expect(tocan(vistas)).toEqual([{ tipo: "dia", desdeFecha: hace(8 * DIA), porPagina: 80, dia: "2030-01-10" }]);
  });

  test("toca si nunca se hizo", () => {
    expect(tocan({ ...vistas, dia: null }).map((r) => r.tipo)).toEqual(["dia"]);
  });

  test.each<[string, Cambios]>([
    ["ya se hizo hoy", { dia: "2030-01-10" }],
    ["no es dueña", { esDuenoDeLaApp: false }],
    ["no consta que sea dueña", { esDuenoDeLaApp: undefined }],
    ["no hay propias en el plazo", { propias: [hace(8 * DIA + 1)] }],
  ])("apagada si %s", (_caso, cambios) => {
    expect(tocan({ ...vistas, ...cambios })).toEqual([]);
  });

  test("con 0 días queda apagada", () => {
    expect(tocan(vistas, { ...AJUSTES, relecturaPropiasDias: 0 })).toEqual([]);
  });
});
