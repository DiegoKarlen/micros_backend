-- A qué pasajero se refiere un cambio, para ver su historial completo (E-09, doc 7, 17/12).
-- Nulo en los cambios que no tocan a un pasajero.
ALTER TABLE `change_log` ADD COLUMN `passenger_id` BIGINT NULL;

CREATE INDEX `change_log_company_id_passenger_id_created_at_idx` ON `change_log`(`company_id`, `passenger_id`, `created_at`);

ALTER TABLE `change_log` ADD CONSTRAINT `change_log_passenger_id_fkey` FOREIGN KEY (`passenger_id`) REFERENCES `passenger`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
