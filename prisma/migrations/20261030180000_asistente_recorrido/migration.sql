-- Chofer habitual de cada camioneta (lo propone el asistente de recorridos)
ALTER TABLE `camioneta` ADD COLUMN `conductor_habitual_id` CHAR(36) NULL;
CREATE INDEX `camioneta_conductor_habitual_id_fkey` ON `camioneta`(`conductor_habitual_id`);
ALTER TABLE `camioneta` ADD CONSTRAINT `camioneta_conductor_habitual_id_fkey` FOREIGN KEY (`conductor_habitual_id`) REFERENCES `usuario`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- Invitación de conductor con su camioneta: al aceptarla queda como chofer habitual
ALTER TABLE `invitacion` ADD COLUMN `camioneta_id` CHAR(36) NULL;
CREATE INDEX `invitacion_camioneta_id_fkey` ON `invitacion`(`camioneta_id`);
ALTER TABLE `invitacion` ADD CONSTRAINT `invitacion_camioneta_id_fkey` FOREIGN KEY (`camioneta_id`) REFERENCES `camioneta`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
