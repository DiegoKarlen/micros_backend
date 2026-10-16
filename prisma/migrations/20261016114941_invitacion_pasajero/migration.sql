-- AlterTable
ALTER TABLE `invitacion` ADD COLUMN `parentesco` VARCHAR(50) NULL,
    ADD COLUMN `pasajero_id` CHAR(36) NULL;

-- CreateIndex
CREATE INDEX `invitacion_pasajero_id_idx` ON `invitacion`(`pasajero_id`);

-- AddForeignKey
ALTER TABLE `invitacion` ADD CONSTRAINT `invitacion_pasajero_id_fkey` FOREIGN KEY (`pasajero_id`) REFERENCES `pasajero`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
