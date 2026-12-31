/** Lo común de las pruebas de `registro`, `entrada` y `sesion`: el pedido, el enlace, las cookies y el recorrido. */
import { randomBytes } from "node:crypto";
import { vi } from "vitest";
import type { Resultado } from "@/acceso/resultado";
import type { PedidoDePost } from "@/acceso/pedido";
import { huellaDeToken, nuevoToken } from "@/sesion/token";
import { crearCredencial, respuestaDeEntrada, respuestaDeRegistro, type Cambios, type CambiosDeEntrada, type CambiosDeRegistro, type Credencial } from "./autenticador";
import type { BaseDeAcceso } from "./base-de-acceso";

export const RP_ID = "vigia.example";
export const ORIGEN = "https://vigia.example";

export function ponerEntorno(): void {
  vi.stubEnv("VIGIA_RP_ID", RP_ID);
  vi.stubEnv("VIGIA_ORIGEN", ORIGEN);
  vi.stubEnv("VIGIA_NIVEL_LOG", "debug");
  vi.stubEnv("VIGIA_SESION_VIDA_MIN", "");
  vi.stubEnv("VIGIA_SESION_INACTIVIDAD_MIN", "");
}

const reloj = performance.now.bind(performance);
let desfase = 0;

/** Lo que se escriba. El registro admite una línea por minuto y motivo: cada prueba arranca dos minutos más tarde. */
export function capturarRegistro(): string[] {
  const lineas: string[] = [];
  desfase += 120_000;
  const propio = desfase;
  vi.spyOn(performance, "now").mockImplementation(() => reloj() + propio);
  for (const salida of [process.stdout, process.stderr]) {
    vi.spyOn(salida, "write").mockImplementation(((linea: unknown) => {
      lineas.push(String(linea));
      return true;
    }) as never);
  }
  return lineas;
}

export const post = (cuerpo: unknown, cookies: string | null = null, origen: string | null = ORIGEN): PedidoDePost => ({
  origen,
  cookies,
  cuerpo,
});

export function enlaceNuevo(base: BaseDeAcceso, usuario?: string) {
  const codigo = nuevoToken();
  const enlace = base.crearEnlace(huellaDeToken(codigo)!, usuario);
  return { codigo, enlace };
}

/** La cabecera `Cookie` que mandaría el navegador con lo que puso la respuesta. */
export const cabeceraDe = (resultado: Resultado<unknown>): string =>
  resultado.cookies
    .map((c) => c.split(";")[0]!)
    .filter((c) => !c.endsWith("="))
    .join("; ");

export const valorDe = (resultado: Resultado<unknown>, nombre: string): string =>
  resultado.cookies.find((c) => c.startsWith(`${nombre}=`))?.split(";")[0]!.slice(nombre.length + 1) ?? "";

export const COOKIE_DE_SESION = "__Host-vigia_sesion";
export const COOKIE_DE_RETO = "__Host-vigia_reto";

type ConOpciones = Resultado<{ estado: string; opciones?: { challenge: string; user?: { id: string } } }>;

export function contextoDe(resultado: ConOpciones) {
  if (resultado.codigo !== 200 || !resultado.cuerpo.opciones) throw new Error("no hubo opciones");
  return { rpId: RP_ID, origen: ORIGEN, reto: Buffer.from(resultado.cuerpo.opciones.challenge, "base64url") };
}

export type Registrada = { credencial: Credencial; identificador: Buffer; usuario: string };

export async function registrarUna(
  base: BaseDeAcceso,
  cambios: CambiosDeRegistro = {},
  credencial: Credencial = crearCredencial("ES256", randomBytes(32)),
): Promise<Registrada> {
  const { empezarRegistro, terminarRegistro } = await import("@/acceso/registro");
  const { codigo, enlace } = enlaceNuevo(base);
  const empezado = await empezarRegistro(post({ codigo }));
  const respuesta = respuestaDeRegistro(credencial, contextoDe(empezado), cambios);
  const terminado = await terminarRegistro(post({ respuesta, equipo: "celular" }, cabeceraDe(empezado)));
  if (terminado.codigo !== 200 || terminado.cuerpo.estado !== "registrado") throw new Error("no se registró");
  return { credencial, identificador: base.llaves.at(-1)!.identificador, usuario: enlace.usuario };
}

export async function pedidoDeEntrada(registrada: Registrada, cambios: CambiosDeEntrada & Cambios = {}) {
  const { empezarEntrada } = await import("@/acceso/entrada");
  const empezado = await empezarEntrada(post({}));
  const contexto = { ...contextoDe(empezado), identificador: registrada.identificador };
  return post({ respuesta: respuestaDeEntrada(registrada.credencial, contexto, cambios) }, cabeceraDe(empezado));
}
