-- La empresa deja de tener CUIT (Argentina): identificación fiscal genérica, país y zona horaria
DROP INDEX `empresa_cuit_key` ON `empresa`;
ALTER TABLE `empresa`
    CHANGE `cuit` `identificacion_fiscal` VARCHAR(30) NOT NULL,
    ADD COLUMN `pais` CHAR(2) NOT NULL DEFAULT 'UY',
    ADD COLUMN `zona_horaria` VARCHAR(50) NOT NULL DEFAULT 'America/Montevideo';
CREATE UNIQUE INDEX `empresa_pais_identificacion_fiscal_key` ON `empresa`(`pais`, `identificacion_fiscal`);

-- La suscripción se cobra siempre en dólares
ALTER TABLE `franja_precio` ALTER COLUMN `moneda` SET DEFAULT 'USD';
UPDATE `franja_precio` SET `moneda` = 'USD';
