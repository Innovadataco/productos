import { describe, expect, test } from "vitest";
import { relecturasQueTocan, type SituacionRelectura } from "@/lectura/relectura";
import { AHORA, AJUSTES, DIA, HORA, hace } from "./apoyo/ajustes";

const situacion = (cambios: Partial<SituacionRelectura> = {}): SituacionRelectura => ({
  ahora: AHORA,
  esDuenoDeLaApp: true,
  propias: [hace(2 * HORA)],
  horaHasta: null,
  dia: "2030-01-10",
  ...cambios,
});
const tocan = (cambios: Partial<SituacionRelectura> = {}, a = AJUSTES) => relecturasQueTocan(situacion(cambios), a);

describe("relectura a la hora", () => {
  test("desde la propia más vieja que ya cumplió 60 minutos, página de 20", () => {
    const propias = [hace(10 * 60_000), hace(HORA), hace(3 * HORA), hace(2 * HORA)];
    expect(tocan({ propias })).toEqual([
      { tipo: "hora", desdeFecha: hace(3 * HORA), porPagina: 20, topePaginas: 2, horaHasta: hace(HORA) },
    ]);
  });

  test.each<[string, Partial<SituacionRelectura>]>([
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
  // La más vieja hace 3 h; el resto, repartidas después (las de menos de 1 h también ocupan la página).
  const varias = (n: number) => [hace(3 * HORA), ...Array.from({ length: n - 1 }, (_, i) => hace(2 * HORA - i * 30_000))];

  test.each([
    [20, 20, 2],
    [21, 21, 2],
    [100, 100, 2],
    [101, 100, 3],
    [250, 100, 4],
  ])("%i propias desde la pendiente: página de %i y hasta %i páginas", (n, porPagina, topePaginas) => {
    expect(tocan({ propias: varias(n) })[0]).toMatchObject({ desdeFecha: hace(3 * HORA), porPagina, topePaginas });
  });

  test("las anteriores a la pendiente más vieja no cuentan", () => {
    const antiguas = Array.from({ length: 50 }, () => hace(5 * HORA));
    expect(tocan({ propias: [...antiguas, hace(2 * HORA)], horaHasta: hace(4 * HORA) })[0]).toMatchObject({
      porPagina: 20,
    });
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

  test.each<[string, Partial<SituacionRelectura>]>([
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
