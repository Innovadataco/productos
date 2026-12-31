/** La cola de análisis en memoria, con las mismas reglas que la de la base. */
import { randomUUID } from "node:crypto";
import type { Cierre, Cola, MencionTomada, Suelta, Toma } from "@/analisis/cola";
import { trasSonda, type Etiquetas } from "@/analisis/decidir";
import type { MotivoAnalisis } from "@/analisis/motivos";

export type Estado = "pendiente" | "clasificada" | "por_revisar" | "sin_texto";

export interface Fila {
  readonly id: string;
  readonly cliente: string;
  readonly texto: string;
  readonly creadaEn: Date;
  readonly venceEn: Date;
  readonly estado: Estado;
  readonly fallosPropios: number;
  readonly proximoEn: Date | null;
  readonly turnoId: string | null;
  readonly turnoVenceEn: Date | null;
  readonly motivo: MotivoAnalisis | null;
  readonly etiquetas: Etiquetas | null;
  /** Cuándo se cerró; para saber en qué orden salieron. */
  readonly cerradaEn: Date | null;
}

export interface Siembra {
  readonly texto: string;
  readonly creadaEn: Date;
  readonly venceEn: Date;
}

const SIN_TURNO = { turnoId: null, turnoVenceEn: null } as const;

function cambiosDe(cierre: Cierre, ahora: Date): Partial<Fila> {
  switch (cierre.tipo) {
    case "clasificada":
      return { estado: "clasificada", etiquetas: cierre.etiquetas, motivo: null, cerradaEn: ahora };
    case "por_revisar":
      return {
        estado: "por_revisar",
        motivo: cierre.motivo,
        cerradaEn: ahora,
        ...(cierre.fallosPropios === undefined ? {} : { fallosPropios: cierre.fallosPropios }),
      };
    case "sin_texto":
      return { estado: "sin_texto", motivo: null, cerradaEn: ahora };
    case "fallo":
      return { fallosPropios: cierre.fallosPropios, proximoEn: cierre.proximoEn, motivo: null };
  }
}

const ordenDeToma = (a: Fila, b: Fila) =>
  Number(a.fallosPropios > 0) - Number(b.fallosPropios > 0) || b.creadaEn.getTime() - a.creadaEn.getTime();

export function crearColaEnMemoria(clientes: readonly string[]) {
  const filas = new Map<string, Fila>();

  const poner = (fila: Fila, cambios: Partial<Fila>) => void filas.set(fila.id, Object.freeze({ ...fila, ...cambios }));
  const pendientes = (cliente: string) =>
    [...filas.values()].filter((f) => f.cliente === cliente && f.estado === "pendiente");
  const conTurno = (cliente: string, turnoId: string) => pendientes(cliente).find((f) => f.turnoId === turnoId);

  const sembrar = (cliente: string, { texto, creadaEn, venceEn }: Siembra): string => {
    const id = randomUUID();
    filas.set(id, {
      id, cliente, texto, creadaEn, venceEn, estado: "pendiente", fallosPropios: 0, proximoEn: null,
      ...SIN_TURNO, motivo: null, etiquetas: null, cerradaEn: null,
    });
    return id;
  };

  const cola: Cola = {
    clientes: async () => clientes,
    async barrerTurnosVencidos(cliente, ahora) {
      const vencidos = pendientes(cliente).filter((f) => f.turnoVenceEn !== null && f.turnoVenceEn <= ahora);
      for (const fila of vencidos) {
        const { mencion } = trasSonda(true, fila.fallosPropios, ahora);
        const cambios: Partial<Fila> =
          mencion.estado === "por_revisar"
            ? { estado: "por_revisar", motivo: mencion.motivo, fallosPropios: mencion.fallosPropios, cerradaEn: ahora }
            : { fallosPropios: mencion.fallosPropios, proximoEn: mencion.proximoEn };
        poner(fila, { ...cambios, ...SIN_TURNO });
      }
      return vencidos.length;
    },
    async tomar(cliente, { ahora, turnoMs }: Toma): Promise<MencionTomada | null> {
      const fila = pendientes(cliente)
        .filter((f) => f.turnoId === null && f.venceEn > ahora && (f.proximoEn === null || f.proximoEn <= ahora))
        .sort(ordenDeToma)[0];
      if (!fila) return null;
      const turnoId = randomUUID();
      poner(fila, { turnoId, turnoVenceEn: new Date(ahora.getTime() + turnoMs) });
      return { id: fila.id, turnoId, fallosPropios: fila.fallosPropios, sobre: fila.texto };
    },
    async cerrar(cliente, turnoId, cierre, ahora) {
      const fila = conTurno(cliente, turnoId);
      if (!fila || (fila.turnoVenceEn as Date) <= ahora || fila.venceEn <= ahora) return false;
      poner(fila, { ...cambiosDe(cierre, ahora), ...SIN_TURNO });
      return true;
    },
    async soltar(cliente, turnoId, { motivo }: Suelta) {
      const fila = conTurno(cliente, turnoId);
      if (!fila) return false;
      poner(fila, { ...SIN_TURNO, ...(motivo ? { motivo } : {}) });
      return true;
    },
    async marcarSinRespuesta(cliente, ahora) {
      const fila = pendientes(cliente).filter((f) => f.turnoId === null && f.venceEn > ahora).sort(ordenDeToma)[0];
      if (fila) poner(fila, { motivo: "modelo_no_responde" });
    },
    async limpiarSinRespuesta(cliente) {
      for (const fila of pendientes(cliente).filter((f) => f.motivo === "modelo_no_responde")) {
        poner(fila, { motivo: null });
      }
    },
  };

  return Object.freeze({
    cola: Object.freeze(cola),
    sembrar,
    fila: (id: string): Fila => filas.get(id) as Fila,
    filas: (): readonly Fila[] => [...filas.values()],
  });
}
