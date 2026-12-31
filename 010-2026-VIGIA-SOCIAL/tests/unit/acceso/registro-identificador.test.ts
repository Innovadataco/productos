/**
 * El identificador que recibe el equipo de quien todavía no tiene llaves. Va aparte de registro.test.ts porque recarga
 * los módulos, y eso dejaría a sus pruebas con dos copias de cada uno.
 */
import { createHmac } from "node:crypto";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { terminarEntrada } from "@/acceso/entrada";
import { empezarRegistro, terminarRegistro } from "@/acceso/registro";
import { huellaDeToken } from "@/sesion/token";
import { crearCredencial, respuestaDeRegistro } from "../../apoyo/autenticador";
import { crearBaseDeAcceso, type BaseDeAcceso } from "../../apoyo/base-de-acceso";
import {
  cabeceraDe,
  capturarRegistro,
  contextoDe,
  enlaceNuevo,
  pedidoDeEntrada,
  ponerEntorno,
  post,
} from "../../apoyo/recorrido-de-acceso";

let base: BaseDeAcceso;
vi.mock("@/db/prisma", () => ({ baseDe: async () => base.db }));

beforeEach(() => {
  base = crearBaseDeAcceso();
  ponerEntorno();
  capturarRegistro();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

/** Un enlace ya empezado, con la respuesta del equipo lista para terminar. */
async function empezado() {
  const { codigo } = enlaceNuevo(base);
  const inicio = await empezarRegistro(post({ codigo }));
  const respuesta = respuestaDeRegistro(crearCredencial(), contextoDe(inicio));
  return { codigo, inicio, pedido: post({ respuesta, equipo: "celular" }, cabeceraDe(inicio)) };
}

describe("el identificador de quien todavía no tiene llaves", () => {
  type Funcion = typeof empezarRegistro;
  const opcionesDe = async (codigo: string, funcion: Funcion = empezarRegistro) => {
    const resultado = await funcion(post({ codigo }));
    return (resultado.cuerpo as { opciones: { user: { id: string } } }).opciones;
  };
  const identificadorDe = async (codigo: string, funcion?: Funcion) =>
    Buffer.from((await opcionesDe(codigo, funcion)).user.id, "base64url");

  // Fija también la etiqueta: cambiarla daría otro identificador a los enlaces vivos.
  test("sale del código del enlace, con su etiqueta propia y versionada", async () => {
    const { codigo } = enlaceNuevo(base);
    const esperado = createHmac("sha256", codigo).update("vigia:identificador-de-usuario:v1").digest();

    expect(await identificadorDe(codigo)).toEqual(esperado);
  });

  test("el mismo enlace da siempre el mismo, también con el módulo recargado; otro enlace, otro", async () => {
    const { codigo } = enlaceNuevo(base);
    const primero = await identificadorDe(codigo);
    expect(primero).toHaveLength(32);
    expect(await identificadorDe(codigo)).toEqual(primero);

    // Como tras un reinicio: el módulo se carga de cero.
    vi.resetModules();
    const recargado = await import("@/acceso/registro");
    expect(recargado.empezarRegistro).not.toBe(empezarRegistro);
    expect(await identificadorDe(codigo, recargado.empezarRegistro)).toEqual(primero);

    expect(await identificadorDe(enlaceNuevo(base).codigo)).not.toEqual(primero);
  });

  test("no es la huella guardada ni la contiene, y las opciones no traen código, huella ni datos de la persona", async () => {
    const { codigo, enlace } = enlaceNuevo(base);
    const opciones = await opcionesDe(codigo);
    const identificador = Buffer.from(opciones.user.id, "base64url");
    const huella = huellaDeToken(codigo)!;

    expect(identificador).not.toEqual(huella);
    expect(identificador.includes(huella)).toBe(false);
    const texto = JSON.stringify(opciones);
    const formas = [huella.toString("base64url"), huella.toString("base64"), huella.toString("hex")];
    for (const dato of [codigo, ...formas, enlace.usuario]) expect(texto).not.toContain(dato);
  });

  test("repetir tras un reto vencido deja una sola llave en el servidor, con el mismo identificador, y entra", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const vencido = await empezado();
    vi.setSystemTime(Date.now() + 5 * 60_000 + 1);
    await expect(terminarRegistro(vencido.pedido)).resolves.toMatchObject({ cuerpo: { estado: "fallo" } });
    expect(base.llaves).toEqual([]);

    const inicio = await empezarRegistro(post({ codigo: vencido.codigo }));
    expect(inicio.cuerpo).toMatchObject({
      opciones: { user: (vencido.inicio.cuerpo as { opciones: { user: object } }).opciones.user },
    });
    const credencial = crearCredencial();
    const respuesta = respuestaDeRegistro(credencial, contextoDe(inicio));
    await expect(terminarRegistro(post({ respuesta, equipo: "celular" }, cabeceraDe(inicio)))).resolves.toMatchObject({
      cuerpo: { estado: "registrado" },
    });

    expect(base.llaves).toHaveLength(1);
    const { identificador, usuario } = base.llaves[0]!;
    await expect(terminarEntrada(await pedidoDeEntrada({ credencial, identificador, usuario }))).resolves.toMatchObject({
      cuerpo: { estado: "entro" },
    });
  });
});
