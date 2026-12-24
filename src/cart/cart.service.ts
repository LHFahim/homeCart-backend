import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ReturnModelType } from '@typegoose/typegoose';
import { SerializeService } from 'libraries/serializer/serialize';
import { InjectModel } from 'nestjs-typegoose';
import { Types } from 'mongoose';
import { HouseholdEntity } from 'src/household/entities/household.entity';
import {
  CartDto,
  CartPaginatedDto,
  CartQueryDto,
  CreateCartDto,
  UpdateCartDto,
} from './dto/cart.dto';
import { CreateCartItemDto, UpdateCartItemDto } from './dto/cartItem.dto';
import {
  CartEntity,
  CartItemEntity,
  CartItemPriorityEnum,
  CartStatusEnum,
} from './entities/cart.entity';

@Injectable()
export class CartService extends SerializeService<CartEntity> {
  constructor(
    @InjectModel(CartEntity)
    private readonly cartModel: ReturnModelType<typeof CartEntity>,
    @InjectModel(CartItemEntity)
    private readonly cartItemModel: ReturnModelType<typeof CartItemEntity>,
    @InjectModel(HouseholdEntity)
    private readonly householdModel: ReturnModelType<typeof HouseholdEntity>,
  ) {
    super(CartEntity);
  }

  private async getAccessibleHouseholdIds(userId: string) {
    const userObjectId = new Types.ObjectId(userId);

    const households = await this.householdModel
      .find({
        isDeleted: false,
        $or: [{ createdBy: userObjectId }, { 'members.userId': userObjectId }],
      })
      .select({ _id: 1 });

    return households.map((household) => household._id);
  }

  private async getAccessibleCart(userId: string, cartId: string) {
    const [cart, householdIds] = await Promise.all([
      this.cartModel.findOne({ _id: cartId, isDeleted: false }),
      this.getAccessibleHouseholdIds(userId),
    ]);

    if (
      !cart ||
      !householdIds.some(
        (householdId) => householdId.toString() === cart.householdId.toString(),
      )
    )
      throw new NotFoundException('Cart not found');

    return cart;
  }

  async create(userId: string, body: CreateCartDto) {
    const householdIds = await this.getAccessibleHouseholdIds(userId);

    if (
      !householdIds.some(
        (householdId) => householdId.toString() === body.householdId.toString(),
      )
    ) {
      throw new NotFoundException('Cart not found');
    }

    const cart = await this.cartModel.create({
      ...body,
      status: CartStatusEnum.ACTIVE,
      completedAt: null,
      isActive: true,
      isDeleted: false,
      createdBy: userId,
    });

    return this.toJSON(cart, CartDto);
  }

  async findAll(
    userId: string,
    query: CartQueryDto,
  ): Promise<CartPaginatedDto> {
    console.log('inside findAll');
    const householdIds = await this.getAccessibleHouseholdIds(userId);
    const accessibleHouseholdIds = householdIds.map((householdId) =>
      householdId.toString(),
    );

    if (!accessibleHouseholdIds.length) {
      return {
        items: [],
        pagination: {
          total: 0,
          current: query.page,
          previous: 1,
          next: 1,
        },
      };
    }

    if (
      query.householdId &&
      !accessibleHouseholdIds.includes(query.householdId)
    ) {
      return {
        items: [],
        pagination: {
          total: 0,
          current: query.page,
          previous: 1,
          next: 1,
        },
      };
    }

    const filter = {
      isDeleted: false,
      householdId: query.householdId
        ? query.householdId
        : { $in: accessibleHouseholdIds },

      ...(query.search
        ? { name: { $regex: query.search, $options: 'i' } }
        : {}),
    };

    const [docs, docsCount, cartItems] = await Promise.all([
      this.cartModel
        .find(filter)
        .sort({ [query.sortBy]: query.sort })
        .limit(query.pageSize)
        .skip((query.page - 1) * query.pageSize),
      this.cartModel.countDocuments(filter),
      this.cartItemModel
        .find({ householdId: { $in: householdIds }, isDeleted: false })
        .select('cartId isPurchased')
        .lean(),
    ]);

    const carts = this.toJSONs(docs, CartDto);

    carts.forEach((cart, index) => {
      const itemsInCart = cartItems.filter(
        (item) => item.cartId.toString() === docs[index].id,
      );

      cart.itemCount = itemsInCart.length;
      cart.boughtCount = itemsInCart.filter((item) => item.isPurchased).length;
    });

    return {
      items: carts,
      pagination: {
        total: docsCount,
        current: query.page,
        previous: query.page === 1 ? 1 : query.page - 1,
        next:
          docsCount > query.page * query.pageSize ? query.page + 1 : query.page,
      },
    };
  }

  async findOne(userId: string, id: string) {
    const cart = await this.getAccessibleCart(userId, id);

    return this.toJSONe(cart);
  }

  async update(userId: string, id: string, body: UpdateCartDto) {
    const cart = await this.cartModel.findOneAndUpdate(
      {
        _id: id,
        isDeleted: false,
        householdId: { $in: await this.getAccessibleHouseholdIds(userId) },
      },
      { ...body },
      { new: true },
    );

    if (!cart) throw new NotFoundException('Cart not found');

    return this.toJSONe(cart);
  }

  async setReminder(userId: string, id: string, reminderAt: string | null) {
    const date = reminderAt === null ? null : new Date(reminderAt);

    if (date && date.getTime() <= Date.now())
      throw new BadRequestException('Pick a time in the future');

    const cart = await this.cartModel.findOneAndUpdate(
      {
        _id: id,
        isDeleted: false,
        householdId: { $in: await this.getAccessibleHouseholdIds(userId) },
      },
      { reminderAt: date },
      { new: true },
    );

    if (!cart) throw new NotFoundException('Cart not found');

    return this.toJSONe(cart);
  }

  async remove(userId: string, id: string) {
    const cart = await this.cartModel.findOneAndUpdate(
      {
        _id: id,
        isDeleted: false,
        householdId: { $in: await this.getAccessibleHouseholdIds(userId) },
      },
      { isActive: false, isDeleted: true, status: CartStatusEnum.CANCELLED },
      { new: true },
    );

    if (!cart) throw new NotFoundException('Cart not found');

    return this.toJSONe(cart);
  }

  async createItem(userId: string, cartId: string, body: CreateCartItemDto) {
    console.log('inside createItem');
    const cart = await this.getAccessibleCart(userId, cartId);
    console.log('🚀 ~ CartService ~ createItem ~ cart:', cart);

    const item = await this.cartItemModel.create({
      ...body,
      cartId,
      householdId: cart.householdId,
      createdBy: userId,
      addedBy: userId,
      quantity: body.quantity ?? 1,
      priority: body.priority ?? CartItemPriorityEnum.NORMAL,
      isPurchased: false,
      purchasedBy: null,
      purchasedAt: null,
      isActive: true,
      isDeleted: false,
    });

    return this.toJSON(item, CartItemEntity);
  }

  async findAllItems(userId: string, cartId: string) {
    // Reads both at once. Without access, this throws and nothing is returned.
    const [docs] = await Promise.all([
      this.cartItemModel
        .find({ cartId, isDeleted: false })
        .sort({ createdAt: -1 }),
      this.getAccessibleCart(userId, cartId),
    ]);

    return this.toJSONs(docs, CartItemEntity);
  }

  async findOneItem(userId: string, cartId: string, itemId: string) {
    await this.getAccessibleCart(userId, cartId);

    const item = await this.cartItemModel.findOne({
      _id: itemId,
      cartId,
      isDeleted: false,
    });

    if (!item) throw new NotFoundException('Cart item not found');

    return this.toJSON(item, CartItemEntity);
  }

  async updateItem(
    userId: string,
    cartId: string,
    itemId: string,
    body: UpdateCartItemDto,
  ) {
    await this.getAccessibleCart(userId, cartId);

    const item = await this.cartItemModel.findOneAndUpdate(
      { _id: itemId, cartId, isDeleted: false },
      { ...body },
      { new: true },
    );

    if (!item) throw new NotFoundException('Cart item not found');

    return this.toJSON(item, CartItemEntity);
  }

  async setItemPurchased(
    userId: string,
    cartId: string,
    itemId: string,
    isPurchased: boolean,
  ) {
    await this.getAccessibleCart(userId, cartId);

    const item = await this.cartItemModel.findOneAndUpdate(
      { _id: itemId, cartId, isDeleted: false },
      {
        isPurchased,
        purchasedBy: isPurchased ? userId : null,
        purchasedAt: isPurchased ? new Date() : null,
      },
      { new: true },
    );

    if (!item) throw new NotFoundException('Cart item not found');

    return this.toJSON(item, CartItemEntity);
  }

  async removeItem(userId: string, cartId: string, itemId: string) {
    await this.getAccessibleCart(userId, cartId);

    const item = await this.cartItemModel.findOneAndUpdate(
      { _id: itemId, cartId, isDeleted: false },
      { isActive: false, isDeleted: true },
      { new: true },
    );

    if (!item) throw new NotFoundException('Cart item not found');

    return this.toJSON(item, CartItemEntity);
  }
}
