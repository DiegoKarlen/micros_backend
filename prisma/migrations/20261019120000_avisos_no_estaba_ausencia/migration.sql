-- AlterTable
ALTER TABLE `notificacion` MODIFY `tipo_aviso` ENUM('viaje_iniciado', 'llegando', 'subio', 'llego_destino', 'bajo', 'mensaje', 'no_estaba', 'ausencia') NOT NULL;

-- AlterTable
ALTER TABLE `preferencia_aviso` MODIFY `tipo_aviso` ENUM('viaje_iniciado', 'llegando', 'subio', 'llego_destino', 'bajo', 'mensaje', 'no_estaba', 'ausencia') NOT NULL;
