/** Vitrina de la esfera (solo con VIGIA_VITRINA=1): /vitrina/esfera?estado=calma|alerta|pensando&quieta=1. Sin datos. */
import { GeistSans } from "geist/font/sans";
import Link from "next/link";
import { Esfera } from "@/pantallas/esfera/Esfera";
import { ESTADOS_ESFERA, type EstadoEsfera } from "@/pantallas/esfera/tipos";
import { estadoDeVitrina, quietaDeVitrina } from "./estado-de-vitrina";
import estilos from "./vitrina.module.css";

const TEXTOS: Readonly<Record<EstadoEsfera, { readonly dicho: string; readonly boton: string }>> = {
  calma: { dicho: "En calma", boton: "Calma" },
  alerta: { dicho: "En alerta", boton: "Alerta" },
  pensando: { dicho: "Pensando", boton: "Pensar" },
};

interface Props {
  readonly searchParams: Promise<{ readonly estado?: string | string[]; readonly quieta?: string | string[] }>;
}

const consulta = (estado: EstadoEsfera, quieta: boolean) => ({ query: quieta ? { estado, quieta: "1" } : { estado } });

export default async function VitrinaEsfera({ searchParams }: Props) {
  const parametros = await searchParams;
  const estado = estadoDeVitrina(parametros.estado);
  const quieta = quietaDeVitrina(parametros.quieta);
  return (
    <div className={`${GeistSans.variable} ${estilos.contenedor}`}>
      <Esfera estado={estado} quieta={quieta} />
      <main className={estilos.principal}>
        <h1>Esfera de Vigía</h1>
        <p role="status">{TEXTOS[estado].dicho}</p>
        <nav aria-label="Estados de la esfera" className={estilos.estados}>
          {ESTADOS_ESFERA.map((opcion) => (
            <Link
              key={opcion}
              href={consulta(opcion, quieta)}
              aria-current={opcion === estado ? "true" : undefined}
              className={estilos.boton}
            >
              {TEXTOS[opcion].boton}
            </Link>
          ))}
        </nav>
        <Link href={consulta(estado, !quieta)} className={estilos.boton}>
          {quieta ? "Seguir animación" : "Pausar animación"}
        </Link>
      </main>
    </div>
  );
}
