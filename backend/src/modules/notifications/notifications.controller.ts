import { Body, Controller, Delete, Get, Param, Patch, Post, Put, Query, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { Role } from "@prisma/client";
import { Public } from "../../common/decorators/public.decorator";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { Roles } from "../../common/decorators/roles.decorator";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard";
import { RolesGuard } from "../auth/guards/roles.guard";
import {
  AudiencePreviewDto,
  CreateNotificationDto,
  RegisterDeviceDto,
  RescheduleDto,
  SaveOrderTemplatesDto,
  SendNotificationDto,
  TestNotificationDto,
  UnregisterDeviceDto,
} from "./dto/notification.dto";
import { NotificationsService } from "./notifications.service";

const STAFF = [Role.SUPER_ADMIN, Role.ADMIN, Role.STAFF];
/** كل حساب يدخل تطبيق المتجر — الموظفون كانوا يُرفضون (403) فلا يُربط جهازهم ولا تصلهم التجربة. */
const ANY_ACCOUNT = [Role.CUSTOMER, Role.ADMIN, Role.SUPER_ADMIN, Role.STAFF];

@ApiTags("notifications")
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller("notifications")
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Get()
  @Roles(...ANY_ACCOUNT)
  list(
    @CurrentUser() user: any,
    @Query("page") page?: string,
    @Query("limit") limit?: string,
    @Query("admin") admin?: string,
    @Query("broadcast") broadcast?: string,
    @Query("scope") scope?: string,
    @Query("status") status?: string,
    @Query("search") search?: string,
  ) {
    if (STAFF.includes(user.role) && admin === "1") {
      return this.notifications.adminList({
        page: Number(page ?? 1),
        limit: Number(limit ?? 20),
        broadcastOnly: broadcast === "1",
        scope,
        status,
        search,
      });
    }
    return this.notifications.listForUser(user.id, Number(page ?? 1), Number(limit ?? 20));
  }

  @Get("stats")
  @Roles(...STAFF)
  stats() {
    return this.notifications.stats();
  }

  @Post("credentials/check")
  @Roles(...STAFF)
  checkCredentials() {
    return this.notifications.credentialsStatus(true);
  }

  @Get("audience/options")
  @Roles(...STAFF)
  audienceOptions() {
    return this.notifications.audienceOptions();
  }

  @Post("audience/preview")
  @Roles(...STAFF)
  previewAudience(@Body() dto: AudiencePreviewDto) {
    return this.notifications.previewAudience(dto.audience);
  }

  @Get("order-templates")
  @Roles(...STAFF)
  orderTemplates() {
    return this.notifications.orderTemplatesForAdmin();
  }

  @Put("order-templates")
  @Roles(Role.SUPER_ADMIN, Role.ADMIN)
  saveOrderTemplates(@Body() dto: SaveOrderTemplatesDto) {
    return this.notifications.saveOrderTemplates(dto.templates);
  }

  @Get("test-devices")
  @Roles(...STAFF)
  testDevices(@CurrentUser() user: any) {
    return this.notifications.testDevices(user.id);
  }

  @Post("test")
  @Roles(...STAFF)
  test(@CurrentUser() user: any, @Body() dto: TestNotificationDto) {
    return this.notifications.testSend(dto, user.id);
  }

  @Post("devices/validate")
  @Roles(Role.SUPER_ADMIN, Role.ADMIN)
  validateDevices() {
    return this.notifications.validateDevices();
  }

  @Patch("read-all")
  @Roles(...ANY_ACCOUNT)
  markAllRead(@CurrentUser() user: any) {
    return this.notifications.markAllRead(user.id);
  }

  @Patch(":id/read")
  @Roles(...ANY_ACCOUNT)
  markRead(@CurrentUser() user: any, @Param("id") id: string) {
    return this.notifications.markRead(user.id, id);
  }

  @Public()
  @Post("devices/guest")
  registerGuestDevice(@Body() dto: RegisterDeviceDto) {
    return this.notifications.registerGuestDevice(dto.token, dto.platform ?? "android");
  }

  @Post("devices")
  @Roles(...ANY_ACCOUNT)
  registerDevice(@CurrentUser() user: any, @Body() dto: RegisterDeviceDto) {
    return this.notifications.registerDevice(user.id, dto.token, dto.platform ?? "android");
  }

  @Delete("devices")
  @Roles(...ANY_ACCOUNT)
  unregisterDevice(@CurrentUser() user: any, @Body() dto: UnregisterDeviceDto) {
    return this.notifications.unregisterDevice(user.id, dto.token);
  }

  @Post("send")
  @Roles(...STAFF)
  send(@CurrentUser() user: any, @Body() dto: SendNotificationDto) {
    return this.notifications.send(dto, { actorId: user.id });
  }

  @Get(":id/detail")
  @Roles(...STAFF)
  detail(@Param("id") id: string) {
    return this.notifications.detail(id);
  }

  /** إعادة المحاولة للأجهزة التي فشلت فقط. */
  @Post(":id/resend")
  @Roles(...STAFF)
  resend(@Param("id") id: string) {
    return this.notifications.retryFailed(id);
  }

  @Post(":id/retry-failed")
  @Roles(...STAFF)
  retryFailed(@Param("id") id: string) {
    return this.notifications.retryFailed(id);
  }

  @Post(":id/cancel")
  @Roles(...STAFF)
  cancel(@Param("id") id: string) {
    return this.notifications.cancelScheduled(id);
  }

  @Post(":id/reschedule")
  @Roles(...STAFF)
  reschedule(@Param("id") id: string, @Body() dto: RescheduleDto) {
    return this.notifications.reschedule(id, dto.scheduledAt);
  }

  @Post(":id/send-now")
  @Roles(...STAFF)
  sendNow(@Param("id") id: string) {
    return this.notifications.sendNow(id);
  }

  @Post()
  @Roles(...STAFF)
  create(@CurrentUser() user: any, @Body() dto: CreateNotificationDto) {
    return this.notifications.send(dto, { actorId: user.id });
  }

  @Delete(":id")
  @Roles(Role.SUPER_ADMIN, Role.ADMIN)
  remove(@Param("id") id: string) {
    return this.notifications.remove(id);
  }
}
