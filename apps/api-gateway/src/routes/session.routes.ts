import {
  Controller,
  Get,
  Post,
  Body,
  Param,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiBearerAuth,
  ApiBody,
  ApiQuery,
} from '@nestjs/swagger';
import { JwtAuthGuard } from '@app/common/guards/jwt-auth.guard';
import { SessionClient } from '../clients/session.client';
import {
  CreateGroupRoomDto,
  GetActiveGroupRoomsQueryDto,
  CloseOneOnOneRoomDto,
  MuteParticipantDto,
  KickParticipantDto,
  SendRoomChatMessageDto,
} from '@app/contracts/session';

import { UserClient } from '../clients/user.client';
import { ModerationClient } from '../clients/moderation.client';

@ApiTags('Session - Phòng học trực tuyến & Thời gian thực')
@Controller('rooms')
export class SessionRoutes {
  constructor(
    private readonly sessionClient: SessionClient,
    private readonly userClient: UserClient,
    private readonly moderationClient: ModerationClient,
  ) {}

  // ════════════════════════════════════════════════════════════════
  // 1. PHÒNG HỌC 1:1 (ONE-ON-ONE)
  // ════════════════════════════════════════════════════════════════

  @Post('one-on-one/:bookingId/open')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Mentor mở phòng học 1:1 và nhận LiveKit Token' })
  async openOneOnOneRoom(@Param('bookingId') bookingId: string, @Req() req: any) {
    const userId = req.user.id;
    await this.moderationClient.assertTrustScoreAllowed(userId, 'MENTOR', 'mở lớp học 1:1', {
      blockInWarning: false,
    });
    return this.sessionClient.send('session.openOneOnOne', { userId, bookingId });
  }

  @Post('one-on-one/:bookingId/join')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Learner/Mentor tham gia phòng học 1:1 và nhận LiveKit Token' })
  async joinOneOnOneRoom(@Param('bookingId') bookingId: string, @Req() req: any) {
    const userId = req.user.id;
    return this.sessionClient.send('session.joinOneOnOne', { userId, bookingId });
  }

  @Post('one-on-one/:bookingId/close')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Mentor kết thúc phòng học 1:1 và giải phóng tiền ký quỹ Escrow' })
  async closeOneOnOneRoom(
    @Param('bookingId') bookingId: string,
    @Body() dto: CloseOneOnOneRoomDto,
    @Req() req: any,
  ) {
    const userId = req.user.id;
    return this.sessionClient.send('session.closeOneOnOne', {
      userId,
      bookingId,
      closeReason: dto.closeReason,
    });
  }

  // ════════════════════════════════════════════════════════════════
  // 2. PHÒNG HỌC NHÓM (GROUP STUDY ROOMS)
  // ════════════════════════════════════════════════════════════════

  @Post('group')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Mentor tạo phòng học nhóm' })
  @ApiBody({ type: CreateGroupRoomDto })
  async createGroupRoom(@Body() dto: CreateGroupRoomDto, @Req() req: any) {
    const userId = req.user.id;
    await this.moderationClient.assertTrustScoreAllowed(userId, 'MENTOR', 'mở phòng học nhóm', {
      blockInWarning: true,
    });
    return this.sessionClient.send('session.createGroup', { userId, dto });
  }

  @Get('group/:roomId/preview')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Xem trước thông tin phòng học nhóm cho màn hình chờ (Pre-Join Lobby)' })
  async getGroupRoomPreview(@Param('roomId') roomId: string, @Req() req: any) {
    const userId = req.user.id;
    return this.sessionClient.send('session.getGroupRoomPreview', { userId, roomId });
  }

  @Post('group/:roomId/join')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Learner tham gia phòng học nhóm' })
  async joinGroupRoom(@Param('roomId') roomId: string, @Req() req: any) {
    const userId = req.user.id;
    return this.sessionClient.send('session.joinGroup', { userId, roomId });
  }

  @Post('group/:roomId/leave')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Learner rời phòng học nhóm' })
  async leaveGroupRoom(@Param('roomId') roomId: string, @Req() req: any) {
    const userId = req.user.id;
    return this.sessionClient.send('session.leaveGroup', { userId, roomId });
  }

  @Post('group/:roomId/close')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Mentor (Host) đóng phòng học nhóm' })
  async closeGroupRoom(@Param('roomId') roomId: string, @Req() req: any) {
    const userId = req.user.id;
    return this.sessionClient.send('session.closeGroup', { userId, roomId });
  }

  @Get('group/:roomId/stats')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Lấy thống kê quỹ tạm giữ và chi tiết học viên trong phòng' })
  async getGroupRoomStats(@Param('roomId') roomId: string, @Req() req: any) {
    const userId = req.user.id;
    return this.sessionClient.send('session.getGroupRoomStats', { userId, roomId });
  }

  @Get('group/active')
  @ApiOperation({ summary: 'Lấy danh sách các phòng học nhóm đang hoạt động' })
  @ApiQuery({ name: 'category', required: false })
  @ApiQuery({ name: 'limit', required: false, type: Number })
  @ApiQuery({ name: 'page', required: false, type: Number })
  async getActiveGroupRooms(@Query() query: GetActiveGroupRoomsQueryDto) {
    const res: any = await this.sessionClient.send('session.getActiveGroupRooms', { query });
    if (!res || !Array.isArray(res.rooms)) return res;

    // Lấy thông tin hồ sơ và kỹ năng thực tế từ database của từng Mentor
    const enrichedRooms = await Promise.all(
      res.rooms.map(async (room: any) => {
        if (!room.mentorId) return room;
        try {
          const [profileRes, skillsRes] = await Promise.allSettled([
            this.userClient.getPublicProfile(room.mentorId),
            this.userClient.getSkillsByUserId(room.mentorId),
          ]);

          const userProfile = profileRes.status === 'fulfilled' ? profileRes.value : null;
          const userSkills: string[] =
            skillsRes.status === 'fulfilled' && Array.isArray(skillsRes.value?.skills)
              ? skillsRes.value.skills.map((s: any) => s.skillName).filter(Boolean)
              : [];

          const finalSkills =
            Array.isArray(room.skills) && room.skills.length > 0
              ? room.skills
              : userSkills;

          const CATEGORY_NAMES: Record<string, string> = {
            PROGRAMMING: 'Lập trình',
            LANGUAGE: 'Ngoại ngữ',
            DESIGN: 'Thiết kế',
            ACADEMIC: 'Học thuật',
            BUSINESS: 'Kinh doanh',
            SOFT_SKILLS: 'Kỹ năng mềm',
            MUSIC: 'Âm nhạc',
            SPORTS: 'Thể thao',
            OTHER: 'Khác',
          };
          const catName =
            (room.category && CATEGORY_NAMES[room.category.toUpperCase()]) || room.category;

          return {
            ...room,
            mentorName:
              userProfile?.displayName ||
              userProfile?.fullName ||
              userProfile?.name ||
              room.mentorName,
            mentorAvatar: userProfile?.avatarUrl || room.mentorAvatar,
            mentorTitle:
              userProfile?.headline ||
              (catName ? `Chuyên môn: ${catName}` : 'Người hướng dẫn phòng'),
            mentorTrustScore:
              typeof userProfile?.trustScore === 'number'
                ? userProfile.trustScore
                : (room.mentorTrustScore || 100),
            skills: finalSkills,
          };
        } catch {
          return room;
        }
      }),
    );

    return {
      ...res,
      rooms: enrichedRooms,
    };
  }

  @Get('group/history')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Lấy danh sách lịch sử phòng học nhóm đã kết thúc' })
  @ApiQuery({ name: 'limit', required: false, type: Number })
  @ApiQuery({ name: 'page', required: false, type: Number })
  async getGroupRoomsHistory(@Query() query: any, @Req() req: any) {
    const userId = req.user.id;
    const res: any = await this.sessionClient.send('session.getGroupRoomsHistory', { userId, query });
    if (!res || !Array.isArray(res.rooms)) return res;

    // Lấy danh sách các buổi học nhóm mà người dùng này đã đánh giá
    const ratedRoomMap = new Map<string, any>();
    try {
      const ratedList: any = await this.moderationClient.send('moderation.getMyRatedSessionIds', { learnerId: userId });
      if (Array.isArray(ratedList)) {
        ratedList.forEach((r: any) => {
          if (r.roomId) ratedRoomMap.set(String(r.roomId), r);
        });
      }
    } catch {}

    // Lấy thông tin hồ sơ và kỹ năng thực tế từ database của từng Mentor
    const enrichedRooms = await Promise.all(
      res.rooms.map(async (room: any) => {
        const myRating = ratedRoomMap.get(String(room.roomId));
        const ratingFields = {
          isRated: Boolean(myRating),
          myRatingStars: myRating?.stars,
        };

        if (!room.mentorId) return { ...room, ...ratingFields };
        try {
          const [profileRes, skillsRes] = await Promise.allSettled([
            this.userClient.getPublicProfile(room.mentorId),
            this.userClient.getSkillsByUserId(room.mentorId),
          ]);

          const userProfile = profileRes.status === 'fulfilled' ? profileRes.value : null;
          const userSkills: string[] =
            skillsRes.status === 'fulfilled' && Array.isArray(skillsRes.value?.skills)
              ? skillsRes.value.skills.map((s: any) => s.skillName).filter(Boolean)
              : [];

          const finalSkills =
            Array.isArray(room.skills) && room.skills.length > 0
              ? room.skills
              : userSkills;

          const CATEGORY_NAMES: Record<string, string> = {
            PROGRAMMING: 'Lập trình',
            LANGUAGE: 'Ngoại ngữ',
            DESIGN: 'Thiết kế',
            ACADEMIC: 'Học thuật',
            BUSINESS: 'Kinh doanh',
            SOFT_SKILLS: 'Kỹ năng mềm',
            MUSIC: 'Âm nhạc',
            SPORTS: 'Thể thao',
            OTHER: 'Khác',
          };
          const catName =
            (room.category && CATEGORY_NAMES[room.category.toUpperCase()]) || room.category;

          return {
            ...room,
            mentorName:
              userProfile?.displayName ||
              userProfile?.fullName ||
              userProfile?.name ||
              room.mentorName,
            mentorAvatar: userProfile?.avatarUrl || room.mentorAvatar,
            mentorTitle:
              userProfile?.headline ||
              (catName ? `Chuyên môn: ${catName}` : 'Người hướng dẫn phòng'),
            mentorTrustScore:
              typeof userProfile?.trustScore === 'number'
                ? userProfile.trustScore
                : (room.mentorTrustScore || 100),
            skills: finalSkills,
            ...ratingFields,
          };
        } catch {
          return { ...room, ...ratingFields };
        }
      }),
    );

    return {
      ...res,
      rooms: enrichedRooms,
    };
  }

  // ════════════════════════════════════════════════════════════════
  // 3. QUẢN LÝ PHÒNG & MODERATION (HOST ACTIONS)
  // ════════════════════════════════════════════════════════════════

  @Post(':roomId/mute/:participantId')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Mentor tắt mic người tham gia' })
  async muteParticipant(
    @Param('roomId') roomId: string,
    @Param('participantId') participantId: string,
    @Body() dto: MuteParticipantDto,
    @Req() req: any,
  ) {
    const hostId = req.user.id;
    return this.sessionClient.send('session.muteParticipant', {
      hostId,
      roomId,
      participantId,
      isMuted: dto.isMuted !== undefined ? dto.isMuted : true,
    });
  }

  @Post(':roomId/kick/:participantId')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Mentor mời người tham gia ra khỏi phòng' })
  async kickParticipant(
    @Param('roomId') roomId: string,
    @Param('participantId') participantId: string,
    @Body() dto: KickParticipantDto,
    @Req() req: any,
  ) {
    const hostId = req.user.id;
    return this.sessionClient.send('session.kickParticipant', {
      hostId,
      roomId,
      participantId,
      reason: dto.reason,
    });
  }

  @Post(':roomId/block/:participantId')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Mentor cấm người tham gia vĩnh viễn khỏi phòng' })
  async blockParticipant(
    @Param('roomId') roomId: string,
    @Param('participantId') participantId: string,
    @Body() dto: KickParticipantDto,
    @Req() req: any,
  ) {
    const hostId = req.user.id;
    return this.sessionClient.send('session.blockParticipant', {
      hostId,
      roomId,
      participantId,
      reason: dto.reason,
    });
  }

  // ════════════════════════════════════════════════════════════════
  // 4. IN-ROOM CHAT
  // ════════════════════════════════════════════════════════════════

  @Get(':roomId/chat')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Lấy lịch sử tin nhắn trong phòng học' })
  async getChatMessages(@Param('roomId') roomId: string, @Req() req: any) {
    return this.sessionClient.send('session.getChatMessages', { roomId, userId: req.user.id });
  }

  @Post(':roomId/chat')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Gửi tin nhắn trong phòng học' })
  async sendChatMessage(
    @Param('roomId') roomId: string,
    @Body() dto: SendRoomChatMessageDto,
    @Req() req: any,
  ) {
    const userId = req.user.id;
    return this.sessionClient.send('session.sendChatMessage', {
      userId,
      roomId,
      content: dto.content,
    });
  }

  // ════════════════════════════════════════════════════════════════
  // 5. SCREEN RECORDING
  // ════════════════════════════════════════════════════════════════

  @Post(':roomId/recording/start')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Bắt đầu ghi hình buổi học' })
  async startRecording(@Param('roomId') roomId: string, @Req() req: any) {
    const userId = req.user.id;
    return this.sessionClient.send('session.startRecording', { userId, roomId });
  }
}
