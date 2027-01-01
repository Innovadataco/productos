/** Lo que los casos de uso reciben inyectado. Nada de aquí lee el entorno ni abre la base. */
import type { ContadorCiclo } from "@/gasto/ciclo";
import type { DeUnCliente } from "@/lectura/entrada";
import type { Registro } from "@/registro/log";
import type { AjustesX } from "@/x/parametros";
import type { Secreto } from "@/x/secreto";
import type { AppX, CredencialesX, DependenciasX } from "@/x/transporte";
import type { AlmacenAgente, AlmacenWeb } from "./almacen";
import type { CifradorDePermiso } from "./cifrar-permiso";
import type { AjustesConexion } from "./tipos";

interface DepsComunes {
  /** Del cliente que se atiende, como el almacén. */
  readonly cifrador: CifradorDePermiso;
  readonly x: DependenciasX;
  readonly ajustesX?: Partial<AjustesX>;
  readonly nuevoId: () => string;
  readonly registro: Pick<Registro, "warn" | "error">;
}

export interface DepsAgente extends DepsComunes {
  readonly almacen: AlmacenAgente;
  /** `null`: faltan las llaves de la app y no se llama a X. */
  readonly app: CredencialesX | null;
  readonly ajustes: AjustesConexion;
}

export interface DepsRetiro extends DepsAgente {
  /** Comprobar un retiro se anota en el gasto. */
  readonly contador: ContadorCiclo & DeUnCliente;
}

export interface DepsIdentificar extends DepsRetiro {
  /** Sin él no se sabe contar el gasto: no se llama a X. */
  readonly diaDeCiclo: number | undefined;
}

export interface SesionDeConexion {
  readonly clienteId: string;
  /** El de la cookie: solo se usa para su huella. */
  readonly token: Secreto;
  /** `false`: la sesión se cerró, venció o ya es de otro cliente. */
  sigue(): Promise<boolean>;
}

/** Lo que basta para lo que decide una persona: sin cifrador ni llaves de la app. */
export interface DepsPersona {
  readonly almacen: AlmacenWeb;
  readonly sesion: SesionDeConexion;
}

export interface DepsWeb extends DepsComunes, DepsPersona {
  /** De la configuración, con la URL de retorno; `null` si falta. */
  readonly app: AppX | null;
  readonly diaDeCiclo: number | undefined;
}
