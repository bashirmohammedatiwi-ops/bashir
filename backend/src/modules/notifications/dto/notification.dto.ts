import { NotificationLinkType, NotificationTargetType, NotificationType } from "@prisma/client";
import { Type } from "class-transformer";
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsEnum,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from "class-validator";

export class RegisterDeviceDto {
  @IsString() @IsNotEmpty() @MaxLength(4096) token: string;
  @IsOptional() @IsString() platform?: string;
}

export class UnregisterDeviceDto {
  @IsString() @IsNotEmpty() token: string;
}

export const AUDIENCE_KINDS = ["ALL", "CUSTOMERS", "GUESTS", "USER", "USERS", "SEGMENT"] as const;
export type AudienceKind = (typeof AUDIENCE_KINDS)[number];

/** من يستلم الإشعار. الشروط داخل SEGMENT تُجمع بـ «و». */
export class AudienceDto {
  @IsIn(AUDIENCE_KINDS as unknown as string[]) kind: AudienceKind;
  @IsOptional() @IsArray() @ArrayMaxSize(5000) @IsUUID("all", { each: true }) userIds?: string[];
  @IsOptional() @IsIn(["android", "ios"]) platform?: "android" | "ios";
  @IsOptional() @IsArray() @IsString({ each: true }) governorates?: string[];
  @IsOptional() @IsArray() @IsString({ each: true }) brandIds?: string[];
  @IsOptional() @IsArray() @IsString({ each: true }) categoryIds?: string[];
  @IsOptional() @IsArray() @IsString({ each: true }) worldIds?: string[];
  /** يشمل من أضاف منتجات البراند/القسم للمفضلة، لا من اشترى فقط. */
  @IsOptional() @Type(() => Boolean) @IsBoolean() includeWishlist?: boolean;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) orderedWithinDays?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) inactiveDays?: number;
  @IsOptional() @Type(() => Boolean) @IsBoolean() neverOrdered?: boolean;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) minOrders?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) registeredWithinDays?: number;
}

/** نوع الرابط كما تختاره الإدارة — WORLD يُرسل للتطبيق كرابط موقعنا (?world=) فيفتح داخل التطبيق. */
export const ADMIN_LINK_TYPES = [...Object.values(NotificationLinkType), "WORLD"] as const;

export class SendNotificationDto {
  @IsOptional() @IsEnum(NotificationType) type?: NotificationType;
  @IsString() @IsNotEmpty() @MaxLength(120) title: string;
  @IsString() @IsNotEmpty() @MaxLength(500) body: string;

  /** قديم (يبقى مدعوماً): ALL أو USER + userId. الجديد: audience. */
  @IsOptional() @IsEnum(NotificationTargetType) targetType?: NotificationTargetType;
  @ValidateIf((o) => o.targetType === NotificationTargetType.USER && !o.audience)
  @IsUUID() userId?: string;
  @IsOptional() @IsObject() @ValidateNested() @Type(() => AudienceDto) audience?: AudienceDto;

  @IsOptional() @IsIn(ADMIN_LINK_TYPES as unknown as string[]) linkType?: NotificationLinkType | "WORLD";
  @ValidateIf(
    (o) =>
      o.linkType &&
      o.linkType !== NotificationLinkType.NONE &&
      o.linkType !== NotificationLinkType.EXTERNAL_URL &&
      o.linkType !== NotificationLinkType.OFFERS,
  )
  @IsString() @IsNotEmpty() linkId?: string;
  @ValidateIf((o) => o.linkType === NotificationLinkType.EXTERNAL_URL)
  @IsString() externalUrl?: string;

  @IsOptional() @IsString() imageUrl?: string;
  @IsOptional() @IsDateString() scheduledAt?: string;
  @IsOptional() @Type(() => Boolean) @IsBoolean() sendPush?: boolean;
  @IsOptional() data?: Record<string, string>;
}

export class CreateNotificationDto extends SendNotificationDto {}

export class AudiencePreviewDto {
  @IsObject() @ValidateNested() @Type(() => AudienceDto) audience: AudienceDto;
}

export class TestNotificationDto {
  @IsOptional() @IsEnum(NotificationType) type?: NotificationType;
  @IsString() @IsNotEmpty() @MaxLength(120) title: string;
  @IsString() @IsNotEmpty() @MaxLength(500) body: string;
  @IsOptional() @IsIn(ADMIN_LINK_TYPES as unknown as string[]) linkType?: NotificationLinkType | "WORLD";
  @IsOptional() @IsString() linkId?: string;
  @IsOptional() @IsString() externalUrl?: string;
  @IsOptional() @IsString() imageUrl?: string;
  /** أجهزة الإدارة المختارة — فارغ = أجهزة حسابك أنت. أجهزة الزبونات مرفوضة. */
  @IsOptional() @IsArray() @IsUUID("all", { each: true }) deviceTokenIds?: string[];
  /** تحقق فقط (Google يفحص الرسالة والتوكن ولا يوصلها). */
  @IsOptional() @Type(() => Boolean) @IsBoolean() dryRun?: boolean;
}

export class OrderTemplateDto {
  @Type(() => Boolean) @IsBoolean() enabled: boolean;
  @IsString() @IsNotEmpty() @MaxLength(120) title: string;
  @IsString() @IsNotEmpty() @MaxLength(500) body: string;
}

export class SaveOrderTemplatesDto {
  @IsObject() templates: Record<string, OrderTemplateDto>;
}

export class RescheduleDto {
  @IsDateString() scheduledAt: string;
}
