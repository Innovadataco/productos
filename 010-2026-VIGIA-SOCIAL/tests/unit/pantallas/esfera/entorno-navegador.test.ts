import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { crearEntornoNavegador } from "@/pantallas/esfera/entorno-navegador";

/** Destino de eventos que además sabe cuántos oyentes le quedan. */
class Destino extends EventTarget {
  readonly oyentes = new Set<string>();

  override addEventListener(tipo: string, fn: EventListenerOrEventListenerObject | null): void {
    this.oyentes.add(tipo);
    super.addEventListener(tipo, fn);
  }

  override removeEventListener(tipo: string, fn: EventListenerOrEventListenerObject | null): void {
    this.oyentes.delete(tipo);
    super.removeEventListener(tipo, fn);
  }
}

class Observador {
  static creados: Observador[] = [];
  mirando: unknown[] = [];

  constructor(readonly avisar: (entradas: { isIntersecting: boolean }[]) => void) {
    Observador.creados.push(this);
  }

  observe(elemento: unknown) {
    this.mirando.push(elemento);
  }

  disconnect() {
    this.mirando = [];
  }
}

class Tamano extends Observador {}
class Interseccion extends Observador {}

const crearLienzo = () => Object.assign(new Destino(), { clientWidth: 375, clientHeight: 800, width: 750 });
let soporte = crearLienzo();
let lienzo = soporte as unknown as HTMLCanvasElement;
let movimiento = Object.assign(new Destino(), { matches: false });
let ventana = new Destino();
let documento = Object.assign(new Destino(), { visibilityState: "visible" });
const pedir = vi.fn((fn: (ms: number) => void) => (fn(5), 42));
const cancelar = vi.fn();
const consultar = vi.fn(() => movimiento);

beforeEach(() => {
  Observador.creados = [];
  soporte = crearLienzo();
  lienzo = soporte as unknown as HTMLCanvasElement;
  movimiento = Object.assign(new Destino(), { matches: false });
  ventana = new Destino();
  documento = Object.assign(new Destino(), { visibilityState: "visible" });
  vi.stubGlobal(
    "window",
    Object.assign(ventana, {
      requestAnimationFrame: pedir,
      cancelAnimationFrame: cancelar,
      matchMedia: consultar,
      devicePixelRatio: 3,
    }),
  );
  vi.stubGlobal("document", documento);
  vi.stubGlobal("ResizeObserver", Tamano);
  vi.stubGlobal("IntersectionObserver", Interseccion);
});

afterEach(() => vi.unstubAllGlobals());

const de = (clase: typeof Observador) => Observador.creados.filter((o) => o instanceof clase);

describe("entorno del navegador: lecturas", () => {
  test("pide y cancela cuadros en la ventana", () => {
    const entorno = crearEntornoNavegador(lienzo);
    const fn = vi.fn();

    expect(entorno.pedirCuadro(fn)).toBe(42);
    entorno.cancelarCuadro(42);

    expect(fn).toHaveBeenCalledWith(5);
    expect(cancelar).toHaveBeenCalledWith(42);
  });

  test("mide el lienzo y la densidad de la pantalla", () => {
    expect(crearEntornoNavegador(lienzo).medir()).toEqual({ ancho: 375, alto: 800, densidad: 3 });
  });

  test("mide y vigila el sitio libre, contado desde el borde del lienzo", () => {
    const caja = (top: number, bottom: number) => ({ getBoundingClientRect: () => ({ top, bottom }) });
    Object.assign(soporte, caja(10, 810));
    const hueco = caja(70, 230) as unknown as HTMLElement;
    const entorno = crearEntornoNavegador(lienzo, hueco);

    expect(entorno.medir()).toMatchObject({ zona: { techo: 60, piso: 220 } });
    entorno.alCambiar(() => undefined);
    expect(de(Tamano)[0].mirando).toEqual([lienzo, hueco]);
  });

  test("lee «reducir movimiento»", () => {
    const entorno = crearEntornoNavegador(lienzo);
    expect(consultar).toHaveBeenCalledWith("(prefers-reduced-motion: reduce)");
    expect(entorno.reducirMovimiento()).toBe(false);
    movimiento.matches = true;
    expect(entorno.reducirMovimiento()).toBe(true);
  });

  test("no se ve con la pestaña oculta", () => {
    const entorno = crearEntornoNavegador(lienzo);
    expect(entorno.seVe()).toBe(true);
    documento.visibilityState = "hidden";
    expect(entorno.seVe()).toBe(false);
  });
});

describe("entorno del navegador: avisos", () => {
  test("avisa al cambiar el tamaño, la visibilidad o «reducir movimiento»", () => {
    const entorno = crearEntornoNavegador(lienzo);
    const avisado = vi.fn();
    entorno.alCambiar(avisado);

    expect(de(Tamano)[0].mirando).toEqual([lienzo]);
    expect(de(Interseccion)[0].mirando).toEqual([lienzo]);
    ventana.dispatchEvent(new Event("resize"));
    documento.dispatchEvent(new Event("visibilitychange"));
    movimiento.dispatchEvent(new Event("change"));
    de(Tamano)[0].avisar([]);

    expect(avisado).toHaveBeenCalledTimes(4);
  });

  test("al restaurarse el contexto 2D marca el lienzo como borrado y avisa", () => {
    const avisado = vi.fn();
    crearEntornoNavegador(lienzo).alCambiar(avisado);

    lienzo.dispatchEvent(new Event("contextrestored"));

    // Con ancho 0 el motor lo vuelve a medir, a escalar y a dibujar.
    expect(lienzo.width).toBe(0);
    expect(avisado).toHaveBeenCalledTimes(1);
  });

  test("fuera de la pantalla no se ve, y manda la última entrada", () => {
    const entorno = crearEntornoNavegador(lienzo);
    const avisado = vi.fn();
    entorno.alCambiar(avisado);

    de(Interseccion)[0].avisar([{ isIntersecting: true }, { isIntersecting: false }]);
    expect(entorno.seVe()).toBe(false);
    de(Interseccion)[0].avisar([{ isIntersecting: true }]);
    expect(entorno.seVe()).toBe(true);
    expect(avisado).toHaveBeenCalledTimes(2);
  });

  test("al soltar no queda ningún oyente ni observador", () => {
    const entorno = crearEntornoNavegador(lienzo);
    const avisado = vi.fn();
    const soltar = entorno.alCambiar(avisado);
    expect([ventana.oyentes.size, documento.oyentes.size, movimiento.oyentes.size]).toEqual([1, 1, 1]);

    soltar();
    ventana.dispatchEvent(new Event("resize"));
    documento.dispatchEvent(new Event("visibilitychange"));
    movimiento.dispatchEvent(new Event("change"));

    expect([ventana.oyentes.size, documento.oyentes.size, movimiento.oyentes.size]).toEqual([0, 0, 0]);
    expect(soporte.oyentes.size).toBe(0);
    expect(Observador.creados.flatMap((o) => o.mirando)).toEqual([]);
    expect(avisado).not.toHaveBeenCalled();
  });
});
