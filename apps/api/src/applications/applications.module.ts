import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { ApplicationsController } from './applications.controller';
import { ApplicationsService } from './applications.service';
import { StandardApplicationFieldsService } from './standard-fields.service';

@Module({
  imports: [AuthModule],
  controllers: [ApplicationsController],
  providers: [ApplicationsService, StandardApplicationFieldsService],
  exports: [StandardApplicationFieldsService],
})
export class ApplicationsModule {}
