-- Un cambio de domicilio pendiente todavía no lo resolvió nadie (E-14, RN-23).
ALTER TABLE `address_change` MODIFY `resolved_by` BIGINT NULL;
