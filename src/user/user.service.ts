import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ReturnModelType } from '@typegoose/typegoose';
import { SerializeService } from 'libraries/serializer/serialize';
import { InjectModel } from 'nestjs-typegoose';
import { RegisterByEmailDto } from 'src/auth/dto/auth.dto';
import { AuthProvider, PanelType } from 'src/common/enum/auth.enum';
import {
  UpdateUserDto,
  UserDto,
  UserPaginatedDto,
  UserQueryDto,
} from './dto/user.dto';
import { UserEntity } from './entities/user.entity';

const ACTIVITY_INTERVAL_MS = 5 * 60 * 1000;

@Injectable()
export class UserService extends SerializeService<UserEntity> {
  constructor(
    @InjectModel(UserEntity)
    private readonly userModel: ReturnModelType<typeof UserEntity>,
  ) {
    super(UserEntity);
  }

  async findUserByEmail(email: string) {
    return await this.userModel.findOne({ email });
  }

  async createUser(body: RegisterByEmailDto) {
    const createdUser = await this.userModel.create({
      ...body,

      avatarURL: '',
      authProvider: AuthProvider.EMAIL,

      panelType: PanelType.CLIENT,

      lastLogin: null,

      isEmailVerified: true,
      passwordChangeNeeded: false,

      isActive: true,
      isDeleted: false,
    });

    return this.toJSON(createdUser, UserDto);
  }

  async findAll(query: UserQueryDto): Promise<UserPaginatedDto> {
    const docs = await this.userModel
      .find()
      .sort({ [query.sortBy]: query.sort })
      .limit(query.pageSize)
      .skip((query.page - 1) * query.pageSize);

    const docsCount = await this.userModel
      .countDocuments()
      .sort({ [query.sortBy]: query.sort })
      .limit(query.pageSize)
      .skip((query.page - 1) * query.pageSize);

    return {
      items: this.toJSONs(docs, UserDto),
      pagination: {
        total: docsCount,
        current: query.page,
        previous: query.page === 1 ? 1 : query.page - 1,
        next:
          docsCount > query.page * query.pageSize ? query.page + 1 : query.page,
      },
    };
  }

  async findUserById(_id: string) {
    return await this.userModel.findById(_id);
  }

  async findUserByPanel(email: string, panel: PanelType) {
    return await this.userModel.findOne({ email, panelType: panel });
    // if (!user) throw new NotFoundException('User not found');

    // return this.toJSON(user, UserDto);
  }

  async update(userId: string, id: string, body: UpdateUserDto) {
    if (body.email) {
      const emailOwner = await this.findUserByEmail(body.email);

      if (emailOwner && emailOwner.id !== id)
        throw new BadRequestException('That email is already in use');
    }

    const user = await this.userModel.findOneAndUpdate(
      { _id: id },
      { ...body },
      { new: true },
    );
    if (!user) throw new NotFoundException('User not found');

    return this.toJSON(user, UserDto);
  }

  async remove(userId: string, id: string) {
    const user = await this.userModel.findOneAndUpdate(
      { _id: id },
      { isActive: false, isDeleted: true },
      { new: true },
    );
    if (!user) throw new NotFoundException('User not found');

    return this.toJSON(user, UserDto);
  }

  /** Notes that someone is active, without making their request wait. */
  recordActivity(user: { _id: unknown; lastLogin?: Date }): void {
    const now = Date.now();

    if (user.lastLogin && now - user.lastLogin.getTime() < ACTIVITY_INTERVAL_MS)
      return;

    this.userModel
      .updateOne({ _id: user._id }, { lastLogin: new Date(now) })
      .catch((error: unknown) =>
        console.error('Could not record user activity', error),
      );
  }

  async findNamesByIds(ids: string[]): Promise<Map<string, string>> {
    const users = await this.userModel
      .find({ _id: { $in: ids } })
      .select('firstName lastName');

    return new Map(
      users.map((user) => [
        user.id,
        [user.firstName, user.lastName].filter(Boolean).join(' ').trim(),
      ]),
    );
  }
}
