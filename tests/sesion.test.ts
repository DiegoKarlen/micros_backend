import jwt from 'jsonwebtoken';
import { firmarTokenAcceso, verificarTokenAcceso } from '../src/services/sesionService';
import { configuracion } from '../src/utils/configuracion';
import { ErrorHttp } from '../src/utils/errores';
import { esquemaContrasena } from '../src/utils/politicaContrasena';

describe('token de acceso', () => {
  it('lleva el id y la versión del usuario y vence a los 15 minutos', () => {
    const token = firmarTokenAcceso({ id: 'u1', tokenVersion: 3 });
    const carga = jwt.decode(token) as { id: string; v: number; iat: number; exp: number };

    expect(verificarTokenAcceso(token)).toEqual({ id: 'u1', v: 3 });
    expect(carga.exp - carga.iat).toBe(15 * 60);
  });

  it('distingue el token vencido del inválido', () => {
    const vencido = jwt.sign({ id: 'u1', v: 0 }, configuracion.JWT_SECRETO, { expiresIn: -10 });
    const ajeno = jwt.sign({ id: 'u1', v: 0 }, 'otro-secreto-de-al-menos-32-caracteres!!');

    expect(() => verificarTokenAcceso(vencido)).toThrow(expect.objectContaining({ codigo: 'TOKEN_VENCIDO' }));
    expect(() => verificarTokenAcceso(ajeno)).toThrow(ErrorHttp);
    expect(() => verificarTokenAcceso(ajeno)).toThrow(expect.objectContaining({ codigo: 'SESION_INVALIDA' }));
  });
});

describe('política de contraseña', () => {
  it('exige al menos 8 caracteres', () => {
    expect(esquemaContrasena.safeParse('1234567').success).toBe(false);
    expect(esquemaContrasena.safeParse('12345678').success).toBe(true);
  });
});
