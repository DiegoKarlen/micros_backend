import type { RegisterDeviceRequest } from '@micros/shared';
import type { Clock } from '../lib/clock';
import type { DeviceRepository } from '../repositories/device.repository';
import type { AuthContext } from './session.service';

/** DeviceService (doc 8, módulo 2): el token de push de cada celular (A-12). */
export interface DeviceService {
  /** Lo registra para la sesión que pide; repetirlo solo actualiza cuándo se usó. */
  register(auth: AuthContext, input: RegisterDeviceRequest): Promise<void>;
  /** Lo quita. Si no existe o es de otra persona, no hace nada. */
  remove(auth: AuthContext, pushToken: string): Promise<void>;
}

export function createDeviceService(deps: { devices: DeviceRepository; clock: Clock }): DeviceService {
  const { devices, clock } = deps;
  return {
    async register({ userId, sessionId }, device) {
      await devices.register(userId, sessionId, device, clock());
    },
    async remove({ userId }, pushToken) {
      await devices.remove(userId, pushToken);
    },
  };
}
