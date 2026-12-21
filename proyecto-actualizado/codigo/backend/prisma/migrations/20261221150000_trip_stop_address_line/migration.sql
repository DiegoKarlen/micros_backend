-- La dirección de cada parada del viaje, para mostrarla en grande al conductor (V-04, D-49).
ALTER TABLE `trip_stop` ADD COLUMN `address_line` VARCHAR(255) NOT NULL DEFAULT '';
