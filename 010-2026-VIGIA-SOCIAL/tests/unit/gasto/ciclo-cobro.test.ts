import { describe, expect, test } from "vitest";
import { cicloVigente, ErrorDiaDeCicloInvalido, primerCiclo, type CicloCobro } from "@/gasto/ciclo-cobro";

const DIA_MS = 86_400_000;
const f = (dia: string) => new Date(`${dia}T00:00:00.000Z`);
const ciclo = (inicio: string, fin: string): CicloCobro => ({ inicio: f(inicio), fin: f(fin) });
const dias = (c: CicloCobro) => (c.fin.getTime() - c.inicio.getTime()) / DIA_MS;

describe("primerCiclo", () => {
  test.each([
    [7, "2030-03-15", "2030-03-07", "2030-04-07"],
    [7, "2030-03-07", "2030-03-07", "2030-04-07"],
    [7, "2030-03-06", "2030-02-07", "2030-03-07"],
    [1, "2030-12-31", "2030-12-01", "2031-01-01"],
    [15, "2031-01-02", "2030-12-15", "2031-01-15"],
    [31, "2030-02-15", "2030-01-31", "2030-02-28"],
    [31, "2030-02-28", "2030-02-28", "2030-03-31"],
    [29, "2030-02-28", "2030-02-28", "2030-03-29"],
    [30, "2028-02-29", "2028-02-29", "2028-03-30"],
    [29, "2028-02-28", "2028-01-29", "2028-02-29"],
  ])("día %i en %s", (dia, ahora, inicio, fin) => {
    expect(primerCiclo(f(ahora), dia)).toEqual(ciclo(inicio, fin));
  });

  test("el último milisegundo aún es del ciclo, en UTC", () => {
    expect(primerCiclo(new Date("2030-04-06T23:59:59.999Z"), 7)).toEqual(ciclo("2030-03-07", "2030-04-07"));
  });
});

describe("cicloVigente", () => {
  const actual = ciclo("2030-03-07", "2030-04-07");

  test("sin terminar devuelve el mismo, aunque el día haya cambiado", () => {
    expect(cicloVigente(actual, f("2030-03-20"), 21)).toBe(actual);
  });

  test("un reloj que retrocede no abre otro", () => {
    expect(cicloVigente(actual, f("2029-01-01"), 7)).toBe(actual);
  });

  test("en el fin exacto abre el siguiente, donde acabó el anterior", () => {
    expect(cicloVigente(actual, f("2030-04-07"), 7)).toEqual(ciclo("2030-04-07", "2030-05-07"));
  });

  test("31, 30 y 31: meses cortos", () => {
    const marzo = primerCiclo(f("2030-03-31"), 31);
    const abril = cicloVigente(marzo, marzo.fin, 31);
    expect([marzo, abril]).toEqual([ciclo("2030-03-31", "2030-04-30"), ciclo("2030-04-30", "2030-05-31")]);
  });

  test.each([
    [8, "2030-05-08"],
    [21, "2030-05-21"],
    [5, "2030-05-05"],
    [6, "2030-05-06"],
  ])("cambiar al día %i no deja un ciclo corto", (dia, fin) => {
    expect(cicloVigente(actual, f("2030-04-07"), dia)).toEqual(ciclo("2030-04-07", fin));
  });

  test("tras meses sin correr avanza hasta el que contiene a ahora", () => {
    expect(cicloVigente(actual, f("2030-09-20"), 7)).toEqual(ciclo("2030-09-07", "2030-10-07"));
    expect(cicloVigente(actual, f("2031-01-07"), 7)).toEqual(ciclo("2031-01-07", "2031-02-07"));
  });

  test("devuelve ciclos congelados con fechas propias", () => {
    const siguiente = cicloVigente(actual, f("2030-04-10"), 7);
    expect(Object.isFrozen(siguiente)).toBe(true);
    expect(siguiente.inicio).not.toBe(actual.fin);
  });

  test("cambiar el día en cada ciclo, varios años: nunca más ciclos que periodos de 28 días", () => {
    let dia = 5;
    const primero = primerCiclo(f("2030-01-10"), dia);
    let actualizado = primero;
    for (let numero = 1; numero <= 200; numero += 1) {
      dia = (dia % 31) + 1;
      const siguiente = cicloVigente(actualizado, actualizado.fin, dia);
      expect(dias(siguiente)).toBeGreaterThanOrEqual(28);
      actualizado = siguiente;
      expect(numero).toBeLessThanOrEqual(Math.floor(dias({ inicio: primero.inicio, fin: actualizado.inicio }) / 28));
    }
    expect(actualizado.inicio.getUTCFullYear()).toBeGreaterThan(2040);
  });

  test("cambiar el día cada día, varios años: tampoco", () => {
    let actualizado = primerCiclo(f("2030-01-10"), 5);
    const primero = actualizado;
    let abiertos = 0;
    for (let n = 0; n < 1_500; n += 1) {
      const siguiente = cicloVigente(actualizado, new Date(f("2030-01-10").getTime() + n * DIA_MS), (n % 31) + 1);
      if (siguiente !== actualizado) abiertos += 1;
      actualizado = siguiente;
    }
    expect(abiertos).toBeGreaterThan(20);
    expect(abiertos).toBeLessThanOrEqual(Math.floor(dias({ inicio: primero.inicio, fin: actualizado.inicio }) / 28));
  });
});

describe("falla cerrado", () => {
  const actual = ciclo("2030-03-07", "2030-04-07");

  test.each([undefined, 0, 32, -1, 1.5, Number.NaN])("el día %s no vale, ni con un ciclo en curso", (dia) => {
    expect(() => primerCiclo(f("2030-03-10"), dia)).toThrow(ErrorDiaDeCicloInvalido);
    expect(() => cicloVigente(actual, f("2030-03-10"), dia)).toThrow(ErrorDiaDeCicloInvalido);
  });

  test("una fecha inválida lanza", () => {
    const mala = new Date("nada");
    expect(() => primerCiclo(mala, 7)).toThrow(RangeError);
    expect(() => cicloVigente(actual, mala, 7)).toThrow(RangeError);
    expect(() => cicloVigente({ inicio: mala, fin: mala }, f("2030-03-10"), 7)).toThrow(RangeError);
  });
});
