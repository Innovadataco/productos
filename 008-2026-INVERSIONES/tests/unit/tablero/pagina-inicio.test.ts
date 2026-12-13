// @vitest-environment jsdom
// Página de inicio (INV-SPEC-15) con la base caída: solo los errores de Prisma se muestran como
// «No se pudo leer la base», y se registra solo el código (el mensaje puede traer la URL).
// Cualquier otro error se propaga para que lo atienda src/app/error.tsx.
import { Prisma } from "@prisma/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { vistaResumenFicticia } from "../resumen-ia/vista.ficticio";

const obtenerResumen = vi.hoisted(() => vi.fn());
const exigirSesion = vi.hoisted(() => vi.fn());
const ultimaConciliacion = vi.hoisted(() => vi.fn());
const frescuraDelCorte = vi.hoisted(() => vi.fn());
const calendarioConRespaldo = vi.hoisted(() => vi.fn());
const datosDeRiesgo = vi.hoisted(() => vi.fn());
const obtenerEvolucion = vi.hoisted(() => vi.fn());
vi.mock("@/tablero/datos", () => ({ obtenerResumen }));
// La evolución diaria y la TWR (frente graficas-tablero): se leen aparte, con el resumen ya leído.
vi.mock("@/tablero/datos-evolucion", () => ({ obtenerEvolucion }));
// La línea de la conciliación (PR-C): el resultado guardado de la última, sin recalcular.
// Y si sigue al día (BORRADO de /conciliacion: el estado «al día / desactualizada» va en la línea del tablero): solo la frescura
// del corte (`frescuraDelCorte`), no la lectura completa del panel (sin lo «por liquidar»).
vi.mock("@/conciliacion/leer", () => ({ ultimaConciliacion, frescuraDelCorte }));
// El calendario: por omisión, el de verdad (con la base `{}` cae al respaldo); la prueba de paralelismo lo mide.
vi.mock("@/app/_comun/calendario-con-respaldo", () => ({ calendarioConRespaldo }));
// El riesgo y los puntos para revisar (BORRADO de /analisis): se leen aparte, con el tablero ya leído; tienen sus propias pruebas.
vi.mock("@/app/tablero/riesgo/datos", () => ({ datosDeRiesgo }));
vi.mock("@/lib/db", () => ({ db: {} }));
const resumenDelDia = vi.hoisted(() => vi.fn());
vi.mock("@/app/_comun/resumen-ia/leer", () => ({ resumenDelDia }));
// La sesión (D-014) se revalida contra la base en cada visita; aquí, una sesión válida falsa.
vi.mock("@/auth/sesion", () => ({ exigirSesion }));

import Inicio from "@/app/page";
import { observaciones } from "@/analisis/observaciones";
import { aVistaRiesgo } from "@/app/tablero/riesgo/vista";
import { analisis, analisisConTodo, HOY } from "../analisis/fixtures/analisis.ficticio";
import { D, dia, especie, resumenDe } from "./ficticio";

const VERSION = "5.22.0";
const vistaConTodo = () => {
  const { a, reglas } = analisisConTodo();
  const nombres = new Map(["FICTICIA-A", "FICTICIA-B", "FICTICIA-C", "FICTICIA-D"].map((id, k) => [id, `FICT${k}`]));
  return aVistaRiesgo({ analisis: a, observaciones: observaciones(a, { reglas }, dia(HOY)), nombres });
};
const SIN_EVOLUCION = { metodo: "twr-acciones-v1", puntos: [], rangos: [], omitidos: 0, sinCierre: [] };
const DETALLE = "postgresql://usuario:clave-secreta@host-privado:5438";

beforeEach(async () => {
  const real = await vi.importActual<typeof import("@/app/_comun/calendario-con-respaldo")>("@/app/_comun/calendario-con-respaldo");
  calendarioConRespaldo.mockImplementation(real.calendarioConRespaldo);
  resumenDelDia.mockImplementation(async (_db: unknown, tipo: "DIARIO" | "REGLAS" | "ESCENARIOS") => vistaResumenFicticia(tipo));
  exigirSesion.mockResolvedValue({ id: "u1", email: "dueno@ejemplo.invalid", rol: "DUENO" });
  ultimaConciliacion.mockResolvedValue(null);
  frescuraDelCorte.mockResolvedValue(null);
  datosDeRiesgo.mockResolvedValue(aVistaRiesgo({ analisis: analisis(), observaciones: [], nombres: new Map() }));
  obtenerEvolucion.mockResolvedValue(SIN_EVOLUCION);
});

afterEach(() => {
  vi.restoreAllMocks();
  obtenerResumen.mockReset();
  exigirSesion.mockReset();
  ultimaConciliacion.mockReset();
  frescuraDelCorte.mockReset();
  datosDeRiesgo.mockReset();
  obtenerEvolucion.mockReset();
  calendarioConRespaldo.mockReset();
});

describe("src/app/page.tsx", () => {
  it.each([
    ["no se pudo conectar", new Prisma.PrismaClientInitializationError(`Can't reach ${DETALLE}`, VERSION, "P1001"), "P1001"],
    ["error conocido de consulta", new Prisma.PrismaClientKnownRequestError(`falló en ${DETALLE}`, { code: "P2021", clientVersion: VERSION }), "P2021"],
    ["error desconocido de consulta", new Prisma.PrismaClientUnknownRequestError(`falló en ${DETALLE}`, { clientVersion: VERSION }), "PrismaClientUnknownRequestError"],
  ])("con la base caída (%s) muestra «No se pudo leer la base» y registra solo el código", async (_caso, error, codigo) => {
    obtenerResumen.mockRejectedValueOnce(error);
    const registro = vi.spyOn(console, "error").mockImplementation(() => undefined);

    const html = renderToStaticMarkup(await Inicio());

    expect(html).toContain("No se pudo leer la base de Inversiones");
    expect(html).not.toContain("clave-secreta");
    expect(registro).toHaveBeenCalledWith(`[tablero] no se pudo leer la base (código: ${codigo})`);
    expect(JSON.stringify(registro.mock.calls)).not.toContain("clave-secreta");
  });

  it("sin sesión no lee la base: la redirección de exigirSesion se propaga", async () => {
    const redireccion = Object.assign(new Error("NEXT_REDIRECT"), { digest: "NEXT_REDIRECT;replace;/ingresar;307;" });
    exigirSesion.mockRejectedValueOnce(redireccion);
    await expect(Inicio()).rejects.toBe(redireccion);
    expect(obtenerResumen).not.toHaveBeenCalled();
    expect(ultimaConciliacion).not.toHaveBeenCalled();
  });

  it("pasa al tablero la última conciliación guardada y si sigue al día: la línea enlaza al detalle en /datos-oficiales; se lee después del resumen", async () => {
    obtenerResumen.mockResolvedValueOnce(resumenDe([especie({ nemotecnico: "FICT1", cantidad: 10n, costoVivo: D(1000) })]));
    ultimaConciliacion.mockResolvedValueOnce({ fechaCorte: dia("2024-11-22"), resultado: "NO_CUADRA" });
    frescuraDelCorte.mockResolvedValueOnce("DESACTUALIZADA");
    const html = renderToStaticMarkup(await Inicio());
    expect(html).toContain('<a href="/datos-oficiales#conciliacion">Conciliación con A&amp;V al 22-nov-2024: no cuadra · desactualizada: hay que volver a conciliar</a>');
    expect(ultimaConciliacion).toHaveBeenCalledTimes(1);
    expect(frescuraDelCorte).toHaveBeenCalledWith({}, dia("2024-11-22"));
    expect(obtenerResumen.mock.invocationCallOrder[0]!).toBeLessThan(ultimaConciliacion.mock.invocationCallOrder[0]!);
    expect(ultimaConciliacion.mock.invocationCallOrder[0]!).toBeLessThan(frescuraDelCorte.mock.invocationCallOrder[0]!);
  });

  it("al día: la línea lo dice; sin conciliar no se lee la frescura; sin lectura no se inventa «al día»", async () => {
    obtenerResumen.mockResolvedValue(resumenDe([]));
    ultimaConciliacion.mockResolvedValueOnce({ fechaCorte: dia("2024-11-22"), resultado: "CUADRA" });
    frescuraDelCorte.mockResolvedValueOnce("AL_DIA");
    expect(renderToStaticMarkup(await Inicio())).toContain("Conciliación con A&amp;V al 22-nov-2024: cuadra · al día</a>");

    frescuraDelCorte.mockClear();
    ultimaConciliacion.mockResolvedValueOnce({ fechaCorte: dia("2024-11-14"), resultado: null });
    expect(renderToStaticMarkup(await Inicio())).toContain("Conciliación con A&amp;V al 14-nov-2024: todavía sin conciliar</a>");
    expect(frescuraDelCorte).not.toHaveBeenCalled();

    ultimaConciliacion.mockResolvedValueOnce({ fechaCorte: dia("2024-11-22"), resultado: "CUADRA" });
    frescuraDelCorte.mockResolvedValueOnce(null);
    expect(renderToStaticMarkup(await Inicio())).toContain("Conciliación con A&amp;V al 22-nov-2024: cuadra</a>");
  });

  it("si la base falla al leer la frescura, también muestra «No se pudo leer la base» con solo el código", async () => {
    obtenerResumen.mockResolvedValueOnce(resumenDe([]));
    ultimaConciliacion.mockResolvedValueOnce({ fechaCorte: dia("2024-11-22"), resultado: "CUADRA" });
    frescuraDelCorte.mockRejectedValueOnce(new Prisma.PrismaClientInitializationError(`Can't reach ${DETALLE}`, VERSION, "P1001"));
    const registro = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const html = renderToStaticMarkup(await Inicio());
    expect(html).toContain("No se pudo leer la base de Inversiones");
    expect(registro).toHaveBeenCalledWith("[tablero] no se pudo leer la base (código: P1001)");
    expect(JSON.stringify(registro.mock.calls)).not.toContain("clave-secreta");
  });

  it("si la base falla al leer la línea, también muestra «No se pudo leer la base» con solo el código", async () => {
    obtenerResumen.mockResolvedValueOnce(resumenDe([]));
    ultimaConciliacion.mockRejectedValueOnce(new Prisma.PrismaClientInitializationError(`Can't reach ${DETALLE}`, VERSION, "P1001"));
    const registro = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const html = renderToStaticMarkup(await Inicio());
    expect(html).toContain("No se pudo leer la base de Inversiones");
    expect(registro).toHaveBeenCalledWith("[tablero] no se pudo leer la base (código: P1001)");
  });

  it("lee la evolución con el resumen ya leído y la pasa al tablero («Cómo ha ido»)", async () => {
    const resumen = resumenDe([especie({ nemotecnico: "FICT1", cantidad: 10n, costoVivo: D(1000) })]);
    obtenerResumen.mockResolvedValueOnce(resumen);
    const html = renderToStaticMarkup(await Inicio());
    expect(obtenerEvolucion).toHaveBeenCalledWith({}, resumen);
    expect(obtenerResumen.mock.invocationCallOrder[0]!).toBeLessThan(obtenerEvolucion.mock.invocationCallOrder[0]!);
    expect(html).toContain("Cómo ha ido");
    expect(html).toContain("Todavía no hay un día con cierre de todas las especies que tiene");
  });

  it("si la base falla al leer la evolución, muestra «No se pudo leer la base» con solo el código", async () => {
    obtenerResumen.mockResolvedValueOnce(resumenDe([]));
    obtenerEvolucion.mockRejectedValueOnce(new Prisma.PrismaClientKnownRequestError(`falló en ${DETALLE}`, { code: "P2024", clientVersion: VERSION }));
    const registro = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const html = renderToStaticMarkup(await Inicio());
    expect(html).toContain("No se pudo leer la base de Inversiones");
    expect(registro).toHaveBeenCalledWith("[tablero] no se pudo leer la base (código: P2024)");
  });

  it("si el cálculo de la evolución falla (no es la base), el tablero se pinta igual con un aviso y se registra solo el nombre", async () => {
    obtenerResumen.mockResolvedValueOnce(resumenDe([especie({ nemotecnico: "FICT1", cantidad: 10n, costoVivo: D(1000) })]));
    obtenerEvolucion.mockRejectedValueOnce(new Error("Evolución: una venta asignada a un lote que no existe a esa fecha."));
    const registro = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const html = renderToStaticMarkup(await Inicio());
    expect(html).toContain("¿Gano?");
    expect(html).toContain("No se pudo calcular la evolución");
    expect(registro).toHaveBeenCalledWith("[tablero] no se pudo calcular la evolución (Error)");
    expect(JSON.stringify(registro.mock.calls)).not.toContain("venta asignada");
  });

  it("lee el riesgo con el tablero del resumen ya leído y el día de Colombia, antes de la tarjeta de la IA, y pinta la sección plegada", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    // 22:30 del 17-mar-2021 en Colombia: en UTC ya es el 18.
    vi.setSystemTime(new Date("2021-03-18T03:30:00Z"));
    const resumen = resumenDe([especie({ nemotecnico: "FICT1", cantidad: 10n, costoVivo: D(1000) })]);
    obtenerResumen.mockResolvedValueOnce(resumen);
    const html = renderToStaticMarkup(await Inicio());
    vi.useRealTimers();
    expect(datosDeRiesgo).toHaveBeenCalledWith({}, resumen.tablero, new Date("2021-03-17T00:00:00Z"), { ahora: new Date("2021-03-18T03:30:00Z"), calendario: expect.anything() });
    expect(obtenerResumen.mock.invocationCallOrder[0]!).toBeLessThan(datosDeRiesgo.mock.invocationCallOrder[0]!);
    expect(datosDeRiesgo.mock.invocationCallOrder[0]!).toBeLessThan(resumenDelDia.mock.invocationCallOrder[0]!);
    expect(html).toContain('<details class="riesgo" id="riesgo" data-plegable="riesgo">');
    expect(html).toContain("Riesgo y puntos para revisar · ningún punto");
  });

  it("si el riesgo no se pudo armar (null) o su cálculo falla (no es la base), el tablero se pinta igual con un aviso y se registra solo el nombre", async () => {
    obtenerResumen.mockResolvedValue(resumenDe([especie({ nemotecnico: "FICT1", cantidad: 10n, costoVivo: D(1000) })]));
    datosDeRiesgo.mockResolvedValueOnce(null);
    expect(renderToStaticMarkup(await Inicio())).toContain("Riesgo y puntos para revisar · no se pudo calcular");

    datosDeRiesgo.mockRejectedValueOnce(new RangeError("hoy debe ser el día del análisis: 4613 pesos"));
    const registro = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const html = renderToStaticMarkup(await Inicio());
    expect(html).toContain("¿Gano?");
    expect(html).toContain("Riesgo y puntos para revisar · no se pudo calcular");
    expect(registro).toHaveBeenCalledWith("[tablero] no se pudo calcular el riesgo (RangeError)");
    expect(JSON.stringify(registro.mock.calls)).not.toContain("4613");
  });

  it("si la base falla al leer el riesgo, muestra «No se pudo leer la base» con solo el código", async () => {
    obtenerResumen.mockResolvedValueOnce(resumenDe([]));
    datosDeRiesgo.mockRejectedValueOnce(new Prisma.PrismaClientKnownRequestError(`falló en ${DETALLE}`, { code: "P2024", clientVersion: VERSION }));
    const registro = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const html = renderToStaticMarkup(await Inicio());
    expect(html).toContain("No se pudo leer la base de Inversiones");
    expect(registro).toHaveBeenCalledWith("[tablero] no se pudo leer la base (código: P2024)");
    expect(JSON.stringify(registro.mock.calls)).not.toContain("clave-secreta");
  });

  it("un error que no es de la base se propaga (lo atiende error.tsx)", async () => {
    obtenerResumen.mockRejectedValueOnce(new Error("fallo de cálculo"));
    await expect(Inicio()).rejects.toThrow("fallo de cálculo");
  });

  it("M1 · lee en paralelo: el riesgo, la evolución y la línea de la conciliación arrancan sin esperarse; la frescura sigue a la última; el calendario arranca junto con el resumen", async () => {
    const pendiente = <T,>() => { let soltar!: (v: T) => void; const promesa = new Promise<T>((r) => { soltar = r; }); return { promesa, soltar }; };
    const resumen = resumenDe([especie({ nemotecnico: "FICT1", cantidad: 10n, costoVivo: D(1000) })]);
    const elResumen = pendiente<typeof resumen>();
    const laUltima = pendiente<{ fechaCorte: Date; resultado: "CUADRA" }>();
    obtenerResumen.mockReturnValueOnce(elResumen.promesa);
    ultimaConciliacion.mockReturnValueOnce(laUltima.promesa);
    const carga = Inicio();
    // El calendario no depende del resumen: arranca con él, antes de que el resumen termine.
    await vi.waitFor(() => expect(calendarioConRespaldo).toHaveBeenCalledTimes(1));
    expect(datosDeRiesgo).not.toHaveBeenCalled();
    elResumen.soltar(resumen);
    // Con el resumen ya leído, el riesgo y la evolución arrancan aunque la última conciliación siga sin responder.
    await vi.waitFor(() => { expect(datosDeRiesgo).toHaveBeenCalledTimes(1); expect(obtenerEvolucion).toHaveBeenCalledTimes(1); expect(ultimaConciliacion).toHaveBeenCalledTimes(1); });
    expect(frescuraDelCorte).not.toHaveBeenCalled();
    expect(resumenDelDia).not.toHaveBeenCalled();
    laUltima.soltar({ fechaCorte: dia("2024-11-22"), resultado: "CUADRA" });
    await carga;
    expect(frescuraDelCorte).toHaveBeenCalledWith({}, dia("2024-11-22"));
    // La tarjeta de la IA sigue al final: lo que cuesta no compite con las lecturas del tablero.
    expect(frescuraDelCorte.mock.invocationCallOrder[0]!).toBeLessThan(resumenDelDia.mock.invocationCallOrder[0]!);
    expect(datosDeRiesgo.mock.invocationCallOrder[0]!).toBeLessThan(resumenDelDia.mock.invocationCallOrder[0]!);
  });

  it("M1 · el resultado es el mismo en paralelo: la línea, la evolución y el riesgo salen como antes", async () => {
    obtenerResumen.mockResolvedValueOnce(resumenDe([especie({ nemotecnico: "FICT1", cantidad: 10n, costoVivo: D(1000) })]));
    ultimaConciliacion.mockResolvedValueOnce({ fechaCorte: dia("2024-11-22"), resultado: "CUADRA" });
    frescuraDelCorte.mockResolvedValueOnce("AL_DIA");
    const html = renderToStaticMarkup(await Inicio());
    expect(html).toContain("Conciliación con A&amp;V al 22-nov-2024: cuadra · al día</a>");
    expect(html).toContain("Cómo ha ido");
    expect(html).toContain("Riesgo y puntos para revisar · ningún punto");
  });

  it("M3 · los encabezados del tablero con el riesgo desplegado no saltan de nivel (h1 → h2 → h3) y el riesgo no usa h3", async () => {
    obtenerResumen.mockResolvedValueOnce(resumenDe([especie({ nemotecnico: "FICT1", cantidad: 10n, costoVivo: D(1000) })]));
    datosDeRiesgo.mockResolvedValueOnce(vistaConTodo());
    const raiz = document.createElement("div");
    raiz.innerHTML = renderToStaticMarkup(await Inicio());
    const niveles = [...raiz.querySelectorAll("h1, h2, h3, h4, h5, h6")].map((h) => Number(h.tagName[1]));
    expect(niveles[0]).toBe(1);
    niveles.forEach((n, k) => { if (k > 0) expect(n, `encabezado ${k}`).toBeLessThanOrEqual(niveles[k - 1]! + 1); });
    expect(raiz.querySelectorAll("details#riesgo h3")).toHaveLength(0);
    expect(raiz.querySelectorAll("details#riesgo h2").length).toBeGreaterThanOrEqual(5);
  });

  it("si falla la lectura del calendario, el tablero se pinta igual con el aviso aproximado que dice que no se pudo leer el calendario", async () => {
    // `db` es {} en esta prueba: calendarioBvc lanza. Un cierre de 2024 lleva muchos días hábiles con cualquier reloj.
    obtenerResumen.mockResolvedValueOnce(resumenDe([
      especie({ nemotecnico: "FICT1", cantidad: 10n, costoVivo: D(1000), cierre: { precio: D("100"), fecha: dia("2024-11-22"), verificado: false, traidoEn: new Date("2024-11-22T23:00:00Z"), fuente: "yahoo" } }),
    ]));
    const registro = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const html = renderToStaticMarkup(await Inicio());
    expect(html).toMatch(/dato de hace unos \d+ días hábiles \(no se pudo leer el calendario\)/);
    expect(html).not.toMatch(/sin festivos de/);
    expect(registro).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(registro.mock.calls)).not.toContain("clave-secreta");
  });
});
