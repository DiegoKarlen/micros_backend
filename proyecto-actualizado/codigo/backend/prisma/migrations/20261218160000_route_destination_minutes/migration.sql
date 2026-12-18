-- Hora estimada de cada destino (R-06): minutos desde la salida.
ALTER TABLE `route_destination` ADD COLUMN `minutes_from_departure` SMALLINT NOT NULL DEFAULT 0;
