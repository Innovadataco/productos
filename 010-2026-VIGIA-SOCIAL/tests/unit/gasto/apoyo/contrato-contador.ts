/**
 * Batería de contrato del contador de gasto. Solo usa la interfaz: hoy corre contra el de memoria y
 * mañana contra la base, con su propia fábrica.
 */
import { describe, expect, test } from "vitest";
import type { ContadorCiclo, ModoLectura } from "@/gasto/ciclo";
import { ErrorX } from "@/x/errores";

export interface AjustesDelContrato {
  readonly ahora: () => Date;
  readonly topeMicroUsd: number;
  readonly limiteDudosoMicroUsd: number;
  readonly diaDeCiclo: () => number;
}

/** El contador de un cliente y quien registra su gasto previo en el ciclo vigente. */
export interface Cuenta {
  readonly contador: ContadorCiclo;
  registrarPrevio(microUsd: number): Promise<void>;
}

/** Debe entregar un cliente sin nada gastado ni registrado, y otro aparte para el aislamiento. */
export type FabricaContador = (a: AjustesDelContrato) => Promise<Cuenta & { readonly otra: Cuenta }>;

type Cierre = "confirmar" | "liberar" | "darPorGastado";

const fecha = (texto: string) => new Date(texto);

/** Sin registrar el gasto previo: como nace un cliente. */
async function montarSinRegistro(fabrica: FabricaContador, topeMicroUsd = 1_000, limiteDudosoMicroUsd = 300) {
  let ahora = fecha("2030-01-02T23:59:00.000Z");
  let dia = 7;
  const reloj = () => ahora;
  const cuenta = await fabrica({ ahora: reloj, topeMicroUsd, limiteDudosoMicroUsd, diaDeCiclo: () => dia });
  const { contador } = cuenta;
  const pedir = async (monto: number, modo: ModoLectura = "normal") => {
    const de = contador.para(modo);
    const reserva = await de.reservar(monto);
    return { reserva, negada: de.negadaPor() };
  };
  const dudoso = () => contador.dudosoDelDia(ahora);
  const poner = (texto: string) => void (ahora = fecha(texto));
  const previo = () => contador.previoDelCiclo(ahora);
  return { ...cuenta, pedir, dudoso, previo, poner, cambiarDia: (d: number) => void (dia = d) };
}

/** Con el gasto previo registrado en cero: el estado normal de un cliente que ya se lee. */
async function montar(fabrica: FabricaContador, topeMicroUsd?: number, limiteDudosoMicroUsd?: number) {
  const m = await montarSinRegistro(fabrica, topeMicroUsd, limiteDudosoMicroUsd);
  await m.registrarPrevio(0);
  return m;
}

const cerrar = (cierre: Cierre, reserva: { [c in Cierre]: (costo: number) => Promise<void> } | null) => {
  if (!reserva) throw new Error("se esperaba una reserva");
  return reserva[cierre](10);
};

function contratoDeTopeYFreno(fabrica: FabricaContador) {
  test("el tope admite hasta el monto exacto y niega lo que pase", async () => {
    const m = await montar(fabrica, 1_000, 10_000);
    expect(await m.pedir(1_000)).toMatchObject({ negada: null, reserva: expect.anything() });
    expect(await m.pedir(1)).toEqual({ reserva: null, negada: "tope" });
    expect(await m.pedir(1, "sondeo")).toEqual({ reserva: null, negada: "tope" });
  });

  test.each<[Cierre, boolean]>([
    ["confirmar", true],
    ["liberar", true],
    ["darPorGastado", false],
  ])("tras «%s», ¿queda sitio bajo el tope?: %s", async (cierre, queda) => {
    const m = await montar(fabrica, 1_000, 10_000);
    await cerrar(cierre, (await m.pedir(1_000)).reserva);
    expect((await m.pedir(500)).reserva !== null).toBe(queda);
  });

  test("el freno niega la reserva normal y no el sondeo", async () => {
    const m = await montar(fabrica);
    await cerrar("darPorGastado", (await m.pedir(300)).reserva);
    expect(await m.pedir(1)).toEqual({ reserva: null, negada: "freno" });
    expect((await m.pedir(1, "sondeo")).reserva).not.toBeNull();
  });

  test("con el tope y el freno llenos manda el tope", async () => {
    const m = await montar(fabrica, 300, 300);
    await cerrar("darPorGastado", (await m.pedir(300)).reserva);
    expect((await m.pedir(1)).negada).toBe("tope");
    expect((await m.pedir(1, "sondeo")).negada).toBe("tope");
  });

  test("lo confirmado no frena", async () => {
    const m = await montar(fabrica);
    await cerrar("confirmar", (await m.pedir(400)).reserva);
    expect(await m.dudoso()).toBe(0);
    expect((await m.pedir(1)).negada).toBeNull();
  });

  test.each([
    [1_000, 100, 10_000, 10],
    [350, 100, 10_000, 3],
    [10_000, 100, 100, 1],
    [10_000, 100, 250, 3],
  ])("a la vez, con tope %i, peor %i y límite %i pasan %i", async (tope, peor, limite, pasan) => {
    const m = await montar(fabrica, tope, limite);
    const todas = await Promise.all(Array.from({ length: 20 }, () => m.pedir(peor)));
    expect(todas.filter((r) => r.reserva !== null)).toHaveLength(Math.min(pasan, 20));
  });
}

function contratoDeDiasYCierres(fabrica: FabricaContador) {
  test("una reserva abierta es dudosa del día en que se abrió", async () => {
    const m = await montar(fabrica);
    await m.pedir(300);
    expect(await m.dudoso()).toBe(300);
    m.poner("2030-01-03T00:00:00.000Z");
    expect(await m.dudoso()).toBe(0);
    expect((await m.pedir(1)).negada).toBeNull();
    expect(await m.contador.dudosoDelDia(fecha("2030-01-02T12:00:00.000Z"))).toBe(300);
  });

  test.each<[Cierre, number]>([
    ["confirmar", 0],
    ["liberar", 0],
    ["darPorGastado", 300],
  ])("«%s» después de medianoche deja %i dudosos en el día de apertura", async (cierre, queda) => {
    const m = await montar(fabrica);
    const { reserva } = await m.pedir(300);
    m.poner("2030-01-03T00:01:00.000Z");
    await cerrar(cierre, reserva);
    expect(await m.contador.dudosoDelDia(fecha("2030-01-02T12:00:00.000Z"))).toBe(queda);
    expect(await m.dudoso()).toBe(0);
  });

  test.each<[Cierre, Cierre]>([
    ["confirmar", "liberar"],
    ["liberar", "darPorGastado"],
    ["darPorGastado", "confirmar"],
  ])("se cierra una sola vez: «%s» y luego «%s» falla", async (primero, segundo) => {
    const m = await montar(fabrica);
    const { reserva } = await m.pedir(100);
    await cerrar(primero, reserva);
    const error = await cerrar(segundo, reserva)?.then(() => null, (e: unknown) => e);
    expect(error).toBeInstanceOf(Error);
    // No es un error de X: el ciclo no debe tomarlo por una cancelación.
    expect(error).not.toBeInstanceOf(ErrorX);
  });

  test("cambiar de día a mitad del ciclo no trae un total nuevo; el ciclo siguiente sí", async () => {
    const m = await montar(fabrica, 1_000, 10_000);
    await cerrar("confirmar", (await m.pedir(1_000)).reserva);
    await m.pedir(990);
    const { fin } = await m.contador.cicloDeCobro(fecha("2030-01-02T23:59:00.000Z"));
    m.cambiarDia(3);
    expect((await m.pedir(1)).negada).toBe("tope");
    m.poner(fin.toISOString());
    expect((await m.pedir(1_000)).negada).toBeNull();
  });

  test("lo abierto en un ciclo y cerrado en el siguiente cuenta en el primero", async () => {
    const m = await montar(fabrica, 1_000, 10_000);
    const { reserva } = await m.pedir(1_000);
    m.poner("2030-01-07T00:00:00.000Z");
    await cerrar("darPorGastado", reserva);
    expect((await m.pedir(1_000)).negada).toBeNull();
  });
}

function contratoDeGastoPrevio(fabrica: FabricaContador) {
  test.each<ModoLectura>(["normal", "sondeo"])("sin registrar, la reserva «%s» se niega", async (modo) => {
    const m = await montarSinRegistro(fabrica);
    expect(await m.pedir(1, modo)).toEqual({ reserva: null, negada: "sin_gasto_previo" });
    expect(await m.previo()).toBeNull();
  });

  test.each([0, 1_000])("sin registrar manda sobre el tope (%i)", async (tope) => {
    const m = await montarSinRegistro(fabrica, tope);
    expect((await m.pedir(tope + 1)).negada).toBe("sin_gasto_previo");
  });

  test("registrado en cero no es lo mismo que sin registrar", async () => {
    const m = await montar(fabrica);
    expect(await m.previo()).toBe(0);
    expect((await m.pedir(1)).negada).toBeNull();
  });

  test("lo registrado cuenta contra el tope y no es dudoso", async () => {
    const m = await montarSinRegistro(fabrica);
    await m.registrarPrevio(900);
    expect(await m.previo()).toBe(900);
    expect(await m.dudoso()).toBe(0);
    expect((await m.pedir(101)).negada).toBe("tope");
    expect((await m.pedir(100)).negada).toBeNull();
  });

  // Desde el ciclo 2029-12-07 → 2030-01-07: el pegado, uno entero apagado y varios.
  test.each(["2030-01-07T00:00:00.000Z", "2030-02-20T12:00:00.000Z", "2030-06-15T12:00:00.000Z"])(
    "tras uno registrado, el ciclo de %s nace en cero",
    async (cuando) => {
      const m = await montarSinRegistro(fabrica);
      await m.registrarPrevio(900);
      m.poner(cuando);
      expect(await m.previo()).toBe(0);
      expect((await m.pedir(1_000)).negada).toBeNull();
    },
  );

  test.each(["2030-01-07T00:00:00.000Z", "2030-06-15T12:00:00.000Z"])(
    "sin ninguno registrado, el ciclo de %s sigue negando",
    async (cuando) => {
      const m = await montarSinRegistro(fabrica);
      await m.pedir(1);
      m.poner(cuando);
      expect(await m.previo()).toBeNull();
      expect((await m.pedir(1)).negada).toBe("sin_gasto_previo");
    },
  );

  test("el registro de otro cliente no cuenta", async () => {
    const m = await montarSinRegistro(fabrica);
    await m.otra.registrarPrevio(0);
    expect((await m.pedir(1)).negada).toBe("sin_gasto_previo");
    m.poner("2030-02-20T12:00:00.000Z");
    expect((await m.pedir(1)).negada).toBe("sin_gasto_previo");
  });
}

export function contratoDelContador(nombre: string, fabrica: FabricaContador): void {
  describe(`contrato del contador: ${nombre}`, () => {
    contratoDeTopeYFreno(fabrica);
    contratoDeDiasYCierres(fabrica);
    contratoDeGastoPrevio(fabrica);
  });
}
