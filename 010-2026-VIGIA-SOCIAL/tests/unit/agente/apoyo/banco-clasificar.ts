/** El ciclo de clasificar con el clasificador de verdad, y reloj, modelo y cola de mentira. */
import { crearTareaClasificar } from "@/agente/clasificar";
import type { Apertura, Cola, MencionTomada, PrepararCliente } from "@/analisis/cola";
import { crearSonda } from "@/analisis/sonda";
import { crearClasificador, type Dependencias } from "@/clasificador/clasificador";
import { crearTemas } from "@/clasificador/temas";
import { crearContadorEnMemoria, type ContadorGasto } from "@/ia/contador";
import type { Peticion, Proveedor } from "@/ia/contrato";
import { ErrorIa, type CodigoFallo } from "@/ia/fallos";
import { crearRegistro } from "@/registro/log";
import { crearColaEnMemoria, type Fila } from "../../analisis/apoyo/cola-memoria";
import { crearRelojSimulado } from "./reloj-simulado";

export const PLAZO_MS = 60_000;
const PRIMERA_MS = 20_100;
const DEMAS_MS = 4_400;
/** El ritmo del ciclo. */
const CADA_MS = 5_000;

export const BUENA = '{"postura":"en_contra","tema":"servicio","gravedad":"media","ordenesEscondidas":false}';

/** Lo que hace el modelo con una petición; sin nada, responde bien. */
export type Falla =
  | { readonly codigo: CodigoFallo; readonly caeMs?: number }
  | { readonly lanza: string }
  | { readonly responde: string }
  | { readonly muere: true };

export interface OpcionesBanco {
  readonly clientes?: readonly string[];
  /** Se mira cada petición; la sonda también pasa por aquí. */
  readonly falla?: (dato: string) => Falla | undefined;
  /** El del cliente; sin decirlo, uno propio que no corta. */
  readonly contador?: (cliente: string) => ContadorGasto | undefined;
  readonly sinConfigurar?: readonly string[];
  readonly noPrepara?: readonly string[];
  /** Lo que lanza preparar a cualquiera, y si hay alguna clave comprobada. */
  readonly preparaConError?: () => Error;
  readonly hayClave?: () => boolean;
  readonly abrir?: (cliente: string, tomada: MencionTomada) => Apertura | undefined;
  readonly cola?: (real: Cola) => Cola;
}

export function crearBanco(o: OpcionesBanco = {}) {
  const clientes = o.clientes ?? ["cliente-a"];
  const simulado = crearRelojSimulado(Date.UTC(2030, 0, 1, 12));
  const { reloj } = simulado;
  const inicio = reloj.ahora().getTime();
  const memoria = crearColaEnMemoria(clientes);
  const lineas: string[] = [];
  const peticiones: string[] = [];
  let caidoHasta = 0;
  let enVuelo = 0;
  let maximoEnVuelo = 0;
  let avisarMuerte: () => void = () => {};

  const gastar = (ms: number) => simulado.saltar(ms);
  const responder = async ({ dato }: Peticion, senal: AbortSignal): Promise<string> => {
    if (senal.aborted) throw new ErrorIa("CANCELADA");
    const ms = peticiones.length === 1 ? PRIMERA_MS : DEMAS_MS;
    if (reloj.ahora().getTime() < caidoHasta) {
      gastar(ms);
      throw new ErrorIa("SIN_CONEXION");
    }
    const falla = o.falla?.(dato);
    if (senal.aborted) throw new ErrorIa("CANCELADA");
    if (!falla) return gastar(ms), BUENA;
    if ("muere" in falla) return new Promise(() => avisarMuerte());
    if ("lanza" in falla) throw gastar(ms), new TypeError(falla.lanza);
    if ("responde" in falla) return gastar(ms), falla.responde;
    gastar(falla.codigo === "TIEMPO_AGOTADO" ? PLAZO_MS : ms);
    if (falla.caeMs) caidoHasta = reloj.ahora().getTime() + falla.caeMs;
    throw new ErrorIa(falla.codigo);
  };

  const proveedor: Proveedor = {
    nombre: "falso",
    modelo: "modelo-falso",
    costoMaximo: () => 0,
    async pedir(peticion, senal) {
      peticiones.push(peticion.dato);
      maximoEnVuelo = Math.max(maximoEnVuelo, ++enVuelo);
      try {
        await Promise.resolve();
        const texto = await responder(peticion, senal);
        return { respuesta: { terminada: true, texto }, medida: { costo: 0, duracionMs: 1 } };
      } finally {
        enVuelo -= 1;
      }
    },
  };

  const dependencias = (contador: ContadorGasto): Dependencias => ({
    proveedor,
    contador,
    temas: crearTemas(["servicio"]),
    persona: { alias: ["Evaristo Monteluna"], cuentas: ["cuenta_ejemplo"] },
    ahora: () => reloj.ahora().getTime(),
  });
  const suelto = () => crearContadorEnMemoria({ gasto: 0 });

  const preparar: PrepararCliente = async (cliente) => {
    if (o.preparaConError) throw o.preparaConError();
    if (o.noPrepara?.includes(cliente)) throw new Error("llave-que-no-abre");
    if (o.sinConfigurar?.includes(cliente)) return null;
    return {
      clasificador: dependencias(o.contador?.(cliente) ?? suelto()),
      sello: `sello de ${cliente}`,
      abrir: async (tomada) =>
        o.abrir?.(cliente, tomada) ?? {
          estado: "abierta",
          mencion: { texto: String(tomada.sobre) },
          contexto: "no_aplica",
        },
    };
  };

  const cola = o.cola?.(memoria.cola) ?? memoria.cola;
  const nuevaTarea = () =>
    crearTareaClasificar({
      cola,
      preparar,
      sonda: crearSonda(crearClasificador(dependencias(suelto()))),
      reloj,
      registro: crearRegistro({ nivel: "debug", escribir: (linea) => lineas.push(linea) }),
      plazoModeloMs: PLAZO_MS,
      hayClave: o.hayClave,
    });

  let tarea = nuevaTarea();
  const senal = new AbortController().signal;

  /** Una vuelta, como la daría el ciclo. Si el proceso «muere», arranca otro sobre la misma cola. */
  const vuelta = async (conSenal = senal): Promise<void> => {
    const antes = reloj.ahora().getTime();
    const muerte = new Promise<"muerto">((resolver) => (avisarMuerte = () => resolver("muerto")));
    if ((await Promise.race([tarea(conSenal), muerte])) === "muerto") tarea = nuevaTarea();
    gastar(Math.max(0, antes + CADA_MS - reloj.ahora().getTime()));
  };

  const segundos = (fecha: Date) => (fecha.getTime() - inicio) / 1000;
  const transcurrido = () => segundos(reloj.ahora());

  /** Vueltas hasta que se cumpla, con un máximo de tiempo simulado. */
  const hasta = async (cumplido: () => boolean, maximoSegundos = 3_600): Promise<void> => {
    while (!cumplido()) {
      if (transcurrido() > maximoSegundos) throw new Error(`no se cumplió en ${maximoSegundos} s simulados`);
      await vuelta();
    }
  };

  /** Siembra con la hora de creación `n` segundos antes del inicio más `n`: a mayor `n`, más nueva. */
  const sembrar = (texto: string, n = 0, cliente = clientes[0] as string): string =>
    memoria.sembrar(cliente, {
      texto,
      creadaEn: new Date(inicio - 1_000_000 + n * 1000),
      venceEn: new Date(inicio + 72 * 3_600_000),
    });

  return {
    ...memoria,
    sembrar,
    vuelta,
    hasta,
    segundos,
    transcurrido,
    avanzar: gastar,
    lineas,
    peticiones,
    maximoEnVuelo: () => maximoEnVuelo,
    marcadas: (): readonly Fila[] => memoria.filas().filter((f) => f.motivo === "modelo_no_responde"),
  };
}
