-- Por qué está suspendida una empresa: a mano (P-02) o por falta de pago (P-16). Solo la de falta de
-- pago se reactiva sola al pagar (P-18, D-56).
ALTER TABLE `company` ADD COLUMN `suspension_reason` ENUM('MANUAL', 'NONPAYMENT') NULL;

-- Las que ya estaban suspendidas lo fueron a mano: todavía no hay suspensión automática.
UPDATE `company` SET `suspension_reason` = 'MANUAL' WHERE `status` = 'SUSPENDED';
