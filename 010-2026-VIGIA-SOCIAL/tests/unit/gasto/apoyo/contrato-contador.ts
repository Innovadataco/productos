/**
 * Batería de contrato del contador de gasto. Solo usa la interfaz: hoy corre contra el de memoria y
 * mañana contra la base, con su propia fábrica.
 */
import { describe, expect, test } from "vitest";
import type { ContadorCiclo, ModoContador } from "@/gasto/ciclo";
import type { ClaseDeGasto } from "@/x/contador";
import { ErrorX } from "@/x/errores";

export interface AjustesDelContrato {
  readonly ahora: () => Date;
  readonly topeMicroUsd: number;
  /** Se lee en cada reserva: puede cambiar a mitad de ciclo. */
  readonly topePropioMicroUsd: () => number;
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
  let propio = 600;
  const reloj = () => ahora;
  const topePropioMicroUsd = () => propio;
  const cuenta = await fabrica({
    ahora: reloj,
    topeMicroUsd,
    topePropioMicroUsd,
    limiteDudosoMicroUsd,
    diaDeCiclo: () => dia,
  });
  const { contador } = cuenta;
  const pedir = async (monto: number, modo: ModoContador = "normal", clase: ClaseDeGasto = "menciones") => {
    const de = contador.para(modo);
    const reserva = await de.reservar(monto, clase);
    return { reserva, negada: de.negadaPor() };
  };
  const dudoso = () => contador.dudosoDelDia(ahora);
  const poner = (texto: string) => void (ahora = fecha(texto));
  const previo = () => contador.previoDelCiclo(ahora);
  const propia = (monto: number, modo: ModoContador = "normal") => pedir(monto, modo, "propio");
  const ponerTopePropio = (micro: number) => void (propio = micro);
  return { ...cuenta, pedir, propia, ponerTopePropio, dudoso, previo, poner, cambiarDia: (d: number) => void (dia = d) };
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
  test.each<ModoContador>(["normal", "sondeo"])("sin registrar, la reserva «%s» se niega", async (modo) => {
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

function contratoDelTopePropio(fabrica: FabricaContador) {
  const nuevo = async (propio: number, tope = 1_000, limite = 10_000) => {
    const m = await montarSinRegistro(fabrica, tope, limite);
    m.ponerTopePropio(propio);
    await m.registrarPrevio(0);
    return m;
  };

  test("lo propio llega a su tope y las menciones siguen reservando", async () => {
    const m = await nuevo(300);
    expect((await m.propia(300)).negada).toBeNull();
    expect((await m.propia(1)).negada).toBe("tope_propio");
    expect((await m.propia(1, "sondeo")).negada).toBe("tope_propio");
    expect((await m.pedir(700)).negada).toBeNull();
    expect((await m.pedir(1)).negada).toBe("tope");
  });

  test.each<[Cierre, number]>([
    ["confirmar", 290],
    ["liberar", 300],
    ["darPorGastado", 0],
  ])("tras «%s», a lo propio le quedan %i", async (cierre, queda) => {
    const m = await nuevo(300);
    await cerrar(cierre, (await m.propia(300)).reserva);
    if (queda > 0) expect((await m.propia(queda)).negada).toBeNull();
    expect((await m.propia(1)).negada).toBe("tope_propio");
  });

  test("lo gastado en menciones y el gasto previo no cuentan para lo propio", async () => {
    const m = await nuevo(300);
    await m.registrarPrevio(500);
    await m.pedir(100);
    expect((await m.propia(300)).negada).toBeNull();
  });

  test("el tope total manda sobre lo propio y sobre las menciones", async () => {
    const m = await nuevo(300);
    await m.pedir(900);
    expect((await m.propia(101)).negada).toBe("tope");
    await m.pedir(100);
    expect((await m.propia(1)).negada).toBe("tope");
    expect((await m.pedir(1)).negada).toBe("tope");
  });

  test.each([1_000, 1_001])("un tope propio de %i con uno de ciclo de 1000 está mal puesto", async (propio) => {
    const m = await nuevo(propio);
    expect(await m.propia(1)).toEqual({ reserva: null, negada: "tope_propio_mal_puesto" });
    expect((await m.propia(1, "sondeo")).negada).toBe("tope_propio_mal_puesto");
    expect((await m.pedir(1_000)).negada).toBeNull();
    expect((await m.propia(1)).negada).toBe("tope");
  });

  test("corregido el que estaba mal puesto, lo propio vuelve", async () => {
    const m = await nuevo(1_000);
    expect((await m.propia(1)).negada).toBe("tope_propio_mal_puesto");
    m.ponerTopePropio(999);
    expect((await m.propia(999)).negada).toBeNull();
  });

  test("bajar el tope propio rige ya; subirlo, desde el ciclo siguiente", async () => {
    const m = await nuevo(300);
    m.ponerTopePropio(100);
    expect((await m.propia(101)).negada).toBe("tope_propio");
    m.ponerTopePropio(300);
    expect((await m.propia(101)).negada).toBe("tope_propio");
    expect((await m.propia(100)).negada).toBeNull();
    m.poner("2030-01-07T00:00:00.000Z");
    expect((await m.propia(300)).negada).toBeNull();
  });

  test("a la vez, ninguna de las dos clases pasa su tope ni el total", async () => {
    const m = await nuevo(300);
    const todas = await Promise.all(Array.from({ length: 20 }, (_, i) => (i % 2 ? m.pedir(100) : m.propia(100))));
    const pasaron = (resto: number) => todas.filter((r, i) => i % 2 === resto && r.reserva !== null).length;
    expect(pasaron(0)).toBeLessThanOrEqual(3);
    expect(pasaron(0) + pasaron(1)).toBe(10);
  });

  // Supuesto de la Fábrica: 96 publicaciones al día a la tarifa alta (5.000 microdólares).
  test("un mes de 96 publicaciones propias al día deja al menos 10 USD para menciones", async () => {
    const m = await nuevo(12_000_000, 22_000_000, 500_000);
    for (let dia = 8; dia <= 37; dia += 1) {
      m.poner(new Date(Date.UTC(2030, 0, dia, 12)).toISOString());
      const { reserva } = await m.propia(96 * 5_000);
      await reserva?.confirmar(96 * 5_000);
    }
    expect((await m.propia(96 * 5_000)).negada).toBe("tope_propio");
    expect((await m.pedir(10_000_000)).negada).toBeNull();
  });
}

function contratoDelReloj(fabrica: FabricaContador) {
  test("M1 · con el reloj antes del inicio del ciclo guardado no se concede, y se dice por qué", async () => {
    const m = await montar(fabrica);
    m.poner("2030-02-07T00:00:00.000Z");
    expect((await m.pedir(1)).negada).toBeNull();
    m.poner("2030-02-06T23:59:59.000Z");
    expect(await m.pedir(1)).toEqual({ reserva: null, negada: "reloj_atrasado" });
    expect((await m.pedir(1, "sondeo")).negada).toBe("reloj_atrasado");
    expect((await m.propia(1)).negada).toBe("reloj_atrasado");
    m.poner("2030-02-07T00:00:00.000Z");
    expect((await m.pedir(1)).negada).toBeNull();
  });
}

/** Comprobar un retiro se apunta siempre: un permiso vivo es peor que pasarse del tope. */
function contratoDelRetiro(fabrica: FabricaContador): void {
  test("con el tope y el freno llenos se apunta, y cuenta como lo demás", async () => {
    const m = await montar(fabrica, 300, 300);
    await cerrar("darPorGastado", (await m.pedir(300)).reserva);
    const { reserva, negada } = await m.pedir(100, "retiro");
    expect([reserva !== null, negada, await m.dudoso()]).toEqual([true, null, 400]);
    await cerrar("liberar", reserva);
    expect(await m.dudoso()).toBe(300);
  });

  test("sin gasto previo registrado también, y la lectura sigue negada", async () => {
    const m = await montarSinRegistro(fabrica);
    const { reserva } = await m.pedir(100, "retiro");
    expect(reserva).not.toBeNull();
    await cerrar("confirmar", reserva);
    expect((await m.pedir(1)).negada).toBe("sin_gasto_previo");
  });

  test("lo confirmado al retirar descuenta del tope de la lectura", async () => {
    const m = await montar(fabrica, 300, 1_000);
    await cerrar("confirmar", (await m.pedir(200, "retiro")).reserva);
    expect((await m.pedir(291)).negada).toBe("tope");
    expect((await m.pedir(290)).negada).toBeNull();
  });
}

export function contratoDelContador(nombre: string, fabrica: FabricaContador): void {
  describe(`contrato del contador: ${nombre}`, () => {
    contratoDeTopeYFreno(fabrica);
    contratoDeDiasYCierres(fabrica);
    contratoDeGastoPrevio(fabrica);
    contratoDelTopePropio(fabrica);
    contratoDelReloj(fabrica);
    contratoDelRetiro(fabrica);
  });
}
