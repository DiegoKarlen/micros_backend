-- La casa del chico (y otra dirección opcional para la vuelta): las paradas salen de acá
ALTER TABLE `pasajero`
  ADD COLUMN `direccion` VARCHAR(255) NULL,
  ADD COLUMN `lat` DECIMAL(10, 7) NULL,
  ADD COLUMN `lng` DECIMAL(10, 7) NULL,
  ADD COLUMN `direccion_vuelta` VARCHAR(255) NULL,
  ADD COLUMN `lat_vuelta` DECIMAL(10, 7) NULL,
  ADD COLUMN `lng_vuelta` DECIMAL(10, 7) NULL;

-- Nombre de la persona invitada (para mostrarla mientras no acepta)
ALTER TABLE `invitacion` ADD COLUMN `nombre` VARCHAR(150) NULL;

-- Los chicos que ya existen toman como casa la parada donde están asignados (primero la de la ida)
UPDATE `pasajero` p
JOIN (
  SELECT pr.`pasajero_id`, pa.`direccion`, pa.`lat`, pa.`lng`,
         ROW_NUMBER() OVER (PARTITION BY pr.`pasajero_id` ORDER BY (r.`sentido` = 'ida') DESC, pr.`activo` DESC, pa.`id`) AS n
  FROM `pasajero_recorrido` pr
  JOIN `parada` pa ON pa.`id` = pr.`parada_id` AND pa.`tipo` = 'casa'
  JOIN `recorrido` r ON r.`id` = pr.`recorrido_id`
) casa ON casa.`pasajero_id` = p.`id` AND casa.n = 1
SET p.`direccion` = casa.`direccion`, p.`lat` = casa.`lat`, p.`lng` = casa.`lng`
WHERE p.`direccion` IS NULL;
