/**
 * Pide las opciones antes del toque, para abrir la ventana del sistema en el mismo evento. El reto va en una sola
 * cookie que cada pedido reemplaza: nunca hay dos pedidos a la vez y solo se guarda un juego.
 */
import type { Clase, CuerpoOpciones, Falla, Reloj, Respuesta } from "./puertos";

/** El reto vence a los 5 minutos. */
export const RENOVAR_MS = 4 * 60_000;
/** Ante un 429 se insiste con estas esperas, y se para. Solo al pedir opciones, nunca al terminar. */
export const REINTENTOS_OCUPADO_MS = [2_000, 4_000, 8_000] as const;

export type Pedido = Respuesta<CuerpoOpciones | { estado: "no_sirve" }>;
/** `quieto`: no hay opciones ni se están pidiendo, y nada falló. */
export type Situacion = "listo" | "preparando" | "fallido" | "quieto";

const CORTADO: Pedido = { ok: false, falla: "sin_respuesta" };

interface Dependencias {
  readonly solicitar: (clase: Clase, senal: AbortSignal) => Promise<Pedido>;
  /** Sin llaves de acceso, o sin código para registrar, no se pide nada. */
  readonly puede: (clase: Clase) => boolean;
  readonly reloj: Reloj;
  readonly visible: () => boolean;
  /** El enlace no sirve, o llegó mal copiado. */
  readonly alNoServir: (malCopiado: boolean) => void;
  /** La situación pudo cambiar. */
  readonly alCambiar: () => void;
}

interface EnVuelo {
  readonly clase: Clase;
  readonly promesa: Promise<Pedido>;
  readonly corte: AbortController;
}

export class Adelanto {
  private listo: { readonly clase: Clase; readonly opciones: object; readonly desde: number } | null = null;
  private enVuelo: EnVuelo | null = null;
  /** Lo que pide la pantalla a la vista; `null` mientras hay un paso en curso. */
  private necesita: Clase | null = null;
  private cancelar: (() => void) | null = null;
  private porReintentar = false;
  private intentos = 0;
  private fallida: Clase | null = null;

  constructor(private readonly de: Dependencias) {}

  /** El juego vigente, que ya no se puede volver a usar. */
  tomar(clase: Clase): object | null {
    if (this.listo?.clase !== clase || !this.fresco(this.listo.desde)) return null;
    const { opciones } = this.listo;
    this.listo = null;
    return opciones;
  }

  situacion(clase: Clase): Situacion {
    if (!this.de.puede(clase)) return "quieto";
    if (this.listo?.clase === clase && this.fresco(this.listo.desde)) return "listo";
    if (this.enVuelo || this.porReintentar) return "preparando";
    return this.fallida === clase ? "fallido" : "quieto";
  }

  /** La pantalla a la vista cambió. Se resuelve cuando contesta el pedido en curso, si lo hay. */
  atender(clase: Clase | null): Promise<Pedido | void> {
    if (clase !== this.necesita) {
      this.parar();
      this.intentos = 0;
    }
    this.necesita = clase;
    if (!clase) return Promise.resolve(this.soltar());
    if (!this.de.puede(clase) || this.porReintentar) return Promise.resolve();
    if (this.listo?.clase === clase && this.fresco(this.listo.desde)) {
      return Promise.resolve(this.programar(this.listo.desde + RENOVAR_MS - this.de.reloj.ahora()));
    }
    return this.solicitar(clase);
  }

  /** Empieza un paso: ni renovar ni reintentar. Un pedido en curso sigue, para quien lo espere. */
  pausar(): void {
    this.necesita = null;
    this.intentos = 0;
    this.fallida = null;
    this.parar();
  }

  /** Falló con alguien esperando: no se insiste, y la falla se recuerda para la pantalla que quede. */
  rendirse(clase: Clase): void {
    this.pausar();
    this.fallida = clase;
  }

  /** Al volver a verse la página se pide siempre: otra pestaña pudo reemplazar la cookie. */
  readonly volverAVer = (): void => {
    if (!this.de.visible()) return;
    this.intentos = 0;
    this.renovar();
  };

  detener(): void {
    this.necesita = null;
    this.fallida = null;
    this.soltar();
  }

  private fresco(desde: number): boolean {
    return this.de.reloj.ahora() - desde < RENOVAR_MS;
  }

  private parar(): void {
    this.cancelar?.();
    this.cancelar = null;
    this.porReintentar = false;
  }

  /** Un solo reloj: el de renovar o el de reintentar. */
  private programar(ms: number): void {
    this.parar();
    this.cancelar = this.de.reloj.programar(ms, () => this.renovar());
  }

  private renovar(): void {
    this.porReintentar = false;
    if (this.necesita && this.de.visible() && !this.enVuelo && this.de.puede(this.necesita)) void this.solicitar(this.necesita);
  }

  private soltar(): void {
    this.parar();
    this.enVuelo?.corte.abort();
    this.enVuelo = null;
  }

  private solicitar(clase: Clase): Promise<Pedido> {
    const enCurso = this.enVuelo;
    if (enCurso?.clase === clase) return enCurso.promesa;
    // Si mientras esperaba turno se detuvo o cambió de pantalla, este ya no sale.
    if (enCurso) return enCurso.promesa.then(() => (this.necesita === clase ? this.solicitar(clase) : CORTADO));
    this.parar();
    this.listo = null;
    const corte = new AbortController();
    const desde = this.de.reloj.ahora();
    const promesa = this.lanzar(clase, corte.signal).then((r) => {
      if (!corte.signal.aborted) this.guardar(clase, r, desde);
      return r;
    });
    this.enVuelo = { clase, promesa, corte };
    this.fallida = null;
    this.de.alCambiar();
    return promesa;
  }

  private async lanzar(clase: Clase, senal: AbortSignal): Promise<Pedido> {
    try {
      return await this.de.solicitar(clase, senal);
    } catch {
      return { ok: false, falla: "ilegible" };
    }
  }

  private guardar(clase: Clase, r: Pedido, desde: number): void {
    this.enVuelo = null;
    if (r.ok && r.estado === "listo") {
      this.listo = { clase, opciones: r.opciones, desde };
      this.intentos = 0;
      if (this.necesita === clase) this.programar(RENOVAR_MS);
    } else if (this.necesita === clase) {
      this.sinOpciones(clase, r);
    }
    this.de.alCambiar();
  }

  private sinOpciones(clase: Clase, r: Pedido): void {
    const malCopiado = !r.ok && r.falla === "invalido";
    const noSirve = r.ok && r.estado === "no_sirve";
    if (clase === "registro" && (malCopiado || noSirve)) return this.de.alNoServir(malCopiado);
    if (!r.ok) this.insistir(r.falla);
  }

  private insistir(falla: Falla): void {
    if (falla !== "ocupado" || this.intentos >= REINTENTOS_OCUPADO_MS.length) {
      this.fallida = this.necesita;
      return;
    }
    this.programar(REINTENTOS_OCUPADO_MS[this.intentos]);
    this.intentos += 1;
    this.porReintentar = true;
  }
}
