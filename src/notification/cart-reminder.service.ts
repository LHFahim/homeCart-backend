import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { DocumentType, ReturnModelType } from '@typegoose/typegoose';
import { InjectModel } from 'nestjs-typegoose';
import { CartEntity, CartItemEntity } from 'src/cart/entities/cart.entity';
import { HouseholdEntity } from 'src/household/entities/household.entity';
import { NotificationService } from './notification.service';

const ONE_DAY_IN_SECONDS = 24 * 60 * 60;
const NAMES_SHOWN = 3;

export function describeItems(names: string[]): string {
  if (!names.length) return 'Nothing left to buy in this cart.';

  const shown = names.slice(0, NAMES_SHOWN).join(', ');
  const others = names.length - NAMES_SHOWN;

  return others > 0
    ? `To buy: ${shown} and ${others} more`
    : `To buy: ${shown}`;
}

@Injectable()
export class CartReminderService {
  private readonly logger = new Logger(CartReminderService.name);

  constructor(
    @InjectModel(CartEntity)
    private readonly cartModel: ReturnModelType<typeof CartEntity>,
    @InjectModel(CartItemEntity)
    private readonly cartItemModel: ReturnModelType<typeof CartItemEntity>,
    @InjectModel(HouseholdEntity)
    private readonly householdModel: ReturnModelType<typeof HouseholdEntity>,
    private readonly notificationService: NotificationService,
  ) {}

  /** Also catches up on reminders missed while the server was not running. */
  @Cron(CronExpression.EVERY_MINUTE, {
    name: 'cart-reminders',
    waitForCompletion: true,
  })
  async sendDueReminders(): Promise<void> {
    try {
      let cart = await this.claimDueCart();

      while (cart) {
        await this.remind(cart);
        cart = await this.claimDueCart();
      }
    } catch (error: unknown) {
      this.logger.error(
        'Cart reminder run failed',
        error instanceof Error ? error.stack : String(error),
      );
    }
  }

  /** Clears the reminder as it is read, so it can never be sent twice. */
  private claimDueCart(): Promise<DocumentType<CartEntity> | null> {
    return this.cartModel
      .findOneAndUpdate(
        { reminderAt: { $ne: null, $lte: new Date() }, isDeleted: false },
        { reminderAt: null },
      )
      .sort({ reminderAt: 1 })
      .exec();
  }

  private async remind(cart: DocumentType<CartEntity>): Promise<void> {
    try {
      const [household, items] = await Promise.all([
        this.householdModel.findOne({
          _id: cart.householdId,
          isDeleted: false,
        }),
        this.cartItemModel
          .find({ cartId: cart._id, isPurchased: false, isDeleted: false })
          .sort({ createdAt: -1 }),
      ]);

      if (!household) return;

      const result = await this.notificationService.sendToUsers(
        [
          household.createdBy.toString(),
          ...household.members.map((member) => member.userId.toString()),
        ],
        {
          title: `Reminder: ${cart.name}`,
          body: describeItems(items.map((item) => item.name)),
          url: `/households/${household.id}/carts/${cart.id}/items`,
          icon: '/icons/icon-192.png',
          tag: `cart-reminder-${cart.id}`,
        },
        { ttlSeconds: ONE_DAY_IN_SECONDS, urgency: 'high' },
      );

      this.logger.log(`Cart reminder ${cart.id}: ${JSON.stringify(result)}`);
    } catch (error: unknown) {
      this.logger.error(
        `Cart reminder ${cart.id} failed`,
        error instanceof Error ? error.stack : String(error),
      );
    }
  }
}
