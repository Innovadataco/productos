/** El escenario en memoria que pide la batería: dos clientes inventados sobre la misma «base». */
import type { AlmacenBaja } from "@/conexion-x/baja";
import type { BaseMemoria } from "./base-memoria";
import { crearAlmacenAgenteMemoria } from "./almacen-agente-memoria";
import { crearAlmacenWebMemoria } from "./almacen-web-memoria";
import { crearBase } from "./base-memoria";
import { uuid, type EscenarioDeConexion, type FabricaAlmacenDeConexion } from "./escenario";

/** Como el migrador en la base: corta toda conexión del cliente y la deja para retirar ya. */
function crearAlmacenBajaMemoria(b: BaseMemoria, clienteId: string): AlmacenBaja {
  return {
    cortar: async () => {
      const vivas = b.deCliente(clienteId).filter((f) => f.estado !== "cerrada");
      for (const [clave, i] of b.intentos) if (i.clienteId === clienteId) b.intentos.delete(clave);
      for (const f of vivas) {
        if (f.estado === "canjeando") b.cerrar("migrador", f, "baja", true);
        else if (f.estado === "por_retirar") b.cambiar("migrador", f, { proximoEn: null });
        else if (f.estado !== "cerrada") b.cambiar("migrador", f, { estado: "por_retirar", motivo: "baja" });
      }
      return vivas.map((f) => f.id);
    },
    estado: async (ids) => {
      const filas = b.deCliente(clienteId).filter((f) => ids.includes(f.id));
      const porRetirar = filas.filter((f) => f.estado === "por_retirar");
      return {
        porRetirar: porRetirar.length,
        ocupadas: porRetirar.filter((f) => f.turnoVenceEn !== null && f.turnoVenceEn > b.ahora()).length,
        revisarEnX: filas.some((f) => f.estado === "cerrada" && f.revisarEnX),
      };
    },
  };
}

export function crearEscenarioMemoria(o: Parameters<FabricaAlmacenDeConexion>[0]): EscenarioDeConexion {
  const b = crearBase(o.ahora, o.ajustes);
  const cliente = (n: number) => ({ id: uuid(500 + n), usuarios: [uuid(600 + n), uuid(700 + n)] as const });
  return {
    clientes: [cliente(1), cliente(2)],
    web: (clienteId, usuarioId, sesionViva) => crearAlmacenWebMemoria(b, clienteId, usuarioId, sesionViva),
    agente: (clienteId) => crearAlmacenAgenteMemoria(b, clienteId),
    baja: (clienteId) => crearAlmacenBajaMemoria(b, clienteId),
    volcar: async (clienteId) => b.deCliente(clienteId),
    cuentaFija: async (clienteId) => b.cuentas.get(clienteId)?.cuentaXId ?? null,
    fijarCuenta: async (clienteId, cuentaXId) => void b.cuentas.set(clienteId, { cuentaXId, esDuena: false }),
    marcarDuena: async (clienteId) => {
      const cuenta = b.cuentas.get(clienteId);
      if (cuenta) b.cuentas.set(clienteId, { ...cuenta, esDuena: true });
    },
  };
}
