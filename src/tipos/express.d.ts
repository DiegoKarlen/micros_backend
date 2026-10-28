import type { RolMembresia } from '../generated/prisma/enums';

export type MembresiaVigente = {
  empresaId: string;
  razonSocial: string;
  pais: string;
  zonaHoraria: string;
  roles: RolMembresia[];
};

export type UsuarioAutenticado = {
  id: string;
  nombre: string;
  apellido: string;
  email: string;
  telefono: string | null;
  esAdminSistema: boolean;
  tokenVersion: number;
  membresias: MembresiaVigente[];
};

export type EmpresaActiva = {
  id: string;
  pais: string;
  // "Hoy" de la empresa (recorridos del día, ausencias, historial)
  zonaHoraria: string;
  // vacío para el admin del sistema que entra a una empresa sin tener membresía
  roles: RolMembresia[];
};

declare global {
  namespace Express {
    interface Request {
      idSolicitud?: string;
      usuario?: UsuarioAutenticado;
      empresaActiva?: EmpresaActiva;
    }
  }
}
