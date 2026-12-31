/**
 * Un Host o un X-Forwarded-* falso no cambia la respuesta de una ruta de entrada. Un navegador no deja cambiar Host:
 * los pedidos salen con node:http contra 127.0.0.1, y la llave la pone el autenticador de prueba de tests/apoyo.
 */
import { request } from "node:http";
import { expect, test } from "@playwright/test";
import { crearCredencial, respuestaDeEntrada, respuestaDeRegistro } from "../apoyo/autenticador";
import { crearEnlace, crearPersona, type Persona } from "./apoyo/cuentas";
import { ORIGEN, PUERTO, RP_ID } from "./apoyo/entorno";

const FALSO = "falso.example";
const IP_FALSA = "203.0.113.7";

const FALSIFICACIONES: ReadonlyArray<{ nombre: string; cabeceras: Record<string, string> }> = [
  { nombre: "Host", cabeceras: { host: FALSO } },
  { nombre: "X-Forwarded-Host", cabeceras: { "x-forwarded-host": FALSO } },
  { nombre: "X-Forwarded-Proto", cabeceras: { "x-forwarded-proto": "https" } },
  { nombre: "X-Forwarded-For", cabeceras: { "x-forwarded-for": IP_FALSA } },
  {
    nombre: "las cuatro a la vez",
    cabeceras: { host: FALSO, "x-forwarded-host": FALSO, "x-forwarded-proto": "https", "x-forwarded-for": IP_FALSA },
  },
];
/** Orígenes ajenos que coinciden con lo que las cabeceras falsas dirían. */
const AJENOS = [`http://${FALSO}`, `https://${FALSO}`, ORIGEN.replace("http:", "https:")];

interface Envio {
  readonly cuerpo: object;
  readonly origen?: string;
  readonly cookie?: string;
  readonly cabeceras?: Record<string, string>;
}

interface Llegada {
  readonly codigo: number;
  readonly cuerpo: Record<string, unknown>;
  readonly cookies: readonly string[];
  readonly cache: string | undefined;
  readonly entera: string;
}

function enviar(ruta: string, { cuerpo, origen = ORIGEN, cookie, cabeceras }: Envio): Promise<Llegada> {
  const datos = JSON.stringify(cuerpo);
  return new Promise((listo, fallo) => {
    const pedido = request(
      {
        host: "127.0.0.1",
        port: PUERTO,
        method: "POST",
        path: `/api/acceso/${ruta}`,
        headers: {
          host: new URL(ORIGEN).host,
          origin: origen,
          "content-type": "application/json",
          "content-length": Buffer.byteLength(datos),
          ...(cookie ? { cookie } : {}),
          ...cabeceras,
        },
      },
      (respuesta) => {
        let texto = "";
        respuesta.setEncoding("utf8");
        respuesta.on("data", (trozo: string) => void (texto += trozo));
        respuesta.on("end", () => {
          try {
            listo({
              codigo: respuesta.statusCode ?? 0,
              cuerpo: JSON.parse(texto) as Record<string, unknown>,
              cookies: respuesta.headers["set-cookie"] ?? [],
              cache: respuesta.headers["cache-control"],
              entera: JSON.stringify(respuesta.headers) + texto,
            });
          } catch {
            fallo(new Error(`La ruta ${ruta} respondió ${respuesta.statusCode} sin JSON.`));
          }
        });
      },
    );
    pedido.on("error", fallo);
    pedido.end(datos);
  });
}

/** Sin lo que cambia entre dos pedidos iguales: el reto, el valor de las cookies y lo que le queda a la sesión. */
function comparable({ codigo, cuerpo, cookies, cache }: Llegada) {
  const opciones = cuerpo.opciones as Record<string, unknown> | undefined;
  return {
    codigo,
    cache,
    cuerpo: opciones ? { ...cuerpo, opciones: { ...opciones, challenge: "<reto>" } } : cuerpo,
    cookies: cookies.map((c) => {
      const sinValor = c.replace(/^([^=]+)=[^;]+/, "$1=<valor>");
      return sinValor.startsWith("__Host-vigia_sesion=") ? sinValor.replace(/Max-Age=[1-9]\d*/, "Max-Age=N") : sinValor;
    }),
  };
}

const parDe = (llegada: Llegada): string => llegada.cookies.map((c) => c.split(";")[0]!).filter((c) => !c.endsWith("=")).join("; ");

const retoDe = (llegada: Llegada) =>
  Buffer.from((llegada.cuerpo.opciones as { challenge: string }).challenge, "base64url");

const codigoDe = async (persona: Persona) => (await crearEnlace(persona)).split("#")[1]!;

/** Registra un equipo por HTTP y entrega cómo abrir sesiones nuevas, todavía sin cliente elegido. */
async function registrarEquipo(): Promise<() => Promise<string>> {
  const credencial = crearCredencial();
  const inicio = await enviar("registro/empezar", { cuerpo: { codigo: await codigoDe(await crearPersona()) } });
  const identificador = Buffer.from((inicio.cuerpo.opciones as { user: { id: string } }).user.id, "base64url");
  const contexto = (llegada: Llegada) => ({ rpId: RP_ID, origen: ORIGEN, reto: retoDe(llegada) });
  const fin = await enviar("registro/terminar", {
    cuerpo: { respuesta: respuestaDeRegistro(credencial, contexto(inicio)), equipo: "computador" },
    cookie: parDe(inicio),
  });
  expect(fin.cuerpo).toEqual({ estado: "registrado" });

  return async () => {
    const empezada = await enviar("entrada/empezar", { cuerpo: {} });
    const respuesta = respuestaDeEntrada(credencial, { ...contexto(empezada), identificador });
    const entrada = await enviar("entrada/terminar", { cuerpo: { respuesta }, cookie: parDe(empezada) });
    expect(entrada.cuerpo).toEqual({ estado: "entro" });
    return parDe(entrada);
  };
}

function sinNadaFalso(llegada: Llegada): void {
  // Con booleano: la respuesta entera lleva cookies.
  expect([FALSO, IP_FALSA].some((f) => llegada.entera.includes(f)), "la respuesta repite algo falso").toBe(false);
}

interface Ruta {
  readonly ruta: string;
  readonly cuerpo: object;
  /** Se pide de nuevo en cada envío: elegir cliente gasta la sesión. */
  readonly cookie?: () => Promise<string>;
  readonly esperado: { readonly estado: string; readonly cookies: readonly string[] };
}

async function compararTodo({ ruta, cuerpo, cookie, esperado }: Ruta): Promise<void> {
  const pedir = async (extra: Partial<Envio>) => enviar(ruta, { cuerpo, cookie: await cookie?.(), ...extra });

  const bueno = await pedir({});
  expect(bueno.codigo).toBe(200);
  expect(bueno.cuerpo.estado).toBe(esperado.estado);
  expect(bueno.cookies.map((c) => c.split("=")[0])).toEqual(esperado.cookies);

  for (const { nombre, cabeceras } of FALSIFICACIONES) {
    const falso = await pedir({ cabeceras });
    expect.soft(comparable(falso), `${ruta} con ${nombre} falso`).toEqual(comparable(bueno));
    sinNadaFalso(falso);
  }

  for (const origen of AJENOS) {
    const rechazo = await pedir({ origen });
    expect(rechazo.codigo, `${ruta} con Origin ${origen}`).toBe(403);
    expect(rechazo.cookies.length).toBe(0);
    for (const { nombre, cabeceras } of FALSIFICACIONES) {
      const falso = await pedir({ origen, cabeceras });
      expect.soft(comparable(falso), `${ruta}, Origin ${origen} y ${nombre} falso`).toEqual(comparable(rechazo));
    }
  }
}

test("entrada/empezar no mira Host ni X-Forwarded-*", async () => {
  await compararTodo({ ruta: "entrada/empezar", cuerpo: {}, esperado: { estado: "listo", cookies: ["__Host-vigia_reto"] } });
});

test("enlace no mira Host ni X-Forwarded-*", async () => {
  const cuerpo = { codigo: await codigoDe(await crearPersona()) };
  await compararTodo({ ruta: "enlace", cuerpo, esperado: { estado: "sirve", cookies: [] } });
});

test("cliente no mira Host ni X-Forwarded-*", async () => {
  const sesionNueva = await registrarEquipo();
  await compararTodo({
    ruta: "cliente",
    cuerpo: {},
    cookie: sesionNueva,
    esperado: { estado: "elegido", cookies: ["__Host-vigia_sesion"] },
  });
});
