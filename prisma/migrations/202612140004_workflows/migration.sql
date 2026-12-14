-- CreateTable
CREATE TABLE `Contribution` (
    `cooperativeId` VARCHAR(40) NOT NULL,
    `id` CHAR(36) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `memberId` CHAR(36) NOT NULL,
    `recordedById` CHAR(36) NOT NULL,
    `amount` DECIMAL(18, 2) NOT NULL,
    `reference` VARCHAR(120) NOT NULL,
    `journalId` CHAR(36) NOT NULL,

    INDEX `Contribution_memberId_cooperativeId_idx`(`memberId`, `cooperativeId`),
    INDEX `Contribution_recordedById_cooperativeId_idx`(`recordedById`, `cooperativeId`),
    INDEX `Contribution_cooperativeId_memberId_createdAt_id_idx`(`cooperativeId`, `memberId`, `createdAt`, `id`),
    UNIQUE INDEX `Contribution_cooperativeId_reference_key`(`cooperativeId`, `reference`),
    UNIQUE INDEX `Contribution_cooperativeId_journalId_key`(`cooperativeId`, `journalId`),
    CONSTRAINT `Contribution_valid` CHECK (
        (amount > 0)
    ),
    PRIMARY KEY (`cooperativeId`, `id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `Product` (
    `cooperativeId` VARCHAR(40) NOT NULL,
    `id` CHAR(36) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `name` VARCHAR(120) NOT NULL,
    `grade` VARCHAR(120) NOT NULL,
    `unit` VARCHAR(120) NOT NULL,
    `photoPath` VARCHAR(120) NULL,

    UNIQUE INDEX `Product_cooperativeId_name_grade_unit_key`(`cooperativeId`, `name`, `grade`, `unit`),
    PRIMARY KEY (`cooperativeId`, `id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `FarmerQuote` (
    `cooperativeId` VARCHAR(40) NOT NULL,
    `id` CHAR(36) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `productId` CHAR(36) NOT NULL,
    `farmerId` CHAR(36) NOT NULL,
    `revision` INTEGER NOT NULL,
    `unitPrice` DECIMAL(18, 2) NOT NULL,
    `delivery` DECIMAL(18, 2) NOT NULL,
    `maximum` INTEGER NOT NULL,
    `withdrawnAt` DATETIME(3) NULL,
    `supersededAt` DATETIME(3) NULL,
    `series` VARCHAR(120) NOT NULL,

    INDEX `FarmerQuote_farmerId_cooperativeId_idx`(`farmerId`, `cooperativeId`),
    INDEX `FarmerQuote_cooperativeId_productId_createdAt_idx`(`cooperativeId`, `productId`, `createdAt`),
    UNIQUE INDEX `FarmerQuote_cooperativeId_farmerId_series_revision_key`(`cooperativeId`, `farmerId`, `series`, `revision`),
    CONSTRAINT `FarmerQuote_valid` CHECK (
        (unitPrice > 0) AND
        (`revision` > 0) AND
        (`delivery` >= 0) AND
        (`maximum` > 0)
    ),
    PRIMARY KEY (`cooperativeId`, `id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `Proposal` (
    `cooperativeId` VARCHAR(40) NOT NULL,
    `id` CHAR(36) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `quoteId` CHAR(36) NOT NULL,
    `treasurerId` CHAR(36) NOT NULL,
    `quantity` INTEGER NOT NULL,
    `totalCost` DECIMAL(18, 2) NOT NULL,
    `sellingPrice` DECIMAL(18, 2) NOT NULL,
    `threshold` INTEGER NOT NULL,
    `eligibleCount` INTEGER NOT NULL,
    `deadline` DATETIME(3) NOT NULL,
    `publishedAt` DATETIME(3) NULL,
    `state` ENUM('DRAFT', 'OPEN', 'APPROVED', 'REJECTED', 'EXPIRED', 'INVALIDATED', 'PURCHASED') NOT NULL,

    INDEX `Proposal_cooperativeId_quoteId_idx`(`cooperativeId`, `quoteId`),
    INDEX `Proposal_treasurerId_cooperativeId_idx`(`treasurerId`, `cooperativeId`),
    INDEX `Proposal_cooperativeId_state_deadline_idx`(`cooperativeId`, `state`, `deadline`),
    CONSTRAINT `Proposal_valid` CHECK (
        (`threshold` <= eligibleCount AND totalCost > 0 AND sellingPrice > 0 AND (publishedAt IS NULL OR publishedAt < deadline)) AND
        (`quantity` > 0) AND
        (`threshold` > 0) AND
        (`eligibleCount` > 0) AND
        ((`state` = 'DRAFT') = (publishedAt IS NULL))
    ),
    PRIMARY KEY (`cooperativeId`, `id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `EligibleVoter` (
    `cooperativeId` VARCHAR(40) NOT NULL,
    `id` CHAR(36) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `proposalId` CHAR(36) NOT NULL,
    `memberId` CHAR(36) NOT NULL,

    INDEX `EligibleVoter_memberId_cooperativeId_idx`(`memberId`, `cooperativeId`),
    INDEX `EligibleVoter_cooperativeId_memberId_proposalId_idx`(`cooperativeId`, `memberId`, `proposalId`),
    UNIQUE INDEX `EligibleVoter_cooperativeId_proposalId_memberId_key`(`cooperativeId`, `proposalId`, `memberId`),
    PRIMARY KEY (`cooperativeId`, `id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `Vote` (
    `cooperativeId` VARCHAR(40) NOT NULL,
    `id` CHAR(36) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `eligibilityId` CHAR(36) NOT NULL,
    `approve` BOOLEAN NOT NULL,

    UNIQUE INDEX `Vote_cooperativeId_eligibilityId_key`(`cooperativeId`, `eligibilityId`),
    PRIMARY KEY (`cooperativeId`, `id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `Purchase` (
    `cooperativeId` VARCHAR(40) NOT NULL,
    `id` CHAR(36) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `proposalId` CHAR(36) NOT NULL,
    `paidById` CHAR(36) NOT NULL,
    `journalId` CHAR(36) NOT NULL,

    INDEX `Purchase_paidById_cooperativeId_idx`(`paidById`, `cooperativeId`),
    UNIQUE INDEX `Purchase_cooperativeId_proposalId_key`(`cooperativeId`, `proposalId`),
    UNIQUE INDEX `Purchase_cooperativeId_journalId_key`(`cooperativeId`, `journalId`),
    PRIMARY KEY (`cooperativeId`, `id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `PurchaseLine` (
    `cooperativeId` VARCHAR(40) NOT NULL,
    `id` CHAR(36) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `purchaseId` CHAR(36) NOT NULL,
    `quantity` INTEGER NOT NULL,
    `totalCost` DECIMAL(18, 2) NOT NULL,
    `received` INTEGER NOT NULL DEFAULT 0,
    `refunded` INTEGER NOT NULL DEFAULT 0,

    UNIQUE INDEX `PurchaseLine_cooperativeId_purchaseId_key`(`cooperativeId`, `purchaseId`),
    CONSTRAINT `PurchaseLine_valid` CHECK (
        (totalCost > 0 AND received + refunded <= `quantity`) AND
        (`quantity` > 0) AND
        (`received` >= 0) AND
        (`refunded` >= 0)
    ),
    PRIMARY KEY (`cooperativeId`, `id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `Delivery` (
    `cooperativeId` VARCHAR(40) NOT NULL,
    `id` CHAR(36) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `lineId` CHAR(36) NOT NULL,
    `staffId` CHAR(36) NOT NULL,
    `reference` VARCHAR(120) NOT NULL,
    `accepted` INTEGER NOT NULL DEFAULT 0,
    `rejected` INTEGER NOT NULL DEFAULT 0,
    `reason` VARCHAR(500) NULL,
    `journalId` CHAR(36) NULL,

    INDEX `Delivery_staffId_cooperativeId_idx`(`staffId`, `cooperativeId`),
    INDEX `Delivery_cooperativeId_lineId_createdAt_idx`(`cooperativeId`, `lineId`, `createdAt`),
    UNIQUE INDEX `Delivery_cooperativeId_reference_key`(`cooperativeId`, `reference`),
    UNIQUE INDEX `Delivery_cooperativeId_journalId_key`(`cooperativeId`, `journalId`),
    CONSTRAINT `Delivery_valid` CHECK (
        (accepted + rejected > 0 AND (rejected = 0 OR reason IS NOT NULL)) AND
        (`accepted` >= 0) AND
        (accepted > 0 OR journalId IS NULL)
    ),
    PRIMARY KEY (`cooperativeId`, `id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `SupplierRefund` (
    `cooperativeId` VARCHAR(40) NOT NULL,
    `id` CHAR(36) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `lineId` CHAR(36) NOT NULL,
    `treasurerId` CHAR(36) NOT NULL,
    `reference` VARCHAR(120) NOT NULL,
    `quantity` INTEGER NOT NULL,
    `amount` DECIMAL(18, 2) NOT NULL,
    `journalId` CHAR(36) NOT NULL,

    INDEX `SupplierRefund_cooperativeId_lineId_idx`(`cooperativeId`, `lineId`),
    INDEX `SupplierRefund_treasurerId_cooperativeId_idx`(`treasurerId`, `cooperativeId`),
    UNIQUE INDEX `SupplierRefund_cooperativeId_reference_key`(`cooperativeId`, `reference`),
    UNIQUE INDEX `SupplierRefund_cooperativeId_journalId_key`(`cooperativeId`, `journalId`),
    CONSTRAINT `SupplierRefund_valid` CHECK (
        (amount > 0) AND
        (`quantity` > 0)
    ),
    PRIMARY KEY (`cooperativeId`, `id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `Batch` (
    `cooperativeId` VARCHAR(40) NOT NULL,
    `id` CHAR(36) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `deliveryId` CHAR(36) NOT NULL,
    `quantity` INTEGER NOT NULL,
    `onHand` INTEGER NOT NULL DEFAULT 0,
    `reserved` INTEGER NOT NULL DEFAULT 0,
    `totalCost` DECIMAL(18, 2) NOT NULL,
    `extraCentUnits` INTEGER NOT NULL DEFAULT 0,
    `blocked` BOOLEAN NOT NULL DEFAULT false,

    INDEX `Batch_cooperativeId_blocked_createdAt_id_idx`(`cooperativeId`, `blocked`, `createdAt`, `id`),
    UNIQUE INDEX `Batch_cooperativeId_deliveryId_key`(`cooperativeId`, `deliveryId`),
    CONSTRAINT `Batch_valid` CHECK (
        (`reserved` <= onHand AND onHand <= `quantity` AND extraCentUnits <= `quantity`) AND
        (`quantity` > 0) AND
        (`onHand` >= 0) AND
        (`reserved` >= 0) AND
        (`totalCost` >= 0) AND
        (`extraCentUnits` >= 0) AND
        (`quantity` > 0)
    ),
    PRIMARY KEY (`cooperativeId`, `id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `Listing` (
    `cooperativeId` VARCHAR(40) NOT NULL,
    `id` CHAR(36) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `productId` CHAR(36) NOT NULL,
    `pricedById` CHAR(36) NOT NULL,
    `price` DECIMAL(18, 2) NOT NULL,
    `published` BOOLEAN NOT NULL,

    INDEX `Listing_pricedById_cooperativeId_idx`(`pricedById`, `cooperativeId`),
    INDEX `Listing_cooperativeId_published_createdAt_idx`(`cooperativeId`, `published`, `createdAt`),
    UNIQUE INDEX `Listing_cooperativeId_productId_key`(`cooperativeId`, `productId`),
    CONSTRAINT `Listing_valid` CHECK (
        (price > 0)
    ),
    PRIMARY KEY (`cooperativeId`, `id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `StockCount` (
    `cooperativeId` VARCHAR(40) NOT NULL,
    `id` CHAR(36) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `batchId` CHAR(36) NOT NULL,
    `staffId` CHAR(36) NOT NULL,
    `expected` INTEGER NOT NULL DEFAULT 0,
    `observed` INTEGER NOT NULL DEFAULT 0,
    `reason` VARCHAR(500) NULL,
    `resolvedAt` DATETIME(3) NULL,

    INDEX `StockCount_staffId_cooperativeId_idx`(`staffId`, `cooperativeId`),
    INDEX `StockCount_cooperativeId_batchId_createdAt_idx`(`cooperativeId`, `batchId`, `createdAt`),
    CONSTRAINT `StockCount_valid` CHECK (
        (expected = observed OR reason IS NOT NULL) AND
        (`expected` >= 0) AND
        (`observed` >= 0)
    ),
    PRIMARY KEY (`cooperativeId`, `id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `StockLoss` (
    `cooperativeId` VARCHAR(40) NOT NULL,
    `id` CHAR(36) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `countId` CHAR(36) NOT NULL,
    `treasurerId` CHAR(36) NOT NULL,
    `quantity` INTEGER NOT NULL,
    `cost` DECIMAL(18, 2) NOT NULL,
    `evidence` VARCHAR(500) NOT NULL,
    `journalId` CHAR(36) NOT NULL,

    INDEX `StockLoss_treasurerId_cooperativeId_idx`(`treasurerId`, `cooperativeId`),
    UNIQUE INDEX `StockLoss_cooperativeId_countId_key`(`cooperativeId`, `countId`),
    UNIQUE INDEX `StockLoss_cooperativeId_journalId_key`(`cooperativeId`, `journalId`),
    CONSTRAINT `StockLoss_valid` CHECK (
        (`quantity` > 0) AND
        (`cost` >= 0)
    ),
    PRIMARY KEY (`cooperativeId`, `id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `BasketItem` (
    `cooperativeId` VARCHAR(40) NOT NULL,
    `id` CHAR(36) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `buyerId` CHAR(36) NOT NULL,
    `listingId` CHAR(36) NOT NULL,
    `quantity` INTEGER NOT NULL,

    INDEX `BasketItem_buyerId_cooperativeId_idx`(`buyerId`, `cooperativeId`),
    INDEX `BasketItem_cooperativeId_listingId_idx`(`cooperativeId`, `listingId`),
    UNIQUE INDEX `BasketItem_cooperativeId_buyerId_listingId_key`(`cooperativeId`, `buyerId`, `listingId`),
    CONSTRAINT `BasketItem_valid` CHECK (
        (`quantity` > 0)
    ),
    PRIMARY KEY (`cooperativeId`, `id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `PickupSlot` (
    `cooperativeId` VARCHAR(40) NOT NULL,
    `id` CHAR(36) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `staffId` CHAR(36) NOT NULL,
    `startsAt` DATETIME(3) NOT NULL,
    `endsAt` DATETIME(3) NOT NULL,
    `capacity` INTEGER NOT NULL,
    `committed` INTEGER NOT NULL DEFAULT 0,

    INDEX `PickupSlot_staffId_cooperativeId_idx`(`staffId`, `cooperativeId`),
    UNIQUE INDEX `PickupSlot_cooperativeId_startsAt_key`(`cooperativeId`, `startsAt`),
    CONSTRAINT `PickupSlot_valid` CHECK (
        (startsAt < endsAt AND `committed` <= `capacity`) AND
        (`capacity` > 0) AND
        (`committed` >= 0)
    ),
    PRIMARY KEY (`cooperativeId`, `id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `CustomerOrder` (
    `cooperativeId` VARCHAR(40) NOT NULL,
    `id` CHAR(36) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `buyerId` CHAR(36) NOT NULL,
    `slotId` CHAR(36) NOT NULL,
    `state` ENUM('HELD', 'FAILED', 'EXPIRED', 'CANCELLED', 'PAID', 'PACKING', 'READY', 'COLLECTED') NOT NULL,
    `expiresAt` DATETIME(3) NOT NULL,
    `total` DECIMAL(18, 2) NOT NULL,
    `arrivedAt` DATETIME(3) NULL,
    `arrivalStaffId` CHAR(36) NULL,
    `closedAt` DATETIME(3) NULL,

    INDEX `CustomerOrder_buyerId_cooperativeId_idx`(`buyerId`, `cooperativeId`),
    INDEX `CustomerOrder_arrivalStaffId_cooperativeId_idx`(`arrivalStaffId`, `cooperativeId`),
    INDEX `CustomerOrder_cooperativeId_buyerId_createdAt_id_idx`(`cooperativeId`, `buyerId`, `createdAt`, `id`),
    INDEX `CustomerOrder_cooperativeId_slotId_state_createdAt_idx`(`cooperativeId`, `slotId`, `state`, `createdAt`),
    INDEX `CustomerOrder_cooperativeId_state_expiresAt_idx`(`cooperativeId`, `state`, `expiresAt`),
    CONSTRAINT `CustomerOrder_valid` CHECK (
        (total > 0 AND expiresAt > createdAt AND (arrivedAt IS NULL) = (arrivalStaffId IS NULL)) AND
        ((`state` IN ('EXPIRED','CANCELLED','FAILED','COLLECTED')) = (closedAt IS NOT NULL))
    ),
    PRIMARY KEY (`cooperativeId`, `id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `OrderLine` (
    `cooperativeId` VARCHAR(40) NOT NULL,
    `id` CHAR(36) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `orderId` CHAR(36) NOT NULL,
    `listingId` CHAR(36) NOT NULL,
    `quantity` INTEGER NOT NULL,
    `unitPrice` DECIMAL(18, 2) NOT NULL,

    INDEX `OrderLine_cooperativeId_listingId_idx`(`cooperativeId`, `listingId`),
    UNIQUE INDEX `OrderLine_cooperativeId_orderId_listingId_key`(`cooperativeId`, `orderId`, `listingId`),
    CONSTRAINT `OrderLine_valid` CHECK (
        (unitPrice > 0) AND
        (`quantity` > 0)
    ),
    PRIMARY KEY (`cooperativeId`, `id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `Allocation` (
    `cooperativeId` VARCHAR(40) NOT NULL,
    `id` CHAR(36) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `lineId` CHAR(36) NOT NULL,
    `batchId` CHAR(36) NOT NULL,
    `quantity` INTEGER NOT NULL,
    `cost` DECIMAL(18, 2) NOT NULL,
    `extraCentUnits` INTEGER NOT NULL DEFAULT 0,
    `state` ENUM('RESERVED', 'RELEASED', 'CONSUMED') NOT NULL,

    INDEX `Allocation_cooperativeId_batchId_state_idx`(`cooperativeId`, `batchId`, `state`),
    UNIQUE INDEX `Allocation_cooperativeId_lineId_batchId_key`(`cooperativeId`, `lineId`, `batchId`),
    CONSTRAINT `Allocation_valid` CHECK (
        (extraCentUnits <= `quantity`) AND
        (`quantity` > 0) AND
        (`cost` >= 0) AND
        (`extraCentUnits` >= 0)
    ),
    PRIMARY KEY (`cooperativeId`, `id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `PaymentEvent` (
    `cooperativeId` VARCHAR(40) NOT NULL,
    `id` CHAR(36) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `orderId` CHAR(36) NOT NULL,
    `kind` ENUM('SUCCESS', 'FAILURE', 'REFUND') NOT NULL,
    `amount` DECIMAL(18, 2) NOT NULL,
    `reference` VARCHAR(120) NOT NULL,
    `journalId` CHAR(36) NULL,

    UNIQUE INDEX `PaymentEvent_cooperativeId_orderId_kind_key`(`cooperativeId`, `orderId`, `kind`),
    UNIQUE INDEX `PaymentEvent_cooperativeId_orderId_id_kind_key`(`cooperativeId`, `orderId`, `id`, `kind`),
    UNIQUE INDEX `PaymentEvent_cooperativeId_reference_key`(`cooperativeId`, `reference`),
    UNIQUE INDEX `PaymentEvent_cooperativeId_journalId_key`(`cooperativeId`, `journalId`),
    CONSTRAINT `PaymentEvent_valid` CHECK (
        (amount > 0 AND ((`kind` = 'FAILURE') = (journalId IS NULL)))
    ),
    PRIMARY KEY (`cooperativeId`, `id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `Receipt` (
    `cooperativeId` VARCHAR(40) NOT NULL,
    `id` CHAR(36) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `orderId` CHAR(36) NOT NULL,
    `paymentId` CHAR(36) NOT NULL,
    `paymentKind` ENUM('SUCCESS', 'FAILURE', 'REFUND') NOT NULL DEFAULT 'SUCCESS',
    `codeHash` CHAR(64) NOT NULL,
    `encryptedCode` VARCHAR(500) NOT NULL,
    `invalidatedAt` DATETIME(3) NULL,

    INDEX `Receipt_cooperativeId_orderId_paymentId_paymentKind_idx`(`cooperativeId`, `orderId`, `paymentId`, `paymentKind`),
    UNIQUE INDEX `Receipt_cooperativeId_orderId_key`(`cooperativeId`, `orderId`),
    UNIQUE INDEX `Receipt_cooperativeId_paymentId_key`(`cooperativeId`, `paymentId`),
    UNIQUE INDEX `Receipt_cooperativeId_codeHash_key`(`cooperativeId`, `codeHash`),
    CONSTRAINT `Receipt_valid` CHECK (
        (paymentKind = 'SUCCESS')
    ),
    PRIMARY KEY (`cooperativeId`, `id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `Handover` (
    `cooperativeId` VARCHAR(40) NOT NULL,
    `id` CHAR(36) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `orderId` CHAR(36) NOT NULL,
    `staffId` CHAR(36) NOT NULL,
    `saleId` CHAR(36) NOT NULL,
    `costId` CHAR(36) NOT NULL,

    INDEX `Handover_staffId_cooperativeId_idx`(`staffId`, `cooperativeId`),
    UNIQUE INDEX `Handover_cooperativeId_orderId_key`(`cooperativeId`, `orderId`),
    UNIQUE INDEX `Handover_cooperativeId_saleId_key`(`cooperativeId`, `saleId`),
    UNIQUE INDEX `Handover_cooperativeId_costId_key`(`cooperativeId`, `costId`),
    CONSTRAINT `Handover_valid` CHECK (
        (saleId <> costId)
    ),
    PRIMARY KEY (`cooperativeId`, `id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `StockMovement` (
    `cooperativeId` VARCHAR(40) NOT NULL,
    `id` CHAR(36) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `batchId` CHAR(36) NOT NULL,
    `actorId` CHAR(36) NOT NULL,
    `kind` ENUM('RECEIVE', 'RESERVE', 'RELEASE', 'CONSUME', 'LOSS') NOT NULL,
    `quantity` INTEGER NOT NULL,
    `cost` DECIMAL(18, 2) NOT NULL,
    `allocationId` CHAR(36) NULL,
    `lossId` CHAR(36) NULL,
    `source` VARCHAR(120) NOT NULL,

    INDEX `StockMovement_actorId_cooperativeId_idx`(`actorId`, `cooperativeId`),
    INDEX `StockMovement_cooperativeId_batchId_createdAt_id_idx`(`cooperativeId`, `batchId`, `createdAt`, `id`),
    UNIQUE INDEX `StockMovement_cooperativeId_source_kind_key`(`cooperativeId`, `source`, `kind`),
    UNIQUE INDEX `StockMovement_cooperativeId_allocationId_kind_key`(`cooperativeId`, `allocationId`, `kind`),
    UNIQUE INDEX `StockMovement_cooperativeId_lossId_key`(`cooperativeId`, `lossId`),
    CONSTRAINT `StockMovement_valid` CHECK (
        ((`kind` IN ('RESERVE','RELEASE','CONSUME')) = (allocationId IS NOT NULL) AND (`kind` = 'LOSS') = (lossId IS NOT NULL)) AND
        (`quantity` > 0) AND
        (`cost` >= 0)
    ),
    PRIMARY KEY (`cooperativeId`, `id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `Expense` (
    `cooperativeId` VARCHAR(40) NOT NULL,
    `id` CHAR(36) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `treasurerId` CHAR(36) NOT NULL,
    `amount` DECIMAL(18, 2) NOT NULL,
    `category` VARCHAR(120) NOT NULL,
    `reference` VARCHAR(120) NOT NULL,
    `reason` VARCHAR(500) NOT NULL,
    `journalId` CHAR(36) NOT NULL,

    INDEX `Expense_treasurerId_cooperativeId_idx`(`treasurerId`, `cooperativeId`),
    INDEX `Expense_cooperativeId_createdAt_id_idx`(`cooperativeId`, `createdAt`, `id`),
    UNIQUE INDEX `Expense_cooperativeId_reference_key`(`cooperativeId`, `reference`),
    UNIQUE INDEX `Expense_cooperativeId_journalId_key`(`cooperativeId`, `journalId`),
    CONSTRAINT `Expense_valid` CHECK (
        (amount > 0)
    ),
    PRIMARY KEY (`cooperativeId`, `id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `CommandResult` (
    `cooperativeId` VARCHAR(40) NOT NULL,
    `id` CHAR(36) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `actorId` CHAR(36) NOT NULL,
    `operation` VARCHAR(120) NOT NULL,
    `keyHash` CHAR(64) NOT NULL,
    `fingerprint` CHAR(64) NOT NULL,
    `outcome` JSON NOT NULL,

    INDEX `CommandResult_actorId_cooperativeId_idx`(`actorId`, `cooperativeId`),
    UNIQUE INDEX `CommandResult_cooperativeId_actorId_operation_keyHash_key`(`cooperativeId`, `actorId`, `operation`, `keyHash`),
    PRIMARY KEY (`cooperativeId`, `id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `OutboxJob` (
    `cooperativeId` VARCHAR(40) NOT NULL,
    `id` CHAR(36) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `operation` VARCHAR(120) NOT NULL,
    `source` VARCHAR(120) NOT NULL,
    `state` ENUM('PENDING', 'LEASED', 'DONE', 'EXHAUSTED') NOT NULL,
    `dueAt` DATETIME(3) NOT NULL,
    `leaseUntil` DATETIME(3) NULL,
    `leaseToken` CHAR(64) NULL,
    `attempts` INTEGER NOT NULL DEFAULT 0,

    INDEX `OutboxJob_cooperativeId_state_dueAt_id_idx`(`cooperativeId`, `state`, `dueAt`, `id`),
    INDEX `OutboxJob_cooperativeId_state_leaseUntil_idx`(`cooperativeId`, `state`, `leaseUntil`),
    UNIQUE INDEX `OutboxJob_cooperativeId_operation_source_key`(`cooperativeId`, `operation`, `source`),
    CONSTRAINT `OutboxJob_valid` CHECK (
        ((`state` = 'LEASED') = (leaseUntil IS NOT NULL) AND (leaseUntil IS NULL) = (leaseToken IS NULL)) AND
        (`attempts` >= 0)
    ),
    PRIMARY KEY (`cooperativeId`, `id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateIndex
CREATE UNIQUE INDEX `Journal_cooperativeId_id_key` ON `Journal`(`cooperativeId`, `id`);

-- AddForeignKey
ALTER TABLE `Contribution` ADD CONSTRAINT `Contribution_memberId_cooperativeId_fkey` FOREIGN KEY (`memberId`, `cooperativeId`) REFERENCES `Membership`(`accountId`, `cooperativeId`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `Contribution` ADD CONSTRAINT `Contribution_recordedById_cooperativeId_fkey` FOREIGN KEY (`recordedById`, `cooperativeId`) REFERENCES `Membership`(`accountId`, `cooperativeId`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `Contribution` ADD CONSTRAINT `Contribution_cooperativeId_journalId_fkey` FOREIGN KEY (`cooperativeId`, `journalId`) REFERENCES `Journal`(`cooperativeId`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `Product` ADD CONSTRAINT `Product_cooperativeId_fkey` FOREIGN KEY (`cooperativeId`) REFERENCES `Cooperative`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `FarmerQuote` ADD CONSTRAINT `FarmerQuote_cooperativeId_productId_fkey` FOREIGN KEY (`cooperativeId`, `productId`) REFERENCES `Product`(`cooperativeId`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `FarmerQuote` ADD CONSTRAINT `FarmerQuote_farmerId_cooperativeId_fkey` FOREIGN KEY (`farmerId`, `cooperativeId`) REFERENCES `Membership`(`accountId`, `cooperativeId`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `Proposal` ADD CONSTRAINT `Proposal_cooperativeId_quoteId_fkey` FOREIGN KEY (`cooperativeId`, `quoteId`) REFERENCES `FarmerQuote`(`cooperativeId`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `Proposal` ADD CONSTRAINT `Proposal_treasurerId_cooperativeId_fkey` FOREIGN KEY (`treasurerId`, `cooperativeId`) REFERENCES `Membership`(`accountId`, `cooperativeId`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `EligibleVoter` ADD CONSTRAINT `EligibleVoter_cooperativeId_proposalId_fkey` FOREIGN KEY (`cooperativeId`, `proposalId`) REFERENCES `Proposal`(`cooperativeId`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `EligibleVoter` ADD CONSTRAINT `EligibleVoter_memberId_cooperativeId_fkey` FOREIGN KEY (`memberId`, `cooperativeId`) REFERENCES `Membership`(`accountId`, `cooperativeId`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `Vote` ADD CONSTRAINT `Vote_cooperativeId_eligibilityId_fkey` FOREIGN KEY (`cooperativeId`, `eligibilityId`) REFERENCES `EligibleVoter`(`cooperativeId`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `Purchase` ADD CONSTRAINT `Purchase_cooperativeId_proposalId_fkey` FOREIGN KEY (`cooperativeId`, `proposalId`) REFERENCES `Proposal`(`cooperativeId`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `Purchase` ADD CONSTRAINT `Purchase_paidById_cooperativeId_fkey` FOREIGN KEY (`paidById`, `cooperativeId`) REFERENCES `Membership`(`accountId`, `cooperativeId`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `Purchase` ADD CONSTRAINT `Purchase_cooperativeId_journalId_fkey` FOREIGN KEY (`cooperativeId`, `journalId`) REFERENCES `Journal`(`cooperativeId`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `PurchaseLine` ADD CONSTRAINT `PurchaseLine_cooperativeId_purchaseId_fkey` FOREIGN KEY (`cooperativeId`, `purchaseId`) REFERENCES `Purchase`(`cooperativeId`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `Delivery` ADD CONSTRAINT `Delivery_cooperativeId_lineId_fkey` FOREIGN KEY (`cooperativeId`, `lineId`) REFERENCES `PurchaseLine`(`cooperativeId`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `Delivery` ADD CONSTRAINT `Delivery_staffId_cooperativeId_fkey` FOREIGN KEY (`staffId`, `cooperativeId`) REFERENCES `Membership`(`accountId`, `cooperativeId`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `Delivery` ADD CONSTRAINT `Delivery_cooperativeId_journalId_fkey` FOREIGN KEY (`cooperativeId`, `journalId`) REFERENCES `Journal`(`cooperativeId`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `SupplierRefund` ADD CONSTRAINT `SupplierRefund_cooperativeId_lineId_fkey` FOREIGN KEY (`cooperativeId`, `lineId`) REFERENCES `PurchaseLine`(`cooperativeId`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `SupplierRefund` ADD CONSTRAINT `SupplierRefund_treasurerId_cooperativeId_fkey` FOREIGN KEY (`treasurerId`, `cooperativeId`) REFERENCES `Membership`(`accountId`, `cooperativeId`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `SupplierRefund` ADD CONSTRAINT `SupplierRefund_cooperativeId_journalId_fkey` FOREIGN KEY (`cooperativeId`, `journalId`) REFERENCES `Journal`(`cooperativeId`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `Batch` ADD CONSTRAINT `Batch_cooperativeId_deliveryId_fkey` FOREIGN KEY (`cooperativeId`, `deliveryId`) REFERENCES `Delivery`(`cooperativeId`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `Listing` ADD CONSTRAINT `Listing_cooperativeId_productId_fkey` FOREIGN KEY (`cooperativeId`, `productId`) REFERENCES `Product`(`cooperativeId`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `Listing` ADD CONSTRAINT `Listing_pricedById_cooperativeId_fkey` FOREIGN KEY (`pricedById`, `cooperativeId`) REFERENCES `Membership`(`accountId`, `cooperativeId`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `StockCount` ADD CONSTRAINT `StockCount_cooperativeId_batchId_fkey` FOREIGN KEY (`cooperativeId`, `batchId`) REFERENCES `Batch`(`cooperativeId`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `StockCount` ADD CONSTRAINT `StockCount_staffId_cooperativeId_fkey` FOREIGN KEY (`staffId`, `cooperativeId`) REFERENCES `Membership`(`accountId`, `cooperativeId`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `StockLoss` ADD CONSTRAINT `StockLoss_cooperativeId_countId_fkey` FOREIGN KEY (`cooperativeId`, `countId`) REFERENCES `StockCount`(`cooperativeId`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `StockLoss` ADD CONSTRAINT `StockLoss_treasurerId_cooperativeId_fkey` FOREIGN KEY (`treasurerId`, `cooperativeId`) REFERENCES `Membership`(`accountId`, `cooperativeId`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `StockLoss` ADD CONSTRAINT `StockLoss_cooperativeId_journalId_fkey` FOREIGN KEY (`cooperativeId`, `journalId`) REFERENCES `Journal`(`cooperativeId`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `BasketItem` ADD CONSTRAINT `BasketItem_buyerId_cooperativeId_fkey` FOREIGN KEY (`buyerId`, `cooperativeId`) REFERENCES `Membership`(`accountId`, `cooperativeId`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `BasketItem` ADD CONSTRAINT `BasketItem_cooperativeId_listingId_fkey` FOREIGN KEY (`cooperativeId`, `listingId`) REFERENCES `Listing`(`cooperativeId`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `PickupSlot` ADD CONSTRAINT `PickupSlot_staffId_cooperativeId_fkey` FOREIGN KEY (`staffId`, `cooperativeId`) REFERENCES `Membership`(`accountId`, `cooperativeId`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `PickupSlot` ADD CONSTRAINT `PickupSlot_cooperativeId_fkey` FOREIGN KEY (`cooperativeId`) REFERENCES `Cooperative`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `CustomerOrder` ADD CONSTRAINT `CustomerOrder_buyerId_cooperativeId_fkey` FOREIGN KEY (`buyerId`, `cooperativeId`) REFERENCES `Membership`(`accountId`, `cooperativeId`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `CustomerOrder` ADD CONSTRAINT `CustomerOrder_cooperativeId_slotId_fkey` FOREIGN KEY (`cooperativeId`, `slotId`) REFERENCES `PickupSlot`(`cooperativeId`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `CustomerOrder` ADD CONSTRAINT `CustomerOrder_arrivalStaffId_cooperativeId_fkey` FOREIGN KEY (`arrivalStaffId`, `cooperativeId`) REFERENCES `Membership`(`accountId`, `cooperativeId`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `OrderLine` ADD CONSTRAINT `OrderLine_cooperativeId_orderId_fkey` FOREIGN KEY (`cooperativeId`, `orderId`) REFERENCES `CustomerOrder`(`cooperativeId`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `OrderLine` ADD CONSTRAINT `OrderLine_cooperativeId_listingId_fkey` FOREIGN KEY (`cooperativeId`, `listingId`) REFERENCES `Listing`(`cooperativeId`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `Allocation` ADD CONSTRAINT `Allocation_cooperativeId_lineId_fkey` FOREIGN KEY (`cooperativeId`, `lineId`) REFERENCES `OrderLine`(`cooperativeId`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `Allocation` ADD CONSTRAINT `Allocation_cooperativeId_batchId_fkey` FOREIGN KEY (`cooperativeId`, `batchId`) REFERENCES `Batch`(`cooperativeId`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `PaymentEvent` ADD CONSTRAINT `PaymentEvent_cooperativeId_orderId_fkey` FOREIGN KEY (`cooperativeId`, `orderId`) REFERENCES `CustomerOrder`(`cooperativeId`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `PaymentEvent` ADD CONSTRAINT `PaymentEvent_cooperativeId_journalId_fkey` FOREIGN KEY (`cooperativeId`, `journalId`) REFERENCES `Journal`(`cooperativeId`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `Receipt` ADD CONSTRAINT `Receipt_cooperativeId_orderId_fkey` FOREIGN KEY (`cooperativeId`, `orderId`) REFERENCES `CustomerOrder`(`cooperativeId`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `Receipt` ADD CONSTRAINT `Receipt_cooperativeId_orderId_paymentId_paymentKind_fkey` FOREIGN KEY (`cooperativeId`, `orderId`, `paymentId`, `paymentKind`) REFERENCES `PaymentEvent`(`cooperativeId`, `orderId`, `id`, `kind`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `Handover` ADD CONSTRAINT `Handover_cooperativeId_orderId_fkey` FOREIGN KEY (`cooperativeId`, `orderId`) REFERENCES `CustomerOrder`(`cooperativeId`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `Handover` ADD CONSTRAINT `Handover_staffId_cooperativeId_fkey` FOREIGN KEY (`staffId`, `cooperativeId`) REFERENCES `Membership`(`accountId`, `cooperativeId`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `Handover` ADD CONSTRAINT `Handover_cooperativeId_saleId_fkey` FOREIGN KEY (`cooperativeId`, `saleId`) REFERENCES `Journal`(`cooperativeId`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `Handover` ADD CONSTRAINT `Handover_cooperativeId_costId_fkey` FOREIGN KEY (`cooperativeId`, `costId`) REFERENCES `Journal`(`cooperativeId`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `StockMovement` ADD CONSTRAINT `StockMovement_cooperativeId_batchId_fkey` FOREIGN KEY (`cooperativeId`, `batchId`) REFERENCES `Batch`(`cooperativeId`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `StockMovement` ADD CONSTRAINT `StockMovement_actorId_cooperativeId_fkey` FOREIGN KEY (`actorId`, `cooperativeId`) REFERENCES `Membership`(`accountId`, `cooperativeId`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `StockMovement` ADD CONSTRAINT `StockMovement_cooperativeId_allocationId_fkey` FOREIGN KEY (`cooperativeId`, `allocationId`) REFERENCES `Allocation`(`cooperativeId`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `StockMovement` ADD CONSTRAINT `StockMovement_cooperativeId_lossId_fkey` FOREIGN KEY (`cooperativeId`, `lossId`) REFERENCES `StockLoss`(`cooperativeId`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `Expense` ADD CONSTRAINT `Expense_treasurerId_cooperativeId_fkey` FOREIGN KEY (`treasurerId`, `cooperativeId`) REFERENCES `Membership`(`accountId`, `cooperativeId`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `Expense` ADD CONSTRAINT `Expense_cooperativeId_journalId_fkey` FOREIGN KEY (`cooperativeId`, `journalId`) REFERENCES `Journal`(`cooperativeId`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `CommandResult` ADD CONSTRAINT `CommandResult_actorId_cooperativeId_fkey` FOREIGN KEY (`actorId`, `cooperativeId`) REFERENCES `Membership`(`accountId`, `cooperativeId`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `CommandResult` ADD CONSTRAINT `CommandResult_cooperativeId_fkey` FOREIGN KEY (`cooperativeId`) REFERENCES `Cooperative`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `OutboxJob` ADD CONSTRAINT `OutboxJob_cooperativeId_fkey` FOREIGN KEY (`cooperativeId`) REFERENCES `Cooperative`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;
