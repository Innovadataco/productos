/** Los cuerpos del puerto y los del contrato son los mismos. Lo exige `npm run typecheck`, no la ejecución. */
import { describe, expect, test } from "vitest";
import type * as c from "@/acceso/contrato";
import type { CuerpoCliente } from "@/conexion/entrada/cuerpo-cliente";
import type { Equipo } from "@/pantallas/entrada/contrato";
import type { ServicioEntrada } from "@/pantallas/entrada/puertos";

type Igual<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
/** Una forma por estado. Las opciones pasan sin mirarse: el puerto las ve como `object`. */
type Formas<C> = C extends { estado: infer E }
  ? E extends string
    ? { estado: E } & (C extends { opciones: object } ? { opciones: object } : unknown)
    : never
  : never;
type Plano<C> = C extends unknown ? { [K in keyof C]: C[K] } : never;
type DelPuerto<M extends keyof ServicioEntrada> = Extract<Awaited<ReturnType<ServicioEntrada[M]>>, { ok: true }>;
type Mismo<M extends keyof ServicioEntrada, C> = Igual<Plano<Formas<DelPuerto<M>>>, Plano<Formas<C>>>;

const IGUALES: readonly true[] = [
  true satisfies Mismo<"mirarEnlace", c.CuerpoMirarEnlace>,
  true satisfies Mismo<"empezarRegistro", c.CuerpoEmpezarRegistro>,
  true satisfies Mismo<"terminarRegistro", c.CuerpoTerminarRegistro>,
  true satisfies Mismo<"empezarEntrada", c.CuerpoEmpezarEntrada>,
  true satisfies Mismo<"terminarEntrada", c.CuerpoTerminarEntrada>,
  true satisfies Mismo<"elegirCliente", CuerpoCliente>,
  true satisfies Mismo<"salir", c.CuerpoSalir>,
  true satisfies Igual<Equipo, c.Equipo>,
];

describe("tipos del contrato", () => {
  test("un cuerpo por paso y el equipo", () => {
    expect(IGUALES).toHaveLength(8);
  });
});
