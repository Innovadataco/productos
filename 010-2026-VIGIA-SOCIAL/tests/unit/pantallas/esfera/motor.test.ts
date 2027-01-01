import { describe, expect, test } from "vitest";
import { calcularMedidas } from "@/pantallas/esfera/medidas";
import { crearMotor } from "@/pantallas/esfera/motor";
import { crearNube } from "@/pantallas/esfera/nube";
import { crearPaleta } from "@/pantallas/esfera/paleta";
import { calcularPuntos, crearPuntos } from "@/pantallas/esfera/puntos";
import { azarSembrado } from "./apoyo/azar-doble";
import { contextoDoble } from "./apoyo/contexto-doble";
import { entornoDoble } from "./apoyo/entorno-doble";

const PALETA = crearPaleta();
const PASO_ALERTA = 27;

function montar(
  condiciones: Parameters<ReturnType<typeof entornoDoble>["cambiar"]>[0] = {},
  opciones: { readonly quieta?: boolean } = {},
) {
  const lienzo = contextoDoble();
  const doble = entornoDoble();
  doble.cambiar(condiciones);
  const motor = crearMotor({ lienzo: lienzo.lienzo, contexto: lienzo.contexto, entorno: doble.entorno, azar: azarSembrado(), ...opciones });
  const correr = (cuadros: number, ms = 16) => {
    for (let i = 0; i < cuadros; i += 1) {
      lienzo.limpiar();
      doble.avanzar(ms);
    }
  };
  return { lienzo, doble, motor, correr };
}

/** Lo que debe verse en el cuadro fijo: nube junta, sin giro ni habla, con el color `s`. */
function cuadroEsperado(s: number, ancho = 400) {
  const nube = crearNube(azarSembrado());
  const puntos = crearPuntos(nube.cantidad);
  const medidas = calcularMedidas({ ancho, alto: 800, densidad: 2 });
  calcularPuntos(nube, { s, habla: 0, forma: 1, t: 0, giro: 0 }, medidas, nube.cantidad, puntos);
  return Array.from(puntos.u.subarray(0, puntos.cantidad));
}

const coloresDe = (rectangulos: readonly { estilo: unknown }[]) => new Set(rectangulos.map((r) => r.estilo));

describe("motor: cuadros y tamaño", () => {
  test("ajusta el lienzo a la densidad y pinta 3.000 puntos y un degradado por cuadro", () => {
    const { lienzo, doble, correr } = montar();
    expect(doble.pendientes()).toBe(1);

    correr(5);

    expect([lienzo.lienzo.width, lienzo.lienzo.height]).toEqual([800, 1600]);
    expect(lienzo.transformaciones.at(-1)).toEqual([2, 0, 0, 2, 0, 0]);
    expect(lienzo.puntos()).toHaveLength(3000);
    expect(lienzo.degradados).toHaveLength(1);
    expect(doble.pendientes()).toBe(1);
  });

  test("con medida 0 no pinta ni pide cuadros, y arranca cuando llega el tamaño", () => {
    const { lienzo, doble, correr } = montar({ ancho: 0 });

    expect(doble.pedidos()).toBe(0);
    expect(lienzo.rectangulos).toHaveLength(0);
    doble.cambiar({ ancho: 400 });
    correr(1);
    expect(lienzo.puntos()).toHaveLength(3000);
  });

  test("con alto 0 no pinta ni pide cuadros", () => {
    const { lienzo, doble } = montar({ alto: 0 });

    expect(doble.pedidos()).toBe(0);
    expect(lienzo.rectangulos).toHaveLength(0);
  });

  test("el mismo tiempo en cuadros de 8 o de 16 ms deja la nube en el mismo sitio", () => {
    const lentos = montar();
    const rapidos = montar();

    lentos.correr(1 + 30, 16);
    rapidos.correr(1 + 60, 8);

    const esperado = lentos.lienzo.puntos();
    const obtenido = rapidos.lienzo.puntos();
    expect(obtenido).toHaveLength(esperado.length);
    const peor = Math.max(...esperado.map((r, i) => Math.hypot(r.x - obtenido[i].x, r.y - obtenido[i].y)));
    expect(peor).toBeLessThan(0.01);
  });

  test("con dos tandas de cuadros lentos pasa a 1.200 puntos", () => {
    const { lienzo, correr } = montar();
    correr(31, 25);
    expect(lienzo.puntos()).toHaveLength(3000);
    correr(30, 25);
    correr(1, 25);
    expect(lienzo.puntos()).toHaveLength(1200);
  });
});

describe("motor: cambio de tamaño con animación", () => {
  test("redibuja de inmediato, sin avanzar la animación ni pedir otro cuadro", () => {
    const { lienzo, doble, correr } = montar();
    correr(3);
    const antes = lienzo.puntos().map((r) => r.x);
    const pedidos = doble.pedidos();

    lienzo.limpiar();
    doble.cambiar({ ancho: 300 });
    expect(lienzo.puntos()).toHaveLength(3000);
    lienzo.limpiar();
    doble.cambiar({ ancho: 400 });

    expect(lienzo.puntos().map((r) => r.x)).toEqual(antes);
    expect(doble.pedidos()).toBe(pedidos);
    expect(doble.pendientes()).toBe(1);
  });

  test("si el tamaño no cambia, o no se ve, no dibuja fuera de su cuadro", () => {
    const { lienzo, doble, correr } = montar();
    correr(2);
    lienzo.limpiar();

    doble.cambiar({});
    doble.cambiar({ seVe: false });
    doble.cambiar({ ancho: 300 });

    expect(lienzo.rectangulos).toHaveLength(0);
  });
});

describe("motor: visibilidad", () => {
  test("sin verse desde el principio no pide ningún cuadro", () => {
    const { lienzo, doble } = montar({ seVe: false });

    expect(doble.pedidos()).toBe(0);
    expect(lienzo.rectangulos).toHaveLength(0);
    doble.cambiar({ seVe: true });
    expect(doble.pendientes()).toBe(1);
  });

  test("al ocultarse cancela y al volver deja un solo cuadro en curso", () => {
    const { lienzo, doble, correr } = montar();
    correr(2);

    doble.cambiar({ seVe: false });
    expect(doble.pendientes()).toBe(0);
    correr(3);
    expect(lienzo.rectangulos).toHaveLength(0);

    doble.cambiar({ seVe: true });
    doble.cambiar({});
    expect(doble.pendientes()).toBe(1);
  });

  test("la pausa no cuenta como un cuadro lento", () => {
    const { lienzo, doble, correr } = montar();
    correr(16, 19);
    doble.cambiar({ seVe: false });
    doble.avanzar(60_000);
    doble.cambiar({ seVe: true });

    correr(20, 19);

    expect(lienzo.puntos()).toHaveLength(3000);
  });
});

describe("motor: estados", () => {
  test("cambiar de estado lleva el color poco a poco, sin pedir otro bucle", () => {
    const { lienzo, doble, motor, correr } = montar();
    correr(2);

    motor.cambiar("alerta");
    expect(doble.pendientes()).toBe(1);
    correr(1);
    expect(lienzo.degradados[0].paradas[2][1]).not.toBe("rgba(230,30,70,0)");
    correr(300);
    expect(lienzo.degradados[0].paradas[2][1]).toBe(`rgba(${PALETA.halo[PASO_ALERTA]},0)`);
  });

  test("pensando no cambia el color", () => {
    const { lienzo, motor, correr } = montar();
    motor.cambiar("pensando");
    correr(120);
    expect(lienzo.degradados[0].paradas[2][1]).toBe("rgba(20,120,160,0)");
  });
});

describe("motor: reducir movimiento", () => {
  test("dibuja un solo cuadro fijo con la nube ya junta y no pide cuadros", () => {
    const { lienzo, doble } = montar({ reducir: true });

    expect(doble.pedidos()).toBe(0);
    expect(lienzo.degradados).toHaveLength(1);
    expect(lienzo.puntos().map((r) => r.x)).toEqual(cuadroEsperado(0));
  });

  test("al cambiar de estado dibuja otro cuadro que ya muestra el color y la forma finales", () => {
    const { lienzo, doble, motor } = montar({ reducir: true });
    lienzo.limpiar();

    motor.cambiar("alerta");

    expect(doble.pedidos()).toBe(0);
    expect(lienzo.degradados).toHaveLength(1);
    expect(lienzo.puntos().map((r) => r.x)).toEqual(cuadroEsperado(0.85));
    expect([...coloresDe(lienzo.puntos())].every((c) => PALETA.puntos[PASO_ALERTA].includes(c as string))).toBe(true);
    lienzo.limpiar();
    motor.cambiar("alerta");
    expect(lienzo.rectangulos).toHaveLength(0);
  });

  test("al cambiar el tamaño vuelve a dibujar el cuadro fijo", () => {
    const { lienzo, doble } = montar({ reducir: true });
    lienzo.limpiar();

    doble.cambiar({ ancho: 300 });

    expect(lienzo.lienzo.width).toBe(600);
    expect(lienzo.puntos().map((r) => r.x)).toEqual(cuadroEsperado(0, 300));
  });

  test("activarlo detiene el movimiento y desactivarlo lo reanuda", () => {
    const { lienzo, doble, correr } = montar();
    correr(2);

    lienzo.limpiar();
    doble.cambiar({ reducir: true });
    expect(doble.pendientes()).toBe(0);
    expect(lienzo.degradados).toHaveLength(1);

    doble.cambiar({ reducir: false });
    expect(doble.pendientes()).toBe(1);
  });
});

describe("motor: quieta", () => {
  const posiciones = (lienzo: ReturnType<typeof contextoDoble>) => lienzo.puntos().map((r) => r.x);
  const deAlerta = (lienzo: ReturnType<typeof contextoDoble>) =>
    lienzo.puntos().every((r) => PALETA.puntos[PASO_ALERTA].includes(r.estilo as string));

  test("al fijarla a mitad de una transición detiene el bucle y dibuja un solo cuadro con la forma en su meta", () => {
    const { lienzo, doble, motor, correr } = montar();
    motor.cambiar("alerta");
    correr(3);
    lienzo.limpiar();

    motor.fijarQuieta(true);
    motor.fijarQuieta(true);

    expect(doble.pendientes()).toBe(0);
    expect(lienzo.degradados).toHaveLength(1);
    expect(deAlerta(lienzo)).toBe(true);
    // No salta a la pose fija (t y giro en 0): conserva donde iba. El valor exacto está en pausa.test.ts.
    expect(posiciones(lienzo)).not.toEqual(cuadroEsperado(0.85));
    correr(3);
    expect(lienzo.rectangulos).toHaveLength(0);
  });

  test("pausada no es apagada: si llega alerta, dibuja un cuadro fijo con los colores de alerta", () => {
    const { lienzo, doble, motor } = montar();
    motor.fijarQuieta(true);
    const pedidos = doble.pedidos();
    lienzo.limpiar();

    motor.cambiar("alerta");

    expect(lienzo.degradados).toHaveLength(1);
    expect(lienzo.degradados[0].paradas[2][1]).toBe(`rgba(${PALETA.halo[PASO_ALERTA]},0)`);
    expect(lienzo.puntos()).toHaveLength(3000);
    expect(deAlerta(lienzo)).toBe(true);
    expect(posiciones(lienzo)).toEqual(cuadroEsperado(0.85));
    expect([doble.pedidos(), doble.pendientes()]).toEqual([pedidos, 0]);
  });

  test("estando quieta, cambiar de tamaño dibuja un solo cuadro", () => {
    const { lienzo, doble, motor } = montar();
    motor.fijarQuieta(true);
    lienzo.limpiar();

    doble.cambiar({ ancho: 300 });

    expect(lienzo.degradados).toHaveLength(1);
    expect(posiciones(lienzo)).toEqual(cuadroEsperado(0, 300));
    expect(doble.pendientes()).toBe(0);
  });

  test("al quitarla sigue desde el cuadro fijo, sin salto", () => {
    const { lienzo, doble, motor, correr } = montar();
    correr(3);
    lienzo.limpiar();
    motor.fijarQuieta(true);
    const fijo = posiciones(lienzo);
    doble.avanzar(60_000);

    motor.fijarQuieta(false);
    expect(doble.pendientes()).toBe(1);
    correr(1, 5_000);
    expect(posiciones(lienzo)).toEqual(fijo);
    correr(1);
    expect(posiciones(lienzo)).not.toEqual(fijo);
  });

  test("la pausa no cuenta en la fluidez", () => {
    const { lienzo, doble, motor, correr } = montar();
    correr(16, 19);
    motor.fijarQuieta(true);
    doble.avanzar(60_000);
    motor.fijarQuieta(false);

    correr(32, 19);

    expect(lienzo.puntos()).toHaveLength(3000);
  });

  test("si nace quieta no pide ni un cuadro y dibuja el fijo", () => {
    const { lienzo, doble } = montar({}, { quieta: true });

    expect(doble.pedidos()).toBe(0);
    expect(lienzo.degradados).toHaveLength(1);
    expect(posiciones(lienzo)).toEqual(cuadroEsperado(0));
  });

  test("quitarla no anula «reducir movimiento»", () => {
    const { doble, motor } = montar({ reducir: true }, { quieta: true });

    motor.fijarQuieta(false);

    expect(doble.pedidos()).toBe(0);
  });

  test("oculta no dibuja, y al volver a verse dibuja el fijo sin pedir cuadros", () => {
    const { lienzo, doble } = montar({ seVe: false }, { quieta: true });
    expect(lienzo.rectangulos).toHaveLength(0);

    doble.cambiar({ seVe: true });

    expect(lienzo.degradados).toHaveLength(1);
    expect(doble.pedidos()).toBe(0);
  });

  test("tras desmontar no hace nada", () => {
    const { lienzo, doble, motor } = montar();
    motor.desmontar();
    lienzo.limpiar();

    motor.fijarQuieta(true);

    expect([lienzo.rectangulos.length, doble.pendientes()]).toEqual([0, 0]);
  });
});

describe("motor: desmontar", () => {
  test("cancela el cuadro, suelta el aviso y después no hace nada", () => {
    const { lienzo, doble, motor, correr } = montar();
    correr(1);
    expect(doble.oyentes()).toBe(1);

    motor.desmontar();
    motor.desmontar();
    lienzo.limpiar();
    doble.cambiar({ reducir: true });
    motor.cambiar("alerta");

    expect(doble.pendientes()).toBe(0);
    expect(doble.oyentes()).toBe(0);
    expect(lienzo.rectangulos).toHaveLength(0);
  });
});

describe("el sitio que deja el texto", () => {
  const APRETADA = { techo: 60, piso: 220 };
  const META = calcularMedidas({ ancho: 400, alto: 800, densidad: 2, zona: APRETADA });
  /** Centro y radio del último halo: dicen dónde está la esfera. */
  const sitio = (lienzo: ReturnType<typeof contextoDoble>) => {
    const [, cy, , , , radio] = lienzo.degradados.at(-1)!.argumentos;
    return { cy: cy!, radio: radio! / 2.1 };
  };
  const enLaMeta = (lienzo: ReturnType<typeof contextoDoble>) => {
    expect(sitio(lienzo).cy).toBeCloseTo(META.cy, 5);
    expect(sitio(lienzo).radio).toBeCloseTo(META.radio, 5);
  };

  test("animada, llega poco a poco y sin saltar", () => {
    const { lienzo, doble, correr } = montar();
    correr(2);
    const antes = sitio(lienzo);

    doble.cambiar({ zona: APRETADA });
    correr(1);
    const primero = sitio(lienzo);
    expect(primero.radio).toBeLessThan(antes.radio);
    expect(primero.radio).toBeGreaterThan(META.radio + (antes.radio - META.radio) / 2);

    correr(120);
    enLaMeta(lienzo);
  });

  test.each([["en pausa", { quieta: true }, {}], ["con «reducir movimiento»", {}, { reducir: true }]])(
    "%s, va directo con un solo cuadro",
    (_caso, opciones, condiciones) => {
      const { lienzo, doble } = montar(condiciones, opciones);
      lienzo.limpiar();

      doble.cambiar({ zona: APRETADA });

      expect(lienzo.degradados).toHaveLength(1);
      enLaMeta(lienzo);
    },
  );

  test("el sitio se mide al cambiar, no en cada cuadro", () => {
    const { doble, correr } = montar();
    doble.cambiar({ zona: APRETADA });
    const medidos = doble.medidos();

    correr(60);

    expect(doble.medidos()).toBe(medidos);
  });

  test("pausada a medio camino, termina de acomodarse", () => {
    const { lienzo, doble, motor, correr } = montar();
    correr(200);
    doble.cambiar({ zona: APRETADA });
    correr(2);

    motor.fijarQuieta(true);

    enLaMeta(lienzo);
  });
});
