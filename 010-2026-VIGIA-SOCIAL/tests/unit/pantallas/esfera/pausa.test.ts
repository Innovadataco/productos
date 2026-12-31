/** Pausar congela la esfera donde está: color y forma en su meta, sin perder el tiempo ni el giro. */
import { describe, expect, test } from "vitest";
import { type Animacion, avanzar, cambiarEstado, crearAnimacion, estaAsentada } from "@/pantallas/esfera/animacion";
import { calcularMedidas } from "@/pantallas/esfera/medidas";
import { crearMotor } from "@/pantallas/esfera/motor";
import { crearNube } from "@/pantallas/esfera/nube";
import { crearPaleta } from "@/pantallas/esfera/paleta";
import { calcularPuntos, crearPuntos } from "@/pantallas/esfera/puntos";
import type { Forma } from "@/pantallas/esfera/tipos";
import { azarSembrado } from "./apoyo/azar-doble";
import { contextoDoble } from "./apoyo/contexto-doble";
import { entornoDoble } from "./apoyo/entorno-doble";

const PALETA = crearPaleta();
const MS = 16;
/** Cuadros que bastan para asentar los tres estados (la alerta, el más lento, pide 154). Lo comprueba la primera prueba. */
const ASENTADA = 160;
/** Cuadros para que en calma el giro pase de 1 radián (pide 262) y se note si se pierde. */
const CON_GIRO = 270;

function montar() {
  const lienzo = contextoDoble();
  const doble = entornoDoble();
  const motor = crearMotor({ lienzo: lienzo.lienzo, contexto: lienzo.contexto, entorno: doble.entorno, azar: azarSembrado() });
  const correr = (cuadros: number) => {
    for (let i = 0; i < cuadros; i += 1) {
      lienzo.limpiar();
      doble.avanzar(MS);
    }
  };
  const dibujado = () => lienzo.puntos().map((r) => [r.x, r.y, r.estilo]);
  return { lienzo, doble, motor, correr, dibujado };
}

/** La animación pura tras `cuadros` del motor (el primero no avanza). */
function tras(cuadros: number, inicio: Animacion = crearAnimacion()): Animacion {
  return Array.from({ length: cuadros }).reduce<Animacion>(
    (actual, _, i) => avanzar(actual, i === 0 ? 0 : MS / 1000),
    inicio,
  );
}

function puntosDe(forma: Forma, ancho = 400, alto = 800) {
  const nube = crearNube(azarSembrado());
  const puntos = crearPuntos(nube.cantidad);
  calcularPuntos(nube, forma, calcularMedidas({ ancho, alto, densidad: 2 }), nube.cantidad, puntos);
  return Array.from(puntos.u.subarray(0, puntos.cantidad));
}

const enX = (lienzo: ReturnType<typeof contextoDoble>) => lienzo.puntos().map((r) => r.x);
const armada = ({ t, giro }: Animacion, s = 0): Forma => ({ s, habla: 0, forma: 1, t, giro });

describe("la espera de estas pruebas", () => {
  test.each(["calma", "alerta", "pensando"] as const)("ASENTADA alcanza para que %s quede asentada", (estado) => {
    expect(estaAsentada(tras(ASENTADA, cambiarEstado(crearAnimacion(), estado)))).toBe(true);
  });
});

describe("pausar con la animación asentada", () => {
  test.each(["calma", "alerta", "pensando"] as const)("en %s el cuadro queda idéntico: no se redibuja", (estado) => {
    const { lienzo, doble, motor, correr } = montar();
    motor.cambiar(estado);
    correr(ASENTADA);
    lienzo.limpiar();

    motor.fijarQuieta(true);

    expect(lienzo.rectangulos).toHaveLength(0);
    expect(doble.pendientes()).toBe(0);
  });

  test("al cambiar el tamaño redibuja conservando tiempo y giro", () => {
    const { lienzo, doble, motor, correr } = montar();
    correr(CON_GIRO);
    motor.fijarQuieta(true);
    lienzo.limpiar();

    doble.cambiar({ ancho: 300 });

    const antes = tras(CON_GIRO);
    expect(enX(lienzo)).toEqual(puntosDe(armada(antes), 300));
    expect(antes.giro).toBeGreaterThan(1);
  });

  test("ocultarse y volver no lo redibuja ni lo mueve", () => {
    const { lienzo, doble, motor, correr } = montar();
    correr(ASENTADA);
    motor.fijarQuieta(true);
    lienzo.limpiar();

    doble.cambiar({ seVe: false });
    doble.cambiar({ seVe: true });

    expect(lienzo.rectangulos).toHaveLength(0);
  });
});

describe("pausada y redimensionada mientras estaba oculta", () => {
  test("al volver a verse se dibuja: el lienzo quedó borrado", () => {
    const { lienzo, doble, motor, correr } = montar();
    correr(ASENTADA);
    motor.fijarQuieta(true);
    doble.cambiar({ seVe: false });
    doble.cambiar({ ancho: 300 });
    lienzo.limpiar();

    doble.cambiar({ seVe: true });

    expect(enX(lienzo)).toEqual(puntosDe(armada(tras(ASENTADA)), 300));
  });
});

describe("pausar a mitad de camino", () => {
  test("durante el armado inicial llega armada, sin puntos sueltos, con su tiempo y giro", () => {
    const { lienzo, motor, correr } = montar();
    correr(10);
    lienzo.limpiar();

    motor.fijarQuieta(true);

    expect(enX(lienzo)).toEqual(puntosDe(armada(tras(10))));
    expect(enX(lienzo)).not.toEqual(puntosDe({ s: 0, habla: 0, forma: 1, t: 0, giro: 0 }));
  });

  test("durante una transición a alerta llega a la alerta entera, nunca a medio color", () => {
    const { lienzo, motor, correr } = montar();
    motor.cambiar("alerta");
    correr(10);
    lienzo.limpiar();

    motor.fijarQuieta(true);

    expect(lienzo.degradados[0].paradas[2][1]).toBe(`rgba(${PALETA.halo[27]},0)`);
    expect(lienzo.puntos().every((r) => PALETA.puntos[27].includes(r.estilo as string))).toBe(true);
    expect(enX(lienzo)).toEqual(puntosDe(armada(tras(10, cambiarEstado(crearAnimacion(), "alerta")), 0.85)));
  });
});

describe("pausar a mitad de la recogida", () => {
  test("con todo lo demás asentado, llega a la forma recogida", () => {
    const { lienzo, motor, correr } = montar();
    correr(ASENTADA);
    motor.cambiar("calma", { recogida: true });
    correr(10);
    lienzo.limpiar();

    motor.fijarQuieta(true);

    const recogiendo = cambiarEstado(tras(ASENTADA), "calma", { recogida: true });
    const antes = Array.from({ length: 10 }).reduce<Animacion>((actual) => avanzar(actual, MS / 1000), recogiendo);
    expect(antes.recogida).toBeLessThan(0.9);
    expect(enX(lienzo)).toEqual(puntosDe({ ...armada(antes), recogida: 1 }));
  });
});

describe("pausada y con zoom del navegador", () => {
  test("cambian las medidas en CSS pero no los píxeles del lienzo: redibuja", () => {
    const { lienzo, doble, motor, correr } = montar();
    correr(ASENTADA);
    motor.fijarQuieta(true);
    lienzo.limpiar();

    doble.cambiar({ ancho: 800, alto: 1600, densidad: 1 });

    expect([lienzo.lienzo.width, lienzo.lienzo.height]).toEqual([800, 1600]);
    expect(enX(lienzo)).toEqual(puntosDe(armada(tras(ASENTADA)), 800, 1600));
  });

  test("con las mismas medidas un aviso no redibuja", () => {
    const { lienzo, doble, motor, correr } = montar();
    correr(ASENTADA);
    motor.fijarQuieta(true);
    lienzo.limpiar();

    doble.cambiar({ ancho: 400, alto: 800 });

    expect(lienzo.rectangulos).toHaveLength(0);
  });
});

describe("pausada y cambia el estado", () => {
  test("dibuja el color y la forma nuevos donde estaba: la alerta no se esconde", () => {
    const { lienzo, doble, motor, correr } = montar();
    correr(ASENTADA);
    motor.fijarQuieta(true);
    lienzo.limpiar();

    motor.cambiar("alerta");

    expect(enX(lienzo)).toEqual(puntosDe(armada(tras(ASENTADA), 0.85)));
    expect(lienzo.puntos().every((r) => PALETA.puntos[27].includes(r.estilo as string))).toBe(true);
    expect(doble.pendientes()).toBe(0);
  });

  test("«pensando» se ve pensando aunque no haya habido ningún cuadro", () => {
    const { lienzo, motor, correr } = montar();
    correr(ASENTADA);
    motor.fijarQuieta(true);
    lienzo.limpiar();

    motor.cambiar("pensando");

    expect(enX(lienzo)).toEqual(puntosDe({ ...armada(tras(ASENTADA)), habla: 0.45 }));
  });

  test("al salir de «pensando» no le queda habla a medias", () => {
    const { lienzo, motor, correr } = montar();
    motor.cambiar("pensando");
    correr(ASENTADA);
    motor.fijarQuieta(true);
    lienzo.limpiar();

    motor.cambiar("calma");

    const pensando = tras(ASENTADA, cambiarEstado(crearAnimacion(), "pensando"));
    expect(enX(lienzo)).toEqual(puntosDe(armada(pensando)));
  });
});

describe("reanudar", () => {
  test("sigue desde el cuadro congelado, sin salto y sin contar la pausa", () => {
    const { lienzo, doble, motor, correr, dibujado } = montar();
    correr(10);
    lienzo.limpiar();
    motor.fijarQuieta(true);
    const congelado = dibujado();
    doble.avanzar(60_000);

    motor.fijarQuieta(false);
    correr(1);

    expect(dibujado()).toEqual(congelado);
    correr(1);
    expect(dibujado()).not.toEqual(congelado);
  });
});

describe("con «reducir movimiento» a la vez", () => {
  const POSE = { habla: 0, forma: 1, t: 0, giro: 0 } as const;

  test("manda «reducir movimiento»: su pose fija, también al cambiar de estado", () => {
    const { lienzo, doble, motor, correr } = montar();
    correr(ASENTADA);
    motor.fijarQuieta(true);
    lienzo.limpiar();

    doble.cambiar({ reducir: true });
    expect(enX(lienzo)).toEqual(puntosDe({ ...POSE, s: 0 }));

    lienzo.limpiar();
    motor.cambiar("alerta");
    expect(enX(lienzo)).toEqual(puntosDe({ ...POSE, s: 0.85 }));
  });
});

describe("cambio solo de alto", () => {
  test.each([false, true])("redibuja de inmediato con las medidas nuevas (pausada: %s)", (pausada) => {
    const { lienzo, doble, motor, correr } = montar();
    correr(ASENTADA);
    motor.fijarQuieta(pausada);
    lienzo.limpiar();

    doble.cambiar({ alto: 500 });

    expect(lienzo.lienzo.height).toBe(1000);
    // En marcha, a la forma le falta un resto para 1: solo la pausa la deja armada del todo.
    const antes = tras(ASENTADA);
    expect(enX(lienzo)).toEqual(puntosDe(pausada ? armada(antes) : antes, 400, 500));
  });
});
