import { Module } from '@nestjs/common';
import { CustomersService } from './customers.service';
import { CustomersController } from './customers.controller';
import { SalesModule } from '../sales/sales.module';
import { LedgerModule } from '../ledger/ledger.module';

@Module({
  imports: [SalesModule, LedgerModule],
  providers: [CustomersService],
  controllers: [CustomersController],
  exports: [CustomersService],
})
export class CustomersModule {}
