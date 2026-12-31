/** La entrada, o «Ahora» con sesión y cliente. Lo que se sabe de la sesión no pasa de aquí al navegador. */
import { GeistSans } from "geist/font/sans";
import { headers } from "next/headers";
import { estadoDeSesion, type EstadoDeSesion } from "@/acceso/sesion";
import { AhoraSinDatos } from "@/conexion/entrada/AhoraSinDatos";
import { EntradaConectada } from "@/conexion/entrada/EntradaConectada";
import { equipoDe } from "@/conexion/entrada/equipo";
import type { Inicio } from "@/pantallas/entrada/puertos";

export const dynamic = "force-dynamic";

type SinPasar = Extract<Inicio, { pagina: "raiz" }>["sesion"];

const comoEntra = ({ estado }: EstadoDeSesion): SinPasar => (estado === "abierta" ? "abierta_sin_cliente" : estado);

export default async function Raiz() {
  const cabeceras = await headers();
  // Una sola vez por carga: cada consulta renueva el uso de la sesión.
  const sesion = await estadoDeSesion(cabeceras.get("cookie"));
  const conCliente = sesion.estado === "abierta" && sesion.clienteId !== null;
  return (
    <div className={GeistSans.variable}>
      {conCliente ? (
        <AhoraSinDatos />
      ) : (
        <EntradaConectada
          inicio={{ pagina: "raiz", sesion: comoEntra(sesion) }}
          equipo={equipoDe(cabeceras.get("user-agent"))}
        />
      )}
    </div>
  );
}
