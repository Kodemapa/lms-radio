import { Module } from '@nestjs/common';
import { AuthModule } from '../../auth/auth.module';
import { UsersModule } from '../../users/users.module';
import { AdminUsersController } from './admin-users.controller';
import { AdminUsersService } from './admin-users.service';
import { InstructorLearnersController } from './instructor-learners.controller';

@Module({
  imports: [AuthModule, UsersModule],
  controllers: [AdminUsersController, InstructorLearnersController],
  providers: [AdminUsersService],
})
export class AdminUsersModule {}
