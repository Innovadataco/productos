/** La entrada, o «Ahora» con sesión y cliente. Lo que se sabe de la sesión no pasa de aquí al navegador. */
import { GeistSans } from "geist/font/sans";
import { headers } from "next/headers";
import { estadoDeSesion, type EstadoDeSesion } from "@/acceso/sesion";
import { abrirAhora } from "@/conexion/ahora/abrir";
import { AhoraConectada } from "@/conexion/ahora/AhoraConectada";
import { EntradaConectada } from "@/conexion/entrada/EntradaConectada";
import { equipoDe } from "@/conexion/entrada/equipo";
import type { Inicio } from "@/pantallas/entrada/puertos";

export const dynamic = "force-dynamic";

type SinPasar = Extract<Inicio, { pagina: "raiz" }>["sesion"];

const comoEntra = ({ estado }: EstadoDeSesion): SinPasar => (estado === "abierta" ? "abierta_sin_cliente" : estado);

export default async function Raiz() {
  const cabeceras = await headers();
  const cookies = cabeceras.get("cookie");
  const sesion = await estadoDeSesion(cookies);
  const conCliente = sesion.estado === "abierta" && sesion.clienteId !== null;
  const ahora = conCliente ? await abrirAhora(cookies) : null;
  const entra = ahora ? "ninguna" : comoEntra(sesion);
  return (
    <div className={GeistSans.variable}>
      {ahora?.tipo === "abierta" ? (
        <AhoraConectada inicial={ahora.inicial} />
      ) : (
        <EntradaConectada inicio={{ pagina: "raiz", sesion: entra }} equipo={equipoDe(cabeceras.get("user-agent"))} />
      )}
    </div>
  );
}
