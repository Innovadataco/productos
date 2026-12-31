/** La cifra de la hora de una publicación propia, o que no la tiene: función pura. */
import { describe, expect, test } from "vitest";
import { cifraDeHora, type CifraTomada } from "@/lectura/cifra-de-hora";
import { AHORA, AJUSTES, HORA, hace } from "./apoyo/ajustes";

const MINUTO = 60_000;
const CIFRAS = { vistas: 9, meGusta: 4, reposts: 3, citas: 2, respuestas: 1 };

/** Publicada hace `horas`; cada cifra, tomada a tanto de publicada. */
function de(horas: number, ...tomas: readonly number[]) {
  const creadaEn = hace(horas * HORA);
  const cifras: CifraTomada[] = tomas.map((tras) => ({
    leidaEn: new Date(creadaEn.getTime() + tras),
    cifras: { ...CIFRAS, vistas: tras },
  }));
  return cifraDeHora({ creadaEn, cifras, ahora: AHORA }, AJUSTES);
}
const tomada = (horas: number, tras: number) => ({
  estado: "tomada",
  tomadaEn: new Date(hace(horas * HORA).getTime() + tras),
  cifras: { ...CIFRAS, vistas: tras },
});
const MARGEN = AJUSTES.relecturaHoraMargenMin * MINUTO;

describe("la cifra de la hora", () => {
  test("la primera tomada con una hora o más, con su momento, vengan como vengan", () => {
    expect(de(50, 20 * HORA, 30 * MINUTO, 2 * HORA)).toEqual(tomada(50, 2 * HORA));
  });

  test.each([
    ["justo a la hora", HORA, "tomada"],
    ["un instante antes", HORA - 1, "sin_cifra"],
    ["justo en el límite más el margen", 24 * HORA + MARGEN, "tomada"],
    ["un instante después", 24 * HORA + MARGEN + 1, "sin_cifra"],
  ])("tomada %s", (_caso, tras, estado) => {
    expect(de(50, tras).estado).toBe(estado);
  });

  test("pedida justo antes de las 24 h y guardada un poco después, vale", () => {
    expect(de(30, 24 * HORA + 2 * MINUTO)).toEqual(tomada(30, 24 * HORA + 2 * MINUTO));
  });

  test("una posterior de la diaria no se hace pasar por la de la hora", () => {
    expect(de(50, 30 * MINUTO, 40 * HORA)).toEqual({ estado: "sin_cifra" });
  });
});

describe("cuando todavía no hay cifra", () => {
  test.each([
    ["recién publicada", 0, "todavia_no"],
    ["a las 23 h", 23, "todavia_no"],
    ["en el límite más el margen", 24 + AJUSTES.relecturaHoraMargenMin / 60, "todavia_no"],
    ["pasado el margen", 24 + (AJUSTES.relecturaHoraMargenMin + 1) / 60, "sin_cifra"],
  ])("%s", (_caso, horas, estado) => {
    expect(de(horas)).toEqual({ estado });
  });

  test("con solo la de antes de la hora, aún puede llegar", () => {
    expect(de(2, 10 * MINUTO)).toEqual({ estado: "todavia_no" });
  });
});

describe("cero no es lo mismo que nada", () => {
  const con = (cifras: CifraTomada["cifras"]) =>
    cifraDeHora({ creadaEn: hace(2 * HORA), cifras: [{ leidaEn: AHORA, cifras }], ahora: AHORA }, AJUSTES);

  test("los ceros que X entregó se muestran", () => {
    const ceros = { vistas: 0, meGusta: 0, reposts: 0, citas: 0, respuestas: 0 };
    expect(con(ceros)).toMatchObject({ estado: "tomada", cifras: ceros });
  });

  test("una métrica que no llegó queda nula", () => {
    const sinVistas = { ...CIFRAS, vistas: null };
    expect(con(sinVistas)).toMatchObject({ estado: "tomada", cifras: sinVistas });
  });
});
