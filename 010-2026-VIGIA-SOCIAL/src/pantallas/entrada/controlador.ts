/** Orquesta los puertos, sin React. El código y el paso por repetir viven solo en memoria. */
import { Adelanto } from "./adelanto";
import type { AccionesEntrada, DestinoEntrada, Equipo, EstadoEntrada } from "./contrato";
import { dar } from "./pasos";
import type { Clase, Inicio, Paso, Puertos } from "./puertos";
import * as t from "./transiciones";

export interface Configuracion {
  readonly puertos: Puertos;
  readonly inicio: Inicio;
  /** Lo decide el servidor. */
  readonly equipo: Equipo;
}

type Empieza = "empezarRegistro" | "empezarEntrada";

export class Controlador {
  private actual: EstadoEntrada;
  private codigo: string | null = null;
  private reintento: Paso = { nombre: "inicio" };
  private enCurso = false;
  private vida = new AbortController();
  private adelanto: Adelanto;

  constructor(
    private readonly de: Configuracion,
    private readonly poner: (estado: EstadoEntrada) => void,
  ) {
    this.actual = t.alAbrir(de.inicio).estado;
    this.adelanto = this.nuevoAdelanto();
  }

  readonly acciones: AccionesEntrada = {
    onRegistrar: () => this.siLibre(() => this.abrirVentana("empezarRegistro")),
    onEntrar: () => this.siLibre(() => this.abrirVentana("empezarEntrada")),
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
      if (sigue) void this.correr(sigue);
      else void this.preparar();
    });
    return () => {
      vida.abort();
      dejarDeOir();
      adelanto.detener();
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
      alNoServir: () => this.ver({ tipo: "enlace_no_sirve" }),
    });
  }

  private ver(estado: EstadoEntrada): void {
    this.actual = estado;
    this.poner(estado);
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
    return this.adelanto.atender(t.opcionesQuePide(this.actual, this.reintento));
  }

  /** El botón espera las opciones nuevas; si el pedido falla, vuelve a servir. */
  private async esperarOpciones(estado: EstadoEntrada, senal: AbortSignal): Promise<void> {
    const pedido = this.adelanto.atender(t.opcionesQuePide(estado, this.reintento));
    const bloqueada = t.enEspera(estado);
    this.ver(bloqueada);
    await pedido;
    if (senal.aborted) return;
    if (this.actual === bloqueada) this.ver(estado);
    this.enCurso = false;
  }

  /** `dar` llama al puerto antes de su primer `await`: así la ventana se abre dentro del toque. */
  private async intentar(paso: Paso, senal: AbortSignal): Promise<t.Tras> {
    const { puertos, equipo } = this.de;
    const { codigo, actual, adelanto } = this;
    try {
      return await dar(paso, { puertos, equipo, codigo, actual, adelanto, senal });
    } catch (error) {
      return t.alLanzar(paso.nombre, error);
    }
  }

  private async correr(primero: Paso): Promise<void> {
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
        if (!tras.sinPreparar) void this.preparar();
        return;
      }
      paso = tras.sigue;
    }
  }

  /** La espera se enciende en el mismo toque. */
  private seguir(paso: Paso): void {
    this.ver(t.enEspera(this.actual));
    void this.correr(paso);
  }

  /** Con opciones listas, la ventana se abre ya; si no, se esperan. */
  private abrirVentana(paso: Empieza): void {
    const registro = paso === "empezarRegistro";
    const opciones = this.adelanto.tomar(registro ? "registro" : "entrada");
    if (!opciones) return this.seguir({ nombre: paso });
    this.ver(t.conVentana(this.actual));
    void this.correr({ nombre: registro ? "registrar" : "entrar", opciones });
  }

  private repetir(): void {
    const { nombre } = this.reintento;
    if (nombre === "empezarRegistro" || nombre === "empezarEntrada") this.abrirVentana(nombre);
    else this.seguir(this.reintento);
  }

  private ir(destino: DestinoEntrada): void {
    this.ver(t.alIr(destino));
    void this.preparar();
  }

  /** Con un paso en curso, un segundo toque no hace nada. */
  private siLibre(hacer: () => void): void {
    if (!this.enCurso) hacer();
  }
}
