/** Lo que la pantalla sabe de las cifras y los seguidores: funciones puras. */
import { describe, expect, test } from "vitest";
import type { EstadoRelectura } from "@/lectura/almacen";
import { estadoDeExtras, rachaAlIntentar } from "@/lectura/estado-extras";
import { SIN_RELECTURA } from "./apoyo/sin-relectura";

const AHORA = new Date("2030-01-10T12:00:00.000Z");
const de = (cambios: Partial<EstadoRelectura>) => estadoDeExtras({ ...SIN_RELECTURA, ...cambios }, AHORA);

describe("al día hasta", () => {
  test("sin nada leído no hay fecha ni aviso", () => {
    expect(de({})).toEqual({
      cifrasAlDiaHasta: null,
      avisoCifras: false,
      seguidoresAlDiaHasta: null,
      avisoSeguidores: false, extrasNoAntesDe: null,
    });
  });

  test("las cifras, el último acierto de la hora o de la diaria", () => {
    const [antes, despues] = [new Date("2030-01-09T00:00:00Z"), new Date("2030-01-10T00:00:00Z")];
    expect(de({ horaAciertoEn: antes, diaAciertoEn: despues }).cifrasAlDiaHasta).toEqual(despues);
    expect(de({ horaAciertoEn: despues, diaAciertoEn: antes }).cifrasAlDiaHasta).toEqual(despues);
    expect(de({ horaAciertoEn: antes }).cifrasAlDiaHasta).toEqual(antes);
    expect(de({ diaAciertoEn: antes }).cifrasAlDiaHasta).toEqual(antes);
  });

  test("los seguidores, el suyo", () => {
    expect(de({ seguidoresAciertoEn: AHORA }).seguidoresAlDiaHasta).toEqual(AHORA);
  });
});

describe("aviso: dos días UTC seguidos con intento y sin acierto", () => {
  test.each<[string, string | null, string | null, boolean]>([
    ["desde ayer, con intento hoy", "2030-01-09", "2030-01-10", true],
    ["último intento ayer", "2030-01-08", "2030-01-09", true],
    ["un solo día", "2030-01-10", "2030-01-10", false],
    ["racha vieja sin intentos recientes", "2030-01-07", "2030-01-08", false],
    ["sin racha", null, "2030-01-10", false],
  ])("%s", (_caso, desde, intento, aviso) => {
    expect(de({ horaSinAciertoDesde: desde, horaDia: intento }).avisoCifras).toBe(aviso);
    expect(de({ diaSinAciertoDesde: desde, dia: intento }).avisoCifras).toBe(aviso);
    expect(de({ seguidoresSinAciertoDesde: desde, seguidoresDia: intento }).avisoSeguidores).toBe(aviso);
  });

  test("el de cifras no enciende el de seguidores, ni al revés", () => {
    const racha = { horaSinAciertoDesde: "2030-01-09", horaDia: "2030-01-10" };
    expect(de(racha).avisoSeguidores).toBe(false);
    const otra = { seguidoresSinAciertoDesde: "2030-01-09", seguidoresDia: "2030-01-10" };
    expect(de(otra).avisoCifras).toBe(false);
  });
});

describe("la racha al intentar", () => {
  const al = (intentoDia: string | null, sinAciertoDesde: string | null, aciertoEn: Date | null = null) =>
    rachaAlIntentar({ intentoDia, sinAciertoDesde, aciertoEn }, AHORA);

  test.each<[string, string | null, string | null, string]>([
    ["el primero", null, null, "2030-01-10"],
    ["tras fallar ayer", "2030-01-09", "2030-01-05", "2030-01-05"],
    ["otra vez hoy", "2030-01-10", "2030-01-09", "2030-01-09"],
    ["tras un día sin intento", "2030-01-08", "2030-01-05", "2030-01-10"],
    ["tras acertar ayer", "2030-01-09", null, "2030-01-10"],
  ])("%s", (_caso, intento, desde, queda) => {
    expect(al(intento, desde)).toBe(queda);
  });

  test("con un acierto hoy, el día no cuenta aunque después falle", () => {
    expect(al("2030-01-10", null, new Date("2030-01-10T01:00:00Z"))).toBeNull();
    expect(al("2030-01-09", null, new Date("2030-01-09T23:59:00Z"))).toBe("2030-01-10");
  });
});
