import { IsNumber, IsObject, IsOptional, IsString, Max, MaxLength, Min, ValidateIf } from 'class-validator';

/**
 * Shape check only. Whether a built-in answer may be empty is an admin setting, so minimum
 * lengths and "required" are checked in the service (InstructorApplicationInputSchema +
 * missingStandardAnswers, the same rules the browser uses).
 */
export class InstructorApplicationDto {
  @IsString()
  @MaxLength(120)
  headline: string;

  @IsString()
  @MaxLength(3000)
  bio: string;

  @IsString()
  @MaxLength(500)
  qualifications: string;

  /** Years, decimals allowed (e.g. 0.2); null when the question is hidden or left empty. */
  @ValidateIf((_, v) => v !== null)
  @IsNumber({ allowNaN: false, allowInfinity: false, maxDecimalPlaces: 2 })
  @Min(0)
  @Max(60)
  experienceYears: number | null;

  /** NMC / State Medical Council / Nursing Council registration number. */
  @ValidateIf((_, v) => v !== null)
  @IsString()
  @MaxLength(50)
  registrationNumber: string | null;

  /** Answers to admin-defined extra questions; checked against the active fields in the service. */
  @IsOptional()
  @IsObject()
  answers?: Record<string, unknown>;
}
