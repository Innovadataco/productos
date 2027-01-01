/**
 * Qué muestra «Ahora» y cuándo vuelve a pedir. No sabe de React ni del navegador: recibe el servicio, el reloj y la
 * visibilidad. Con 401, o al salir, los datos se sueltan antes de cualquier otra cosa.
 */
import type { DatosAhora, EstadoAhora, Momento, PreguntaAhora, RespuestaAhora } from "../../pantallas/contrato/ahora";
import { LO_ULTIMO } from "../../pantallas/ahora/textos";
import type { Reloj, Visibilidad } from "../../pantallas/entrada/puertos";
import type { CargaAhora } from "./cuerpos";
import { PLAZO_MS, type ServicioAhora } from "./servicio";

export const CADA_MS = 60_000;
/** Sin noticias del servidor, «En calma» deja de poder sostenerse a los 5 minutos. La alerta aguanta lo que los datos. */
export const CALMA_SIN_NOTICIAS_MS = 5 * 60_000;
/** Lo mismo que dura la sesión sin uso: al volver después de eso, no se enseña nada sin confirmar. */
export const AUSENCIA_MS = 30 * 60_000;
/** Con la página a la vista y sin noticias, lo último que se supo se quita a los 30 minutos. */
export const DATOS_SIN_NOTICIAS_MS = 30 * 60_000;
/** Pasado un día, la hora sola ya no dice cuándo fue. */
export const HORA_SIN_NOTICIAS_MS = 24 * 60 * 60_000;
/** Cada cuánto se comprueba que el equipo sigue despierto y que lo que se ve no ha vencido. */
export const PULSO_MS = 1000;
/** Más que esto entre dos latidos, o entre abrir la página y montarla: el equipo durmió o la página estuvo guardada. */
export const SUENO_MS = 10_000;
/** Los equipos corrigen su hora unos segundos por su cuenta: hasta aquí, no es un reloj atrasado. */
export const AJUSTE_DE_HORA_MS = 5000;
/** Cuánto se espera tras uno, dos, tres o más fallos seguidos. */
export const ESPERAS_MS = [CADA_MS, 2 * CADA_MS, 4 * CADA_MS, 5 * CADA_MS] as const;

export type Situacion =
  | { readonly tipo: "dentro"; readonly estado: EstadoAhora; readonly saliendo: boolean; readonly noSalio: boolean }
  /** Sin sesión: no queda ningún dato. */
  | { readonly tipo: "fuera" };

export interface PuertosAhora {
  readonly servicio: ServicioAhora;
  readonly reloj: Reloj;
  readonly visibilidad: Visibilidad;
  readonly ventana: Ventana;
}

/** Los avisos del navegador. Solo adelantan un pedido: lo que se muestra lo decide su resultado. */
export interface Ventana {
  alVolverLaRed(avisar: () => void): () => void;
  /** El navegador va a guardar la página entera, con lo que muestre. */
  alCongelar(avisar: () => void): () => void;
  /** La página vuelve entera desde la memoria del navegador, con lo que mostraba al irse. */
  alRestaurar(avisar: () => void): () => void;
  /** Cuántos milisegundos lleva abierta la página, contados desde que se pidió. */
  abiertaHace(): number;
  /** Dice a las otras pestañas que se cerró la sesión. No lleva ningún dato. */
  avisarSalida(): void;
  alSalirEnOtra(avisar: () => void): () => void;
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

/** De menor a mayor: se busca el primero que falta. */
const VENCIMIENTOS_MS = [CALMA_SIN_NOTICIAS_MS, DATOS_SIN_NOTICIAS_MS, HORA_SIN_NOTICIAS_MS] as const;

const listo = (carga: CargaAhora, respuesta?: RespuestaAhora): EstadoAhora =>
  carga.tipo === "datos"
    ? { tipo: "listo", datos: carga.datos, ...(respuesta && { respuesta }) }
    : { tipo: "sin_datos", lectura: carga.lectura, ...(carga.ajuste && { ajuste: carga.ajuste }) };

/** `null`: el servidor no pudo leer al abrir la página. */
export const estadoInicial = (carga: CargaAhora | null): EstadoAhora =>
  carga ? listo(carga) : { tipo: "error", operacion: "cargar" };

const datosDe = (estado: EstadoAhora): DatosAhora | undefined => ("datos" in estado ? estado.datos : undefined);
const respuestaDe = (estado: EstadoAhora) => ("respuesta" in estado ? estado.respuesta : undefined);
const conPregunta = (estado: EstadoAhora) =>
  estado.tipo === "pensando" || (estado.tipo === "error" && estado.operacion === "preguntar") ? estado : null;

/**
 * Lo último que se supo, sin el nivel que ya no se puede sostener y sin contar como de ahora lo que dice la frase. Una
 * alerta no se apaga por falta de noticias: se queda hasta que los datos se quitan.
 */
export function envejecer(datos: DatosAhora, sinNoticias: number): DatosAhora {
  const { mensaje } = datos;
  if (mensaje.nivel === "alerta" || sinNoticias < CALMA_SIN_NOTICIAS_MS || mensaje.texto.startsWith(LO_ULTIMO)) return datos;
  return { ...datos, mensaje: { ...mensaje, nivel: null, texto: `${LO_ULTIMO} ${mensaje.texto}` } };
}

/** Con la hora del equipo, que es donde se perdió el contacto. Las demás horas las escribe el servidor. */
function momentoDelEquipo(ms: number): Momento {
  const en = new Date(ms);
  return { iso: en.toISOString(), etiqueta: `${en.getHours()}:${String(en.getMinutes()).padStart(2, "0")}` };
}

/** Las horas del día vuelven a empezar. Una respuesta de ayer dice «las 15:21» como si fuera de hoy: se quita. */
const cambioDeDia = (antes: DatosAhora | undefined, carga: CargaAhora) =>
  antes !== undefined && carga.tipo === "datos" && carga.datos.horas.length < antes.horas.length;

const nivelDe = (estado: EstadoAhora) => datosDe(estado)?.mensaje.nivel;

/** Una respuesta dada con otro nivel contradice lo que ahora dice la pantalla: se quita, no se recalcula. */
function sinRespuestaVieja(antes: EstadoAhora, despues: EstadoAhora): EstadoAhora {
  const respuesta = respuestaDe(despues);
  if (!respuesta || respuesta !== respuestaDe(antes) || nivelDe(antes) === nivelDe(despues)) return despues;
  const { respuesta: _vieja, ...resto } = despues as Extract<EstadoAhora, { tipo: "listo" }>;
  return resto;
}

/** El mismo estado con otros datos, si los tiene. */
const conDatos = (estado: EstadoAhora, datos: DatosAhora): EstadoAhora =>
  datosDe(estado) === undefined || datosDe(estado) === datos ? estado : ({ ...estado, datos } as EstadoAhora);

export function crearControladorAhora(puertos: PuertosAhora, inicial: CargaAhora | null): ControladorAhora {
  const { servicio, reloj, visibilidad, ventana } = puertos;
  let situacion: Situacion = { tipo: "dentro", estado: estadoInicial(inicial), saliendo: false, noSalio: false };
  /** De cuándo son los datos a la vista: cuando se pidieron, no cuando llegaron. */
  let ultimaNoticia = reloj.ahora() - ventana.abiertaHace();
  /** Si `ultimaNoticia` es de verdad un contacto con el servidor que se puede contar. */
  let huboContacto = inicial !== null;
  let fallos = 0;
  /** El último pedido no llegó a ninguna parte. */
  let sinRed = false;
  /** La red volvió con un pedido colgado: si ese falla, se pide otra vez sin esperar. */
  let volvioLaRed = false;
  let cancelar = () => {};
  let cancelarLatido = () => {};
  /** La carga en curso. Una abandonada ya no cambia nada, salvo que diga que no hay sesión. */
  let enCurso: { readonly orden: number; readonly desde: number } | null = null;
  /** Los pedidos se numeran al salir: uno anterior al último aplicado trae cifras más viejas. */
  let ordenes = 0;
  let aplicado = 0;
  /** Los pedidos hasta aquí son de antes de volver con «Atrás»: no enseñan nada. */
  let descartados = 0;
  let congelada = false;
  let activo = false;
  /** La última vez que se supo que la página estaba a la vista y el equipo despierto. */
  let despierto = ultimaNoticia;
  /** Lo primero se confirma una sola vez, al montar. */
  let montada = false;
  const oyentes = new Set<() => void>();

  const poner = (nueva: Situacion) => {
    situacion = nueva;
    for (const avisar of oyentes) avisar();
  };
  const ponerEstado = (estado: EstadoAhora) => {
    if (situacion.tipo !== "dentro" || situacion.estado === estado) return;
    poner({ ...situacion, estado: sinRespuestaVieja(situacion.estado, estado) });
  };
  const alQuedarFuera = () => {
    cancelar();
    cancelarLatido();
    huboContacto = false;
    poner({ tipo: "fuera" });
  };

  /** Si la hora del equipo se atrasó, no se sabe cuánto pasó: cuenta como vencido. */
  const transcurrido = (desde: number) => {
    const ms = reloj.ahora() - desde;
    return ms < -AJUSTE_DE_HORA_MS ? Infinity : Math.max(ms, 0);
  };
  const alDia = (datos: DatosAhora) => envejecer(datos, transcurrido(ultimaNoticia));
  const vencidos = () => transcurrido(ultimaNoticia) >= DATOS_SIN_NOTICIAS_MS;
  const aplicar = (orden: number, desde: number, carga: CargaAhora) => {
    aplicado = orden;
    ultimaNoticia = desde;
    fallos = 0;
    sinRed = false;
    volvioLaRed = false;
    huboContacto = true;
  };

  const alCargarBien = (estado: EstadoAhora, carga: CargaAhora) => {
    if (conPregunta(estado) && carga.tipo === "datos") return conDatos(estado, carga.datos);
    return listo(carga, cambioDeDia(datosDe(estado), carga) ? undefined : respuestaDe(estado));
  };
  /** Lo que llegó tarde no se enseña como de ahora. */
  const vigente = (carga: CargaAhora): CargaAhora => (carga.tipo === "datos" ? { ...carga, datos: alDia(carga.datos) } : carga);
  function envejecerLoVisto(): void {
    if (situacion.tipo !== "dentro") return;
    const { estado } = situacion;
    const datos = datosDe(estado);
    const sinNoticias = transcurrido(ultimaNoticia);
    if (datos && vencidos()) ponerEstado(errorSinDatos(sinRed));
    else if (datos) ponerEstado(conDatos(estado, alDia(datos)));
    else if (sinNoticias >= HORA_SIN_NOTICIAS_MS && "desde" in estado) ponerEstado(errorSinDatos(sinRed));
    latir();
  }

  /**
   * Mientras la página está a la vista, revisa cada segundo. Lo que se muestra vence por su cuenta, haya o no un pedido
   * en camino. Y si entre dos latidos pasó de más, el equipo se durmió: dormido, los temporizadores no avanzan.
   */
  function latir(): void {
    cancelarLatido();
    if (!activo || situacion.tipo !== "dentro" || !visibilidad.visible()) return;
    const sinNoticias = transcurrido(ultimaNoticia);
    const proximo = VENCIMIENTOS_MS.find((tope) => tope > sinNoticias);
    const espera = proximo === undefined ? PULSO_MS : Math.min(proximo - sinNoticias, PULSO_MS);
    despierto = reloj.ahora();
    cancelarLatido = reloj.programar(espera, alLatir);
  }
  function alLatir(): void {
    const durmio = transcurrido(despierto) > SUENO_MS;
    if (huboAusencia()) return volverDeCero();
    if (durmio) pedirAlDespertar();
    else envejecerLoVisto();
  }
  function pedirAlDespertar(): void {
    envejecerLoVisto();
    // Los fallos de antes de dormir no alargan la espera de ahora.
    fallos = 0;
    abandonarVencido();
    void cargar();
  }
  const errorSinDatos = (sinConexion: boolean): EstadoAhora => ({
    tipo: "error",
    operacion: "cargar",
    ...(sinConexion && { sinConexion }),
    ...(huboContacto && transcurrido(ultimaNoticia) < HORA_SIN_NOTICIAS_MS && { desde: momentoDelEquipo(ultimaNoticia) }),
  });
  const alCargarMal = (estado: EstadoAhora, pedida: boolean, sinConexion: boolean): EstadoAhora => {
    const antes = datosDe(estado);
    // Puede fallar antes de que corra el vencimiento, si el equipo se durmió.
    const datos = antes && !vencidos() ? alDia(antes) : undefined;
    if (datos && conPregunta(estado)) return conDatos(estado, datos);
    // El mismo fallo de fondo no se vuelve a anunciar. El que se pidió, sí.
    const igual = estado.tipo === "error" && estado.operacion === "cargar" && !!estado.sinConexion === sinConexion;
    if (!pedida && igual && datos === antes) return estado;
    if (!datos) return errorSinDatos(sinConexion);
    const respuesta = respuestaDe(estado);
    return { tipo: "error", operacion: "cargar", datos, ...(respuesta && { respuesta }), ...(sinConexion && { sinConexion }) };
  };

  const fueLarga = (desde: number) => transcurrido(desde) >= AUSENCIA_MS;
  /** Oculta o dormida, da igual. Quien pregunta y recibe que sí, borra lo que se ve antes de seguir. */
  function huboAusencia(): boolean {
    const larga = fueLarga(despierto);
    despierto = reloj.ahora();
    return larga;
  }
  /** Lo que se pidió antes de irse, si pasó su plazo, contestaría por otro momento. */
  function abandonarVencido(): void {
    if (enCurso && transcurrido(enCurso.desde) > PLAZO_MS) enCurso = null;
  }
  /** Tras media hora sin nadie la sesión ya venció o está por vencer: primero se pregunta, después se enseña. */
  function volverDeCero(): void {
    abandonarVencido();
    ponerEstado({ tipo: "cargando" });
    latir();
    // Oculta o desmontada, se pide al volver.
    if (activo && visibilidad.visible()) void cargar();
  }

  async function cargar(): Promise<void> {
    if (enCurso || situacion.tipo === "fuera") return;
    const mia = { orden: (ordenes += 1), desde: reloj.ahora() };
    enCurso = mia;
    volvioLaRed = false;
    cancelar();
    const traida = await servicio.cargar();
    if (situacion.tipo !== "dentro") return;
    if (traida.tipo === "fuera") return alQuedarFuera();
    if (enCurso !== mia) return;
    enCurso = null;
    // El equipo se durmió con la página a la vista y nadie avisó.
    if (fueLarga(mia.desde)) return volverDeCero();
    // Durmió un rato corto con esto en camino: contesta por antes de dormir.
    if (activo && visibilidad.visible() && transcurrido(despierto) > SUENO_MS) return pedirAlDespertar();
    const { estado } = situacion;
    const pedida = estado.tipo === "cargando";
    if (traida.tipo === "fallo") {
      fallos += 1;
      sinRed = !!traida.sinConexion;
    } else fallos = 0;
    programar();
    latir();
    // Ya se aplicó algo más nuevo: ni su contenido ni su fallo dicen nada.
    if (mia.orden < aplicado) return;
    if (traida.tipo === "fallo") {
      ponerEstado(alCargarMal(estado, pedida, sinRed));
      if (volvioLaRed && activo && visibilidad.visible()) void cargar();
      volvioLaRed = false;
      return;
    }
    aplicar(mia.orden, mia.desde, traida.carga);
    ponerEstado(alCargarBien(estado, vigente(traida.carga)));
    latir();
  }

  function actualizar(): void {
    abandonarVencido();
    if (huboAusencia()) volverDeCero();
    else void cargar();
  }

  function programar(): void {
    cancelar();
    if (!activo || situacion.tipo !== "dentro" || !visibilidad.visible()) return;
    const espera = ESPERAS_MS[Math.min(Math.max(fallos - 1, 0), ESPERAS_MS.length - 1)]!;
    cancelar = reloj.programar(espera, actualizar);
  }

  function alCambiarVisibilidad(): void {
    if (!visibilidad.visible()) {
      // `despierto` queda en el último latido: desde ahí se cuenta la ausencia.
      cancelarLatido();
      return cancelar();
    }
    if (situacion.tipo === "fuera") return;
    abandonarVencido();
    if (huboAusencia()) return volverDeCero();
    envejecerLoVisto();
    void cargar();
  }

  function alVolverLaRed(): void {
    volvioLaRed = enCurso !== null;
    if (visibilidad.visible()) actualizar();
  }

  function soltarLoDeAntes(): void {
    enCurso = null;
    descartados = ordenes;
    huboContacto = false;
  }

  /** Se sueltan los datos antes de que el navegador guarde la página: al volver no se ven ni un instante. */
  function alCongelar(): void {
    if (situacion.tipo === "fuera") return;
    congelada = true;
    soltarLoDeAntes();
    cancelar();
    cancelarLatido();
    ponerEstado({ tipo: "cargando" });
  }

  /** La sesión pudo cerrarse en otra pestaña: nada se enseña sin confirmar. Lo que estaba en camino ya no llega. */
  function alRestaurar(): void {
    if (situacion.tipo === "fuera") return;
    // Si se congeló, lo de antes ya se soltó, y lo que esté en camino es de ahora.
    if (!congelada) soltarLoDeAntes();
    congelada = false;
    volverDeCero();
  }

  /** Quien entre después en este equipo no puede encontrar aquí lo de quien salió. */
  function alSalirEnOtra(): void {
    if (situacion.tipo === "fuera") return;
    soltarLoDeAntes();
    volverDeCero();
  }

  async function preguntar(pregunta: PreguntaAhora): Promise<void> {
    const datos = situacion.tipo === "dentro" ? datosDe(situacion.estado) : undefined;
    if (!datos) return;
    if (huboAusencia() || vencidos()) return volverDeCero();
    const orden = (ordenes += 1);
    const desde = reloj.ahora();
    ponerEstado({ tipo: "pensando", pregunta, datos: alDia(datos) });
    // Una pregunta escrita no se contesta en esta entrega: ni se manda.
    const traida = pregunta.origen === "opcion" ? await servicio.preguntar(pregunta.opcionId) : ({ tipo: "fallo" } as const);
    if (situacion.tipo !== "dentro") return;
    if (traida.tipo === "fuera") return alQuedarFuera();
    if (orden <= descartados) return;
    // Contestó por antes de una ausencia larga: lo que vale es una carga de ahora.
    if (fueLarga(desde)) return volverDeCero();
    const actuales = datosDe(situacion.estado);
    if (traida.tipo === "fallo") {
      // Sin datos a la vista no hay dónde contarlo: siguen «cargando» o «sin datos».
      if (vencidos()) return envejecerLoVisto();
      return actuales && ponerEstado({ tipo: "error", operacion: "preguntar", pregunta, datos: alDia(actuales) });
    }
    if (orden < aplicado) {
      if (!actuales) return;
      const datos = alDia(actuales);
      // Una carga pedida después ya puso datos más nuevos: solo falta la respuesta, si es del día y del nivel que se ven.
      const suyos = traida.carga.tipo === "datos" ? traida.carga.datos : undefined;
      const vale = suyos?.mensaje.nivel === datos.mensaje.nivel && !cambioDeDia(suyos, { tipo: "datos", datos });
      return ponerEstado(vale ? { tipo: "listo", datos, respuesta: traida.respuesta } : { tipo: "error", operacion: "preguntar", pregunta, datos });
    }
    aplicar(orden, desde, traida.carga);
    ponerEstado(listo(vigente(traida.carga), traida.respuesta));
    latir();
    if (!enCurso) programar();
  }

  return {
    situacion: () => situacion,
    escuchar(avisar) {
      oyentes.add(avisar);
      return () => void oyentes.delete(avisar);
    },
    iniciar() {
      activo = true;
      const soltar = [
        ventana.alCongelar(alCongelar),
        ventana.alRestaurar(alRestaurar),
        ventana.alVolverLaRed(alVolverLaRed),
        ventana.alSalirEnOtra(alSalirEnOtra),
        visibilidad.alCambiar(alCambiarVisibilidad),
      ];
      programar();
      // Oculta, la cuenta sigue: se revisa al mostrarse.
      const tardo = !montada && transcurrido(despierto) > SUENO_MS;
      montada = true;
      if ((visibilidad.visible() && huboAusencia()) || tardo) volverDeCero();
      // Desmontada mientras cargaba: nadie lo pidió.
      if (situacion.tipo === "dentro" && situacion.estado.tipo === "cargando" && visibilidad.visible()) void cargar();
      latir();
      return () => {
        activo = false;
        cancelar();
        cancelarLatido();
        for (const uno of soltar) uno();
      };
    },
    preguntar: (pregunta) => void preguntar(pregunta),
    reintentar() {
      if (situacion.tipo !== "dentro") return;
      const { estado } = situacion;
      if (estado.tipo !== "error") return;
      if (huboAusencia()) return volverDeCero();
      if (estado.operacion === "preguntar") return void preguntar(estado.pregunta);
      ponerEstado(
        estado.datos
          ? { tipo: "cargando", datos: estado.datos, ...(estado.respuesta && { respuesta: estado.respuesta }) }
          : { tipo: "cargando" },
      );
      void cargar();
    },
    salir() {
      if (situacion.tipo !== "dentro" || situacion.saliendo) return;
      poner({ ...situacion, saliendo: true, noSalio: false });
      void servicio.salir().then((salio) => {
        if (salio) ventana.avisarSalida();
        if (situacion.tipo !== "dentro") return;
        if (salio) return alQuedarFuera();
        poner({ ...situacion, saliendo: false, noSalio: true });
      });
    },
  };
}
