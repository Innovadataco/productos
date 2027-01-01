/**
 * Lo que la batería le pide a la fábrica, y los pasos comunes. Lo que las interfaces no dejan ver (la fila
 * entera, marcar dueña) lo da la fábrica.
 */
import { afterEach, beforeEach, expect } from "vitest";
import type { FilaVisible } from "@/conexion-x/tipos";
import type { AlmacenAgente, AlmacenWeb, Huellas, IntentoNuevo, PermisoCifrado, ResultadoDeRetiro } from "@/conexion-x/almacen";
import { SIN_CONSTANCIA, type Constancia } from "@/conexion-x/constancia";
import type { AlmacenBaja } from "@/conexion-x/baja";
import type { MotivoX } from "@/conexion-x/contrato";
import { AJUSTES_CONEXION, type AjustesConexion, type CuentaX, type EstadoFila } from "@/conexion-x/tipos";
import { PERMISOS, type Permiso } from "@/x/permisos";
import type { Sobre } from "@/cifrado/sobre";

/** La de producción más `ultima`, que en la base es `leerMostrada`. */
export type AlmacenWebDePrueba = AlmacenWeb & { ultima(): Promise<FilaVisible | null> };

/** Todas las columnas de `x_autorizacion`. */
export interface FilaCompleta {
  readonly id: string;
  readonly clienteId: string;
  readonly iniciadaPor: string;
  readonly creadaEn: Date;
  readonly estado: EstadoFila;
  readonly motivo: MotivoX | null;
  readonly permisoSobre: Sobre | null;
  readonly llaveVersion: number | null;
  readonly permisos: readonly Permiso[] | null;
  readonly accesoVenceEn: Date | null;
  readonly tokenVersion: number;
  readonly cuenta: CuentaX | null;
  readonly venceEn: Date | null;
  readonly confirmadaEn: Date | null;
  readonly turnoId: string | null;
  readonly turnoVenceEn: Date | null;
  readonly renovacionEnvios: number;
  readonly intentos: number;
  readonly proximoEn: Date | null;
  readonly retiroPedidoEn: Date | null;
  readonly permisoSobrante: boolean;
  readonly revisarEnX: boolean;
  /** Cuándo llegó el acceso que hay. */
  readonly accesoEmitidoEn: Date | null;
  /** Renovaciones seguidas que X contestó sin gastar el permiso, o que no se pudieron armar. */
  readonly renovacionRechazos: number;
  /** El turno de la última renovación guardada: repetir el guardado es éxito. */
  readonly turnoAplicado: string | null;
  /** Retiros que de verdad salieron desde que se pidió. */
  readonly retirosEnviados: number;
  /** Lo que X contestó al retiro de cada token y a la comprobación. */
  readonly constancia: Constancia;
}

export interface ClienteDePrueba {
  readonly id: string;
  readonly usuarios: readonly [string, string];
}

/**
 * `web()` y `agente()` dan en cada llamada una instancia NUEVA y, contra la base, con su propia conexión: así las
 * pruebas simultáneas compiten de verdad y no hacen cola en una sola.
 */
export interface EscenarioDeConexion {
  readonly clientes: readonly [ClienteDePrueba, ClienteDePrueba];
  /** `sesionViva` es lo que el guardado del canje pregunta antes de escribir; sin él, sí. */
  web(clienteId: string, usuarioId: string, sesionViva?: () => Promise<boolean>): AlmacenWebDePrueba;
  agente(clienteId: string): AlmacenAgente;
  /** Lo que la baja del cliente hace como migrador. */
  baja(clienteId: string): AlmacenBaja;
  /** En el orden en que se crearon. */
  volcar(clienteId: string): Promise<readonly FilaCompleta[]>;
  cuentaFija(clienteId: string): Promise<string | null>;
  marcarDuena(clienteId: string): Promise<void>;
  /** Deja esa cuenta como la fija, como hará el comando de IDC. */
  fijarCuenta(clienteId: string, cuentaXId: string): Promise<void>;
}

export type FabricaAlmacenDeConexion = (o: {
  readonly ahora: () => Date;
  readonly ajustes: AjustesConexion;
}) => Promise<EscenarioDeConexion>;

export const A = AJUSTES_CONEXION;
export const INICIO = new Date("2030-01-02T00:00:00.000Z");
export const CUENTA: CuentaX = { id: "1234567890", usuario: "cuenta_inventada", nombre: "Cuenta Inventada ñ 🙂" };
export const OTRA_CUENTA: CuentaX = { id: "99", usuario: "otra_inventada", nombre: "Otra" };

export const uuid = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
export const huellas = (n: number): Huellas => ({ state: Buffer.alloc(32, n), sesion: Buffer.alloc(32, n + 100) });
export const sobre = (marca: string): Sobre => ({ v: 1, kid: "v1", iv: "aXY=", tag: "dGFn", ct: marca });
export const intento = (n: number): IntentoNuevo => ({
  id: uuid(n),
  huellas: huellas(n),
  verificadorSobre: sobre(`ver${n}`),
  llaveVersion: 1,
});
export const permiso = (marca: string, accesoVenceEn = new Date(INICIO.getTime() + 7_200_000)): PermisoCifrado => ({
  sobre: sobre(marca),
  llaveVersion: 1,
  accesoVenceEn,
  permisos: PERMISOS,
});
/** Cómo puede terminar un retiro. `hecho`: X confirmó los dos y el acceso ya no sirve. */
export const RETIRO = Object.freeze({
  hecho: (en: Date): ResultadoDeRetiro => {
    const dicho = { en, estado: 200, error: null };
    return { clase: "intentado", salio: true, constancia: { renovacion: dicho, acceso: dicho, comprobacion: { en, estado: 401 } } };
  },
  no_confirmado: (): ResultadoDeRetiro => ({ clase: "intentado", salio: true, constancia: SIN_CONSTANCIA }),
  no_enviado: (): ResultadoDeRetiro => ({ clase: "intentado", salio: false, constancia: SIN_CONSTANCIA }),
  no_abre: (): ResultadoDeRetiro => ({ clase: "no_abre" }),
});
export type FinDeRetiro = keyof typeof RETIRO;
export const veinte = <T>(f: (n: number) => Promise<T>): Promise<T[]> =>
  Promise.all(Array.from({ length: 20 }, (_, n) => f(n)));

/** Las reglas que toda fila cumple siempre: los CHECK de la tabla. */
function exigirCoherencia(f: FilaCompleta): void {
  const terminal = f.estado === "por_retirar" || f.estado === "cerrada";
  const conPlazo = ["canjeando", "identificando", "por_confirmar"].includes(f.estado);
  expect(f.motivo !== null, "motivo").toBe(terminal);
  expect(f.permisoSobre === null, "sobre").toBe(f.estado === "canjeando" || f.estado === "cerrada");
  expect(f.venceEn !== null, "vence_en").toBe(conPlazo);
  expect(f.turnoId === null, "turno").toBe(f.turnoVenceEn === null);
  expect([0, 1, 2], "envíos").toContain(f.renovacionEnvios);
  if (conPlazo) expect(f.renovacionEnvios).toBe(0);
  if (f.estado === "vigente" && f.renovacionEnvios === 0) expect(f.turnoId).toBeNull();
  if (f.estado === "vigente" && f.renovacionEnvios === 2) expect(f.turnoId).not.toBeNull();
  if (f.estado === "cerrada") expect([f.turnoId, f.cuenta]).toEqual([null, null]);
  if (f.estado === "vigente") expect([f.cuenta, f.confirmadaEn]).not.toContain(null);
  if (f.estado === "por_retirar") expect(f.retiroPedidoEn).not.toBeNull();
}

export interface Montado extends EscenarioDeConexion {
  readonly a: ClienteDePrueba;
  readonly b: ClienteDePrueba;
  ahora(): Date;
  despuesDe(ms: number): Date;
  avanzar(ms: number): void;
  /** La web y el agente del cliente A, con quien empieza. */
  readonly web: EscenarioDeConexion["web"];
  readonly wa: AlmacenWebDePrueba;
  readonly ag: AlmacenAgente;
  /** Instancias nuevas del cliente A, para competir. */
  otraWeb(): AlmacenWebDePrueba;
  otroAgente(): AlmacenAgente;
  fila(n?: number): Promise<FilaCompleta>;
  canjeando(n: number): Promise<string>;
  identificando(n: number): Promise<string>;
  porConfirmar(n: number, cuenta?: CuentaX): Promise<string>;
  conectada(n: number): Promise<string>;
}

function pasos(e: EscenarioDeConexion, wa: AlmacenWebDePrueba, ag: AlmacenAgente, ahora: () => Date) {
  const canjeando = async (n: number) => {
    expect(await wa.guardarIntento(intento(n))).toBe("guardado");
    expect(await wa.tomarIntento(huellas(n), true)).toMatchObject({ id: uuid(n) });
    return uuid(n);
  };
  const identificando = async (n: number) => {
    const id = await canjeando(n);
    expect(await wa.guardarCanje(id, permiso(`p${n}`, new Date(ahora().getTime() + 7_200_000)))).toBe(true);
    return id;
  };
  const porConfirmar = async (n: number, cuenta = CUENTA) => {
    const id = await identificando(n);
    expect(await ag.tomarIdentificacion(uuid(9000 + n))).toMatchObject({ id });
    expect(await ag.guardarCuenta(uuid(9000 + n), cuenta)).toBe("por_confirmar");
    return id;
  };
  const conectada = async (n: number) => {
    const id = await porConfirmar(n);
    expect(await wa.confirmar(id)).toBe(true);
    return id;
  };
  return { canjeando, identificando, porConfirmar, conectada };
}

async function montar(fabrica: FabricaAlmacenDeConexion): Promise<Montado> {
  let reloj = INICIO;
  const e = await fabrica({ ahora: () => reloj, ajustes: A });
  const [a, b] = e.clientes;
  const wa = e.web(a.id, a.usuarios[0]);
  const ag = e.agente(a.id);
  const fila = async (n = -1) => {
    const f = (await e.volcar(a.id)).at(n);
    if (!f) throw new Error("no hay fila");
    return f;
  };
  const despuesDe = (ms: number) => new Date(reloj.getTime() + ms);
  const avanzar = (ms: number) => void (reloj = despuesDe(ms));
  const otraWeb = () => e.web(a.id, a.usuarios[0]);
  const otroAgente = () => e.agente(a.id);
  return { ...e, ...pasos(e, wa, ag, () => reloj), a, b, wa, ag, otraWeb, otroAgente, fila, despuesDe, avanzar, ahora: () => reloj };
}

/** Monta un escenario limpio por prueba y, al acabar, mira que todas las filas sigan siendo coherentes. */
export function usarEscenario(fabrica: FabricaAlmacenDeConexion): () => Montado {
  let m: Montado;
  beforeEach(async () => void (m = await montar(fabrica)));
  afterEach(async () => {
    for (const cliente of [m.a, m.b]) {
      const filas = await m.volcar(cliente.id);
      filas.forEach(exigirCoherencia);
      const abiertas = filas.filter((f) => !["por_retirar", "cerrada"].includes(f.estado));
      expect(abiertas.length, "una conexión por cliente").toBeLessThanOrEqual(1);
    }
  });
  return () => m;
}
