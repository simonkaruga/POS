-- iCal calendar sync for hotel rooms: each room's own feed (exported to Airbnb, Booking.com...) and their feeds imported.
ALTER TABLE "HotelRoom" ADD COLUMN "icalToken" TEXT;
CREATE UNIQUE INDEX "HotelRoom_icalToken_key" ON "HotelRoom"("icalToken");

CREATE TABLE "RoomCalendarFeed" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "roomId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "lastSyncedAt" TIMESTAMP(3),
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "RoomCalendarFeed_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "RoomCalendarFeed_businessId_roomId_idx" ON "RoomCalendarFeed"("businessId", "roomId");
ALTER TABLE "RoomCalendarFeed" ADD CONSTRAINT "RoomCalendarFeed_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "HotelRoom"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "RoomCalendarBlock" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "roomId" TEXT NOT NULL,
    "feedId" TEXT NOT NULL,
    "uid" TEXT NOT NULL,
    "summary" TEXT,
    "startDate" TIMESTAMP(3) NOT NULL,
    "endDate" TIMESTAMP(3) NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "RoomCalendarBlock_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "RoomCalendarBlock_feedId_uid_key" ON "RoomCalendarBlock"("feedId", "uid");
CREATE INDEX "RoomCalendarBlock_roomId_startDate_endDate_idx" ON "RoomCalendarBlock"("roomId", "startDate", "endDate");
ALTER TABLE "RoomCalendarBlock" ADD CONSTRAINT "RoomCalendarBlock_feedId_fkey" FOREIGN KEY ("feedId") REFERENCES "RoomCalendarFeed"("id") ON DELETE CASCADE ON UPDATE CASCADE;
