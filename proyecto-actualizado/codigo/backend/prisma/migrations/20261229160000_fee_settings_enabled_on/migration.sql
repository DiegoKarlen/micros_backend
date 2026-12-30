-- El día en que la empresa prendió las mensualidades por primera vez: se debe desde ahí (D-51).
ALTER TABLE `fee_settings` ADD COLUMN `enabled_on` DATE NULL;

-- Las que ya lo tenían prendido cuentan desde hoy.
UPDATE `fee_settings`
JOIN `company` ON `company`.`id` = `fee_settings`.`company_id`
SET `fee_settings`.`enabled_on` = CURRENT_DATE
WHERE `company`.`fees_enabled` = TRUE;
