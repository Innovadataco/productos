/** De un estado y un equipo a lo que se pinta. Pura: sin React ni navegador. */
import type { TonoEsfera } from "../esfera/tipos";
import type { DestinoEntrada, Equipo, EstadoEntrada } from "./contrato";
import * as t from "./textos";

type TipoDeAccion = "registrar" | "entrar" | "continuar" | "reintentar" | "salir";

export type Accion =
  | { readonly tipo: TipoDeAccion }
  | { readonly tipo: "ir"; readonly destino: DestinoEntrada };

export interface Boton {
  readonly nombre: string;
  readonly accion: Accion;
}

export interface Vista {
  readonly titulo: string;
  readonly texto: string | null;
  /** El primero es el principal. */
  readonly botones: readonly Boton[];
  readonly tono: TonoEsfera;
  readonly recogida: boolean;
  readonly esperando: boolean;
  /** Qué se bloquea mientras faltan las opciones, y si ya tarda lo bastante para que se note. */
  readonly preparando: "ventana" | "todo" | null;
  readonly tarda: boolean;
  readonly aviso: string | null;
  /** «Esperando a su equipo.» no se ve; lo de la preparación, sí. */
  readonly avisoALaVista: boolean;
}

type Contenido = Pick<Vista, "titulo" | "texto" | "botones"> & Partial<Pick<Vista, "tono" | "recogida">>;

const boton = (nombre: string, tipo: TipoDeAccion): Boton => ({
  nombre,
  accion: { tipo },
});
const ir = (nombre: string, destino: DestinoEntrada): Boton => ({ nombre, accion: { tipo: "ir", destino } });

type SesionCerrada = Extract<EstadoEntrada, { readonly tipo: "sesion_cerrada" }>;

/** Sin motivo no se dice nada de la causa: tampoco que la lectura sigue. */
function textoDeCierre(estado: SesionCerrada): string {
  if (estado.motivo !== "inactividad") return t.SESION_CERRADA.sinMotivo;
  return estado.leyendo === true ? t.SESION_CERRADA.leyendo : t.SESION_CERRADA.inactividad;
}

/** Pantallas del registro. */
function delRegistro(
  tipo: "primera" | "que_guarda" | "registrado" | "registro_fallido" | "enlace_no_sirve",
  equipo: Equipo,
): Contenido {
  const registrar = boton(t.BOTONES.registrar(equipo), "registrar");
  switch (tipo) {
    case "primera":
      return {
        titulo: t.PRIMERA.titulo,
        texto: t.PRIMERA.texto(equipo),
        botones: [registrar, ir(t.BOTONES.queGuarda, "que_guarda")],
      };
    case "que_guarda":
      return {
        titulo: t.QUE_GUARDA.titulo(equipo),
        texto: t.QUE_GUARDA.texto,
        botones: [registrar, ir(t.BOTONES.volver, "primera")],
      };
    case "registrado":
      return {
        titulo: t.REGISTRADO.titulo(equipo),
        texto: t.REGISTRADO.texto,
        botones: [boton(t.BOTONES.continuar, "continuar")],
        recogida: true,
      };
    case "registro_fallido":
      return {
        titulo: t.REGISTRO_FALLIDO.titulo(equipo),
        texto: t.REGISTRO_FALLIDO.texto,
        botones: [boton(t.BOTONES.reintentar, "registrar")],
        tono: "tropiezo",
      };
    case "enlace_no_sirve":
      return { ...t.ENLACE_NO_SIRVE, botones: [ir(t.BOTONES.yaRegistrado(equipo), "entrar")], tono: "tropiezo" };
  }
}

type DelServidor = "no_responde" | "ya_registrado" | "sin_cliente" | "varios_clientes" | "registro_incierto";

/** Lo que dice el servidor, o su silencio. */
function delServidor(tipo: DelServidor, equipo: Equipo): Contenido {
  const tono = "orienta";
  const entrar = [boton(t.BOTONES.entrar(equipo), "entrar")];
  const salir = [boton(t.BOTONES.salir, "salir")];
  switch (tipo) {
    case "no_responde":
      return { ...t.NO_RESPONDE, botones: [boton(t.BOTONES.reintentar, "reintentar")], tono };
    case "ya_registrado":
      return { titulo: t.YA_REGISTRADO.titulo(equipo), texto: t.YA_REGISTRADO.texto, botones: entrar, tono };
    case "sin_cliente":
      return { ...t.SIN_CLIENTE, botones: salir, tono };
    case "varios_clientes":
      return { ...t.VARIOS_CLIENTES, botones: salir, tono };
    case "registro_incierto":
      return { titulo: t.REGISTRO_INCIERTO.titulo, texto: t.REGISTRO_INCIERTO.texto(equipo), botones: entrar, tono };
  }
}

function contenido(estado: EstadoEntrada, equipo: Equipo): Contenido {
  const conCara = boton(t.BOTONES.entrar(equipo), "entrar");
  switch (estado.tipo) {
    case "primera":
    case "que_guarda":
    case "registrado":
    case "registro_fallido":
    case "enlace_no_sirve":
      return delRegistro(estado.tipo, equipo);
    case "no_responde":
    case "ya_registrado":
    case "sin_cliente":
    case "varios_clientes":
    case "registro_incierto":
      return delServidor(estado.tipo, equipo);
    case "enlace_sin_codigo":
      return { ...t.ENLACE_SIN_CODIGO, texto: null, botones: [ir(t.BOTONES.yaRegistrado(equipo), "entrar")], tono: "orienta" };
    case "entrar":
      return { ...t.ENTRAR, texto: null, botones: [conCara, ir(t.BOTONES.perdi, "celular_perdido")] };
    case "entrada_fallida":
      return {
        titulo: t.ENTRADA_FALLIDA.titulo,
        texto: t.ENTRADA_FALLIDA.texto(equipo),
        botones: [boton(t.BOTONES.reintentar, "entrar"), ir(t.BOTONES.perdiOCambie, "celular_perdido")],
        tono: "tropiezo",
      };
    case "celular_perdido":
      return { ...t.CELULAR_PERDIDO, botones: [ir(t.BOTONES.volver, "entrar")], tono: "orienta" };
    case "sesion_cerrada":
      return { titulo: t.SESION_CERRADA.titulo, texto: textoDeCierre(estado), botones: [conCara] };
    case "equipo_no_sirve":
      return {
        titulo: t.EQUIPO_NO_SIRVE.titulo(equipo),
        texto: t.EQUIPO_NO_SIRVE.texto,
        botones: [ir(t.BOTONES.probar, "primera")],
        tono: "orienta",
      };
    case "sin_conexion":
      return { ...t.SIN_CONEXION, botones: [boton(t.BOTONES.reintentar, "reintentar")], tono: "orienta" };
    case "dentro":
      return { ...t.DENTRO, texto: null, botones: [], recogida: true };
    default:
      return estadoSinVista(estado);
  }
}

/** Si aparece un estado nuevo sin vista, `typecheck` falla aquí. */
function estadoSinVista(estado: never): never {
  throw new Error(`Estado de entrada sin vista: ${JSON.stringify(estado)}`);
}

/** Lo que se anuncia: la ventana del sistema, o cómo va la preparación. */
function avisoDe(estado: EstadoEntrada, conVentana: boolean) {
  const preparacion = "preparacion" in estado ? estado.preparacion : undefined;
  return {
    preparando: ("preparando" in estado && estado.preparando) || null,
    tarda: preparacion === "lenta",
    aviso: conVentana ? t.ESPERANDO_EQUIPO : preparacion ? t.PREPARACION[preparacion] : null,
    avisoALaVista: !conVentana && preparacion !== undefined,
  };
}

export function calcularVista(estado: EstadoEntrada, equipo: Equipo): Vista {
  const esperando = "esperando" in estado && estado.esperando;
  const conVentana = esperando && "ventanaAbierta" in estado && estado.ventanaAbierta === true;
  return { tono: "reposo", recogida: false, ...contenido(estado, equipo), esperando, ...avisoDe(estado, conVentana) };
}
