/** Un parámetro configurable del doc 5 (sección 3): un número entero, con su unidad y su rango (P-09). */
export interface ParameterDefinition {
  key: string;
  description: string;
  unit: 'seconds' | 'minutes' | 'meters' | 'days';
  defaultValue: number;
  min: number;
  max: number;
}

/**
 * Los parámetros que el administrador del sistema puede cambiar (P-09, D-56). Son solo los de la tabla
 * del doc 5; cualquier otra clave no existe. El rango deja afuera lo que no sirve (por ejemplo «-3 días»).
 */
export const PARAMETERS: readonly ParameterDefinition[] = [
  {
    key: 'gps_interval_seconds',
    description: 'Intervalo del GPS (V-12)',
    unit: 'seconds',
    defaultValue: 5,
    min: 1,
    max: 60,
  },
  {
    key: 'arriving_minutes_default',
    description: 'Minutos de "llegando" por defecto (RN-51)',
    unit: 'minutes',
    defaultValue: 5,
    min: 1,
    max: 30,
  },
  {
    key: 'arriving_fallback_meters',
    description: 'Distancia de "llegando" si no hay estimación (RN-51)',
    unit: 'meters',
    defaultValue: 200,
    min: 50,
    max: 2000,
  },
  {
    key: 'delayed_trip_minutes',
    description: 'Minutos para "viaje demorado" (RN-52)',
    unit: 'minutes',
    defaultValue: 15,
    min: 1,
    max: 59,
  },
  {
    key: 'arrival_suggestion_radius_meters',
    description: 'Radio para sugerir "Llegué a [destino]" (V-08)',
    unit: 'meters',
    defaultValue: 50,
    min: 10,
    max: 500,
  },
  {
    key: 'data_retention_days',
    description: 'Retención del histórico (RN-70, D-19)',
    unit: 'days',
    defaultValue: 90,
    min: 1,
    max: 365,
  },
  {
    key: 'trial_days',
    description: 'Días de prueba de una empresa nueva (RN-01)',
    unit: 'days',
    defaultValue: 30,
    min: 0,
    max: 365,
  },
  {
    key: 'membership_grace_days',
    description: 'Días de membresía vencida hasta suspender (RN-13)',
    unit: 'days',
    defaultValue: 5,
    min: 0,
    max: 60,
  },
  {
    key: 'invitation_valid_days',
    description: 'Vigencia de una invitación (RN-02)',
    unit: 'days',
    defaultValue: 7,
    min: 1,
    max: 60,
  },
  {
    key: 'mark_confirm_seconds',
    description: 'Espera antes de ejecutar una marca (RN-42, UX-07)',
    unit: 'seconds',
    defaultValue: 8,
    min: 0,
    max: 30,
  },
];

export const parameterDefinition = (key: string): ParameterDefinition | undefined =>
  PARAMETERS.find((one) => one.key === key);
