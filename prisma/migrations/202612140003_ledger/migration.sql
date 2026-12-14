-- CreateTable
CREATE TABLE `Fund` (
    `cooperativeId` VARCHAR(40) NOT NULL,
    `cash` DECIMAL(18, 2) NOT NULL DEFAULT 0,
    `deposits` DECIMAL(18, 2) NOT NULL DEFAULT 0,
    `advances` DECIMAL(18, 2) NOT NULL DEFAULT 0,
    `inventory` DECIMAL(18, 2) NOT NULL DEFAULT 0,

    CHECK (cash >= 0 AND deposits >= 0 AND inventory >= 0 AND advances >= 0),
    PRIMARY KEY (`cooperativeId`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `Journal` (
    `id` CHAR(36) NOT NULL,
    `cooperativeId` VARCHAR(40) NOT NULL,
    `actorId` CHAR(36) NOT NULL,
    `source` VARCHAR(80) NOT NULL,
    `kind` VARCHAR(24) NOT NULL,
    `debit` VARCHAR(32) NOT NULL,
    `credit` VARCHAR(32) NOT NULL,
    `amount` DECIMAL(18, 2) NOT NULL,
    `requestHash` CHAR(64) NOT NULL,
    `fingerprint` CHAR(64) NOT NULL,
    `at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `reversalOf` CHAR(36) NULL,

    UNIQUE INDEX `Journal_reversalOf_key`(`reversalOf`),
    INDEX `Journal_cooperativeId_at_id_idx`(`cooperativeId`, `at`, `id`),
    INDEX `Journal_actorId_idx`(`actorId`),
    UNIQUE INDEX `Journal_cooperativeId_source_kind_key`(`cooperativeId`, `source`, `kind`),
    UNIQUE INDEX `Journal_cooperativeId_actorId_requestHash_kind_key`(`cooperativeId`, `actorId`, `requestHash`, `kind`),
    CHECK (amount > 0 AND debit <> credit),
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `Fund` ADD CONSTRAINT `Fund_cooperativeId_fkey` FOREIGN KEY (`cooperativeId`) REFERENCES `Cooperative`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Journal` ADD CONSTRAINT `Journal_cooperativeId_fkey` FOREIGN KEY (`cooperativeId`) REFERENCES `Fund`(`cooperativeId`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Journal` ADD CONSTRAINT `Journal_actorId_fkey` FOREIGN KEY (`actorId`) REFERENCES `Account`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Journal` ADD CONSTRAINT `Journal_reversalOf_fkey` FOREIGN KEY (`reversalOf`) REFERENCES `Journal`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
