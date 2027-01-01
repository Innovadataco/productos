/** Las rutas de «Ahora» desde el navegador. `fetch` es simulado. */
import { describe, expect, test, vi } from "vitest";
import { CASOS_DEL_CONTRATO, DATOS_CALMA } from "@/app/vitrina/ejemplos.ficticio";
import { crearServicioAhora, type ServicioAhora } from "@/conexion/ahora/servicio";
import type { EstadoAhora } from "@/pantallas/contrato/ahora";

const carga = { tipo: "datos", datos: DATOS_CALMA };
const { respuesta } = CASOS_DEL_CONTRATO.respuesta as Extract<EstadoAhora, { tipo: "listo" }>;
const contesta = (cuerpo: unknown, status = 200) =>
  vi.fn<typeof fetch>(async () => new Response(typeof cuerpo === "string" ? cuerpo : JSON.stringify(cuerpo), { status }));

const LLAMADAS: readonly [string, (s: ServicioAhora) => Promise<unknown>, object][] = [
  ["cargar", (s) => s.cargar(), { estado: "listo", carga }],
  ["preguntar", (s) => s.preguntar("hora-pico"), { estado: "respondida", respuesta, carga }],
];

test("cree todos los casos del contrato", async () => {
  for (const [nombre, caso] of Object.entries(CASOS_DEL_CONTRATO)) {
    const suya = caso.tipo === "sin_datos" ? caso : { tipo: "datos", datos: "datos" in caso && caso.datos };
    expect([nombre, await crearServicioAhora(contesta({ estado: "listo", carga: suya })).cargar()]).toEqual([nombre, { tipo: "bien", carga: suya }]);
  }
});

test.each(["con_valor_habitual", "sin_analisis"])("cree el aviso de ajuste «%s», con datos y sin ellos", async (ajuste) => {
  const cargas = [
    { tipo: "datos", datos: { ...DATOS_CALMA, ajuste } },
    { tipo: "sin_datos", lectura: { tipo: "primera_lectura" }, ajuste },
  ];
  for (const carga of cargas) {
    expect(await crearServicioAhora(contesta({ estado: "listo", carga })).cargar()).toEqual({ tipo: "bien", carga });
  }
});

test.each(["otro", "toString", null, 1])("un aviso de ajuste desconocido (%s) es un fallo", async (ajuste) => {
  const cargas = [
    { tipo: "datos", datos: { ...DATOS_CALMA, ajuste } },
    { tipo: "sin_datos", lectura: { tipo: "primera_lectura" }, ajuste },
  ];
  for (const carga of cargas) {
    expect(await crearServicioAhora(contesta({ estado: "listo", carga })).cargar()).toEqual({ tipo: "fallo" });
  }
});

test("cargar es un GET sin cuerpo ni marcas; preguntar manda solo el id", async () => {
  const traer = contesta({});
  const servicio = crearServicioAhora(traer);
  await servicio.cargar();
  await servicio.preguntar("hora-pico");
  await servicio.salir();

  const [cargar, preguntar, salir] = traer.mock.calls;
  expect(cargar![0]).toBe("/api/ahora");
  expect(cargar![1]).not.toHaveProperty("body");
  expect(cargar![1]?.method ?? "GET").toBe("GET");
  expect([preguntar![0], preguntar![1]?.method, preguntar![1]?.body]).toEqual(["/api/ahora/pregunta", "POST", '{"opcionId":"hora-pico"}']);
  expect([salir![0], salir![1]?.body]).toEqual(["/api/acceso/salir", "{}"]);
  for (const [, opciones] of traer.mock.calls) {
    expect(opciones).toMatchObject({ redirect: "manual", cache: "no-store", signal: expect.any(AbortSignal) });
    expect(opciones).not.toHaveProperty("mode");
  }
});

describe.each(LLAMADAS)("%s", (_, llamar, bueno) => {
  const con = (traer: typeof fetch) => llamar(crearServicioAhora(traer));

  test("lee lo que llega bien", async () => {
    expect(await con(contesta(bueno))).toMatchObject({ tipo: "bien", carga });
  });

  test("401 con su cuerpo es estar fuera; el de otro no", async () => {
    expect(await con(contesta({ estado: "sin_sesion" }, 401))).toEqual({ tipo: "fuera" });
    expect(await con(contesta({ error: "proxy" }, 401))).toEqual({ tipo: "fallo" });
  });

  test.each<[string, unknown, number?]>([
    ["503", { estado: "no_disponible" }, 503],
    ["bueno con otro código", bueno, 500],
    ["no es JSON", "<html>"],
    ["una lista", []],
    ["sin carga", { ...bueno, carga: undefined }],
    ["carga de otra forma", { ...bueno, carga: { tipo: "datos", datos: { mensaje: { id: "m", texto: "x" } } } }],
    ["opciones sin texto", { ...bueno, carga: { tipo: "datos", datos: { ...DATOS_CALMA, mensaje: { ...DATOS_CALMA.mensaje, opciones: [{}] } } } }],
    ["sin nivel", { ...bueno, carga: { tipo: "datos", datos: { ...DATOS_CALMA, mensaje: { ...DATOS_CALMA.mensaje, nivel: undefined } } } }],
    ["lectura desconocida", { ...bueno, carga: { tipo: "sin_datos", lectura: { tipo: "toString" } } }],
    ...[
      { pendientes: { sinAnalizar: { cantidad: 1, motivo: "en_cola" }, porRevisar: 0, vencidas: 0 } },
      { pendientes: { sinAnalizar: { cantidad: 1, motivo: "otro", desde: { etiqueta: "9:40" } }, porRevisar: 0, vencidas: 0 } },
      { pendientes: {} },
      { lectura: { tipo: "al_dia" } },
      { lectura: { tipo: "en_pausa", motivo: "otro", ultima: null, hasta: null } },
    ].map((parte): [string, unknown] => [JSON.stringify(parte), { ...bueno, carga: { tipo: "datos", datos: { ...DATOS_CALMA, ...parte } } }]),
    ["sin lectura", { ...bueno, carga: { tipo: "sin_datos" } }],
    ["no reconocida", { estado: "no_reconocida" }],
  ])("%s es un fallo, no una salida", async (_caso, cuerpo, codigo) => {
    expect(await con(contesta(cuerpo, codigo))).toEqual({ tipo: "fallo" });
  });

  test("sin red es un fallo sin conexión", async () => {
    expect(await con(vi.fn<typeof fetch>(async () => Promise.reject(new TypeError("red"))))).toEqual({ tipo: "fallo", sinConexion: true });
  });

  test("si no contesta a tiempo, o se corta a la mitad, no se culpa a la conexión", async () => {
    const tarde = vi.fn<typeof fetch>(async () => Promise.reject(new DOMException("tarde", "TimeoutError")));
    const cortada = { status: 200, ok: true, json: () => Promise.reject(new TypeError("corte")) } as unknown as Response;

    expect(await con(tarde)).toEqual({ tipo: "fallo" });
    expect(await con(vi.fn<typeof fetch>(async () => cortada))).toEqual({ tipo: "fallo" });
  });

  test("una redirección no se sigue y es un fallo", async () => {
    const redirigida = { type: "opaqueredirect", status: 0, ok: false, json: () => Promise.reject(new SyntaxError("vacía")) } as unknown as Response;

    expect(await con(vi.fn<typeof fetch>(async () => redirigida))).toEqual({ tipo: "fallo" });
  });
});

test("una respuesta sin su hora es un fallo: la pantalla la muestra", async () => {
  const sinHora = { ...respuesta, calculada: undefined };

  expect(await crearServicioAhora(contesta({ estado: "respondida", respuesta: sinHora, carga })).preguntar("hora-pico")).toEqual({ tipo: "fallo" });
});

test.each<[string, unknown, number, boolean]>([
  ["fuera", { estado: "fuera" }, 200, true],
  ["sin base", { estado: "no_disponible" }, 503, false],
  ["otro cuerpo", {}, 200, false],
])("salir, %s", async (_, cuerpo, codigo, esperado) => {
  expect(await crearServicioAhora(contesta(cuerpo, codigo)).salir()).toBe(esperado);
});
