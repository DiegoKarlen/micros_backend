-- passenger_id va solo en las invitaciones de familia (GUARDIAN, AUTHORIZED) y used_by se completa
-- al aceptar: las dos quedan nulas mientras no correspondan (doc 7, invitation).
ALTER TABLE `invitation` MODIFY `passenger_id` BIGINT NULL,
    MODIFY `used_by` BIGINT NULL;
