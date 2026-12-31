/** Casos de la revisión: pérdidas por ventana, páginas ilegibles, historia sin presupuesto y avisos que no se apagan. */
import { describe, expect, test } from "vitest";
import { filtrarPublicacion } from "@/lectura/filtrar";
import { iniciarOReanudar, iniciarSondeo, opcionesDe, resumirPagina, trasPagina } from "@/lectura/recorrido";
import type { EstadoFuente } from "@/lectura/tipos";
import { ErrorXRespuestaInvalida } from "@/x/errores";
import type { PublicacionX } from "@/x/esquema";
import { menciones, type PaginaLeida } from "@/x/leer";
import { hoja, montarLector } from "../x/apoyo/leer-montaje";
import { AHORA as AHORA_X } from "../x/apoyo/x-simulado";
import { AHORA, AJUSTES, DIA, fuenteCon, hace } from "./apoyo/ajustes";
import { crearAlmacen } from "./apoyo/almacen";

const MINUTO = 60_000;
const una = (id: string, creadaEn: Date = AHORA) => ({ id, creadaEn, autorId: "200" }) as PublicacionX;
const leida = (publicaciones: PublicacionX[], cambios: Partial<PaginaLeida> = {}): PaginaLeida => ({
  publicaciones,
  descartadas: 0,
  erroresParciales: 0,
  masNueva: null,
  idsFuturos: 0,
  siguiente: null,
  fin: "x_no_da_mas",
  ...cambios,
});
const leer = (e: EstadoFuente, p: PaginaLeida, ahora = AHORA) =>
  trasPagina(e, resumirPagina(p, e.fuente, ahora, AJUSTES), AJUSTES);
const conMarca = fuenteCon("menciones", { marca: "50", marcaEn: hace(5 * MINUTO) });

describe("página mezclada al reanudar", () => {
  const abierto = leer(
    iniciarOReanudar(conMarca, AHORA, AJUSTES),
    leida([una("90")], { siguiente: "a", fin: "sigue" }),
  );
  const tresDias = new Date(AHORA.getTime() + 3 * DIA);
  const vigente = una("80", AHORA);
  // Estaba en la ventana al pedir y ya no: se va a omitir.
  const perdida = una("60", hace(5 * DIA));

  test("lo que la ventana va a omitir marca el hueco", () => {
    const fin = leer(iniciarOReanudar(abierto, tresDias, AJUSTES), leida([vigente, perdida]), tresDias);
    const contexto = { fuente: "menciones" as const, cuentaId: "7", ahora: tresDias, primeraLecturaEn: null, ajustes: AJUSTES };
    expect(filtrarPublicacion(perdida, contexto)).toEqual({ guardar: false, motivo: "fuera_de_ventana" });
    expect(fin.posibleHueco).toBe(true);
  });

  test("también si el recorrido sigue", () => {
    const sigue = leer(abierto, leida([vigente, perdida], { siguiente: "b", fin: "sigue" }), tresDias);
    expect([sigue.posibleHueco, sigue.recorrido?.cursor]).toEqual([true, "b"]);
  });

  test.each([
    ["en el margen exacto", 0, false],
    ["pasado el margen por 1 ms", 1, true],
  ])("borde de la ventana, %s", (_caso, extra, hueco) => {
    const p = leida([vigente, una("60", hace(7 * DIA + 15 * MINUTO + extra))]);
    expect(resumirPagina(p, "menciones", AHORA, AJUSTES).algunaFueraDeVentana).toBe(hueco);
  });

  test("pedida por fecha, lo que se sale mientras se procesa no es un hueco", () => {
    const e = iniciarOReanudar(fuenteCon("menciones"), AHORA, AJUSTES);
    const despues = new Date(AHORA.getTime() + 2 * MINUTO);
    expect(leer(e, leida([vigente, una("60", hace(7 * DIA))]), despues).posibleHueco).toBe(false);
  });

  test("las propias no tienen ventana", () => {
    expect(resumirPagina(leida([una("60", hace(90 * DIA))]), "propias", AHORA, AJUSTES).algunaFueraDeVentana).toBe(false);
  });
});

describe("masNueva", () => {
  test("es la que trae la página, que ya sale de los datos", () => {
    expect(resumirPagina(leida([una("5")], { masNueva: "9" }), "menciones", AHORA, AJUSTES).masNueva).toBe("9");
  });
});

describe("página sin nada legible", () => {
  const ilegible = leida([], { descartadas: 2, masNueva: "90", siguiente: "b", fin: "sigue" });
  const abierto = iniciarOReanudar(conMarca, AHORA, AJUSTES);
  const conCursor = leer(abierto, leida([una("80")], { masNueva: "80", siguiente: "a", fin: "sigue" }));

  test("sin cursor no avanza nada: respuesta inválida", () => {
    expect(() => leer(abierto, ilegible)).toThrow(ErrorXRespuestaInvalida);
  });

  test("detrás de un cursor avanza y avisa; quien guarda lanza después", () => {
    const e = leer(conCursor, ilegible);
    expect([e.recorrido?.cursor, e.descartadas, e.posibleHueco, e.historiaParcial]).toEqual(["b", 2, true, false]);
    // Lo perdido va detrás de la primera página: es de antes de empezar el recorrido, no de ahora.
    expect(e.dudosoHasta).toEqual(AHORA);
    const otra = iniciarOReanudar({ ...e, recorrido: null }, new Date(AHORA.getTime() + 3_600_000), AJUSTES);
    expect(leer(otra, leida([una("95")])).dudosoHasta).toEqual(AHORA);
  });

  test("en las propias el aviso es historia parcial", () => {
    const propias = leer(iniciarOReanudar(fuenteCon("propias"), AHORA, AJUSTES), leida([una("80")], { siguiente: "a", fin: "sigue" }));
    const e = leer(propias, ilegible);
    expect([e.historiaParcial, e.posibleHueco, e.dudosoHasta]).toEqual([true, false, null]);
  });

  test("si era la última, termina el recorrido con el aviso", () => {
    const e = leer(conCursor, leida([], { descartadas: 2 }));
    expect([e.recorrido, e.marca, e.posibleHueco]).toEqual([null, "80", true]);
  });

  test("una sola descartada se salta sin aviso", () => {
    const fin = leer(abierto, leida([], { descartadas: 1, masNueva: "90" }));
    expect([fin.marca, fin.descartadas, fin.posibleHueco]).toEqual(["90", 1, false]);
  });

  // El sondeo resume su página igual que el ciclo normal.
  test("el sondeo no la acepta, tenga o no cursor el recorrido", async () => {
    const x = montarLector([hoja(["mal", "peor"])]);
    const opciones = opcionesDe(iniciarSondeo(conMarca, AHORA, AJUSTES));
    const { value } = await menciones(x.lector, "7", opciones).next();
    expect(x.consulta()).toMatchObject({ max_results: "5", since_id: "50" });
    const resumen = resumirPagina(value!, "menciones", AHORA, AJUSTES);
    for (const e of [abierto, conCursor]) {
      expect(() => trasPagina(e, resumen, AJUSTES, "sondeo")).toThrow(ErrorXRespuestaInvalida);
    }
  });
});

describe("lo que ya se avisó no se apaga con un recorrido limpio", () => {
  test("posibleHueco e historiaParcial", () => {
    const antes = fuenteCon("menciones", { ...conMarca, posibleHueco: true, historiaParcial: true });
    const abierto = iniciarOReanudar(antes, AHORA, AJUSTES);
    expect(abierto.posibleHueco).toBe(true);
    const fin = leer(abierto, leida([una("90")]));
    expect([fin.recorrido, fin.posibleHueco, fin.historiaParcial]).toEqual([null, true, true]);
  });
});

describe("sin presupuesto para la historia", () => {
  const sin = { ...AJUSTES, maximoPrimeraLectura: 0 };
  const luego = new Date(AHORA.getTime() + DIA);
  const primero = iniciarOReanudar(fuenteCon("propias"), AHORA, sin);

  test("no hay recorrido (no se llama a X); queda al día desde ahora y parcial", () => {
    expect(primero).toEqual(fuenteCon("propias", { marcaEn: AHORA, historiaParcial: true }));
  });

  test("la vez siguiente lee lo nuevo desde entonces, y con ello nace la marca", () => {
    const e = iniciarOReanudar(primero, luego, sin);
    expect(e.recorrido).toMatchObject({ desde: { tipo: "fecha", fecha: AHORA }, porPagina: 20 });
    const fin = trasPagina(e, resumirPagina(leida([una("80")], { masNueva: "80" }), "propias", luego, sin), sin);
    expect([fin.marca, fin.marcaEn, fin.historiaParcial]).toEqual(["80", luego, true]);
  });

  test("lo nuevo no se corta por el máximo de historia", () => {
    const e = iniciarOReanudar(primero, luego, sin);
    const p = leida([una("80")], { siguiente: "a", fin: "sigue" });
    expect(trasPagina(e, resumirPagina(p, "propias", luego, sin), sin).recorrido?.cursor).toBe("a");
  });

  test("el sondeo tampoco pide historia", () => {
    expect(iniciarSondeo(fuenteCon("propias"), AHORA, sin).desde).toEqual({ tipo: "fecha", fecha: hace(MINUTO) });
  });

  test("las menciones se leen igual", () => {
    expect(iniciarOReanudar(fuenteCon("menciones"), AHORA, sin).recorrido).not.toBeNull();
  });

  test("con historia ya terminada sin nada, se sigue desde ahí y no se repite", () => {
    const vacia = fuenteCon("propias", { marcaEn: AHORA });
    expect(iniciarOReanudar(vacia, luego, AJUSTES).recorrido).toMatchObject({
      desde: { tipo: "fecha", fecha: AHORA },
      porPagina: 20,
    });
  });
});
