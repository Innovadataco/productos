/**
 * Base simulada para las pruebas de acceso: contesta a las funciones de E1-PR1b §5 y del 1a con la forma que entrega
 * Prisma (bytea como Buffer, bigint como BigInt, timestamptz como Date, y el rechazo como P2010 con `meta.code`).
 * No es la base: guarda lo mínimo para seguir un recorrido. Lo que de verdad garantiza el SQL se prueba en integración.
 */
import { randomBytes } from "node:crypto";
import { Prisma } from "@prisma/client";

export const errorDePrisma = (sqlstate: string, mensaje = "rechazado") =>
  new Prisma.PrismaClientKnownRequestError(`Raw query failed. Code: \`${sqlstate}\`. Message: \`${mensaje}\``, {
    code: "P2010",
    clientVersion: "5.22.0",
    meta: { code: sqlstate, message: mensaje },
  });

export const rechazo = () => errorDePrisma("V1001");

type Enlace = { huella: Buffer; usuario: string; venceEn: number; cerrado: boolean };
type Llave = { credencial: Buffer; clavePublica: Buffer; identificador: Buffer; contador: number; rpId: string; usuario: string };
type Sesion = { huella: Buffer; usuario: string; cliente: string | null; venceEn: Date; inactiva: boolean };
export type Anotado = { operacion: unknown; motivo: unknown; credencial: unknown; enlace: unknown };
export type Llamada = { funcion: string; valores: unknown[] };

/** `antes`: falla sin hacer nada. `despues`: hace y confirma, pero la confirmación no llega. */
export type Averia = Readonly<{ funcion: string; cuando: "antes" | "despues"; error?: unknown }>;

const MINUTO = 60_000;

export function crearBaseDeAcceso() {
  const enlaces: Enlace[] = [];
  const llaves: Llave[] = [];
  const sesiones: Sesion[] = [];
  const retos = new Set<string>();
  const anotados: Anotado[] = [];
  const llamadas: Llamada[] = [];
  const clientes = new Map<string, Array<{ id: string; nombre: string }>>();
  const averias: Averia[] = [];
  const esperas = new Map<string, Array<Promise<void>>>();

  const enlaceVivo = (huella: Buffer) =>
    enlaces.find((e) => e.huella.equals(huella) && !e.cerrado && e.venceEn > Date.now());
  const sesionViva = (huella: Buffer) =>
    sesiones.find((s) => s.huella.equals(huella) && !s.inactiva && s.venceEn.getTime() > Date.now());

  function gastarReto(reto: Buffer, vence: Date) {
    if (vence.getTime() <= Date.now() || retos.has(reto.toString("hex"))) throw rechazo();
    retos.add(reto.toString("hex"));
  }

  function abrir(usuario: string, huella: Buffer, vidaMin: number) {
    const venceEn = new Date(Date.now() + vidaMin * MINUTO);
    sesiones.push({ huella, usuario, cliente: null, venceEn, inactiva: false });
    return [{ vence: venceEn }];
  }

  const funciones: Record<string, (v: any[]) => unknown[]> = {
    vs010_enlace_mirar: ([huella, rpId]) => {
      const enlace = enlaceVivo(huella);
      if (!enlace) return [];
      const suyas = llaves.filter((l) => l.usuario === enlace.usuario);
      return [
        {
          identificador: suyas[0]?.identificador ?? null,
          excluidas: suyas.filter((l) => l.rpId === rpId).map((l) => l.credencial),
        },
      ];
    },
    vs010_registro_completar: ([huella, reto, retoVence, credencial, clavePublica, , contador, identificador, rpId, , , sesion, vida]) => {
      const enlace = enlaceVivo(huella);
      if (!enlace || llaves.some((l) => l.credencial.equals(credencial))) throw rechazo();
      gastarReto(reto, retoVence);
      enlace.cerrado = true;
      llaves.push({ credencial, clavePublica, identificador, contador: Number(contador), rpId, usuario: enlace.usuario });
      return abrir(enlace.usuario, sesion, vida);
    },
    vs010_llave_leer: ([credencial, rpId]) => {
      const llave = llaves.find((l) => l.credencial.equals(credencial) && l.rpId === rpId);
      return llave
        ? [{ clave_publica: llave.clavePublica, contador: BigInt(llave.contador), identificador: llave.identificador }]
        : [];
    },
    vs010_entrada_completar: ([credencial, rpId, reto, retoVence, contador, sesion, vida]) => {
      const llave = llaves.find((l) => l.credencial.equals(credencial) && l.rpId === rpId);
      if (!llave) throw rechazo();
      gastarReto(reto, retoVence);
      llave.contador = Number(contador);
      return abrir(llave.usuario, sesion, vida);
    },
    vs010_intento_anotar: ([operacion, motivo, credencial, enlace]) => {
      anotados.push({ operacion, motivo, credencial, enlace });
      return [{ hecho: true }];
    },
    vs010_cuenta_purgar: () => [{ borradas: 0 }],
    vs010_sesion_validar: ([huella]) => {
      const inactiva = sesiones.find((s) => s.huella.equals(huella) && s.inactiva);
      if (inactiva) return [{ motivo: "inactividad", usuario: null, cliente: null, vence: null }];
      const s = sesionViva(huella);
      return s ? [{ motivo: null, usuario: s.usuario, cliente: s.cliente, vence: s.venceEn }] : [];
    },
    vs010_sesion_fijar_cliente: ([huella, nueva, cliente]) => {
      const s = sesionViva(huella);
      if (!s || !(clientes.get(s.usuario) ?? []).some((c) => c.id === cliente)) return [{ hecho: false }];
      sesiones.splice(sesiones.indexOf(s), 1, { ...s, huella: nueva, cliente });
      return [{ hecho: true }];
    },
    vs010_sesion_cerrar: ([huella]) => {
      const s = sesionViva(huella);
      if (s) sesiones.splice(sesiones.indexOf(s), 1);
      return [{ hecho: Boolean(s) }];
    },
    vs010_sesion_clientes: ([huella]) => {
      const s = sesionViva(huella);
      return s ? (clientes.get(s.usuario) ?? []).map((c) => ({ id: c.id, nombre: c.nombre })) : [];
    },
  };

  async function $queryRaw(partes: TemplateStringsArray, ...valores: unknown[]): Promise<unknown> {
    const funcion = /public\.(vs010_[a-z_]+)\(/.exec(partes.join("?"))?.[1] ?? "";
    llamadas.push({ funcion, valores });
    await esperas.get(funcion)?.shift();
    const averia = averias.find((a) => a.funcion === funcion);
    if (averia) averias.splice(averias.indexOf(averia), 1);
    const error = averia && (averia.error ?? errorDePrisma("08006", "conexión perdida"));
    if (averia?.cuando === "antes") throw error;
    const hacer = funciones[funcion];
    if (!hacer) throw new Error(`consulta sin función simulada: ${partes.join("?")}`);
    const filas = hacer(valores);
    if (averia?.cuando === "despues") throw error;
    return filas;
  }

  return {
    db: { $queryRaw },
    enlaces,
    llaves,
    sesiones,
    anotados,
    llamadas,
    clientes,
    averiar: (averia: Averia) => void averias.push(averia),
    /** La próxima llamada a `funcion` espera hasta que se llame a la función devuelta. */
    retener(funcion: string): () => void {
      let soltar!: () => void;
      const espera = new Promise<void>((resolver) => (soltar = resolver));
      esperas.set(funcion, [...(esperas.get(funcion) ?? []), espera]);
      return soltar;
    },
    crearEnlace(huella: Buffer, usuario: string = randomBytes(8).toString("hex"), minutos = 30): Enlace {
      const enlace = { huella, usuario, venceEn: Date.now() + minutos * MINUTO, cerrado: false };
      enlaces.push(enlace);
      return enlace;
    },
    funciones: () => llamadas.map((l) => l.funcion),
  };
}

export type BaseDeAcceso = ReturnType<typeof crearBaseDeAcceso>;
