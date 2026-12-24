import { ApiProperty } from '@nestjs/swagger';
import { Expose } from 'class-transformer';
import { IsISO8601, ValidateIf } from 'class-validator';

export class SetCartReminderDto {
  @Expose()
  @ValidateIf((body: SetCartReminderDto) => body.reminderAt !== null)
  @IsISO8601({ strict: true })
  @ApiProperty({
    required: true,
    type: String,
    nullable: true,
    example: '2030-01-31T09:00:00.000Z',
    description: 'When to send the reminder, or null to remove it',
  })
  reminderAt: string | null;
}
