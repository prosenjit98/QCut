-- CreateEnum
CREATE TYPE "UserRole" AS ENUM ('CUSTOMER', 'OWNER');

-- CreateEnum
CREATE TYPE "AdminRole" AS ENUM ('SUPER_ADMIN', 'AGENT');

-- CreateEnum
CREATE TYPE "AdminCapability" AS ENUM ('COMPLIANCE_READER');

-- CreateEnum
CREATE TYPE "UserStatus" AS ENUM ('ACTIVE', 'BLOCKED', 'DELETED');

-- CreateEnum
CREATE TYPE "FallbackChannel" AS ENUM ('WHATSAPP', 'SMS', 'NONE');

-- CreateEnum
CREATE TYPE "OtpChannel" AS ENUM ('WHATSAPP', 'SMS');

-- CreateEnum
CREATE TYPE "OtpPurpose" AS ENUM ('LOGIN', 'PIN_RESET', 'DRAFT_ACCEPT', 'DELETION_REQUEST');

-- CreateEnum
CREATE TYPE "Platform" AS ENUM ('android', 'ios', 'web');

-- CreateEnum
CREATE TYPE "SalonType" AS ENUM ('MALE', 'FEMALE', 'UNISEX');

-- CreateEnum
CREATE TYPE "SalonStatus" AS ENUM ('DRAFT', 'SUBMITTED', 'VERIFIED', 'CHANGES_REQUESTED', 'REJECTED', 'SUSPENDED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "PinSource" AS ENUM ('OWNER', 'AGENT');

-- CreateEnum
CREATE TYPE "QueueDayStatus" AS ENUM ('OPEN', 'CLOSING', 'CLOSED');

-- CreateEnum
CREATE TYPE "CloseReason" AS ENUM ('SERVE_REMAINING', 'OWNER_NOW', 'AUTO_CLOSE', 'CUTOVER', 'ADMIN');

-- CreateEnum
CREATE TYPE "ChairState" AS ENUM ('FREE', 'RESERVED', 'BUSY');

-- CreateEnum
CREATE TYPE "EntrySource" AS ENUM ('APP', 'WALK_IN');

-- CreateEnum
CREATE TYPE "EntryState" AS ENUM ('WAITING', 'NEAR', 'SERVING', 'COMPLETED', 'MISSED', 'REMOVED', 'LEFT');

-- CreateEnum
CREATE TYPE "LocationTrust" AS ENUM ('VERIFIED', 'APPROXIMATE');

-- CreateEnum
CREATE TYPE "TrustReason" AS ENUM ('OK', 'POOR_ACCURACY', 'MOCK_LOCATION', 'NO_FIX', 'STALE_FIX', 'WALK_IN');

-- CreateEnum
CREATE TYPE "ArrivalTrust" AS ENUM ('VERIFIED', 'UNCONFIRMED', 'OWNER_CONFIRMED');

-- CreateEnum
CREATE TYPE "RemovalReason" AS ENUM ('OTHER', 'CUSTOMER_REQUEST', 'DUPLICATE', 'SERVICE_UNAVAILABLE', 'NOT_ELIGIBLE', 'MISCONDUCT', 'WALKED_OUT', 'DAY_CLOSED', 'ADMIN');

-- CreateEnum
CREATE TYPE "LeftReason" AS ENUM ('LEAVE', 'GIVE_UP', 'ACCOUNT_DELETED');

-- CreateEnum
CREATE TYPE "RestrictionReason" AS ENUM ('AUTO', 'ADMIN');

-- CreateEnum
CREATE TYPE "ConfigScope" AS ENUM ('GLOBAL', 'SALON');

-- CreateEnum
CREATE TYPE "ConfigSource" AS ENUM ('ADMIN', 'OWNER');

-- CreateEnum
CREATE TYPE "ActorType" AS ENUM ('CUSTOMER', 'OWNER', 'ADMIN', 'SYSTEM');

-- CreateEnum
CREATE TYPE "NotificationChannel" AS ENUM ('PUSH', 'SILENT_PUSH', 'WHATSAPP', 'SMS');

-- CreateEnum
CREATE TYPE "NotificationStatus" AS ENUM ('PENDING', 'SENT', 'DELIVERED', 'ACKED', 'FAILED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "NotificationPriority" AS ENUM ('HIGH', 'NORMAL', 'SILENT');

-- CreateEnum
CREATE TYPE "ComplianceRequestStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'CLOSED');

-- CreateEnum
CREATE TYPE "DeletionRequestStatus" AS ENUM ('PENDING', 'DONE', 'REJECTED');

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "role" "UserRole" NOT NULL,
    "displayName" TEXT,
    "language" TEXT NOT NULL DEFAULT 'bn',
    "status" "UserStatus" NOT NULL DEFAULT 'ACTIVE',
    "blockedReason" TEXT,
    "consentVersion" TEXT,
    "consentAt" TIMESTAMP(3),
    "fallbackChannel" "FallbackChannel" NOT NULL DEFAULT 'NONE',
    "ageConfirmedAt" TIMESTAMP(3),
    "lastOtpChannel" "OtpChannel",
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RoleBinding" (
    "id" TEXT NOT NULL,
    "phoneHash" TEXT NOT NULL,
    "role" "UserRole" NOT NULL,
    "until" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RoleBinding_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Device" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "deviceId" TEXT NOT NULL,
    "platform" "Platform" NOT NULL,
    "name" TEXT,
    "appVersion" TEXT,
    "pushToken" TEXT,
    "refreshTokenHash" TEXT,
    "refreshExpiresAt" TIMESTAMP(3),
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastHeartbeatAt" TIMESTAMP(3),
    "lastPingAckAt" TIMESTAMP(3),
    "boardMode" BOOLEAN NOT NULL DEFAULT false,
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Device_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OtpChallenge" (
    "id" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "purpose" "OtpPurpose" NOT NULL,
    "channel" "OtpChannel" NOT NULL,
    "codeHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "sends" INTEGER NOT NULL DEFAULT 1,
    "lastSentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "consumedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OtpChallenge_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OtpSend" (
    "id" TEXT NOT NULL,
    "challengeId" TEXT NOT NULL,
    "phoneHash" TEXT NOT NULL,
    "ipHash" TEXT,
    "channel" "OtpChannel" NOT NULL,
    "delivered" BOOLEAN,
    "costPaise" INTEGER,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OtpSend_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AdminUser" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "totpSecretEnc" TEXT,
    "role" "AdminRole" NOT NULL,
    "capabilities" "AdminCapability"[],
    "active" BOOLEAN NOT NULL DEFAULT true,
    "lastLoginAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AdminUser_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AdminSession" (
    "id" TEXT NOT NULL,
    "adminId" TEXT NOT NULL,
    "refreshTokenHash" TEXT NOT NULL,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AdminSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DeletionRequest" (
    "id" TEXT NOT NULL,
    "phoneHash" TEXT NOT NULL,
    "userId" TEXT,
    "source" TEXT NOT NULL,
    "reason" TEXT,
    "status" "DeletionRequestStatus" NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processedAt" TIMESTAMP(3),

    CONSTRAINT "DeletionRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "City" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "nameBn" TEXT,
    "centerLat" DOUBLE PRECISION NOT NULL,
    "centerLng" DOUBLE PRECISION NOT NULL,
    "radiusKm" DOUBLE PRECISION NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "City_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Zone" (
    "id" TEXT NOT NULL,
    "cityId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "Zone_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Area" (
    "id" TEXT NOT NULL,
    "zoneId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "nameBn" TEXT,
    "pinCode" TEXT NOT NULL,
    "centroidLat" DOUBLE PRECISION NOT NULL,
    "centroidLng" DOUBLE PRECISION NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "Area_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ServiceTemplate" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "salonType" "SalonType" NOT NULL,
    "name" TEXT NOT NULL,
    "nameBn" TEXT,
    "nameHi" TEXT,
    "durationMin" INTEGER NOT NULL,
    "queueable" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "ServiceTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FeedbackTag" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "salonType" "SalonType",
    "label" TEXT NOT NULL,
    "labelBn" TEXT,
    "labelHi" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "FeedbackTag_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NotificationTemplate" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "channel" "NotificationChannel" NOT NULL,
    "language" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "dltTemplateId" TEXT,
    "whatsappTemplateName" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "NotificationTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Salon" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "ownerUserId" TEXT,
    "createdByAgentId" TEXT,
    "draftOwnerPhoneHash" TEXT,
    "draftOwnerPhoneLast2" TEXT,
    "acceptedAt" TIMESTAMP(3),
    "name" TEXT NOT NULL,
    "type" "SalonType" NOT NULL,
    "address" TEXT NOT NULL,
    "areaId" TEXT NOT NULL,
    "pinCode" TEXT NOT NULL,
    "lat" DOUBLE PRECISION,
    "lng" DOUBLE PRECISION,
    "pinAccuracyM" DOUBLE PRECISION,
    "pinSource" "PinSource",
    "pinCapturedAt" TIMESTAMP(3),
    "phone" TEXT,
    "showPhone" BOOLEAN NOT NULL DEFAULT false,
    "privacyBoard" BOOLEAN NOT NULL DEFAULT false,
    "womenKidsOnly" BOOLEAN NOT NULL DEFAULT false,
    "hours" JSONB NOT NULL DEFAULT '[]',
    "closedTodayDate" TEXT,
    "closedTodayReason" TEXT,
    "chairsTotal" INTEGER NOT NULL,
    "ownerPinHash" TEXT,
    "status" "SalonStatus" NOT NULL DEFAULT 'DRAFT',
    "statusNote" TEXT,
    "submittedAt" TIMESTAMP(3),
    "verifiedAt" TIMESTAMP(3),
    "suspendedAt" TIMESTAMP(3),
    "archivedAt" TIMESTAMP(3),
    "purgeAfter" TIMESTAMP(3),
    "ratingAvg" DOUBLE PRECISION,
    "ratingCount" INTEGER NOT NULL DEFAULT 0,
    "learnedMinutes" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Salon_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SalonPhoto" (
    "id" TEXT NOT NULL,
    "salonId" TEXT NOT NULL,
    "storageKey" TEXT NOT NULL,
    "isShopFront" BOOLEAN NOT NULL DEFAULT false,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SalonPhoto_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Service" (
    "id" TEXT NOT NULL,
    "salonId" TEXT NOT NULL,
    "templateCode" TEXT,
    "name" TEXT NOT NULL,
    "durationMin" INTEGER NOT NULL,
    "priceFrom" INTEGER,
    "queueable" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "Service_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "QueueDay" (
    "id" TEXT NOT NULL,
    "salonId" TEXT NOT NULL,
    "businessDate" TEXT NOT NULL,
    "status" "QueueDayStatus" NOT NULL DEFAULT 'OPEN',
    "salonType" "SalonType" NOT NULL,
    "salonLat" DOUBLE PRECISION NOT NULL,
    "salonLng" DOUBLE PRECISION NOT NULL,
    "onlineJoins" BOOLEAN NOT NULL DEFAULT true,
    "breakUntil" TIMESTAMP(3),
    "chairsTotal" INTEGER NOT NULL,
    "activeChairs" INTEGER NOT NULL,
    "nextTokenNo" INTEGER NOT NULL DEFAULT 1,
    "ownerLastPresenceAt" TIMESTAMP(3) NOT NULL,
    "frozenSince" TIMESTAMP(3),
    "presencePingSentAt" TIMESTAMP(3),
    "lastOwnerActionAt" TIMESTAMP(3) NOT NULL,
    "staleNotifiedAt" TIMESTAMP(3),
    "openedAt" TIMESTAMP(3) NOT NULL,
    "closesAt" TIMESTAMP(3),
    "afterHoursNotifiedAt" TIMESTAMP(3),
    "cutoverAt" TIMESTAMP(3) NOT NULL,
    "closingDeadline" TIMESTAMP(3),
    "closedAt" TIMESTAMP(3),
    "closeReason" "CloseReason",
    "undos" JSONB NOT NULL DEFAULT '[]',
    "lastCommitCalls" TEXT[],
    "autoCall" BOOLEAN NOT NULL DEFAULT true,
    "engineUpdatedAt" TIMESTAMP(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "nextTimerAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "QueueDay_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Chair" (
    "id" TEXT NOT NULL,
    "queueDayId" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "state" "ChairState" NOT NULL DEFAULT 'FREE',
    "entryId" TEXT,

    CONSTRAINT "Chair_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "QueueEntry" (
    "id" TEXT NOT NULL,
    "queueDayId" TEXT NOT NULL,
    "salonId" TEXT NOT NULL,
    "source" "EntrySource" NOT NULL,
    "customerUserId" TEXT,
    "walkInName" TEXT,
    "tokenNo" INTEGER NOT NULL,
    "sortKey" DOUBLE PRECISION NOT NULL,
    "state" "EntryState" NOT NULL,
    "joinedAt" TIMESTAMP(3) NOT NULL,
    "trust" "LocationTrust" NOT NULL,
    "trustReason" "TrustReason" NOT NULL,
    "noFix" BOOLEAN NOT NULL DEFAULT false,
    "joinLat" DOUBLE PRECISION,
    "joinLng" DOUBLE PRECISION,
    "joinAccuracyM" INTEGER,
    "joinDistanceM" INTEGER,
    "travelMin" INTEGER NOT NULL DEFAULT 0,
    "earliestCallAt" TIMESTAMP(3) NOT NULL,
    "arrivedAt" TIMESTAMP(3),
    "arrivalTrust" "ArrivalTrust",
    "calledAt" TIMESTAMP(3),
    "chairNo" INTEGER,
    "graceDeadline" TIMESTAMP(3),
    "graceRemainingMs" INTEGER,
    "graceExpiredAt" TIMESTAMP(3),
    "holdUntil" TIMESTAMP(3),
    "servingStartedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "serveNow" BOOLEAN NOT NULL DEFAULT false,
    "missedAt" TIMESTAMP(3),
    "rejoinUntil" TIMESTAMP(3),
    "finalisedAt" TIMESTAMP(3),
    "ownerInitiatedMiss" BOOLEAN NOT NULL DEFAULT false,
    "missRecorded" BOOLEAN NOT NULL DEFAULT false,
    "rejoinCount" INTEGER NOT NULL DEFAULT 0,
    "endedAt" TIMESTAMP(3),
    "removalReason" "RemovalReason",
    "leftReason" "LeftReason",
    "lateCancel" BOOLEAN NOT NULL DEFAULT false,
    "autoCompleted" BOOLEAN NOT NULL DEFAULT false,
    "prevState" "EntryState",
    "prevSortKey" DOUBLE PRECISION,
    "nearAt" TIMESTAMP(3),
    "nearAlerted" BOOLEAN NOT NULL DEFAULT false,
    "lastNudgeAt" TIMESTAMP(3),
    "partySize" INTEGER NOT NULL DEFAULT 1,
    "serviceIds" TEXT[],
    "durationMin" INTEGER NOT NULL,
    "note" TEXT,
    "params" JSONB NOT NULL,
    "activeLock" BOOLEAN NOT NULL DEFAULT true,
    "learnEligible" BOOLEAN NOT NULL DEFAULT true,
    "anonymisedAt" TIMESTAMP(3),
    "version" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "QueueEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CommandLog" (
    "id" TEXT NOT NULL,
    "queueDayId" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "commandType" TEXT NOT NULL,
    "actorType" "ActorType" NOT NULL,
    "actorId" TEXT,
    "deviceId" TEXT,
    "resultVersion" INTEGER NOT NULL,
    "response" JSONB,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CommandLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "QueueEvent" (
    "id" TEXT NOT NULL,
    "queueDayId" TEXT NOT NULL,
    "entryId" TEXT,
    "dayVersion" INTEGER NOT NULL,
    "type" TEXT NOT NULL,
    "actorType" "ActorType" NOT NULL,
    "actorId" TEXT,
    "deviceId" TEXT,
    "commandId" TEXT,
    "payload" JSONB,
    "at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "QueueEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Miss" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "entryId" TEXT NOT NULL,
    "salonId" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL,
    "voided" BOOLEAN NOT NULL DEFAULT false,
    "voidedById" TEXT,
    "voidNote" TEXT,
    "voidedAt" TIMESTAMP(3),

    CONSTRAINT "Miss_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "JoinRestriction" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "reason" "RestrictionReason" NOT NULL,
    "until" TIMESTAMP(3) NOT NULL,
    "note" TEXT,
    "createdById" TEXT,
    "liftedById" TEXT,
    "liftedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "JoinRestriction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "JoinAttempt" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "salonId" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "outcome" TEXT NOT NULL,
    "trust" "LocationTrust",
    "noFix" BOOLEAN,
    "distanceM" INTEGER,
    "accuracyM" INTEGER,

    CONSTRAINT "JoinAttempt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Feedback" (
    "id" TEXT NOT NULL,
    "entryId" TEXT NOT NULL,
    "salonId" TEXT NOT NULL,
    "userId" TEXT,
    "rating" INTEGER NOT NULL,
    "tags" TEXT[],
    "comment" TEXT,
    "commentHidden" BOOLEAN NOT NULL DEFAULT false,
    "hiddenById" TEXT,
    "ratingExcluded" BOOLEAN NOT NULL DEFAULT false,
    "excludedReason" TEXT,
    "reported" BOOLEAN NOT NULL DEFAULT false,
    "reportedAt" TIMESTAMP(3),
    "reportReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Feedback_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ConfigValue" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "scope" "ConfigScope" NOT NULL,
    "scopeId" TEXT NOT NULL DEFAULT '',
    "source" "ConfigSource" NOT NULL,
    "value" JSONB NOT NULL,
    "locked" BOOLEAN NOT NULL DEFAULT false,
    "prevValue" JSONB,
    "effectiveFrom" TIMESTAMP(3),
    "note" TEXT,
    "byType" "ActorType" NOT NULL,
    "byId" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ConfigValue_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ConfigChange" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "scope" "ConfigScope" NOT NULL,
    "scopeId" TEXT NOT NULL DEFAULT '',
    "source" "ConfigSource" NOT NULL,
    "oldValue" JSONB,
    "newValue" JSONB,
    "oldLocked" BOOLEAN,
    "newLocked" BOOLEAN,
    "note" TEXT,
    "byType" "ActorType" NOT NULL,
    "byId" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ConfigChange_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Notification" (
    "id" TEXT NOT NULL,
    "userId" TEXT,
    "salonId" TEXT,
    "entryId" TEXT,
    "deviceId" TEXT,
    "type" TEXT NOT NULL,
    "channel" "NotificationChannel" NOT NULL,
    "priority" "NotificationPriority" NOT NULL DEFAULT 'NORMAL',
    "language" TEXT NOT NULL,
    "vars" JSONB,
    "collapseKey" TEXT,
    "status" "NotificationStatus" NOT NULL DEFAULT 'PENDING',
    "sendAfter" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sentAt" TIMESTAMP(3),
    "deliveredAt" TIMESTAMP(3),
    "ackedAt" TIMESTAMP(3),
    "failedAt" TIMESTAMP(3),
    "error" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "fallbackDueAt" TIMESTAMP(3),
    "fallbackOfId" TEXT,
    "costPaise" INTEGER,
    "providerRef" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Notification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditLog" (
    "id" TEXT NOT NULL,
    "actorType" "ActorType" NOT NULL,
    "actorId" TEXT,
    "action" TEXT NOT NULL,
    "targetType" TEXT NOT NULL,
    "targetId" TEXT,
    "fieldHashes" JSONB NOT NULL DEFAULT '{}',
    "meta" JSONB,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ComplianceRequest" (
    "id" TEXT NOT NULL,
    "externalRef" TEXT NOT NULL,
    "purpose" TEXT NOT NULL,
    "note" TEXT NOT NULL,
    "status" "ComplianceRequestStatus" NOT NULL DEFAULT 'PENDING',
    "createdById" TEXT NOT NULL,
    "approvedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedAt" TIMESTAMP(3),

    CONSTRAINT "ComplianceRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SealedRecord" (
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "subjectHash" TEXT,
    "payloadEnc" BYTEA NOT NULL,
    "keyId" TEXT NOT NULL,
    "processedAt" TIMESTAMP(3) NOT NULL,
    "eraseAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SealedRecord_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_phone_key" ON "User"("phone");

-- CreateIndex
CREATE UNIQUE INDEX "RoleBinding_phoneHash_key" ON "RoleBinding"("phoneHash");

-- CreateIndex
CREATE INDEX "RoleBinding_until_idx" ON "RoleBinding"("until");

-- CreateIndex
CREATE INDEX "Device_refreshTokenHash_idx" ON "Device"("refreshTokenHash");

-- CreateIndex
CREATE UNIQUE INDEX "Device_userId_deviceId_key" ON "Device"("userId", "deviceId");

-- CreateIndex
CREATE INDEX "OtpChallenge_phone_createdAt_idx" ON "OtpChallenge"("phone", "createdAt");

-- CreateIndex
CREATE INDEX "OtpChallenge_createdAt_idx" ON "OtpChallenge"("createdAt");

-- CreateIndex
CREATE INDEX "OtpSend_phoneHash_at_idx" ON "OtpSend"("phoneHash", "at");

-- CreateIndex
CREATE INDEX "OtpSend_ipHash_at_idx" ON "OtpSend"("ipHash", "at");

-- CreateIndex
CREATE INDEX "OtpSend_at_idx" ON "OtpSend"("at");

-- CreateIndex
CREATE UNIQUE INDEX "AdminUser_email_key" ON "AdminUser"("email");

-- CreateIndex
CREATE INDEX "AdminSession_adminId_idx" ON "AdminSession"("adminId");

-- CreateIndex
CREATE INDEX "AdminSession_refreshTokenHash_idx" ON "AdminSession"("refreshTokenHash");

-- CreateIndex
CREATE INDEX "DeletionRequest_status_idx" ON "DeletionRequest"("status");

-- CreateIndex
CREATE UNIQUE INDEX "Zone_code_key" ON "Zone"("code");

-- CreateIndex
CREATE INDEX "Area_zoneId_idx" ON "Area"("zoneId");

-- CreateIndex
CREATE INDEX "Area_pinCode_idx" ON "Area"("pinCode");

-- CreateIndex
CREATE UNIQUE INDEX "ServiceTemplate_salonType_code_key" ON "ServiceTemplate"("salonType", "code");

-- CreateIndex
CREATE UNIQUE INDEX "FeedbackTag_code_key" ON "FeedbackTag"("code");

-- CreateIndex
CREATE UNIQUE INDEX "NotificationTemplate_code_channel_language_key" ON "NotificationTemplate"("code", "channel", "language");

-- CreateIndex
CREATE UNIQUE INDEX "Salon_code_key" ON "Salon"("code");

-- CreateIndex
CREATE UNIQUE INDEX "Salon_ownerUserId_key" ON "Salon"("ownerUserId");

-- CreateIndex
CREATE INDEX "Salon_status_idx" ON "Salon"("status");

-- CreateIndex
CREATE INDEX "Salon_areaId_idx" ON "Salon"("areaId");

-- CreateIndex
CREATE INDEX "Salon_lat_lng_idx" ON "Salon"("lat", "lng");

-- CreateIndex
CREATE INDEX "Salon_draftOwnerPhoneHash_idx" ON "Salon"("draftOwnerPhoneHash");

-- CreateIndex
CREATE INDEX "Salon_createdByAgentId_idx" ON "Salon"("createdByAgentId");

-- CreateIndex
CREATE INDEX "SalonPhoto_salonId_idx" ON "SalonPhoto"("salonId");

-- CreateIndex
CREATE INDEX "Service_salonId_idx" ON "Service"("salonId");

-- CreateIndex
CREATE INDEX "QueueDay_status_nextTimerAt_idx" ON "QueueDay"("status", "nextTimerAt");

-- CreateIndex
CREATE INDEX "QueueDay_businessDate_idx" ON "QueueDay"("businessDate");

-- CreateIndex
CREATE UNIQUE INDEX "QueueDay_salonId_businessDate_key" ON "QueueDay"("salonId", "businessDate");

-- CreateIndex
CREATE UNIQUE INDEX "Chair_entryId_key" ON "Chair"("entryId");

-- CreateIndex
CREATE UNIQUE INDEX "Chair_queueDayId_number_key" ON "Chair"("queueDayId", "number");

-- CreateIndex
CREATE INDEX "QueueEntry_customerUserId_state_idx" ON "QueueEntry"("customerUserId", "state");

-- CreateIndex
CREATE INDEX "QueueEntry_salonId_createdAt_idx" ON "QueueEntry"("salonId", "createdAt");

-- CreateIndex
CREATE INDEX "QueueEntry_state_completedAt_idx" ON "QueueEntry"("state", "completedAt");

-- CreateIndex
CREATE UNIQUE INDEX "QueueEntry_queueDayId_tokenNo_key" ON "QueueEntry"("queueDayId", "tokenNo");

-- CreateIndex
CREATE UNIQUE INDEX "CommandLog_queueDayId_idempotencyKey_key" ON "CommandLog"("queueDayId", "idempotencyKey");

-- CreateIndex
CREATE INDEX "QueueEvent_queueDayId_at_idx" ON "QueueEvent"("queueDayId", "at");

-- CreateIndex
CREATE INDEX "QueueEvent_entryId_idx" ON "QueueEvent"("entryId");

-- CreateIndex
CREATE INDEX "QueueEvent_type_at_idx" ON "QueueEvent"("type", "at");

-- CreateIndex
CREATE INDEX "Miss_userId_at_idx" ON "Miss"("userId", "at");

-- CreateIndex
CREATE INDEX "Miss_salonId_at_idx" ON "Miss"("salonId", "at");

-- CreateIndex
CREATE INDEX "JoinRestriction_userId_until_idx" ON "JoinRestriction"("userId", "until");

-- CreateIndex
CREATE INDEX "JoinAttempt_userId_at_idx" ON "JoinAttempt"("userId", "at");

-- CreateIndex
CREATE INDEX "JoinAttempt_salonId_at_idx" ON "JoinAttempt"("salonId", "at");

-- CreateIndex
CREATE UNIQUE INDEX "Feedback_entryId_key" ON "Feedback"("entryId");

-- CreateIndex
CREATE INDEX "Feedback_salonId_createdAt_idx" ON "Feedback"("salonId", "createdAt");

-- CreateIndex
CREATE INDEX "ConfigValue_scope_scopeId_idx" ON "ConfigValue"("scope", "scopeId");

-- CreateIndex
CREATE UNIQUE INDEX "ConfigValue_key_scope_scopeId_source_key" ON "ConfigValue"("key", "scope", "scopeId", "source");

-- CreateIndex
CREATE INDEX "ConfigChange_key_at_idx" ON "ConfigChange"("key", "at");

-- CreateIndex
CREATE INDEX "ConfigChange_scope_scopeId_at_idx" ON "ConfigChange"("scope", "scopeId", "at");

-- CreateIndex
CREATE INDEX "Notification_status_sendAfter_idx" ON "Notification"("status", "sendAfter");

-- CreateIndex
CREATE INDEX "Notification_fallbackDueAt_idx" ON "Notification"("fallbackDueAt");

-- CreateIndex
CREATE INDEX "Notification_userId_createdAt_idx" ON "Notification"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "Notification_collapseKey_idx" ON "Notification"("collapseKey");

-- CreateIndex
CREATE INDEX "AuditLog_targetType_targetId_idx" ON "AuditLog"("targetType", "targetId");

-- CreateIndex
CREATE INDEX "AuditLog_actorId_at_idx" ON "AuditLog"("actorId", "at");

-- CreateIndex
CREATE INDEX "AuditLog_action_at_idx" ON "AuditLog"("action", "at");

-- CreateIndex
CREATE INDEX "SealedRecord_subjectHash_idx" ON "SealedRecord"("subjectHash");

-- CreateIndex
CREATE INDEX "SealedRecord_eraseAt_idx" ON "SealedRecord"("eraseAt");

-- AddForeignKey
ALTER TABLE "Device" ADD CONSTRAINT "Device_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AdminSession" ADD CONSTRAINT "AdminSession_adminId_fkey" FOREIGN KEY ("adminId") REFERENCES "AdminUser"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Zone" ADD CONSTRAINT "Zone_cityId_fkey" FOREIGN KEY ("cityId") REFERENCES "City"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Area" ADD CONSTRAINT "Area_zoneId_fkey" FOREIGN KEY ("zoneId") REFERENCES "Zone"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Salon" ADD CONSTRAINT "Salon_ownerUserId_fkey" FOREIGN KEY ("ownerUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Salon" ADD CONSTRAINT "Salon_createdByAgentId_fkey" FOREIGN KEY ("createdByAgentId") REFERENCES "AdminUser"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Salon" ADD CONSTRAINT "Salon_areaId_fkey" FOREIGN KEY ("areaId") REFERENCES "Area"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalonPhoto" ADD CONSTRAINT "SalonPhoto_salonId_fkey" FOREIGN KEY ("salonId") REFERENCES "Salon"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Service" ADD CONSTRAINT "Service_salonId_fkey" FOREIGN KEY ("salonId") REFERENCES "Salon"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QueueDay" ADD CONSTRAINT "QueueDay_salonId_fkey" FOREIGN KEY ("salonId") REFERENCES "Salon"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Chair" ADD CONSTRAINT "Chair_queueDayId_fkey" FOREIGN KEY ("queueDayId") REFERENCES "QueueDay"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Chair" ADD CONSTRAINT "Chair_entryId_fkey" FOREIGN KEY ("entryId") REFERENCES "QueueEntry"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QueueEntry" ADD CONSTRAINT "QueueEntry_queueDayId_fkey" FOREIGN KEY ("queueDayId") REFERENCES "QueueDay"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QueueEntry" ADD CONSTRAINT "QueueEntry_customerUserId_fkey" FOREIGN KEY ("customerUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CommandLog" ADD CONSTRAINT "CommandLog_queueDayId_fkey" FOREIGN KEY ("queueDayId") REFERENCES "QueueDay"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QueueEvent" ADD CONSTRAINT "QueueEvent_queueDayId_fkey" FOREIGN KEY ("queueDayId") REFERENCES "QueueDay"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Miss" ADD CONSTRAINT "Miss_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Miss" ADD CONSTRAINT "Miss_entryId_fkey" FOREIGN KEY ("entryId") REFERENCES "QueueEntry"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Miss" ADD CONSTRAINT "Miss_salonId_fkey" FOREIGN KEY ("salonId") REFERENCES "Salon"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JoinRestriction" ADD CONSTRAINT "JoinRestriction_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JoinAttempt" ADD CONSTRAINT "JoinAttempt_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Feedback" ADD CONSTRAINT "Feedback_entryId_fkey" FOREIGN KEY ("entryId") REFERENCES "QueueEntry"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Feedback" ADD CONSTRAINT "Feedback_salonId_fkey" FOREIGN KEY ("salonId") REFERENCES "Salon"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Feedback" ADD CONSTRAINT "Feedback_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- ============================================================================
-- Raw SQL that Prisma cannot express (kept in the init migration on purpose).
-- ============================================================================

-- BR-11 / I5: at most one active entry per customer, across all salons and days.
-- Backs the per-customer User row lock taken before every join (A25). The schema.prisma
-- comment on QueueEntry documents this index; `prisma migrate diff` will not show it.
CREATE UNIQUE INDEX "QueueEntry_one_active_per_customer"
  ON "QueueEntry" ("customerUserId")
  WHERE "activeLock" = true AND "customerUserId" IS NOT NULL;

-- ADM-09: the sealed compliance log is append-only. Rows can never be updated, and can only be
-- deleted by the erase job once eraseAt has passed (1 year after processing).
CREATE OR REPLACE FUNCTION qcut_sealed_record_guard() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'SealedRecord is append-only';
  END IF;
  IF TG_OP = 'DELETE' AND OLD."eraseAt" > now() THEN
    RAISE EXCEPTION 'SealedRecord % cannot be erased before %', OLD."id", OLD."eraseAt";
  END IF;
  RETURN OLD;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "SealedRecord_append_only"
  BEFORE UPDATE OR DELETE ON "SealedRecord"
  FOR EACH ROW EXECUTE FUNCTION qcut_sealed_record_guard();
