/**
 * E6: lo que el contrato no deja decir. Cada `@ts-expect-error` es un candado: si el tipo se abre, la marca queda sin
 * error y `npm run typecheck` falla. En ejecución estas pruebas solo confirman que el archivo se cargó.
 */
import { describe, expect, test } from "vitest";
import type { EstadoEntrada } from "@/pantallas/entrada/contrato";

/** Lo que hará el 3b: el servidor dice «inactividad» o nada. */
const cerradaPorElServidor = (motivo: "inactividad" | undefined): EstadoEntrada => ({
  tipo: "sesion_cerrada",
  motivo,
  esperando: false,
});

const PROHIBIDOS: readonly EstadoEntrada[] = [
  // @ts-expect-error un enlace que no sirve no dice por qué
  { tipo: "enlace_no_sirve", motivo: "inactividad" },
  // @ts-expect-error una entrada fallida no dice por qué
  { tipo: "entrada_fallida", esperando: false, motivo: "inactividad" },
  // @ts-expect-error no existe el motivo «otro»: es no traer motivo
  { tipo: "sesion_cerrada", esperando: false, motivo: "otro" },
  // @ts-expect-error la pantalla no dice que hubo una baja
  { tipo: "sesion_cerrada", esperando: false, motivo: "baja" },
  // @ts-expect-error la pantalla no dice que se revocó una llave
  { tipo: "sesion_cerrada", esperando: false, motivo: "revocada" },
  // @ts-expect-error «sigue leyendo» solo cabe con inactividad
  { tipo: "sesion_cerrada", esperando: false, leyendo: true },
  // @ts-expect-error «celular perdido» no hace nada, así que no espera nada
  { tipo: "celular_perdido", esperando: true },
  // @ts-expect-error «Entrar» después de registrar también puede esperar: hay que decir si espera
  { tipo: "registrado" },
  // @ts-expect-error reintentar sin conexión también espera
  { tipo: "sin_conexion" },
  // @ts-expect-error salir también puede esperar: hay que decir si espera
  { tipo: "sin_cliente" },
  // @ts-expect-error la pantalla no dice cuántos ni cuáles clientes hay
  { tipo: "varios_clientes", esperando: false, clientes: [] },
  // @ts-expect-error el registro incierto no dice por qué
  { tipo: "registro_incierto", esperando: false, motivo: "inactividad" },
  // @ts-expect-error «dentro» no abre ninguna ventana
  { tipo: "dentro", ventanaAbierta: true },
  // @ts-expect-error sin código no hay nada que esperar
  { tipo: "enlace_sin_codigo", esperando: true },
];

describe("contrato de la entrada", () => {
  test("acepta el motivo tal como lo entregará el servidor", () => {
    expect(cerradaPorElServidor("inactividad")).toHaveProperty("motivo", "inactividad");
    expect(cerradaPorElServidor(undefined).tipo).toBe("sesion_cerrada");
  });

  test("los estados prohibidos están marcados uno por uno", () => {
    expect(PROHIBIDOS).toHaveLength(14);
  });
});
