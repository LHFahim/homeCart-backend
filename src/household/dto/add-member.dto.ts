import { PickType } from '@nestjs/swagger';
import { UserEntity } from 'src/user/entities/user.entity';

export class AddHouseholdMemberDto extends PickType(UserEntity, ['email']) {}
