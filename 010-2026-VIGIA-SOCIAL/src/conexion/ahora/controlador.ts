/**
 * Qué muestra «Ahora» y cuándo vuelve a pedir. No sabe de React ni del navegador: recibe el servicio, el reloj y la
 * visibilidad. Con 401, o al salir, los datos se sueltan antes de cualquier otra cosa.
 */
import type { DatosAhora, EstadoAhora, PreguntaAhora, RespuestaAhora } from "../../pantallas/contrato/ahora";
import type { Reloj, Visibilidad } from "../../pantallas/entrada/puertos";
import type { CargaAhora } from "./cuerpos";
import type { ServicioAhora } from "./servicio";

export const CADA_MS = 60_000;
/** Sin noticias del servidor, «En calma» deja de poder sostenerse a los 5 minutos y la alerta a los 60. */
export const CALMA_SIN_NOTICIAS_MS = 5 * 60_000;
export const ALERTA_SIN_NOTICIAS_MS = 60 * 60_000;
/** Lo mismo que dura la sesión sin uso: al volver después de eso, no se enseña nada sin confirmar. */
export const AUSENCIA_MS = 30 * 60_000;

export type Situacion =
  | { readonly tipo: "dentro"; readonly estado: EstadoAhora; readonly saliendo: boolean; readonly noSalio: boolean }
  /** Sin sesión: no queda ningún dato. */
  | { readonly tipo: "fuera" };

export interface PuertosAhora {
  readonly servicio: ServicioAhora;
  readonly reloj: Reloj;
  readonly visibilidad: Visibilidad;
}

export interface ControladorAhora {
  situacion(): Situacion;
  escuchar(avisar: () => void): () => void;
  /** Empieza a actualizar. Devuelve cómo detenerlo. */
  iniciar(): () => void;
  preguntar(pregunta: PreguntaAhora): void;
  reintentar(): void;
  salir(): void;
}

const listo = (carga: CargaAhora, respuesta?: RespuestaAhora): EstadoAhora =>
  carga.tipo === "datos"
    ? { tipo: "listo", datos: carga.datos, ...(respuesta && { respuesta }) }
    : { tipo: "sin_datos", lectura: carga.lectura };

/** `null`: el servidor no pudo leer al abrir la página. */
export const estadoInicial = (carga: CargaAhora | null): EstadoAhora =>
  carga ? listo(carga) : { tipo: "error", operacion: "cargar" };

const datosDe = (estado: EstadoAhora): DatosAhora | undefined => ("datos" in estado ? estado.datos : undefined);
const respuestaDe = (estado: EstadoAhora) => ("respuesta" in estado ? estado.respuesta : undefined);
const conPregunta = (estado: EstadoAhora) =>
  estado.tipo === "pensando" || (estado.tipo === "error" && estado.operacion === "preguntar") ? estado : null;

/** Lo último que se supo, sin el nivel que ya no se puede sostener. */
function envejecer(datos: DatosAhora, sinNoticias: number): DatosAhora {
  const tope = datos.mensaje.nivel === "alerta" ? ALERTA_SIN_NOTICIAS_MS : CALMA_SIN_NOTICIAS_MS;
  if (datos.mensaje.nivel === null || sinNoticias < tope) return datos;
  return { ...datos, mensaje: { ...datos.mensaje, nivel: null } };
}

export function crearControladorAhora({ servicio, reloj, visibilidad }: PuertosAhora, inicial: CargaAhora | null): ControladorAhora {
  let situacion: Situacion = { tipo: "dentro", estado: estadoInicial(inicial), saliendo: false, noSalio: false };
  let ultimaNoticia = reloj.ahora();
  let cancelar = () => {};
  let cargando = false;
  /** Sube con cada pregunta: una recarga pedida antes trae cifras más viejas que la respuesta. */
  let turno = 0;
  let activo = false;
  const oyentes = new Set<() => void>();

  const poner = (nueva: Situacion) => {
    situacion = nueva;
    for (const avisar of oyentes) avisar();
  };
  const ponerEstado = (estado: EstadoAhora) => {
    if (situacion.tipo === "dentro" && situacion.estado !== estado) poner({ ...situacion, estado });
  };
  const alQuedarFuera = () => {
    cancelar();
    poner({ tipo: "fuera" });
  };

  const alCargarBien = (estado: EstadoAhora, carga: CargaAhora) => {
    const enCurso = conPregunta(estado);
    if (enCurso) return carga.tipo === "datos" ? { ...enCurso, datos: carga.datos } : estado;
    return listo(carga, respuestaDe(estado));
  };
  const alCargarMal = (estado: EstadoAhora, pedida: boolean): EstadoAhora => {
    const antes = datosDe(estado);
    const datos = antes && envejecer(antes, reloj.ahora() - ultimaNoticia);
    if (conPregunta(estado)) return datos && datos !== antes ? ({ ...estado, datos } as EstadoAhora) : estado;
    // El mismo fallo de fondo no se vuelve a anunciar. El que se pidió, sí.
    if (!pedida && estado.tipo === "error" && datos === antes) return estado;
    const respuesta = respuestaDe(estado);
    return { tipo: "error", operacion: "cargar", ...(datos && { datos }), ...(datos && respuesta && { respuesta }) };
  };

  async function cargar(): Promise<void> {
    if (cargando || situacion.tipo === "fuera") return;
    cargando = true;
    cancelar();
    const mio = turno;
    const traida = await servicio.cargar();
    cargando = false;
    if (situacion.tipo !== "dentro") return;
    if (traida.tipo === "fuera") return alQuedarFuera();
    const { estado } = situacion;
    const pedida = estado.tipo === "cargando";
    if (traida.tipo === "fallo") ponerEstado(alCargarMal(estado, pedida));
    else if (mio === turno) {
      ultimaNoticia = reloj.ahora();
      ponerEstado(alCargarBien(estado, traida.carga));
    } else if (pedida) return cargar();
    programar();
  }

  function programar(): void {
    cancelar();
    if (activo && situacion.tipo === "dentro" && visibilidad.visible()) cancelar = reloj.programar(CADA_MS, () => void cargar());
  }

  function alCambiarVisibilidad(): void {
    if (!visibilidad.visible()) return cancelar();
    if (situacion.tipo === "fuera") return;
    // Tras una ausencia larga la sesión ya venció o está por vencer: primero se pregunta, después se enseña.
    if (reloj.ahora() - ultimaNoticia >= AUSENCIA_MS && !conPregunta(situacion.estado)) ponerEstado({ tipo: "cargando" });
    void cargar();
  }

  async function preguntar(pregunta: PreguntaAhora): Promise<void> {
    const datos = situacion.tipo === "dentro" ? datosDe(situacion.estado) : undefined;
    if (!datos) return;
    ponerEstado({ tipo: "pensando", pregunta, datos });
    // Una pregunta escrita no se contesta en esta entrega: ni se manda.
    const traida = pregunta.origen === "opcion" ? await servicio.preguntar(pregunta.opcionId) : ({ tipo: "fallo" } as const);
    if (situacion.tipo !== "dentro") return;
    if (traida.tipo === "fuera") return alQuedarFuera();
    if (traida.tipo === "fallo") {
      return ponerEstado({ tipo: "error", operacion: "preguntar", pregunta, datos: datosDe(situacion.estado) ?? datos });
    }
    turno += 1;
    ultimaNoticia = reloj.ahora();
    ponerEstado(listo(traida.carga, traida.respuesta));
  }

  return {
    situacion: () => situacion,
    escuchar(avisar) {
      oyentes.add(avisar);
      return () => void oyentes.delete(avisar);
    },
    iniciar() {
      activo = true;
      const soltar = visibilidad.alCambiar(alCambiarVisibilidad);
      programar();
      return () => {
        activo = false;
        cancelar();
        soltar();
      };
    },
    preguntar: (pregunta) => void preguntar(pregunta),
    reintentar() {
      if (situacion.tipo !== "dentro") return;
      const { estado } = situacion;
      if (estado.tipo !== "error") return;
      if (estado.operacion === "preguntar") return void preguntar(estado.pregunta);
      const { datos, respuesta } = estado;
      ponerEstado({ tipo: "cargando", ...(datos && { datos }), ...(respuesta && { respuesta }) });
      void cargar();
    },
    salir() {
      if (situacion.tipo !== "dentro" || situacion.saliendo) return;
      poner({ ...situacion, saliendo: true, noSalio: false });
      void servicio.salir().then((salio) => {
        if (situacion.tipo !== "dentro") return;
        if (salio) return alQuedarFuera();
        poner({ ...situacion, saliendo: false, noSalio: true });
      });
    },
  };
}
