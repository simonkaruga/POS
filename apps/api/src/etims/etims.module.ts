import { Module } from '@nestjs/common';
import { EtimsController } from './etims.controller';
import { EtimsService } from './etims.service';
import { EtimsRetryService } from './etims-retry.service';
import { EtimsOscuService } from './oscu/etims-oscu.service';
import { EtimsPurchasesService } from './oscu/etims-purchases.service';
import { EtimsPurchasesController } from './etims-purchases.controller';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationsModule } from '../notifications/notifications.module';
import { AuditModule } from '../audit/audit.module';

@Module({
  imports: [NotificationsModule, AuditModule],
  controllers: [EtimsController, EtimsPurchasesController],
  providers: [EtimsService, EtimsRetryService, EtimsOscuService, EtimsPurchasesService, PrismaService],
  exports: [EtimsService, EtimsOscuService],
})
export class EtimsModule {}
