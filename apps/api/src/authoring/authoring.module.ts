import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { CoursesModule } from '../courses/courses.module';
import { TeachingModule } from '../teaching/teaching.module';
import { AssessmentsController } from './assessments.controller';
import { AssessmentsService } from './assessments.service';
import { AuthoringController } from './authoring.controller';
import { BankController } from './bank.controller';
import { BankService } from './bank.service';
import { CourseImportController } from './course-import.controller';
import { CourseImportService } from './course-import.service';
import { RemoteImageFetcher } from './remote-image';
import { AuthoringService } from './authoring.service';

@Module({
  imports: [AuthModule, CoursesModule, TeachingModule],
  controllers: [AuthoringController, AssessmentsController, BankController, CourseImportController],
  providers: [AuthoringService, AssessmentsService, BankService, CourseImportService, RemoteImageFetcher],
  exports: [BankService],
})
export class AuthoringModule {}
