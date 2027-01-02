/** El almacén de la web en memoria: lo que ese rol puede hacer con las filas de su cliente. */
import { SIN_CONSTANCIA } from "@/conexion-x/constancia";
import type { Huellas, IntentoNuevo, PermisoCifrado } from "@/conexion-x/almacen";
import { motivoDeRechazo, motivoPermitido, vencida } from "@/conexion-x/transiciones";
import type { FilaVisible } from "@/conexion-x/tipos";
import { exigirPermisos, type BaseMemoria, type IntentoGuardado } from "./base-memoria";
import type { FilaCompleta } from "./escenario";
import type { AlmacenWebDePrueba } from "./escenario";

const HORA = 3_600_000;

function canjeNuevo(i: IntentoGuardado, b: BaseMemoria): FilaCompleta {
  return {
    id: i.id, clienteId: i.clienteId, iniciadaPor: i.usuarioId, creadaEn: b.ahora(), estado: "canjeando",
    motivo: null, permisoSobre: null, llaveVersion: null, permisos: null, accesoVenceEn: null, tokenVersion: 1,
    cuenta: null, venceEn: new Date(b.ahora().getTime() + b.ajustes.canjeMs), confirmadaEn: null, turnoId: null,
    turnoVenceEn: null, renovacionEnvios: 0, intentos: 0, proximoEn: null, retiroPedidoEn: null,
    permisoSobrante: false, revisarEnX: false, accesoEmitidoEn: null, renovacionRechazos: 0, turnoAplicado: null,
    retirosEnviados: 0, constancia: SIN_CONSTANCIA,
  };
}

const visible = (f: FilaCompleta): FilaVisible => ({
  id: f.id, estado: f.estado, motivo: f.motivo, iniciadaPor: f.iniciadaPor, creadaEn: f.creadaEn,
  venceEn: f.venceEn, confirmadaEn: f.confirmadaEn, cuenta: f.cuenta, revisarEnX: f.revisarEnX,
});

function intentos(b: BaseMemoria, clienteId: string, usuarioId: string) {
  const guardarIntento = async (n: IntentoNuevo) => {
    b.apartar("web", clienteId);
    const abierta = b.abierta(clienteId);
    if (abierta) {
      if (abierta.estado === "vigente") return "ya_conectada";
      return abierta.estado === "por_confirmar" ? "por_confirmar" : "comprobando";
    }
    for (const [clave, i] of b.intentos) if (i.clienteId === clienteId && i.usuarioId === usuarioId) b.intentos.delete(clave);
    const desde = b.ahora().getTime() - HORA;
    const recientes = b.deCliente(clienteId).filter((f) => f.creadaEn.getTime() > desde);
    const vivos = [...b.intentos.values()].filter((i) => i.clienteId === clienteId && !vencida(i.venceEn, b.ahora()));
    if (recientes.length + vivos.length >= b.ajustes.canjesPorHora) return "demasiados";
    const venceEn = new Date(b.ahora().getTime() + b.ajustes.intentoMs);
    b.intentos.set(n.id, { ...n, clienteId, usuarioId, venceEn });
    return "guardado";
  };

  const tomarIntento = async (h: Huellas, abrirCanje: boolean) => {
    const i = [...b.intentos.values()].find(
      (x) =>
        x.clienteId === clienteId &&
        x.usuarioId === usuarioId &&
        x.huellas.state.equals(h.state) &&
        x.huellas.sesion.equals(h.sesion) &&
        !vencida(x.venceEn, b.ahora()),
    );
    if (!i) return null;
    b.intentos.delete(i.id);
    const tomado = { id: i.id, verificadorSobre: i.verificadorSobre, llaveVersion: i.llaveVersion };
    if (!abrirCanje) return tomado;
    b.apartar("web", clienteId);
    if (b.abierta(clienteId)) return "ocupada";
    b.insertar(canjeNuevo(i, b));
    return tomado;
  };
  return { guardarIntento, tomarIntento };
}

export function crearAlmacenWebMemoria(
  b: BaseMemoria,
  clienteId: string,
  usuarioId: string,
  sesionViva: () => Promise<boolean> = async () => true,
): AlmacenWebDePrueba {
  const propia = (id: string) => b.deCliente(clienteId).find((f) => f.id === id);
  const canjeDe = (id: string) => {
    const f = propia(id);
    return f && f.estado === "canjeando" && f.iniciadaPor === usuarioId ? f : undefined;
  };

  const guardarCanje = async (id: string, p: PermisoCifrado) => {
    exigirPermisos(p);
    const ya = propia(id);
    if (ya?.iniciadaPor === usuarioId && ya.estado !== "canjeando" && ya.estado !== "cerrada") return true;
    const f = canjeDe(id);
    if (!f || !(await sesionViva()) || vencida(f.venceEn, b.ahora())) return false;
    b.cambiar("web", f, {
      estado: "identificando", permisoSobre: p.sobre, llaveVersion: p.llaveVersion, permisos: p.permisos,
      accesoVenceEn: p.accesoVenceEn, accesoEmitidoEn: b.ahora(), venceEn: new Date(b.ahora().getTime() + b.ajustes.identificarMs),
    });
    return true;
  };

  const confirmar = async (id: string) => {
    const f = propia(id);
    if (!f || f.estado !== "por_confirmar" || f.iniciadaPor !== usuarioId) return false;
    if (!f.cuenta || vencida(f.venceEn, b.ahora())) return false;
    const fija = b.cuentas.get(clienteId);
    if (fija && fija.cuentaXId !== f.cuenta.id) return false;
    if (!fija) b.cuentas.set(clienteId, { cuentaXId: f.cuenta.id, esDuena: false });
    b.cambiar("web", f, { estado: "vigente", venceEn: null, confirmadaEn: b.ahora() });
    return true;
  };

  const rechazar = async (id: string) => {
    const f = propia(id);
    const motivo = f?.iniciadaPor === usuarioId ? motivoDeRechazo(f.estado) : null;
    if (!f || !motivo) return false;
    b.cambiar("web", f, { estado: "por_retirar", motivo });
    return true;
  };

  return {
    clienteId,
    rechazar,
    ...intentos(b, clienteId, usuarioId),
    guardarCanje,
    confirmar,
    cerrarCanje: async (id, c) => {
      const f = canjeDe(id);
      if (f) b.cerrar("web", f, c.motivo, c.revisarEnX);
    },
    pedirRetiro: async (id, motivo) => {
      const f = propia(id);
      if (!f || !motivoPermitido("web", f.estado, "por_retirar", motivo)) return false;
      b.cambiar("web", f, { estado: "por_retirar", motivo });
      return true;
    },
    estadoDe: async (id) => propia(id)?.estado ?? null,
    ultima: async () => {
      // El orden de inserción es el `orden` de la base.
      const filas = b.deCliente(clienteId);
      const f = filas.find((x) => !["por_retirar", "cerrada"].includes(x.estado))
        ?? filas.findLast((x) => x.estado === "por_retirar") ?? filas.at(-1);
      // Solo hay una abierta por cliente: el orden de creación es el de confirmación.
      const desde = Math.max(0, filas.findLastIndex((x) => x.confirmadaEn !== null));
      const revisarEnX = filas.slice(desde).some((x) => x.revisarEnX);
      return f ? { ...visible(f), revisarEnX } : null;
    },
  };
}
