-- CreateTable
CREATE TABLE `Cooperative` (
    `id` VARCHAR(40) NOT NULL,

    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `Account` (
    `id` CHAR(36) NOT NULL,
    `username` VARCHAR(40) NOT NULL,
    `passwordHash` VARCHAR(180) NOT NULL,

    UNIQUE INDEX `Account_username_key`(`username`),
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `Membership` (
    `accountId` CHAR(36) NOT NULL,
    `cooperativeId` VARCHAR(40) NOT NULL,
    `active` BOOLEAN NOT NULL DEFAULT true,

    INDEX `Membership_cooperativeId_active_idx`(`cooperativeId`, `active`),
    PRIMARY KEY (`accountId`, `cooperativeId`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `RoleGrant` (
    `accountId` CHAR(36) NOT NULL,
    `cooperativeId` VARCHAR(40) NOT NULL,
    `role` ENUM('BUYER', 'FARMER', 'MEMBER', 'TREASURER', 'STAFF') NOT NULL,

    PRIMARY KEY (`accountId`, `cooperativeId`, `role`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `Session` (
    `digest` CHAR(64) NOT NULL,
    `accountId` CHAR(36) NOT NULL,
    `expiresAt` DATETIME(3) NOT NULL,

    INDEX `Session_accountId_idx`(`accountId`),
    INDEX `Session_expiresAt_idx`(`expiresAt`),
    PRIMARY KEY (`digest`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `IdentityAudit` (
    `id` CHAR(36) NOT NULL,
    `actor` VARCHAR(128) NOT NULL,
    `action` VARCHAR(120) NOT NULL,
    `subject` VARCHAR(40) NOT NULL,
    `at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `IdentityAudit_subject_at_idx`(`subject`, `at`),
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `Membership` ADD CONSTRAINT `Membership_accountId_fkey` FOREIGN KEY (`accountId`) REFERENCES `Account`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Membership` ADD CONSTRAINT `Membership_cooperativeId_fkey` FOREIGN KEY (`cooperativeId`) REFERENCES `Cooperative`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `RoleGrant` ADD CONSTRAINT `RoleGrant_accountId_cooperativeId_fkey` FOREIGN KEY (`accountId`, `cooperativeId`) REFERENCES `Membership`(`accountId`, `cooperativeId`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Session` ADD CONSTRAINT `Session_accountId_fkey` FOREIGN KEY (`accountId`) REFERENCES `Account`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

