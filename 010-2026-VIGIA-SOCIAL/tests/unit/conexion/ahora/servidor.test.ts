/** Lo común de las rutas de «Ahora»: códigos, cabeceras, limpieza de textos y qué se acepta del navegador. */
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { CASOS_DEL_CONTRATO, DATOS_CALMA } from "@/app/vitrina/ejemplos.ficticio";
import type { CargaAhora } from "@/conexion/ahora/cuerpos";
import { contestarCarga, contestarPregunta, conToken, leerOpcion } from "@/conexion/ahora/servidor";
import { SesionInvalida, SesionSinCliente } from "@/db/con-sesion";
import type { EstadoAhora, RespuestaAhora } from "@/pantallas/contrato/ahora";
import { nuevoToken } from "@/sesion/token";
import { capturarRegistro, COOKIE_DE_SESION, ORIGEN, ponerEntorno } from "../../../apoyo/recorrido-de-acceso";

const cookie = () => `${COOKIE_DE_SESION}=${nuevoToken()}`;
const RESPUESTA = (CASOS_DEL_CONTRATO.respuesta as Extract<EstadoAhora, { tipo: "listo" }>).respuesta as RespuestaAhora;
const SUCIO = "corte\u200B de\u202E agua";
const sucia: CargaAhora = {
  tipo: "datos",
  datos: { ...DATOS_CALMA, mensaje: { ...DATOS_CALMA.mensaje, texto: SUCIO, opciones: [{ id: "tema:agua", texto: SUCIO }] } },
};

let lineas: string[];
beforeEach(() => {
  ponerEntorno();
  lineas = capturarRegistro();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

test("la carga y la respuesta salen sin caracteres invisibles, y sin guardarse", async () => {
  const carga = contestarCarga(sucia);
  const pregunta = contestarPregunta({
    tipo: "respondida",
    respuesta: { ...RESPUESTA, texto: SUCIO, pregunta: { ...RESPUESTA.pregunta, texto: SUCIO } },
    carga: sucia,
  });

  for (const r of [carga, pregunta]) {
    expect([r.status, r.headers.get("cache-control"), r.headers.getSetCookie()]).toEqual([200, "no-store", []]);
    const texto = await r.text();
    expect(texto).not.toMatch(/[\u200B\u202E]/);
    expect(texto).toContain("corte de agua");
  }
});

test("lo que no se reconoce y lo nunca leído pasan tal cual", async () => {
  expect(await contestarPregunta({ tipo: "no_reconocida" }).json()).toEqual({ estado: "no_reconocida" });
  const carga = { tipo: "sin_datos", lectura: { tipo: "primera_lectura" } } as const;
  expect(await contestarCarga(carga).json()).toEqual({ estado: "listo", carga });
});

describe("conToken", () => {
  const bien = async () => contestarCarga(sucia);

  test("entrega el token de la cookie", async () => {
    const trabajo = vi.fn(bien);
    const token = nuevoToken();

    expect((await conToken(`${COOKIE_DE_SESION}=${token}`, trabajo)).status).toBe(200);
    expect(trabajo).toHaveBeenCalledWith(token);
  });

  test.each([null, "", `${COOKIE_DE_SESION}=inventado`])("con la cookie %j responde 401 sin llegar a los datos", async (cookies) => {
    const trabajo = vi.fn(bien);
    const r = await conToken(cookies, trabajo);

    expect([r.status, await r.json(), r.headers.getSetCookie()]).toEqual([401, { estado: "sin_sesion" }, []]);
    expect(trabajo).not.toHaveBeenCalled();
  });

  test.each([new SesionInvalida(), new SesionSinCliente()])("%s es 401", async (error) => {
    expect((await conToken(cookie(), () => Promise.reject(error))).status).toBe(401);
  });

  test("otra falla es 503 y su mensaje no sale: el registro dice «ahora» y nada de la persona", async () => {
    const token = nuevoToken();
    const r = await conToken(`${COOKIE_DE_SESION}=${token}`, () => Promise.reject(new Error(`clave=secreta ${SUCIO}`)));
    const averias = lineas.filter((linea) => linea.includes("acceso: avería"));

    expect(averias).toHaveLength(1);
    expect(JSON.parse(averias[0]!)).toMatchObject({ lugar: "ahora" });
    expect(averias[0]).not.toMatch(new RegExp(`secreta|corte|agua|${token}`));

    expect([r.status, await r.json()]).toEqual([503, { estado: "no_disponible" }]);
  });

  test("sin configuración es 503 antes de mirar la cookie", async () => {
    vi.stubEnv("VIGIA_ORIGEN", "");

    expect((await conToken(null, bien)).status).toBe(503);
  });
});

describe("leerOpcion", () => {
  const leer = (cuerpo: unknown, origen: string | null = ORIGEN) => leerOpcion({ origen, cookies: null, cuerpo });

  test("se queda solo con el id", () => {
    expect(leer({ opcionId: "hora-pico", clienteId: "otro", ahora: "ayer" })).toEqual({ opcionId: "hora-pico" });
  });

  test.each([undefined, null, [], "hora-pico", {}, { opcionId: "" }, { opcionId: 3 }, { opcionId: "tema:\u0000" }, { opcionId: "x".repeat(101) }, { origen: "escrita", texto: "¿Y?" }])(
    "%j se rechaza",
    (cuerpo) => {
      expect(leer(cuerpo)).toMatchObject({ codigo: 400 });
    },
  );

  test.each([null, "null", "https://ajeno.example"])("el origen %j se rechaza primero", (origen) => {
    expect(leer(undefined, origen)).toMatchObject({ codigo: 403 });
  });
});
