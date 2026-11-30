import { Body, Controller, Delete, Get, Param, Patch, Post, Query, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { Role } from "@prisma/client";
import { Roles } from "../../common/decorators/roles.decorator";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard";
import { RolesGuard } from "../auth/guards/roles.guard";
import { CreateProductOfferDto, PreviewProductOfferDto, UpdateProductOfferDto } from "./dto/product-offer.dto";
import { ProductOffersService } from "./product-offers.service";

/** عروض الخصم من لوحة التحكم — للتطبيق والمتجر فقط، تبقى فوق أسعار الـ POS طوال مدتها. */
@ApiTags("product-offers")
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.SUPER_ADMIN, Role.ADMIN)
@Controller("admin/product-offers")
export class ProductOffersController {
  constructor(private readonly offers: ProductOffersService) {}

  @Get() list() {
    return this.offers.list();
  }

  /** بحث منتجات لاختيارها أو استثنائها. */
  @Get("search-products") search(@Query("q") q = "", @Query("limit") limit?: string) {
    return this.offers.searchProducts(q, Number(limit) || 30);
  }

  /** معاينة النطاق والأسعار قبل الحفظ. */
  @Post("preview") preview(@Body() dto: PreviewProductOfferDto) {
    const { offerId, ...input } = dto;
    return this.offers.preview(input, offerId);
  }

  /** تطبيق فوري (بدل انتظار المراجعة الدورية كل دقيقتين). */
  @Post("reconcile") reconcile() {
    return this.offers.reconcile();
  }

  @Get(":id") detail(@Param("id") id: string) {
    return this.offers.detail(id);
  }

  @Post() create(@Body() dto: CreateProductOfferDto) {
    return this.offers.create(dto);
  }

  @Post(":id/duplicate") duplicate(@Param("id") id: string) {
    return this.offers.duplicate(id);
  }

  @Patch(":id") update(@Param("id") id: string, @Body() dto: UpdateProductOfferDto) {
    return this.offers.update(id, dto);
  }

  @Delete(":id") remove(@Param("id") id: string) {
    return this.offers.remove(id);
  }
}
