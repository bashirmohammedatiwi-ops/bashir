import { Type } from "class-transformer";
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from "class-validator";
import { OFFER_DISCOUNT_TYPES } from "../product-offers.pricing";

class ProductOfferFields {
  @IsOptional() @IsString() @MaxLength(200) name?: string;
  @IsOptional() @ValidateIf((_, v) => v !== null) @IsString() @MaxLength(60) label?: string | null;
  @IsOptional() @IsString() @MaxLength(2000) notes?: string;
  @IsOptional() @IsIn(OFFER_DISCOUNT_TYPES as unknown as string[]) discountType?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100_000_000) discountValue?: number;
  /** قديم: نسبة فقط. */
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(95) discountPercent?: number;
  @IsOptional() @ValidateIf((_, v) => v !== null) @Type(() => Number) @IsInt() @Min(0) maxDiscount?: number | null;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(100_000) roundTo?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(-100) @Max(100) priority?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) minBasePrice?: number;
  @IsOptional() @IsDateString() startsAt?: string;
  @IsOptional() @IsDateString() endsAt?: string;
  @IsOptional() @IsBoolean() isActive?: boolean;
  @IsOptional() @IsBoolean() allProducts?: boolean;
  @IsOptional() @IsArray() @ArrayMaxSize(2000) @IsString({ each: true }) brandIds?: string[];
  @IsOptional() @IsArray() @ArrayMaxSize(500) @IsString({ each: true }) categoryIds?: string[];
  @IsOptional() @IsArray() @ArrayMaxSize(5000) @IsString({ each: true }) productIds?: string[];
  @IsOptional() @IsArray() @ArrayMaxSize(5000) @IsString({ each: true }) barcodes?: string[];
  @IsOptional() @IsArray() @ArrayMaxSize(5000) @IsString({ each: true }) excludeProductIds?: string[];
  @IsOptional() @IsArray() @ArrayMaxSize(2000) @IsString({ each: true }) excludeBrandIds?: string[];
}

export class CreateProductOfferDto extends ProductOfferFields {
  @IsString() @MaxLength(200) override name!: string;
  @IsDateString() override startsAt!: string;
  @IsDateString() override endsAt!: string;
}

export class UpdateProductOfferDto extends ProductOfferFields {}

export class PreviewProductOfferDto extends ProductOfferFields {
  /** عند تعديل عرض موجود: لا يُحسب تعارضاً مع نفسه. */
  @IsOptional() @IsString() offerId?: string;
}
