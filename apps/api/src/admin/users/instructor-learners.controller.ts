import { Body, Controller, HttpCode, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiBody, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { type AuthUser } from '../../auth/auth-user';
import { CurrentUser } from '../../auth/current-user.decorator';
import { JwtAuthGuard } from '../../auth/jwt-auth.guard';
import { Roles } from '../../auth/roles.decorator';
import { RolesGuard } from '../../auth/roles.guard';
import { AdminCreateLearnerDto } from './admin-users.dto';
import { AdminUsersService } from './admin-users.service';

/**
 * Instructors can add learners (e.g. a batch of residents) from their Courses screen.
 * Learner accounts only: instructor and admin accounts stay admin-only.
 */
@ApiTags('instructor learners')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('FACULTY', 'ADMIN')
@Controller('instructor')
export class InstructorLearnersController {
  constructor(private readonly users: AdminUsersService) {}

  @Post('learners')
  @HttpCode(201)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @ApiOperation({ summary: 'Create a learner account with a temporary password' })
  @ApiBody({ type: AdminCreateLearnerDto })
  @ApiOkResponse({ description: 'The new user id. 409 if the email or mobile is already used.' })
  createLearner(@CurrentUser() user: AuthUser, @Body() dto: AdminCreateLearnerDto): Promise<{ id: string }> {
    return this.users.createLearner(user, dto);
  }
}
