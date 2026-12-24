import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ReturnModelType } from '@typegoose/typegoose';
import { SerializeService } from 'libraries/serializer/serialize';
import { InjectModel } from 'nestjs-typegoose';
import { UserService } from 'src/user/user.service';
import { CreateHouseholdDto } from './dto/create-household.dto';
import {
  HouseholdDto,
  HouseholdPaginatedDto,
  HouseholdQueryDto,
} from './dto/household.dto';
import { UpdateHouseholdDto } from './dto/update-household.dto';
import {
  HouseholdEntity,
  HouseholdMemberRoleEnum,
} from './entities/household.entity';

@Injectable()
export class HouseholdService extends SerializeService<HouseholdEntity> {
  constructor(
    @InjectModel(HouseholdEntity)
    private readonly householdModel: ReturnModelType<typeof HouseholdEntity>,
    private readonly userService: UserService,
  ) {
    super(HouseholdEntity);
  }

  private getAccessibleHouseholds(userId: string) {
    return {
      isDeleted: false,
      $or: [{ createdBy: userId }, { 'members.userId': userId }],
    };
  }

  /** Fills in people's current names. The owner is not in the member list. */
  private async withNames(households: HouseholdDto[]): Promise<HouseholdDto[]> {
    const ids = households.flatMap((household) => [
      household.createdBy.toString(),
      ...(household.members ?? []).map((member) => member.userId.toString()),
    ]);
    const names = await this.userService.findNamesByIds([...new Set(ids)]);

    for (const household of households) {
      household.ownerName = names.get(household.createdBy.toString());

      for (const member of household.members ?? []) {
        member.displayName =
          names.get(member.userId.toString()) || member.displayName;
      }
    }

    return households;
  }

  private async toHouseholdDto(
    household: HouseholdEntity,
  ): Promise<HouseholdDto> {
    const [dto] = await this.withNames([this.toJSON(household, HouseholdDto)]);

    return dto;
  }

  async create(
    userId: string,
    body: CreateHouseholdDto,
  ): Promise<HouseholdDto> {
    const household = await this.householdModel.create({
      ...body,
      settings: {
        currency: 'AUD',
        timezone: 'Australia/Melbourne',
        weekStartsOn: 'MONDAY',
        ...body.settings,
      },
      createdBy: userId,
      members: body.members.map((memberId) => ({
        userId: memberId,
        displayName: '',
        role: HouseholdMemberRoleEnum.MEMBER,
      })),
    });

    return this.toHouseholdDto(household);
  }

  async findAll(
    userId: string,
    query: HouseholdQueryDto,
  ): Promise<HouseholdPaginatedDto> {
    const filter = {
      ...this.getAccessibleHouseholds(userId),
      ...(query.search
        ? { name: { $regex: query.search, $options: 'i' } }
        : {}),
    };

    const [docs, docsCount] = await Promise.all([
      this.householdModel
        .find(filter)
        .sort({ [query.sortBy]: query.sort })
        .limit(query.pageSize)
        .skip((query.page - 1) * query.pageSize),
      this.householdModel.countDocuments(filter),
    ]);

    return {
      items: await this.withNames(this.toJSONs(docs, HouseholdDto)),
      pagination: {
        total: docsCount,
        current: query.page,
        previous: query.page === 1 ? 1 : query.page - 1,
        next:
          docsCount > query.page * query.pageSize ? query.page + 1 : query.page,
      },
    };
  }

  async findOne(userId: string, id: string): Promise<HouseholdDto> {
    const household = await this.householdModel.findOne({
      _id: id,
      ...this.getAccessibleHouseholds(userId),
    });

    if (!household) throw new NotFoundException('Household not found');

    return this.toHouseholdDto(household);
  }

  async update(
    userId: string,
    id: string,
    body: UpdateHouseholdDto,
  ): Promise<HouseholdDto> {
    const household = await this.householdModel.findOneAndUpdate(
      {
        _id: id,
        createdBy: userId,
      },
      { ...body },
      { new: true },
    );

    if (!household) throw new NotFoundException('Household not found');

    return this.toHouseholdDto(household);
  }

  async remove(userId: string, id: string): Promise<HouseholdDto> {
    const household = await this.householdModel.findOneAndUpdate(
      {
        _id: id,
        createdBy: userId,
      },
      { isDeleted: true },
      { new: true },
    );

    if (!household) throw new NotFoundException('Household not found');

    return this.toHouseholdDto(household);
  }

  async addMember(
    userId: string,
    id: string,
    email: string,
  ): Promise<HouseholdDto> {
    // Only the person who created the household can change who is in it.
    const household = await this.householdModel.findOne({
      _id: id,
      createdBy: userId,
      isDeleted: false,
    });

    if (!household) throw new NotFoundException('Household not found');

    const trimmedEmail = email.trim();
    const member =
      (await this.userService.findUserByEmail(trimmedEmail.toLowerCase())) ??
      (await this.userService.findUserByEmail(trimmedEmail));

    if (!member || member.isDeleted)
      throw new NotFoundException(
        'No account uses that email. Ask them to sign up first',
      );

    // The $ne condition keeps a double submit from adding the same person twice.
    const updated = await this.householdModel.findOneAndUpdate(
      { _id: id, isDeleted: false, 'members.userId': { $ne: member._id } },
      {
        $push: {
          members: {
            userId: member._id,
            displayName: `${member.firstName} ${member.lastName}`.trim(),
            role: HouseholdMemberRoleEnum.MEMBER,
            joinedAt: new Date(),
          },
        },
      },
      { new: true },
    );

    if (!updated)
      throw new BadRequestException('That person is already in this household');

    return this.toHouseholdDto(updated);
  }

  async removeMember(
    userId: string,
    id: string,
    memberId: string,
  ): Promise<HouseholdDto> {
    if (memberId === userId)
      throw new BadRequestException('You cannot remove yourself');

    const household = await this.householdModel.findOneAndUpdate(
      { _id: id, createdBy: userId, isDeleted: false },
      { $pull: { members: { userId: memberId } } },
      { new: true },
    );

    if (!household) throw new NotFoundException('Household not found');

    return this.toHouseholdDto(household);
  }
}
