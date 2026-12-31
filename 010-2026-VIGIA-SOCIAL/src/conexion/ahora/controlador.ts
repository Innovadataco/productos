/**
 * Qué muestra «Ahora» y cuándo vuelve a pedir. No sabe de React ni del navegador: recibe el servicio, el reloj y la
 * visibilidad. Con 401, o al salir, los datos se sueltan antes de cualquier otra cosa.
 */
import type { DatosAhora, EstadoAhora, PreguntaAhora, RespuestaAhora } from "../../pantallas/contrato/ahora";
import { LO_ULTIMO } from "../../pantallas/ahora/textos";
import type { Reloj, Visibilidad } from "../../pantallas/entrada/puertos";
import type { CargaAhora } from "./cuerpos";
import { PLAZO_MS, type ServicioAhora } from "./servicio";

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

/** Lo último que se supo, sin el nivel que ya no se puede sostener y sin contar como de ahora lo que dice la frase. */
export function envejecer(datos: DatosAhora, sinNoticias: number): DatosAhora {
  const { mensaje } = datos;
  const tope = mensaje.nivel === "alerta" ? ALERTA_SIN_NOTICIAS_MS : CALMA_SIN_NOTICIAS_MS;
  if (sinNoticias < tope || mensaje.texto.startsWith(LO_ULTIMO)) return datos;
  return { ...datos, mensaje: { ...mensaje, nivel: null, texto: `${LO_ULTIMO} ${mensaje.texto}` } };
}

/** El mismo estado con otros datos, si los tiene. */
const conDatos = (estado: EstadoAhora, datos: DatosAhora): EstadoAhora =>
  datosDe(estado) === undefined || datosDe(estado) === datos ? estado : ({ ...estado, datos } as EstadoAhora);

export function crearControladorAhora({ servicio, reloj, visibilidad }: PuertosAhora, inicial: CargaAhora | null): ControladorAhora {
  let situacion: Situacion = { tipo: "dentro", estado: estadoInicial(inicial), saliendo: false, noSalio: false };
  /** De cuándo son los datos a la vista: cuando se pidieron, no cuando llegaron. */
  let ultimaNoticia = reloj.ahora();
  let cancelar = () => {};
  /** La carga en curso. Una abandonada ya no cambia nada, salvo que diga que no hay sesión. */
  let enCurso: { readonly orden: number; readonly desde: number } | null = null;
  /** Los pedidos se numeran al salir: uno anterior al último aplicado trae cifras más viejas. */
  let ordenes = 0;
  let aplicado = 0;
  let activo = false;
  /** Desde cuándo está oculta la página. */
  let ocultaDesde: number | null = null;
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

  /** Si la hora del equipo se atrasó, no se sabe cuánto pasó: cuenta como vencido. */
  const transcurrido = (desde: number) => {
    const ms = reloj.ahora() - desde;
    return ms < 0 ? Infinity : ms;
  };
  const alDia = (datos: DatosAhora) => envejecer(datos, transcurrido(ultimaNoticia));
  const aplicar = (orden: number, desde: number) => {
    aplicado = orden;
    ultimaNoticia = desde;
  };

  const alCargarBien = (estado: EstadoAhora, carga: CargaAhora) =>
    conPregunta(estado) && carga.tipo === "datos" ? conDatos(estado, carga.datos) : listo(carga, respuestaDe(estado));
  /** Lo que llegó tarde no se enseña como de ahora. */
  const vigente = (carga: CargaAhora): CargaAhora => (carga.tipo === "datos" ? { ...carga, datos: alDia(carga.datos) } : carga);
  const envejecerLoVisto = () => {
    const datos = situacion.tipo === "dentro" && datosDe(situacion.estado);
    if (situacion.tipo === "dentro" && datos) ponerEstado(conDatos(situacion.estado, alDia(datos)));
  };
  const alCargarMal = (estado: EstadoAhora, pedida: boolean): EstadoAhora => {
    const antes = datosDe(estado);
    const datos = antes && alDia(antes);
    if (datos && conPregunta(estado)) return conDatos(estado, datos);
    // El mismo fallo de fondo no se vuelve a anunciar. El que se pidió, sí.
    if (!pedida && estado.tipo === "error" && datos === antes) return estado;
    const respuesta = respuestaDe(estado);
    return { tipo: "error", operacion: "cargar", ...(datos && { datos }), ...(datos && respuesta && { respuesta }) };
  };

  const fueLarga = (desde: number) => transcurrido(desde) >= AUSENCIA_MS;
  /** Tras media hora sin nadie la sesión ya venció o está por vencer: primero se pregunta, después se enseña. */
  function volverDeCero(): void {
    ponerEstado({ tipo: "cargando" });
    // Oculta o desmontada, se pide al volver.
    if (activo && visibilidad.visible()) void cargar();
  }

  async function cargar(): Promise<void> {
    if (enCurso || situacion.tipo === "fuera") return;
    const mia = { orden: (ordenes += 1), desde: reloj.ahora() };
    enCurso = mia;
    cancelar();
    const traida = await servicio.cargar();
    if (situacion.tipo !== "dentro") return;
    if (traida.tipo === "fuera") return alQuedarFuera();
    if (enCurso !== mia) return;
    enCurso = null;
    // El equipo se durmió con la página a la vista y nadie avisó.
    if (fueLarga(mia.desde)) return volverDeCero();
    const { estado } = situacion;
    const pedida = estado.tipo === "cargando";
    programar();
    // Ya se aplicó algo más nuevo: ni su contenido ni su fallo dicen nada.
    if (mia.orden < aplicado) return;
    if (traida.tipo === "fallo") return ponerEstado(alCargarMal(estado, pedida));
    aplicar(mia.orden, mia.desde);
    ponerEstado(alCargarBien(estado, vigente(traida.carga)));
  }

  function programar(): void {
    cancelar();
    if (!activo || situacion.tipo !== "dentro" || !visibilidad.visible()) return;
    const desde = reloj.ahora();
    cancelar = reloj.programar(CADA_MS, () => {
      if (fueLarga(desde)) return volverDeCero();
      envejecerLoVisto();
      void cargar();
    });
  }

  function alCambiarVisibilidad(): void {
    if (!visibilidad.visible()) {
      ocultaDesde ??= reloj.ahora();
      return cancelar();
    }
    const desde = ocultaDesde;
    ocultaDesde = null;
    if (situacion.tipo === "fuera") return;
    // Lo que se pidió antes de irse, si pasó su plazo, contestaría por otro momento.
    if (enCurso && transcurrido(enCurso.desde) > PLAZO_MS) enCurso = null;
    if (desde !== null && fueLarga(desde)) return volverDeCero();
    envejecerLoVisto();
    void cargar();
  }

  async function preguntar(pregunta: PreguntaAhora): Promise<void> {
    const datos = situacion.tipo === "dentro" ? datosDe(situacion.estado) : undefined;
    if (!datos) return;
    const orden = (ordenes += 1);
    const desde = reloj.ahora();
    ponerEstado({ tipo: "pensando", pregunta, datos: alDia(datos) });
    // Una pregunta escrita no se contesta en esta entrega: ni se manda.
    const traida = pregunta.origen === "opcion" ? await servicio.preguntar(pregunta.opcionId) : ({ tipo: "fallo" } as const);
    if (situacion.tipo !== "dentro") return;
    if (traida.tipo === "fuera") return alQuedarFuera();
    // Contestó por antes de una ausencia larga: lo que vale es una carga de ahora.
    if (fueLarga(desde)) return volverDeCero();
    const actuales = datosDe(situacion.estado);
    if (traida.tipo === "fallo") {
      // Sin datos a la vista no hay dónde contarlo: siguen «cargando» o «sin datos».
      return actuales && ponerEstado({ tipo: "error", operacion: "preguntar", pregunta, datos: alDia(actuales) });
    }
    // Una carga pedida después ya puso datos más nuevos: solo falta la respuesta.
    if (orden < aplicado) return actuales && ponerEstado({ tipo: "listo", datos: alDia(actuales), respuesta: traida.respuesta });
    aplicar(orden, desde);
    ponerEstado(listo(vigente(traida.carga), traida.respuesta));
  }

  return {
    situacion: () => situacion,
    escuchar(avisar) {
      oyentes.add(avisar);
      return () => void oyentes.delete(avisar);
    },
    iniciar() {
      activo = true;
      // Abierta en segundo plano: nadie avisó que se ocultó.
      if (!visibilidad.visible()) ocultaDesde ??= reloj.ahora();
      const soltar = visibilidad.alCambiar(alCambiarVisibilidad);
      programar();
      // Desmontada mientras cargaba: nadie lo pidió.
      if (situacion.tipo === "dentro" && situacion.estado.tipo === "cargando" && visibilidad.visible()) void cargar();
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
