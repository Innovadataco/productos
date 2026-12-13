// R7 · el cableado del análisis: `analizarSimulacion` lleva `especie` (los datos de la especie en su historia y su proyección, esta
// dentro del turno de las proyecciones) solo si se pide; lo demás del análisis y la huella de los cambios no cambian. Dobles de la
// base. Datos inventados (FICTICIA-*).
import { beforeEach, describe, expect, it, vi } from "vitest";
import { reiniciarTurnoParaPruebas } from "@/app/proyecciones/turno";
import { huellaCambios } from "@/operar/analisis/huella";
import { cerrada, D, diasHabiles, portafolio, retornosRepetidos, serieDeRetornos, type EspecieFicticia } from "../../analisis/fixtures/portafolio.ficticio";

const DIAS = diasHabiles("2019-01-02", 300);
const especie = (id: string, cantidad: number, inicial: number, escala: number): EspecieFicticia => ({ id, cantidad, cierres: serieDeRetornos(DIAS, inicial, retornosRepetidos(DIAS.length - 1, escala)) });
const ENTRADAS = portafolio([especie("FICTICIA-A", 37, 1237.4, 1), especie("FICTICIA-B", 11, 4613.27, 2.3)]);

const obtenerResumen = vi.hoisted(() => vi.fn());
const leerEntradas = vi.hoisted(() => vi.fn());
vi.mock("@/tablero/datos", () => ({ obtenerResumen }));
vi.mock("@/proyecciones/leer", () => ({ leerEntradas }));

const { analizarSimulacion } = await import("@/operar/pantalla/analisis");
const DB = {} as never;
const CIERRE_B = ENTRADAS.tablero.filas.find((f) => f.instrumentoId === "FICTICIA-B")!.cierre!.precio;
const AHORA = new Date(ENTRADAS.hoy.getTime() + 15 * 3_600_000);
const PEDIDO = {
  hoy: ENTRADAS.hoy, ahora: AHORA, usuarioId: "usuario-ficticio", instrumentoId: "FICTICIA-B", cantidadDespues: 5n, reglas: [],
  caja: { antes: D("806456.41"), despues: D("812743") }, precioLimite: CIERRE_B,
};

beforeEach(() => {
  reiniciarTurnoParaPruebas();
  obtenerResumen.mockResolvedValue({ tablero: ENTRADAS.tablero });
  leerEntradas.mockResolvedValue(ENTRADAS.historia);
});

describe("analizarSimulacion con la especie", () => {
  it("sin pedirla, `especie` es null y el resto del análisis es el de siempre", async () => {
    const a = await analizarSimulacion(DB, PEDIDO);
    expect(a.especie).toBeNull();
    expect(Object.keys(a).sort()).toEqual(["cambios", "comparacion", "escenarios", "especie", "nombres", "versionPuntos"]);
  });

  it("al pedirla, trae los datos de la especie, la proyección desde su cierre y los días hábiles de atraso", async () => {
    const a = await analizarSimulacion(DB, { ...PEDIDO, conEspecie: true });
    expect(a.especie!.datos.estado).toBe("OK");
    if (a.especie!.proyeccion?.estado !== "OK") throw new Error("se esperaba la proyección");
    expect(a.especie!.proyeccion.referencia).toBeCloseTo(CIERRE_B.toNumber(), 9);
    expect(a.especie!.proyeccion.puntos.map((p) => p.mes)).toEqual([3, 12]);
    expect(Number.isInteger(a.especie!.atrasoHabil)).toBe(true);
  });

  it("dice si hoy es día hábil de rueda: un día de semana sí; un sábado o un festivo, no", async () => {
    const con = (ahora: string) => analizarSimulacion(DB, { ...PEDIDO, conEspecie: true, ahora: new Date(ahora) });
    expect((await con("2020-03-04T15:00:00.000Z")).especie!.hoyHabil).toBe(true);
    expect((await con("2020-03-07T15:00:00.000Z")).especie!.hoyHabil).toBe(false);
    // Un festivo del calendario de la historia (el de 2020-06-17 en el calendario inventado).
    expect((await con("2020-06-17T15:00:00.000Z")).especie!.hoyHabil).toBe(false);
  });

  it("con el precio de trii Pro escrito, la proyección arranca en ese precio", async () => {
    const a = await analizarSimulacion(DB, { ...PEDIDO, conEspecie: true, precioActual: D("5000") });
    if (a.especie!.proyeccion?.estado !== "OK") throw new Error("se esperaba la proyección");
    expect(a.especie!.proyeccion.referencia).toBe(5000);
  });

  it("pedirla no cambia lo que ya se calculaba: escenarios, comparación y la huella de los cambios", async () => {
    const sin = await analizarSimulacion(DB, PEDIDO);
    const con = await analizarSimulacion(DB, { ...PEDIDO, conEspecie: true });
    expect(con.escenarios).toEqual(sin.escenarios);
    expect(con.comparacion).toEqual(sin.comparacion);
    expect(huellaCambios(con.cambios)).toBe(huellaCambios(sin.cambios));
  });

  it("con el turno de proyecciones ocupado, sin proyección ni escenarios, pero los datos de la especie sí salen", async () => {
    const { conTurno } = await import("@/app/proyecciones/turno");
    let soltar: () => void = () => undefined;
    const ocupado = conTurno("usuario-ficticio", Date.now(), () => new Promise<void>((r) => { soltar = r; }));
    const a = await analizarSimulacion(DB, { ...PEDIDO, conEspecie: true });
    soltar();
    await ocupado;
    expect(a.escenarios).toBeNull();
    expect(a.especie!.proyeccion).toBeNull();
    expect(a.especie!.datos.estado).toBe("OK");
  });

  it("una especie sin historia de cierres: SIN_CIERRES en los datos y en la proyección", async () => {
    const soloTablero = portafolio([especie("FICTICIA-A", 37, 1237.4, 1), { id: "FICTICIA-D", cantidad: 7, cierres: [], soloTablero: true, cierreTablero: { precio: D("317.43"), fecha: DIAS.at(-1)! } }]);
    obtenerResumen.mockResolvedValue({ tablero: soloTablero.tablero });
    leerEntradas.mockResolvedValue(soloTablero.historia);
    const a = await analizarSimulacion(DB, { ...PEDIDO, instrumentoId: "FICTICIA-D", cantidadDespues: 7n, caja: { antes: D("4613.27"), despues: D("4613.27") }, conEspecie: true });
    expect(a.especie!.datos).toEqual({ estado: "SIN_CIERRES" });
    expect(a.especie!.proyeccion).toEqual({ estado: "SIN_CIERRES" });
  });

  it("una especie ya vendida (cerrada en el tablero) también se analiza sin lanzar", async () => {
    const conCerrada = portafolio([especie("FICTICIA-A", 37, 1237.4, 1)], { cerradas: [cerrada("FICTICIA-D", { precio: D("317.43"), fecha: DIAS.at(-1)! })] });
    obtenerResumen.mockResolvedValue({ tablero: conCerrada.tablero });
    leerEntradas.mockResolvedValue(conCerrada.historia);
    const a = await analizarSimulacion(DB, { ...PEDIDO, instrumentoId: "FICTICIA-D", cantidadDespues: 7n, caja: { antes: D("4613.27"), despues: D("4613.27") }, conEspecie: true });
    expect(a.especie!.datos.estado).toBe("SIN_CIERRES");
  });

  describe("la referencia de la proyección con cantidad 0", () => {
    const sinAcciones = (cierreTablero: { precio: ReturnType<typeof D>; fecha: Date } | null) => {
      const e = portafolio([especie("FICTICIA-A", 37, 1237.4, 1), { ...especie("FICTICIA-D", 0, 905.61, 1.7), cierreTablero }]);
      obtenerResumen.mockResolvedValue({ tablero: e.tablero });
      leerEntradas.mockResolvedValue(e.historia);
    };
    const pedido = { ...PEDIDO, instrumentoId: "FICTICIA-D", cantidadDespues: 5n, caja: { antes: D("4613.27"), despues: D("4613.27") }, conEspecie: true };

    it("con el precio escrito, arranca en ese precio aunque la especie ya no tenga acciones", async () => {
      sinAcciones({ precio: D("317.43"), fecha: DIAS.at(-1)! });
      const a = await analizarSimulacion(DB, { ...pedido, precioActual: D("777") });
      if (a.especie!.proyeccion?.estado !== "OK") throw new Error("se esperaba la proyección");
      expect(a.especie!.proyeccion.referencia).toBe(777);
    });

    it("sin precio escrito, arranca en el cierre guardado", async () => {
      sinAcciones({ precio: D("317.43"), fecha: DIAS.at(-1)! });
      const a = await analizarSimulacion(DB, pedido);
      if (a.especie!.proyeccion?.estado !== "OK") throw new Error("se esperaba la proyección");
      expect(a.especie!.proyeccion.referencia).toBeCloseTo(317.43, 9);
    });

    it("sin cierre en el tablero pero con precio escrito, no da SIN_CIERRES: arranca en el precio escrito", async () => {
      sinAcciones(null);
      const a = await analizarSimulacion(DB, { ...pedido, precioActual: D("777") });
      if (a.especie!.proyeccion?.estado !== "OK") throw new Error(`se esperaba la proyección y llegó ${a.especie!.proyeccion?.estado}`);
      expect(a.especie!.proyeccion.referencia).toBe(777);
    });

    it("sin cierre y sin precio escrito: SIN_CIERRES y sin ganancia o pérdida sin vender", async () => {
      sinAcciones(null);
      const a = await analizarSimulacion(DB, pedido);
      expect(a.especie!.proyeccion).toEqual({ estado: "SIN_CIERRES" });
      if (a.especie!.datos.estado === "OK") expect(a.especie!.datos.sinVenderPct).toBeNull();
    });
  });
});
