/**
 * El navegador de cada prueba: un autenticador virtual de Chromium y un diario, en orden, de los toques, los pedidos a
 * /api/acceso y las llamadas a las llaves del equipo. El diario no guarda cuerpos, códigos ni cookies.
 */
import { expect, type Page, test as base } from "@playwright/test";

export type Anotacion =
  | { readonly tipo: "toque" }
  | { readonly tipo: "pedido"; readonly ruta: string; readonly conFragmento: boolean }
  | { readonly tipo: "leido"; readonly ruta: string }
  | { readonly tipo: "llave"; readonly cual: "create" | "get"; readonly enLaTareaDelToque: boolean; readonly reto: string };

/** Corre dentro de la página, antes que la app. No puede usar nada de fuera de la función. */
function instrumentar(): void {
  const global = window as unknown as { __anotar(a: unknown): void; __fallaDeLlave?: string };
  const RUTA = "/api/acceso/";
  const rutaDe = (url: string) => new URL(url, location.href).pathname;

  // Verdadero solo hasta la siguiente tarea. Con MessageChannel porque `page.clock` no lo falsea.
  let enElToque = false;
  const finDeTarea = new MessageChannel();
  finDeTarea.port1.onmessage = () => void (enElToque = false);
  window.addEventListener(
    "click",
    (evento) => {
      if (!(evento.target as Element).closest("button")) return;
      enElToque = true;
      finDeTarea.port2.postMessage(null);
      global.__anotar({ tipo: "toque" });
    },
    true,
  );

  const traer = window.fetch.bind(window);
  window.fetch = (entrada, opciones) => {
    const ruta = rutaDe(entrada instanceof Request ? entrada.url : String(entrada));
    if (ruta.startsWith(RUTA)) {
      global.__anotar({ tipo: "pedido", ruta: ruta.slice(RUTA.length), conFragmento: location.hash !== "" });
    }
    return traer(entrada, opciones);
  };

  const leer = Response.prototype.json;
  Response.prototype.json = async function (this: Response) {
    const cuerpo: unknown = await leer.call(this);
    const ruta = this.url ? rutaDe(this.url) : "";
    if (ruta.startsWith(RUTA)) global.__anotar({ tipo: "leido", ruta: ruta.slice(RUTA.length) });
    return cuerpo;
  };

  const llaves = navigator.credentials;
  if (!llaves) return;
  for (const cual of ["create", "get"] as const) {
    const original = llaves[cual].bind(llaves) as (o?: unknown) => Promise<Credential | null>;
    llaves[cual] = ((opciones?: { publicKey?: { challenge: ArrayBuffer | Uint8Array } }) => {
      const bytes = opciones?.publicKey?.challenge;
      const texto = bytes ? btoa(String.fromCharCode(...new Uint8Array(bytes as ArrayBuffer))) : "";
      const reto = texto.replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
      global.__anotar({ tipo: "llave", cual, enLaTareaDelToque: enElToque, reto });
      const falla = global.__fallaDeLlave;
      if (!falla) return original(opciones);
      delete global.__fallaDeLlave;
      return Promise.reject(new DOMException("cancelado por la prueba", falla));
    }) as CredentialsContainer[typeof cual];
  }
}

export class Navegador {
  readonly diario: Anotacion[] = [];

  constructor(readonly page: Page) {}

  async preparar(): Promise<void> {
    await this.page.context().exposeFunction("__anotar", (a: Anotacion) => void this.diario.push(a));
    await this.page.context().addInitScript(instrumentar);
    const cdp = await this.page.context().newCDPSession(this.page);
    await cdp.send("WebAuthn.enable");
    await cdp.send("WebAuthn.addVirtualAuthenticator", {
      options: {
        protocol: "ctap2",
        transport: "internal",
        hasResidentKey: true,
        hasUserVerification: true,
        isUserVerified: true,
        automaticPresenceSimulation: true,
      },
    });
  }

  /** Pasa por una página en blanco: cambiar solo el fragmento no recargaría. El error no repite el enlace. */
  async abrirEnlace(enlace: string): Promise<void> {
    await this.page.goto("about:blank");
    try {
      await this.page.goto(enlace);
    } catch {
      throw new Error("No se pudo abrir el enlace de registro.");
    }
  }

  pedidos(ruta: string): number {
    return this.diario.filter((a) => a.tipo === "pedido" && a.ruta === ruta).length;
  }

  leidos(ruta: string): number {
    return this.diario.filter((a) => a.tipo === "leido" && a.ruta === ruta).length;
  }

  /** Espera a que la app haya leído la respuesta número `veces`: desde ahí las opciones están listas para el toque. */
  async opciones(clase: "registro" | "entrada", veces = 1): Promise<void> {
    await expect.poll(() => this.leidos(`${clase}/empezar`), { message: `opciones de ${clase}` }).toBeGreaterThanOrEqual(veces);
  }

  /** La próxima llamada a las llaves del equipo falla como si la persona cerrara la ventana. */
  async cancelarLaProxima(error: "NotAllowedError" | "AbortError"): Promise<void> {
    await this.page.evaluate((nombre) => void ((window as unknown as { __fallaDeLlave: string }).__fallaDeLlave = nombre), error);
  }

  boton(nombre: string) {
    return this.page.getByRole("button", { name: nombre, exact: true });
  }

  async tocar(nombre: string): Promise<void> {
    await this.boton(nombre).click();
  }

  async titulo(texto: string): Promise<void> {
    await expect(this.page.getByRole("heading", { level: 1 })).toHaveText(texto);
  }

  /** En la última llamada a las llaves: en la misma tarea del toque y sin ningún pedido entre uno y otra. */
  async llaveSinPedidosPrevios(cual: "create" | "get"): Promise<void> {
    await expect.poll(() => this.diario.some((a) => a.tipo === "llave" && a.cual === cual)).toBe(true);
    const llave = this.diario.map((a) => a.tipo === "llave" && a.cual === cual).lastIndexOf(true);
    const toque = this.diario.slice(0, llave).map((a) => a.tipo).lastIndexOf("toque");
    expect(toque, "hubo un toque antes de la llave").toBeGreaterThanOrEqual(0);
    expect(this.diario.slice(toque + 1, llave).filter((a) => a.tipo === "pedido")).toEqual([]);
    expect(this.diario[llave]).toMatchObject({ enLaTareaDelToque: true });
  }
}

export const test = base.extend<{ nav: Navegador }>({
  nav: async ({ page }, usar) => {
    const nav = new Navegador(page);
    await nav.preparar();
    await usar(nav);
  },
});
