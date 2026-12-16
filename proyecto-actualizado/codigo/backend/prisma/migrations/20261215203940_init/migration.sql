-- CreateTable
CREATE TABLE `user` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `email` VARCHAR(190) NULL,
    `password_hash` VARCHAR(255) NULL,
    `first_name` VARCHAR(80) NOT NULL,
    `last_name` VARCHAR(80) NOT NULL,
    `phone` VARCHAR(30) NOT NULL,
    `google_sub` VARCHAR(64) NULL,
    `apple_sub` VARCHAR(64) NULL,
    `is_system_admin` BOOLEAN NOT NULL DEFAULT false,
    `active_company_id` BIGINT NULL,
    `arriving_notice_minutes` SMALLINT NOT NULL DEFAULT 5,
    `status` ENUM('ACTIVE', 'DELETED') NOT NULL DEFAULT 'ACTIVE',
    `deleted_at` DATETIME(3) NULL,
    `deleted_email` VARCHAR(190) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `user_email_key`(`email`),
    UNIQUE INDEX `user_google_sub_key`(`google_sub`),
    UNIQUE INDEX `user_apple_sub_key`(`apple_sub`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `session` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `user_id` BIGINT NOT NULL,
    `token_family` CHAR(36) NOT NULL,
    `token_hash` CHAR(64) NOT NULL,
    `expires_at` DATETIME(3) NOT NULL,
    `revoked_at` DATETIME(3) NULL,
    `device_id` BIGINT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `session_token_hash_key`(`token_hash`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `device` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `user_id` BIGINT NOT NULL,
    `push_token` VARCHAR(255) NOT NULL,
    `platform` ENUM('ANDROID', 'IOS', 'WEB') NOT NULL,
    `last_used_at` DATETIME(3) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `device_push_token_key`(`push_token`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `password_reset_token` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `user_id` BIGINT NOT NULL,
    `token_hash` CHAR(64) NOT NULL,
    `expires_at` DATETIME(3) NOT NULL,
    `used_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `password_reset_token_token_hash_key`(`token_hash`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `login_attempt` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `email` VARCHAR(190) NOT NULL,
    `ip` VARCHAR(45) NOT NULL,
    `succeeded` BOOLEAN NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `login_attempt_email_created_at_idx`(`email`, `created_at`),
    INDEX `login_attempt_ip_created_at_idx`(`ip`, `created_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `terms_version` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `type` ENUM('TERMS', 'PRIVACY', 'CONSENT') NOT NULL,
    `version` VARCHAR(20) NOT NULL,
    `url` VARCHAR(255) NOT NULL,
    `published_at` DATETIME(3) NOT NULL,
    `published_by` BIGINT NOT NULL,

    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `consent` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `user_id` BIGINT NOT NULL,
    `terms_version_id` BIGINT NOT NULL,
    `accepted_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `consent_user_id_terms_version_id_key`(`user_id`, `terms_version_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `company` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `name` VARCHAR(120) NOT NULL,
    `country` CHAR(2) NOT NULL,
    `time_zone` VARCHAR(50) NOT NULL,
    `tax_id` VARCHAR(30) NULL,
    `contact_name` VARCHAR(120) NOT NULL,
    `contact_phone` VARCHAR(30) NOT NULL,
    `contact_email` VARCHAR(190) NOT NULL,
    `status` ENUM('TRIAL', 'ACTIVE', 'SUSPENDED', 'INACTIVE') NOT NULL DEFAULT 'TRIAL',
    `trial_ends_on` DATE NULL,
    `billing_day` TINYINT UNSIGNED NOT NULL,
    `suspended_at` DATETIME(3) NULL,
    `fees_enabled` BOOLEAN NOT NULL DEFAULT false,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `company_country_tax_id_key`(`country`, `tax_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `company_member` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `user_id` BIGINT NOT NULL,
    `company_id` BIGINT NOT NULL,
    `role` ENUM('ADMIN', 'DRIVER') NOT NULL,
    `status` ENUM('ACTIVE', 'INACTIVE') NOT NULL DEFAULT 'ACTIVE',
    `deactivated_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `company_member_company_id_idx`(`company_id`),
    UNIQUE INDEX `company_member_user_id_company_id_role_key`(`user_id`, `company_id`, `role`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `invitation` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `company_id` BIGINT NOT NULL,
    `role` ENUM('ADMIN', 'DRIVER', 'GUARDIAN', 'AUTHORIZED') NOT NULL,
    `passenger_id` BIGINT NOT NULL,
    `name` VARCHAR(120) NOT NULL,
    `mobile_phone` VARCHAR(30) NOT NULL,
    `email` VARCHAR(190) NULL,
    `token_hash` CHAR(64) NOT NULL,
    `invited_by` BIGINT NOT NULL,
    `expires_at` DATETIME(3) NOT NULL,
    `used_at` DATETIME(3) NULL,
    `used_by` BIGINT NOT NULL,
    `canceled_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `invitation_token_hash_key`(`token_hash`),
    INDEX `invitation_company_id_idx`(`company_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `vehicle` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `company_id` BIGINT NOT NULL,
    `license_plate` VARCHAR(20) NOT NULL,
    `seats` SMALLINT NOT NULL,
    `regular_driver_id` BIGINT NULL,
    `active` BOOLEAN NOT NULL DEFAULT true,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `vehicle_company_id_license_plate_key`(`company_id`, `license_plate`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `destination` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `company_id` BIGINT NOT NULL,
    `name` VARCHAR(120) NOT NULL,
    `address_line` VARCHAR(255) NOT NULL,
    `lat` DECIMAL(9, 6) NOT NULL,
    `lng` DECIMAL(9, 6) NOT NULL,
    `active` BOOLEAN NOT NULL DEFAULT true,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `destination_company_id_idx`(`company_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `family` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `company_id` BIGINT NOT NULL,
    `name` VARCHAR(120) NOT NULL,
    `fee_due_day` TINYINT UNSIGNED NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `family_company_id_idx`(`company_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `passenger` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `company_id` BIGINT NOT NULL,
    `family_id` BIGINT NOT NULL,
    `first_name` VARCHAR(80) NOT NULL,
    `last_name` VARCHAR(80) NOT NULL,
    `document_number` VARCHAR(30) NULL,
    `status` ENUM('WAITING_FOR_FAMILY', 'READY', 'INACTIVE') NOT NULL DEFAULT 'WAITING_FOR_FAMILY',
    `destination_id` BIGINT NOT NULL,
    `rides_outbound` BOOLEAN NOT NULL DEFAULT true,
    `rides_return` BOOLEAN NOT NULL DEFAULT true,
    `activated_at` DATETIME(3) NULL,
    `deactivated_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `passenger_company_id_document_number_key`(`company_id`, `document_number`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `family_member` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `user_id` BIGINT NOT NULL,
    `passenger_id` BIGINT NOT NULL,
    `type` ENUM('GUARDIAN', 'AUTHORIZED') NOT NULL,
    `invited_by` BIGINT NOT NULL,
    `deactivated_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `family_member_user_id_passenger_id_key`(`user_id`, `passenger_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `address` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `family_id` BIGINT NOT NULL,
    `short_name` VARCHAR(40) NOT NULL,
    `address_line` VARCHAR(255) NOT NULL,
    `lat` DECIMAL(9, 6) NOT NULL,
    `lng` DECIMAL(9, 6) NOT NULL,
    `status` ENUM('PENDING', 'ACCEPTED', 'REJECTED') NOT NULL DEFAULT 'ACCEPTED',
    `resolved_by` BIGINT NULL,
    `resolved_at` DATETIME(3) NULL,
    `active` BOOLEAN NOT NULL DEFAULT true,
    `created_by` BIGINT NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `address_change` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `address_id` BIGINT NOT NULL,
    `address_line` VARCHAR(255) NOT NULL,
    `lat` DECIMAL(9, 6) NOT NULL,
    `lng` DECIMAL(9, 6) NOT NULL,
    `requested_by` BIGINT NOT NULL,
    `status` ENUM('PENDING', 'ACCEPTED', 'REJECTED') NOT NULL DEFAULT 'PENDING',
    `resolved_by` BIGINT NOT NULL,
    `resolved_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `weekly_plan` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `passenger_id` BIGINT NOT NULL,
    `weekday` TINYINT UNSIGNED NOT NULL,
    `direction` ENUM('OUTBOUND', 'RETURN') NOT NULL,
    `address_id` BIGINT NOT NULL,
    `destination_id` BIGINT NOT NULL,

    UNIQUE INDEX `weekly_plan_passenger_id_weekday_direction_key`(`passenger_id`, `weekday`, `direction`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `address_by_date` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `passenger_id` BIGINT NOT NULL,
    `date` DATE NOT NULL,
    `direction` ENUM('OUTBOUND', 'RETURN') NOT NULL,
    `address_id` BIGINT NOT NULL,
    `created_by` BIGINT NOT NULL,
    `canceled_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `address_by_date_passenger_id_date_idx`(`passenger_id`, `date`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `absence` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `passenger_id` BIGINT NOT NULL,
    `start_date` DATE NOT NULL,
    `end_date` DATE NOT NULL,
    `direction` ENUM('OUTBOUND', 'RETURN', 'BOTH') NOT NULL,
    `source` ENUM('FAMILY', 'COMPANY') NOT NULL,
    `created_by` BIGINT NOT NULL,
    `canceled_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `absence_passenger_id_start_date_end_date_idx`(`passenger_id`, `start_date`, `end_date`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `route` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `company_id` BIGINT NOT NULL,
    `name` VARCHAR(120) NOT NULL,
    `direction` ENUM('OUTBOUND', 'RETURN') NOT NULL,
    `weekdays` TINYINT UNSIGNED NOT NULL,
    `departure_time` TIME(0) NOT NULL,
    `vehicle_id` BIGINT NULL,
    `driver_id` BIGINT NULL,
    `paired_route_id` BIGINT NULL,
    `status` ENUM('DRAFT', 'ACTIVE', 'INACTIVE') NOT NULL DEFAULT 'DRAFT',
    `wizard_step` TINYINT UNSIGNED NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `route_company_id_idx`(`company_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `route_destination` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `route_id` BIGINT NOT NULL,
    `destination_id` BIGINT NOT NULL,
    `sort_order` SMALLINT NOT NULL,
    `entry_time` TIME(0) NULL,
    `departure_time` TIME(0) NULL,

    UNIQUE INDEX `route_destination_route_id_destination_id_key`(`route_id`, `destination_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `stop` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `route_id` BIGINT NOT NULL,
    `sort_order` SMALLINT NOT NULL,
    `name` VARCHAR(80) NOT NULL,
    `address_line` VARCHAR(255) NOT NULL,
    `lat` DECIMAL(9, 6) NOT NULL,
    `lng` DECIMAL(9, 6) NOT NULL,
    `minutes_from_departure` SMALLINT NOT NULL,
    `manual` BOOLEAN NOT NULL DEFAULT false,
    `active` BOOLEAN NOT NULL DEFAULT true,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `route_assignment` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `route_id` BIGINT NOT NULL,
    `passenger_id` BIGINT NOT NULL,
    `start_date` DATE NULL,
    `end_date` DATE NULL,
    `created_by` BIGINT NOT NULL,
    `deactivated_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `route_assignment_route_id_passenger_id_idx`(`route_id`, `passenger_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `stop_passenger` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `stop_id` BIGINT NOT NULL,
    `passenger_id` BIGINT NOT NULL,
    `address_id` BIGINT NOT NULL,

    UNIQUE INDEX `stop_passenger_stop_id_passenger_id_address_id_key`(`stop_id`, `passenger_id`, `address_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `trip` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `company_id` BIGINT NOT NULL,
    `route_id` BIGINT NOT NULL,
    `date` DATE NOT NULL,
    `direction` ENUM('OUTBOUND', 'RETURN') NOT NULL,
    `status` ENUM('IN_PROGRESS', 'FINISHED', 'CANCELED', 'AUTO_CLOSED') NOT NULL DEFAULT 'IN_PROGRESS',
    `in_progress_route_id` BIGINT NULL,
    `driver_id` BIGINT NOT NULL,
    `vehicle_id` BIGINT NOT NULL,
    `client_id` CHAR(36) NOT NULL,
    `started_at` DATETIME(3) NOT NULL,
    `finished_at` DATETIME(3) NULL,
    `cancellation_reason` VARCHAR(255) NULL,

    UNIQUE INDEX `trip_client_id_key`(`client_id`),
    INDEX `trip_company_id_date_idx`(`company_id`, `date`),
    UNIQUE INDEX `trip_in_progress_route_id_key`(`in_progress_route_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `trip_stop` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `trip_id` BIGINT NOT NULL,
    `sort_order` SMALLINT NOT NULL,
    `type` ENUM('ADDRESS', 'DESTINATION') NOT NULL,
    `stop_id` BIGINT NULL,
    `destination_id` BIGINT NULL,
    `name` VARCHAR(120) NOT NULL,
    `lat` DECIMAL(9, 6) NOT NULL,
    `lng` DECIMAL(9, 6) NOT NULL,
    `estimated_time` TIME(0) NULL,
    `arrived_at` DATETIME(3) NULL,
    `departed_at` DATETIME(3) NULL,

    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `trip_passenger` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `trip_id` BIGINT NOT NULL,
    `passenger_id` BIGINT NOT NULL,
    `home_stop_id` BIGINT NOT NULL,
    `destination_stop_id` BIGINT NOT NULL,
    `status` ENUM('PENDING', 'BOARDED', 'NO_SHOW', 'DROPPED_OFF', 'NOT_RIDING') NOT NULL DEFAULT 'PENDING',
    `arriving_notified_at` DATETIME(3) NULL,
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `trip_passenger_trip_id_passenger_id_key`(`trip_id`, `passenger_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `mark` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `trip_passenger_id` BIGINT NOT NULL,
    `status` ENUM('BOARDED', 'NO_SHOW', 'DROPPED_OFF') NOT NULL,
    `client_id` CHAR(36) NOT NULL,
    `captured_at` DATETIME(3) NOT NULL,
    `received_at` DATETIME(3) NOT NULL,
    `user_id` BIGINT NOT NULL,
    `corrects_mark_id` BIGINT NULL,

    UNIQUE INDEX `mark_client_id_key`(`client_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `location` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `trip_id` BIGINT NOT NULL,
    `lat` DECIMAL(9, 6) NOT NULL,
    `lng` DECIMAL(9, 6) NOT NULL,
    `accuracy_m` SMALLINT NULL,
    `speed` DECIMAL(5, 2) NULL,
    `heading` SMALLINT NULL,
    `captured_at` DATETIME(3) NOT NULL,
    `received_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `location_trip_id_captured_at_key`(`trip_id`, `captured_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `notification` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `user_id` BIGINT NOT NULL,
    `company_id` BIGINT NOT NULL,
    `type` ENUM('DEPARTED', 'ARRIVING', 'BOARDED', 'NO_SHOW', 'DROPPED_OFF', 'ARRIVED_AT_DESTINATION', 'LEFT_DESTINATION', 'DELAYED', 'ABSENCE', 'CORRECTION', 'ADDRESS', 'FEE', 'MEMBERSHIP', 'MESSAGE', 'OTHER') NOT NULL,
    `passenger_id` BIGINT NULL,
    `trip_id` BIGINT NULL,
    `message_id` BIGINT NULL,
    `title` VARCHAR(120) NOT NULL,
    `body` VARCHAR(500) NOT NULL,
    `data` JSON NULL,
    `read_at` DATETIME(3) NULL,
    `withdrawn_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `notification_user_id_created_at_idx`(`user_id`, `created_at`),
    INDEX `notification_company_id_idx`(`company_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `push_delivery` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `notification_id` BIGINT NOT NULL,
    `device_id` BIGINT NOT NULL,
    `status` ENUM('SENT', 'ACCEPTED', 'FAILED') NOT NULL,
    `error` VARCHAR(255) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `notification_preference` (
    `user_id` BIGINT NOT NULL,
    `type` ENUM('DEPARTED', 'ARRIVING', 'BOARDED', 'NO_SHOW', 'DROPPED_OFF', 'ARRIVED_AT_DESTINATION', 'LEFT_DESTINATION', 'DELAYED', 'ABSENCE', 'CORRECTION', 'ADDRESS', 'FEE', 'MEMBERSHIP', 'MESSAGE', 'OTHER') NOT NULL,
    `active` BOOLEAN NOT NULL DEFAULT true,

    PRIMARY KEY (`user_id`, `type`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `message` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `company_id` BIGINT NOT NULL,
    `author_id` BIGINT NOT NULL,
    `scope` ENUM('ALL', 'ROUTE', 'DESTINATION', 'FAMILY', 'COMPANY') NOT NULL,
    `route_id` BIGINT NULL,
    `destination_id` BIGINT NULL,
    `passenger_id` BIGINT NULL,
    `reply_to_id` BIGINT NULL,
    `text` TEXT NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `message_company_id_idx`(`company_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `message_recipient` (
    `message_id` BIGINT NOT NULL,
    `user_id` BIGINT NOT NULL,
    `read_at` DATETIME(3) NULL,

    PRIMARY KEY (`message_id`, `user_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `quick_message` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `company_id` BIGINT NULL,
    `text` VARCHAR(200) NOT NULL,
    `sort_order` SMALLINT NOT NULL,
    `active` BOOLEAN NOT NULL DEFAULT true,

    INDEX `quick_message_company_id_idx`(`company_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `fee_settings` (
    `company_id` BIGINT NOT NULL,
    `due_day` TINYINT UNSIGNED NOT NULL,
    `reminder_days_before` TINYINT UNSIGNED NOT NULL,
    `remind_on_due_day` BOOLEAN NOT NULL DEFAULT true,
    `repeat_every_days` TINYINT UNSIGNED NOT NULL,
    `reminder_time` TIME(0) NOT NULL,
    `reminder_text` VARCHAR(500) NOT NULL,
    `driver_permission` ENUM('NONE', 'VIEW', 'VIEW_AND_RECORD') NOT NULL DEFAULT 'NONE',

    PRIMARY KEY (`company_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `fee_payment` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `family_id` BIGINT NOT NULL,
    `month` CHAR(7) NOT NULL,
    `paid_on` DATE NOT NULL,
    `note` VARCHAR(255) NULL,
    `recorded_by` BIGINT NOT NULL,
    `undone_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `fee_payment_family_id_month_idx`(`family_id`, `month`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `price_tier` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `min_passengers` INTEGER NOT NULL,
    `max_passengers` INTEGER NULL,
    `price_usd` DECIMAL(10, 2) NOT NULL,
    `valid_from` DATE NOT NULL,
    `valid_to` DATE NULL,

    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `membership_period` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `company_id` BIGINT NOT NULL,
    `starts_on` DATE NOT NULL,
    `ends_on` DATE NOT NULL,
    `price_tier_id` BIGINT NOT NULL,
    `peak_passengers` INTEGER NOT NULL,
    `amount_usd` DECIMAL(10, 2) NOT NULL,
    `due_on` DATE NOT NULL,
    `status` ENUM('IN_PROGRESS', 'UNPAID', 'PAID') NOT NULL DEFAULT 'IN_PROGRESS',

    UNIQUE INDEX `membership_period_company_id_starts_on_key`(`company_id`, `starts_on`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `membership_payment` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `membership_period_id` BIGINT NOT NULL,
    `method` ENUM('MANUAL', 'ONLINE') NOT NULL DEFAULT 'MANUAL',
    `reference` VARCHAR(120) NULL,
    `paid_on` DATE NOT NULL,
    `recorded_by` BIGINT NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `parameter` (
    `key` VARCHAR(60) NOT NULL,
    `value` VARCHAR(255) NOT NULL,
    `default_value` VARCHAR(255) NOT NULL,
    `description` VARCHAR(255) NOT NULL,
    `updated_by` BIGINT NULL,
    `updated_at` DATETIME(3) NOT NULL,

    PRIMARY KEY (`key`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `change_log` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `company_id` BIGINT NULL,
    `user_id` BIGINT NOT NULL,
    `entity` VARCHAR(40) NOT NULL,
    `entity_id` BIGINT NOT NULL,
    `action` VARCHAR(30) NOT NULL,
    `before` JSON NULL,
    `after` JSON NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `change_log_company_id_created_at_idx`(`company_id`, `created_at`),
    INDEX `change_log_entity_entity_id_idx`(`entity`, `entity_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `user` ADD CONSTRAINT `user_active_company_id_fkey` FOREIGN KEY (`active_company_id`) REFERENCES `company`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `session` ADD CONSTRAINT `session_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `session` ADD CONSTRAINT `session_device_id_fkey` FOREIGN KEY (`device_id`) REFERENCES `device`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `device` ADD CONSTRAINT `device_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `password_reset_token` ADD CONSTRAINT `password_reset_token_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `terms_version` ADD CONSTRAINT `terms_version_published_by_fkey` FOREIGN KEY (`published_by`) REFERENCES `user`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `consent` ADD CONSTRAINT `consent_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `consent` ADD CONSTRAINT `consent_terms_version_id_fkey` FOREIGN KEY (`terms_version_id`) REFERENCES `terms_version`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `company_member` ADD CONSTRAINT `company_member_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `company_member` ADD CONSTRAINT `company_member_company_id_fkey` FOREIGN KEY (`company_id`) REFERENCES `company`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `invitation` ADD CONSTRAINT `invitation_company_id_fkey` FOREIGN KEY (`company_id`) REFERENCES `company`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `invitation` ADD CONSTRAINT `invitation_passenger_id_fkey` FOREIGN KEY (`passenger_id`) REFERENCES `passenger`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `invitation` ADD CONSTRAINT `invitation_invited_by_fkey` FOREIGN KEY (`invited_by`) REFERENCES `user`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `invitation` ADD CONSTRAINT `invitation_used_by_fkey` FOREIGN KEY (`used_by`) REFERENCES `user`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `vehicle` ADD CONSTRAINT `vehicle_company_id_fkey` FOREIGN KEY (`company_id`) REFERENCES `company`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `vehicle` ADD CONSTRAINT `vehicle_regular_driver_id_fkey` FOREIGN KEY (`regular_driver_id`) REFERENCES `user`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `destination` ADD CONSTRAINT `destination_company_id_fkey` FOREIGN KEY (`company_id`) REFERENCES `company`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `family` ADD CONSTRAINT `family_company_id_fkey` FOREIGN KEY (`company_id`) REFERENCES `company`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `passenger` ADD CONSTRAINT `passenger_company_id_fkey` FOREIGN KEY (`company_id`) REFERENCES `company`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `passenger` ADD CONSTRAINT `passenger_family_id_fkey` FOREIGN KEY (`family_id`) REFERENCES `family`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `passenger` ADD CONSTRAINT `passenger_destination_id_fkey` FOREIGN KEY (`destination_id`) REFERENCES `destination`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `family_member` ADD CONSTRAINT `family_member_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `family_member` ADD CONSTRAINT `family_member_passenger_id_fkey` FOREIGN KEY (`passenger_id`) REFERENCES `passenger`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `family_member` ADD CONSTRAINT `family_member_invited_by_fkey` FOREIGN KEY (`invited_by`) REFERENCES `user`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `address` ADD CONSTRAINT `address_family_id_fkey` FOREIGN KEY (`family_id`) REFERENCES `family`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `address` ADD CONSTRAINT `address_resolved_by_fkey` FOREIGN KEY (`resolved_by`) REFERENCES `user`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `address` ADD CONSTRAINT `address_created_by_fkey` FOREIGN KEY (`created_by`) REFERENCES `user`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `address_change` ADD CONSTRAINT `address_change_address_id_fkey` FOREIGN KEY (`address_id`) REFERENCES `address`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `address_change` ADD CONSTRAINT `address_change_requested_by_fkey` FOREIGN KEY (`requested_by`) REFERENCES `user`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `address_change` ADD CONSTRAINT `address_change_resolved_by_fkey` FOREIGN KEY (`resolved_by`) REFERENCES `user`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `weekly_plan` ADD CONSTRAINT `weekly_plan_passenger_id_fkey` FOREIGN KEY (`passenger_id`) REFERENCES `passenger`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `weekly_plan` ADD CONSTRAINT `weekly_plan_address_id_fkey` FOREIGN KEY (`address_id`) REFERENCES `address`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `weekly_plan` ADD CONSTRAINT `weekly_plan_destination_id_fkey` FOREIGN KEY (`destination_id`) REFERENCES `destination`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `address_by_date` ADD CONSTRAINT `address_by_date_passenger_id_fkey` FOREIGN KEY (`passenger_id`) REFERENCES `passenger`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `address_by_date` ADD CONSTRAINT `address_by_date_address_id_fkey` FOREIGN KEY (`address_id`) REFERENCES `address`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `address_by_date` ADD CONSTRAINT `address_by_date_created_by_fkey` FOREIGN KEY (`created_by`) REFERENCES `user`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `absence` ADD CONSTRAINT `absence_passenger_id_fkey` FOREIGN KEY (`passenger_id`) REFERENCES `passenger`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `absence` ADD CONSTRAINT `absence_created_by_fkey` FOREIGN KEY (`created_by`) REFERENCES `user`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `route` ADD CONSTRAINT `route_company_id_fkey` FOREIGN KEY (`company_id`) REFERENCES `company`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `route` ADD CONSTRAINT `route_vehicle_id_fkey` FOREIGN KEY (`vehicle_id`) REFERENCES `vehicle`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `route` ADD CONSTRAINT `route_driver_id_fkey` FOREIGN KEY (`driver_id`) REFERENCES `user`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `route` ADD CONSTRAINT `route_paired_route_id_fkey` FOREIGN KEY (`paired_route_id`) REFERENCES `route`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `route_destination` ADD CONSTRAINT `route_destination_route_id_fkey` FOREIGN KEY (`route_id`) REFERENCES `route`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `route_destination` ADD CONSTRAINT `route_destination_destination_id_fkey` FOREIGN KEY (`destination_id`) REFERENCES `destination`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `stop` ADD CONSTRAINT `stop_route_id_fkey` FOREIGN KEY (`route_id`) REFERENCES `route`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `route_assignment` ADD CONSTRAINT `route_assignment_route_id_fkey` FOREIGN KEY (`route_id`) REFERENCES `route`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `route_assignment` ADD CONSTRAINT `route_assignment_passenger_id_fkey` FOREIGN KEY (`passenger_id`) REFERENCES `passenger`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `route_assignment` ADD CONSTRAINT `route_assignment_created_by_fkey` FOREIGN KEY (`created_by`) REFERENCES `user`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `stop_passenger` ADD CONSTRAINT `stop_passenger_stop_id_fkey` FOREIGN KEY (`stop_id`) REFERENCES `stop`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `stop_passenger` ADD CONSTRAINT `stop_passenger_passenger_id_fkey` FOREIGN KEY (`passenger_id`) REFERENCES `passenger`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `stop_passenger` ADD CONSTRAINT `stop_passenger_address_id_fkey` FOREIGN KEY (`address_id`) REFERENCES `address`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `trip` ADD CONSTRAINT `trip_company_id_fkey` FOREIGN KEY (`company_id`) REFERENCES `company`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `trip` ADD CONSTRAINT `trip_route_id_fkey` FOREIGN KEY (`route_id`) REFERENCES `route`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `trip` ADD CONSTRAINT `trip_driver_id_fkey` FOREIGN KEY (`driver_id`) REFERENCES `user`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `trip` ADD CONSTRAINT `trip_vehicle_id_fkey` FOREIGN KEY (`vehicle_id`) REFERENCES `vehicle`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `trip_stop` ADD CONSTRAINT `trip_stop_trip_id_fkey` FOREIGN KEY (`trip_id`) REFERENCES `trip`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `trip_stop` ADD CONSTRAINT `trip_stop_stop_id_fkey` FOREIGN KEY (`stop_id`) REFERENCES `stop`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `trip_stop` ADD CONSTRAINT `trip_stop_destination_id_fkey` FOREIGN KEY (`destination_id`) REFERENCES `destination`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `trip_passenger` ADD CONSTRAINT `trip_passenger_trip_id_fkey` FOREIGN KEY (`trip_id`) REFERENCES `trip`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `trip_passenger` ADD CONSTRAINT `trip_passenger_passenger_id_fkey` FOREIGN KEY (`passenger_id`) REFERENCES `passenger`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `trip_passenger` ADD CONSTRAINT `trip_passenger_home_stop_id_fkey` FOREIGN KEY (`home_stop_id`) REFERENCES `trip_stop`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `trip_passenger` ADD CONSTRAINT `trip_passenger_destination_stop_id_fkey` FOREIGN KEY (`destination_stop_id`) REFERENCES `trip_stop`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `mark` ADD CONSTRAINT `mark_trip_passenger_id_fkey` FOREIGN KEY (`trip_passenger_id`) REFERENCES `trip_passenger`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `mark` ADD CONSTRAINT `mark_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `mark` ADD CONSTRAINT `mark_corrects_mark_id_fkey` FOREIGN KEY (`corrects_mark_id`) REFERENCES `mark`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `location` ADD CONSTRAINT `location_trip_id_fkey` FOREIGN KEY (`trip_id`) REFERENCES `trip`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `notification` ADD CONSTRAINT `notification_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `notification` ADD CONSTRAINT `notification_company_id_fkey` FOREIGN KEY (`company_id`) REFERENCES `company`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `notification` ADD CONSTRAINT `notification_passenger_id_fkey` FOREIGN KEY (`passenger_id`) REFERENCES `passenger`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `notification` ADD CONSTRAINT `notification_trip_id_fkey` FOREIGN KEY (`trip_id`) REFERENCES `trip`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `notification` ADD CONSTRAINT `notification_message_id_fkey` FOREIGN KEY (`message_id`) REFERENCES `message`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `push_delivery` ADD CONSTRAINT `push_delivery_notification_id_fkey` FOREIGN KEY (`notification_id`) REFERENCES `notification`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `push_delivery` ADD CONSTRAINT `push_delivery_device_id_fkey` FOREIGN KEY (`device_id`) REFERENCES `device`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `notification_preference` ADD CONSTRAINT `notification_preference_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `message` ADD CONSTRAINT `message_company_id_fkey` FOREIGN KEY (`company_id`) REFERENCES `company`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `message` ADD CONSTRAINT `message_author_id_fkey` FOREIGN KEY (`author_id`) REFERENCES `user`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `message` ADD CONSTRAINT `message_route_id_fkey` FOREIGN KEY (`route_id`) REFERENCES `route`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `message` ADD CONSTRAINT `message_destination_id_fkey` FOREIGN KEY (`destination_id`) REFERENCES `destination`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `message` ADD CONSTRAINT `message_passenger_id_fkey` FOREIGN KEY (`passenger_id`) REFERENCES `passenger`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `message` ADD CONSTRAINT `message_reply_to_id_fkey` FOREIGN KEY (`reply_to_id`) REFERENCES `message`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `message_recipient` ADD CONSTRAINT `message_recipient_message_id_fkey` FOREIGN KEY (`message_id`) REFERENCES `message`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `message_recipient` ADD CONSTRAINT `message_recipient_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `quick_message` ADD CONSTRAINT `quick_message_company_id_fkey` FOREIGN KEY (`company_id`) REFERENCES `company`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `fee_settings` ADD CONSTRAINT `fee_settings_company_id_fkey` FOREIGN KEY (`company_id`) REFERENCES `company`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `fee_payment` ADD CONSTRAINT `fee_payment_family_id_fkey` FOREIGN KEY (`family_id`) REFERENCES `family`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `fee_payment` ADD CONSTRAINT `fee_payment_recorded_by_fkey` FOREIGN KEY (`recorded_by`) REFERENCES `user`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `membership_period` ADD CONSTRAINT `membership_period_company_id_fkey` FOREIGN KEY (`company_id`) REFERENCES `company`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `membership_period` ADD CONSTRAINT `membership_period_price_tier_id_fkey` FOREIGN KEY (`price_tier_id`) REFERENCES `price_tier`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `membership_payment` ADD CONSTRAINT `membership_payment_membership_period_id_fkey` FOREIGN KEY (`membership_period_id`) REFERENCES `membership_period`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `membership_payment` ADD CONSTRAINT `membership_payment_recorded_by_fkey` FOREIGN KEY (`recorded_by`) REFERENCES `user`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `parameter` ADD CONSTRAINT `parameter_updated_by_fkey` FOREIGN KEY (`updated_by`) REFERENCES `user`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `change_log` ADD CONSTRAINT `change_log_company_id_fkey` FOREIGN KEY (`company_id`) REFERENCES `company`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `change_log` ADD CONSTRAINT `change_log_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
