/** Un cliente inventado completo: X de mentira, almacén, contador, pausa y llave. Todo en memoria. */
import { randomBytes, randomUUID } from "node:crypto";
import { generarLlaveCliente } from "@/cifrado/llave-cliente";
import type { Llavero } from "@/cifrado/llavero";
import type { Almacen } from "@/lectura/almacen";
import type { AjustesLectura } from "@/lectura/tipos";
import { abrirCifradorDeCliente } from "@/lectura/cifrar-publicacion";
import { leerCliente, type DepsCliente } from "@/lectura/leer-cliente";
import { sellarPermiso, type PiezaPermiso } from "@/lectura/permiso";
import { crearRegistro } from "@/registro/log";
import { Secreto } from "@/x/secreto";
import { montarCiclo, type OpcionesMontaje } from "../../gasto/apoyo/montaje";
import { dependencias } from "../../x/apoyo/x-simulado";
import { AJUSTES, DIA } from "./ajustes";
import { crearAlmacenMemoria } from "./almacen-memoria";
import { crearXCronologia, type Cronologias, type Entrada } from "./x-cronologia";

export const TOKEN = "token-inventado-secreto";
export const SENUELO = "señuelo inventado";
export const CLIENTE = "11111111-1111-4111-8111-111111111111";

// Las pruebas de las fuentes miran sus peticiones: las relecturas las enciende quien las prueba.
const SIN_RELECTURAS = { relecturaPropiasDias: 0, relecturaHoraAtrasMaxHoras: 0 };
export const CON_RELECTURAS = { relecturaPropiasDias: 8, relecturaHoraAtrasMaxHoras: 24 };

export interface Opciones extends OpcionesMontaje {
  readonly datos?: Partial<Cronologias>;
  readonly dueno?: boolean;
  readonly lectura?: Partial<AjustesLectura>;
}

/** `n` entradas, de id `desde + 1` en adelante, creadas en la última hora antes de `ahora`. */
export function entradas(n: number, desde: number, ahora: Date, autorId = "200"): Entrada[] {
  return Array.from({ length: n }, (_, i) => ({
    id: String(desde + i + 1),
    autorId,
    creadaEn: new Date(ahora.getTime() - 3_600_000 + i),
    texto: `${SENUELO} ${desde + i + 1}`,
  }));
}

function permisoDe(dueno: boolean) {
  const permiso = (version: string) =>
    sellarPermiso({ token: new Secreto(`${TOKEN}-${version}`), cuenta: { id: "7", esDuenoDeLaApp: dueno }, version });
  const pedidos: string[] = [];
  let actual: string | null = "1";
  let renueva = true;
  const pieza: PiezaPermiso = {
    clienteId: CLIENTE,
    obtener: async () => (actual === null ? null : permiso(actual)),
    renovar: async (rechazada) => {
      pedidos.push(rechazada);
      if (!renueva) return null;
      actual = String(Number(rechazada) + 1);
      return permiso(actual);
    },
  };
  return { pieza, pedidos, quitar: () => void (actual = null), noRenovar: () => void (renueva = false) };
}

export function montarCliente(o: Opciones = {}) {
  const ciclo = montarCiclo(o);
  const datos: Cronologias = {
    menciones: entradas(3, 1_000, ciclo.ahora()),
    propias: entradas(2, 2_000, ciclo.ahora(), "7"),
    ...o.datos,
  };
  const x = crearXCronologia(datos);
  const memoria = crearAlmacenMemoria({ ahora: ciclo.ahora, turnoMs: 300_000, clienteId: CLIENTE, ciclo: ciclo.deps.repositorio });
  const llavero: Llavero = { activa: "v1", claves: new Map([["v1", randomBytes(32)]]) };
  const { sobre } = generarLlaveCliente(CLIENTE, 1, llavero);
  const cifrador = abrirCifradorDeCliente({ clienteId: CLIENTE, version: 1, sobre, llavero });
  const permiso = permisoDe(o.dueno ?? true);
  const lineas: string[] = [];
  const registro = crearRegistro({ nivel: "debug", escribir: (l) => lineas.push(l) });
  const deps = (almacen: Almacen = memoria.almacen): DepsCliente => ({
    almacen,
    permiso: permiso.pieza,
    ciclo: { ...ciclo.deps, registro, contador: { ...ciclo.deps.contador, clienteId: CLIENTE } },
    cifrador,
    ajustes: { ...AJUSTES, ...SIN_RELECTURAS, ...o.lectura },
    x: { dependencias: dependencias(x.fetch, { ahora: ciclo.ahora }).d },
    nuevoId: randomUUID,
  });
  const leer = (almacen?: Almacen) => leerCliente(deps(almacen));
  const leerCon = (d: DepsCliente) => leerCliente(d);
  const ids = async (origen?: "propia" | "mencion") =>
    (await memoria.volcar()).filas.filter((f) => !origen || f.origen === origen).map((f) => f.xId).sort();
  const pasarDias = (n: number) => ciclo.avanzar((n * DIA) / 60_000);
  return { ciclo, x, memoria, datos, permiso, cifrador, lineas, deps, leer, leerCon, ids, pasarDias };
}
