/** Orquesta los puertos, sin React. El código y el paso por repetir viven solo en memoria. */
import { Adelanto } from "./adelanto";
import type { AccionesEntrada, DestinoEntrada, Equipo, EstadoEntrada } from "./contrato";
import { dar, type PasoDeRed } from "./pasos";
import { conPreparacion, Tardanza } from "./preparacion";
import type { Clase, Inicio, Paso, Puertos } from "./puertos";
import * as t from "./transiciones";

export interface Configuracion {
  readonly puertos: Puertos;
  readonly inicio: Inicio;
  /** Lo decide el servidor. */
  readonly equipo: Equipo;
}

type Empieza = "empezarRegistro" | "empezarEntrada";

const claseDe = (paso: Empieza): Clase => (paso === "empezarRegistro" ? "registro" : "entrada");

export class Controlador {
  private actual: EstadoEntrada;
  private codigo: string | null = null;
  private reintento: Paso = { nombre: "inicio" };
  private enCurso = false;
  private vida = new AbortController();
  private adelanto: Adelanto;
  private readonly tardanza: Tardanza;
  /** La pantalla desde la que se tocó el botón de la ventana: a ella vuelve «Intentar de nuevo». */
  private anterior: EstadoEntrada | null = null;
  private lista = false;
  private total = false;
  /** No se sabe si el equipo quedó registrado. Hasta entrar, nunca se dice «Nada se perdió». */
  private incierto = false;

  constructor(
    private readonly de: Configuracion,
    private readonly poner: (estado: EstadoEntrada) => void,
  ) {
    this.actual = t.alAbrir(de.inicio).estado;
    this.adelanto = this.nuevoAdelanto();
    this.tardanza = new Tardanza(de.puertos.reloj, () => this.publicar());
  }

  readonly acciones: AccionesEntrada = {
    onRegistrar: () => this.tocarVentana("empezarRegistro"),
    onEntrar: () => this.tocarVentana("empezarEntrada"),
    onContinuar: () => this.siLibre(() => this.seguir({ nombre: "cliente" })),
    onSalir: () => this.siLibre(() => this.seguir({ nombre: "salir" })),
    onReintentar: () => this.siLibre(() => this.repetir()),
    onIr: (destino) => this.siLibre(() => this.ir(destino)),
  };

  /** Al montar. Devuelve cómo detenerlo todo: pedidos, relojes y oyentes. */
  arrancar(): () => void {
    const vida = new AbortController();
    this.vida = vida;
    this.enCurso = false;
    if (this.de.inicio.pagina === "primera_vez") this.codigo ??= this.tomarCodigo();
    const adelanto = this.nuevoAdelanto();
    this.adelanto = adelanto;
    const dejarDeOir = this.de.puertos.visibilidad.alCambiar(adelanto.volverAVer);
    const { sigue } = t.alAbrir(this.de.inicio);
    // Un respiro: en StrictMode el primer montaje se deshace antes, y no se pide dos veces.
    queueMicrotask(() => {
      if (vida.signal.aborted) return;
      if (sigue) return void this.correr(sigue as PasoDeRed);
      void this.preparar();
      this.publicar();
    });
    return () => {
      vida.abort();
      dejarDeOir();
      adelanto.detener();
      this.tardanza.parar();
    };
  }

  private nuevoAdelanto(): Adelanto {
    const { servicio, reloj, visibilidad } = this.de.puertos;
    return new Adelanto({
      solicitar: (clase, senal) =>
        clase === "registro" ? servicio.empezarRegistro(this.codigo ?? "", senal) : servicio.empezarEntrada(senal),
      puede: (clase) => this.puede(clase),
      reloj,
      visible: () => visibilidad.visible(),
      alNoServir: (malCopiado) => {
        this.adelanto.detener();
        this.ver({ tipo: malCopiado ? "enlace_sin_codigo" : "enlace_no_sirve" });
      },
      alCambiar: () => this.publicar(),
    });
  }

  /** Todo cambio de pantalla pasa por aquí. */
  private ver(estado: EstadoEntrada): void {
    this.actual = this.sinPrometer(estado);
    if (estado.tipo === "registro_incierto") this.incierto = true;
    if (estado.tipo === "dentro") this.incierto = false;
    this.publicar();
  }

  /** Con el registro en duda, una falla de red o del servidor vuelve a decir la duda. */
  private sinPrometer(estado: EstadoEntrada): EstadoEntrada {
    if (!this.incierto || (estado.tipo !== "sin_conexion" && estado.tipo !== "no_responde")) return estado;
    return { tipo: "registro_incierto", esperando: estado.esperando };
  }

  /** La pantalla más lo que pasa con sus opciones. Siempre un objeto nuevo: suelta el candado del toque. */
  private publicar(): void {
    if (this.vida.signal.aborted) return;
    const clase = t.opcionesQuePide(this.actual);
    const situacion = clase ? this.adelanto.situacion(clase) : "quieto";
    if (situacion === "preparando") this.lista = false;
    // Si se llegó a decir «Un momento», también se dice que ya está.
    else if (situacion === "listo" && this.tardanza.tarda) this.lista = true;
    this.tardanza.seguir(situacion === "preparando");
    const marcas = { total: this.total, tarda: this.tardanza.tarda, lista: this.lista };
    this.poner(conPreparacion(this.actual, situacion, marcas));
  }

  private tomarCodigo(): string | null {
    try {
      return this.de.puertos.navegacion.tomarCodigo();
    } catch {
      return null;
    }
  }

  private puede(clase: Clase): boolean {
    try {
      return this.de.puertos.llaves.disponibles() && (clase === "entrada" || this.codigo !== null);
    } catch {
      return false;
    }
  }

  private preparar(): Promise<unknown> {
    return this.adelanto.atender(t.opcionesQuePide(this.actual));
  }

  /** Tras un `fallo` todo queda bloqueado hasta que conteste el pedido de opciones nuevas. */
  private async esperarOpciones(estado: EstadoEntrada, senal: AbortSignal): Promise<void> {
    this.actual = estado;
    this.total = true;
    const pedido = this.preparar();
    this.publicar();
    await pedido;
    if (senal.aborted) return;
    this.total = false;
    this.enCurso = false;
    this.publicar();
  }

  /** `dar` llama al puerto antes de su primer `await`: así la ventana se abre dentro del toque. */
  private async intentar(paso: PasoDeRed, senal: AbortSignal): Promise<t.Tras> {
    const { puertos, equipo } = this.de;
    const { codigo, actual } = this;
    try {
      return await dar(paso, { puertos, equipo, codigo, actual, senal });
    } catch (error) {
      return t.alLanzar(paso.nombre, error);
    }
  }

  private async correr(primero: PasoDeRed): Promise<void> {
    this.enCurso = true;
    this.adelanto.pausar();
    const senal = this.vida.signal;
    let paso = primero;
    for (;;) {
      const tras = await this.intentar(paso, senal);
      if (senal.aborted) return;
      this.reintento = t.reintentoDe(paso, tras.estado);
      if (tras.bloquea) return this.esperarOpciones(tras.estado, senal);
      this.ver(tras.estado);
      if (!tras.sigue) {
        this.enCurso = false;
        void this.preparar();
        return;
      }
      paso = tras.sigue as PasoDeRed;
    }
  }

  /** La espera se enciende en el mismo toque. */
  private seguir(paso: PasoDeRed): void {
    this.ver(t.enEspera(this.actual));
    void this.correr(paso);
  }

  /** Mientras se prepara, el toque solo recibe respuesta: ni pide ni abre. */
  private tocarVentana(paso: Empieza): void {
    const enEspera = "esperando" in this.actual && this.actual.esperando;
    if (!enEspera && this.adelanto.situacion(claseDe(paso)) === "preparando") return this.decirYa();
    this.siLibre(() => this.abrirVentana(paso));
  }

  private decirYa(): void {
    this.tardanza.ya();
    this.publicar();
  }

  /** Con opciones listas, la ventana se abre ya. Si no, el toque nunca la abre: a lo sumo las pide. */
  private abrirVentana(paso: Empieza): void {
    const clase = claseDe(paso);
    const opciones = this.adelanto.tomar(clase);
    if (opciones) {
      this.anterior = this.actual;
      this.ver(t.conVentana(this.actual));
      void this.correr({ nombre: clase === "registro" ? "registrar" : "entrar", opciones });
      return;
    }
    if (clase === "registro" && this.codigo === null) return this.ver({ tipo: "enlace_sin_codigo" });
    if (!this.puede(clase)) return this.ver({ tipo: "equipo_no_sirve" });
    void this.soloPedir(paso, this.actual);
  }

  /** Pide las opciones porque alguien tocó. Al llegar muestra `volver`, con el botón listo. */
  private async soloPedir(paso: Empieza, volver: EstadoEntrada): Promise<void> {
    const clase = claseDe(paso);
    const senal = this.vida.signal;
    const mostrado = this.actual;
    const pedido = this.adelanto.atender(clase);
    this.decirYa();
    const r = await pedido;
    if (senal.aborted) return;
    this.enCurso = false;
    if (this.actual !== mostrado) return;
    if (this.adelanto.situacion(clase) === "listo") {
      this.lista = true;
      return this.ver(volver);
    }
    this.adelanto.rendirse(clase);
    this.reintento = { nombre: paso };
    this.anterior = volver;
    this.ver(t.alFallar(paso, r && !r.ok ? r.falla : "ilegible").estado);
  }

  private repetir(): void {
    const { reintento } = this;
    if (reintento.nombre !== "empezarRegistro" && reintento.nombre !== "empezarEntrada") {
      return this.seguir(reintento as PasoDeRed);
    }
    const { tipo } = this.actual;
    if (tipo !== "sin_conexion" && tipo !== "no_responde") return;
    const volver = this.anterior ?? t.alIr(claseDe(reintento.nombre) === "registro" ? "primera" : "entrar");
    this.enCurso = true;
    this.ver(t.enEspera(this.actual));
    void this.soloPedir(reintento.nombre, volver);
  }

  private ir(destino: DestinoEntrada): void {
    // En la raíz no hay enlace: «primera» no tendría salida.
    const sinEnlace = destino === "primera" && this.de.inicio.pagina === "raiz";
    this.ver(t.alIr(sinEnlace ? "entrar" : destino));
    void this.preparar();
  }

  /** Con un paso en curso, un segundo toque no hace nada. */
  private siLibre(hacer: () => void): void {
    if (this.enCurso) return;
    this.lista = false;
    hacer();
  }
}
