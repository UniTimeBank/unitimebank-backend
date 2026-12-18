import {
  Controller,
  Get,
  Post,
  Body,
  Param,
  Query,
  Req,
  BadRequestException,
  ForbiddenException,
} from '@nestjs/common';
import * as jwt from 'jsonwebtoken';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiBody,
  ApiBearerAuth,
  ApiQuery,
} from '@nestjs/swagger';
import { BookingClient } from '../clients/booking.client';
import { SessionClient } from '../clients/session.client';
import { ModerationClient } from '../clients/moderation.client';
import { notificationEventSubject } from './notification.routes';

import {
  CreateMentorPostBookingDto,
  CreateLearnerRequestBookingDto,
  RejectBookingDto,
  GetBookingsQueryDto,
  GetBookingsResponseDto,
  BookingResponseDto,
  SendBookingMessageDto,
  BookingMessageResponseDto,
} from '@app/contracts/booking';

import { NotificationGateway } from '../gateways/notification.gateway';
import { BookingGateway } from '../gateways/booking.gateway';

@ApiTags('Booking - Đặt lịch & Quản lý đề nghị')
@Controller('bookings')
export class BookingRoutes {
  constructor(
    private readonly bookingClient: BookingClient,
    private readonly notificationGateway: NotificationGateway,
    private readonly bookingGateway: BookingGateway,
    private readonly sessionClient: SessionClient,
    private readonly moderationClient: ModerationClient,
  ) {}

  private extractUserId(req: any): string | null {
    if (req.user?.id) return req.user.id;
    if (req.user?.sub) return req.user.sub;
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      try {
        const token = authHeader.substring(7);
        const decoded: any = jwt.decode(token);
        return decoded?.sub || decoded?.id || null;
      } catch {
        return null;
      }
    }
    return null;
  }

  private getAuthHeaders(req: any): Record<string, string> {
    return req.headers.authorization ? { Authorization: req.headers.authorization } : {};
  }

  private async assertLearnerWarningQuota(
    userId: string,
    roleScore: number,
    headers: Record<string, string>,
    excludeBookingId?: string,
  ) {
    const res = await this.bookingClient.getMyBookings('', headers);
    const items: any[] = Array.isArray(res?.items) ? res.items : [];
    const activeStatuses = [
      'PENDING_MENTOR_APPROVAL',
      'PENDING_LEARNER_APPROVAL',
      'CONFIRMED',
      'STARTED',
    ];
    const activeCount = items.filter(
      (b) =>
        String(b.id) !== String(excludeBookingId || '') &&
        String(b.learnerId) === String(userId) &&
        activeStatuses.includes(String(b.status).toUpperCase()),
    ).length;
    if (activeCount >= 1) {
      throw new ForbiddenException(
        `Điểm uy tín Người học của bạn đang ở mức Cảnh báo (${roleScore}/100). Bạn chỉ được có tối đa 1 lịch học 1:1 đang chờ hoặc đang mở cùng lúc (vẫn có thể tham gia phòng học nhóm).`,
      );
    }
  }

  private async assertMentorWarningQuota(
    userId: string,
    roleScore: number,
    headers: Record<string, string>,
    excludeBookingId?: string,
  ) {
    const res = await this.bookingClient.getMyBookings('', headers);
    const items: any[] = Array.isArray(res?.items) ? res.items : [];
    const inactiveStatuses = ['CANCELLED', 'REJECTED', 'EXPIRED'];
    const now = Date.now();
    const weekAgo = now - 7 * 24 * 60 * 60 * 1000;
    const weeklyCount = items.filter((b) => {
      if (String(b.id) === String(excludeBookingId || '')) return false;
      if (String(b.mentorId) !== String(userId)) return false;
      if (inactiveStatuses.includes(String(b.status).toUpperCase())) return false;
      const createdMs = b.createdAt ? new Date(b.createdAt).getTime() : 0;
      const startMs = b.scheduledStart ? new Date(b.scheduledStart).getTime() : 0;
      return createdMs >= weekAgo || startMs >= now;
    }).length;
    if (weeklyCount >= 1) {
      throw new ForbiddenException(
        `Điểm uy tín Người dạy của bạn đang ở mức Cảnh báo (${roleScore}/100). Bạn chỉ được dạy hoặc gửi đề nghị tối đa 1 buổi 1:1 mỗi tuần.`,
      );
    }
  }

  // ════════════════════════════════════════════════════════════════
  // TẠO YÊU CẦU BOOKING
  // ════════════════════════════════════════════════════════════════

  /** POST /bookings — Learner tạo yêu cầu đặt lịch 1:1 */
  @Post()
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Learner tạo yêu cầu đặt lịch 1:1 (theo API doc POST /bookings)' })
  @ApiBody({ type: CreateMentorPostBookingDto })
  @ApiResponse({ status: 201, description: 'Gửi yêu cầu đặt lịch thành công', type: BookingResponseDto })
  async createBooking(@Body() dto: CreateMentorPostBookingDto, @Req() req: any) {
    const userId = this.extractUserId(req);
    if (userId) {
      const headers = this.getAuthHeaders(req);
      const trust = await this.moderationClient.assertTrustScoreAllowed(
        userId,
        'LEARNER',
        'đặt lịch học 1:1',
        { blockInWarning: false },
      );
      if (trust.isWarning) {
        await this.assertLearnerWarningQuota(userId, trust.roleScore, headers);
      }
      const inActiveGroup = await this.sessionClient.send('session.checkUserInActiveGroupRoom', { userId });
      if (inActiveGroup) {
        throw new BadRequestException('Bạn đang tham gia phòng học nhóm trực tuyến. Vui lòng rời phòng học trước khi đặt lịch học.');
      }
    }
    return this.bookingClient.createBooking(dto, this.getAuthHeaders(req));
  }

  /** POST /bookings/request-mentor-post — Alias */
  @Post('request-mentor-post')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Learner gửi yêu cầu đặt lịch trên bài đăng của Mentor' })
  @ApiBody({ type: CreateMentorPostBookingDto })
  @ApiResponse({ status: 201, description: 'Gửi yêu cầu đặt lịch thành công', type: BookingResponseDto })
  async requestMentorPost(@Body() dto: CreateMentorPostBookingDto, @Req() req: any) {
    const userId = this.extractUserId(req);
    if (userId) {
      const headers = this.getAuthHeaders(req);
      const trust = await this.moderationClient.assertTrustScoreAllowed(
        userId,
        'LEARNER',
        'đặt lịch học 1:1',
        { blockInWarning: false },
      );
      if (trust.isWarning) {
        await this.assertLearnerWarningQuota(userId, trust.roleScore, headers);
      }
      const inActiveGroup = await this.sessionClient.send('session.checkUserInActiveGroupRoom', { userId });
      if (inActiveGroup) {
        throw new BadRequestException('Bạn đang tham gia phòng học nhóm trực tuyến. Vui lòng rời phòng học trước khi đặt lịch học.');
      }
    }
    return this.bookingClient.createBooking(dto, this.getAuthHeaders(req));
  }

  /** POST /bookings/apply-learner-request — Mentor gửi đề nghị dạy */
  @Post('apply-learner-request')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Mentor gửi đề nghị dạy trên Yêu cầu học của Learner' })
  @ApiBody({ type: CreateLearnerRequestBookingDto })
  @ApiResponse({ status: 201, description: 'Gửi đề nghị dạy thành công', type: BookingResponseDto })
  async applyLearnerRequest(@Body() dto: CreateLearnerRequestBookingDto, @Req() req: any) {
    const userId = this.extractUserId(req);
    if (userId) {
      const headers = this.getAuthHeaders(req);
      const trust = await this.moderationClient.assertTrustScoreAllowed(
        userId,
        'MENTOR',
        'gửi đề nghị dạy',
        { blockInWarning: false },
      );
      if (trust.isWarning) {
        await this.assertMentorWarningQuota(userId, trust.roleScore, headers);
      }
      const inActiveGroup = await this.sessionClient.send('session.checkUserInActiveGroupRoom', { userId });
      if (inActiveGroup) {
        throw new BadRequestException('Bạn đang tham gia phòng học nhóm trực tuyến. Vui lòng rời phòng học trước khi gửi đề nghị dạy.');
      }
    }
    return this.bookingClient.applyLearnerRequest(dto, this.getAuthHeaders(req));
  }

  // ════════════════════════════════════════════════════════════════
  // XỬ LÝ TRẠNG THÁI BOOKING
  // ════════════════════════════════════════════════════════════════

  /** POST /bookings/:bookingId/accept — Chấp nhận booking (+ Ký quỹ Credit) */
  @Post(':id/accept')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Chấp nhận booking (Mentor duyệt / Learner chấp nhận đề nghị) + Ký quỹ Credit' })
  @ApiResponse({ status: 200, description: 'Chấp nhận và ký quỹ thành công', type: BookingResponseDto })
  async acceptBooking(@Param('id') id: string, @Req() req: any) {
    const userId = this.extractUserId(req);
    const headers = this.getAuthHeaders(req);
    if (userId) {
      const trust = await this.moderationClient.assertTrustScoreAllowed(
        userId,
        'MENTOR',
        'duyệt lịch học',
        { blockInWarning: false },
      );
      if (trust.mentorScore < 50 || trust.learnerScore < 50) {
        const booking = await this.bookingClient.getBookingById(id, headers).catch(() => null);
        if (booking && String(booking.mentorId) === String(userId) && trust.mentorScore < 50) {
          await this.assertMentorWarningQuota(userId, trust.mentorScore, headers, id);
        } else if (booking && String(booking.learnerId) === String(userId) && trust.learnerScore < 50) {
          await this.assertLearnerWarningQuota(userId, trust.learnerScore, headers, id);
        }
      }
      const inActiveGroup = await this.sessionClient.send('session.checkUserInActiveGroupRoom', { userId });
      if (inActiveGroup) {
        throw new BadRequestException('Bạn đang tham gia phòng học nhóm trực tuyến. Vui lòng rời phòng học trước khi duyệt lịch học.');
      }
    }
    return this.bookingClient.acceptBooking(id, headers);
  }

  /** POST /bookings/:bookingId/complete — Hoàn thành buổi học & Giải phóng Credit ký quỹ */
  @Post(':id/complete')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Hoàn thành buổi học (Chuyển Credit ký quỹ sang số dư khả dụng của Mentor)' })
  @ApiResponse({ status: 200, description: 'Hoàn thành buổi học và giải phóng Credit thành công', type: BookingResponseDto })
  async completeBooking(@Param('id') id: string, @Req() req: any) {
    return this.bookingClient.completeBooking(id, this.getAuthHeaders(req));
  }

  /** POST /bookings/:bookingId/reject — Từ chối booking */
  @Post(':id/reject')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Từ chối booking' })
  @ApiBody({ type: RejectBookingDto })
  @ApiResponse({ status: 200, description: 'Đã từ chối booking', type: BookingResponseDto })
  async rejectBooking(@Param('id') id: string, @Body() body: RejectBookingDto, @Req() req: any) {
    return this.bookingClient.rejectBooking(id, body, this.getAuthHeaders(req));
  }

  /** POST /bookings/:bookingId/cancel — Hủy booking */
  @Post(':id/cancel')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Hủy booking (hoàn credit nếu đã ký quỹ, phạt Trust Score nếu hủy sát giờ)' })
  @ApiBody({ type: RejectBookingDto })
  @ApiResponse({ status: 200, description: 'Đã hủy booking' })
  async cancelBooking(@Param('id') id: string, @Body() body: RejectBookingDto, @Req() req: any) {
    return this.bookingClient.cancelBooking(id, body, this.getAuthHeaders(req));
  }

  /** POST /bookings/:bookingId/no-show — Đánh dấu không đến */
  @Post(':id/no-show')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Đánh dấu đối tác không đến (No-show), phạt Trust Score -15' })
  @ApiResponse({ status: 200, description: 'Đã đánh dấu no-show' })
  async markNoShow(@Param('id') id: string, @Req() req: any) {
    return this.bookingClient.markNoShow(id, this.getAuthHeaders(req));
  }

  // ════════════════════════════════════════════════════════════════
  // TRUY VẤN BOOKING
  // ════════════════════════════════════════════════════════════════

  /** GET /bookings — Lấy danh sách Booking của chính tôi */
  @Get()
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Lấy danh sách Booking cá nhân (Learner hoặc Mentor)' })
  @ApiQuery({ name: 'role', required: false, enum: ['AS_LEARNER', 'AS_MENTOR', 'ALL'] })
  @ApiQuery({ name: 'status', required: false })
  @ApiResponse({ status: 200, description: 'Danh sách booking', type: GetBookingsResponseDto })
  async getMyBookings(@Query() query: GetBookingsQueryDto, @Req() req: any) {
    const params = new URLSearchParams();
    if (query.role) params.append('role', query.role);
    if (query.status) params.append('status', query.status);
    if (query.page) params.append('page', String(query.page));
    if (query.limit) params.append('limit', String(query.limit));
    return this.bookingClient.getMyBookings(params.toString(), this.getAuthHeaders(req));
  }

  /** GET /bookings/mentor/:mentorId/busy-slots — Lấy danh sách các khung giờ đã có lịch của Mentor */
  @Get('mentor/:mentorId/busy-slots')
  @ApiOperation({ summary: 'Lấy danh sách các khung giờ đã có lịch (CONFIRMED / STARTED) của Mentor' })
  @ApiQuery({ name: 'from', required: false })
  @ApiQuery({ name: 'to', required: false })
  async getMentorBusySlots(
    @Param('mentorId') mentorId: string,
    @Query('from') from: string | undefined,
    @Query('to') to: string | undefined,
    @Req() req: any,
  ) {
    return this.bookingClient.getMentorBusySlots(mentorId, from, to, this.getAuthHeaders(req));
  }

  /** GET /bookings/:bookingId — Lấy chi tiết 1 Booking */
  @Get(':id')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Lấy chi tiết 1 Booking' })
  @ApiResponse({ status: 200, description: 'Chi tiết booking', type: BookingResponseDto })
  async getBookingById(@Param('id') id: string, @Req() req: any) {
    return this.bookingClient.getBookingById(id, this.getAuthHeaders(req));
  }

  // ════════════════════════════════════════════════════════════════
  // TIN NHẮN TRAO ĐỔI TRƯỚC BUỔI HỌC (MESSAGING)
  // ════════════════════════════════════════════════════════════════

  /** GET /bookings/:bookingId/messages — Lấy danh sách tin nhắn */
  @Get(':id/messages')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Lấy danh sách tin nhắn của buổi học' })
  @ApiResponse({ status: 200, description: 'Danh sách tin nhắn', type: [BookingMessageResponseDto] })
  async getBookingMessages(@Param('id') id: string, @Req() req: any) {
    return this.bookingClient.getBookingMessages(id, this.getAuthHeaders(req));
  }

  /** POST /bookings/:bookingId/messages — Gửi tin nhắn */
  @Post(':id/messages')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Gửi tin nhắn trao đổi trong buổi học' })
  @ApiBody({ type: SendBookingMessageDto })
  @ApiResponse({ status: 201, description: 'Gửi tin nhắn thành công', type: BookingMessageResponseDto })
  async sendBookingMessage(
    @Param('id') id: string,
    @Body() body: SendBookingMessageDto,
    @Req() req: any,
  ) {
    const result = await this.bookingClient.sendBookingMessage(id, body, this.getAuthHeaders(req));
    const userId = req.user?.id || req.user?.sub;

    // HTTP remains a compatibility fallback; realtime clients use BookingGateway.
    this.bookingGateway.broadcastMessage(id, result);

    notificationEventSubject.next({
      data: {
        type: 'NOTIFICATION_UPDATE',
        bookingId: id,
        senderId: userId,
      },
    });

    // Broadcast realtime WebSocket / Socket.IO Notification
    this.notificationGateway.broadcastNotificationUpdate({
      type: 'NOTIFICATION_UPDATE',
      bookingId: id,
      senderId: userId,
    });

    return result;
  }

  /** POST /bookings/:id/typing — Báo hiệu trạng thái đang soạn tin */
  @Post(':id/typing')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Cập nhật trạng thái đang soạn tin nhắn' })
  async setTypingStatus(
    @Param('id') id: string,
    @Body() body: any,
    @Req() req: any,
  ) {
    const authHeader = req.headers.authorization;
    let userId: string | undefined = req.user?.id || req.user?.sub;
    if (!userId && authHeader && typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
      try {
        const decoded: any = jwt.decode(authHeader.substring(7));
        userId = decoded?.sub || decoded?.id;
      } catch {}
    }

    const typing = typeof body === 'object' ? Boolean(body?.typing) : Boolean(body);
    const clientId = typeof body === 'object' ? body?.clientId : undefined;

    this.bookingGateway.broadcastTyping(id, {
      bookingId: id,
      userId,
      clientId,
      typing,
    });

    return this.bookingClient.setTypingStatus(id, typing, this.getAuthHeaders(req));
  }

}



