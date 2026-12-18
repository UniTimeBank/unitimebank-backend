import { Injectable, HttpException, HttpStatus, Logger } from '@nestjs/common';
import { ClientProxy, ClientProxyFactory, Transport } from '@nestjs/microservices';
import { firstValueFrom, timeout } from 'rxjs';

@Injectable()
export class ModerationClient {
  private readonly logger = new Logger(ModerationClient.name);
  private client: ClientProxy;

  constructor() {
    this.client = ClientProxyFactory.create({
      transport: Transport.RMQ,
      options: {
        urls: [process.env.RABBITMQ_URL || 'amqp://guest:guest@localhost:5672'],
        queue: 'moderation_queue',
        queueOptions: { durable: false },
      },
    });
  }

  async send<T>(pattern: string, data: any): Promise<T> {
    try {
      return await firstValueFrom(this.client.send<T>(pattern, data).pipe(timeout(10000)));
    } catch (err: any) {
      this.logger.error(`Error sending RMQ pattern "${pattern}":`, err);
      const message =
        err?.message ||
        err?.error ||
        (typeof err === 'string' ? err : 'Lỗi xử lý kiểm duyệt / đánh giá');
      const status =
        typeof err?.status === 'number'
          ? err.status
          : typeof err?.statusCode === 'number'
          ? err.statusCode
          : HttpStatus.BAD_REQUEST;
      throw new HttpException(message, status);
    }
  }

  emit<T>(pattern: string, data: any) {
    return this.client.emit(pattern, data);
  }

  /**
   * Kiểm tra phân tầng Điểm uy tín theo quy tắc nghiệp vụ:
   * - < 20 điểm (LOCKED): chặn thao tác vì tài khoản bị khóa.
   * - < 50 điểm (WARNING): khóa quyền mở lớp dạy / hạn chế đặt lịch tương ứng với vai trò.
   */
  async assertTrustScoreAllowed(
    userId: string | null | undefined,
    role: 'MENTOR' | 'LEARNER',
    actionLabel: string,
  ): Promise<void> {
    if (!userId) return;
    let res: any = null;
    try {
      res = await firstValueFrom(
        this.client.send('moderation.getTrustScore', { userId }).pipe(timeout(4000)),
      );
    } catch (err) {
      this.logger.warn(`Skip trust score check for ${userId} (moderation unavailable): ${err}`);
      return;
    }

    const mentorScore =
      typeof res?.mentorScore === 'number'
        ? res.mentorScore
        : typeof res?.score === 'number'
          ? res.score
          : 100;
    const learnerScore = typeof res?.learnerScore === 'number' ? res.learnerScore : 100;
    const minScore = Math.min(mentorScore, learnerScore);

    if (minScore < 20) {
      throw new HttpException(
        `Tài khoản của bạn đã bị khóa do điểm uy tín xuống dưới 20 điểm (hiện tại: ${minScore}/100). Vui lòng liên hệ Quản trị viên để được hỗ trợ.`,
        HttpStatus.FORBIDDEN,
      );
    }

    const roleScore = role === 'MENTOR' ? mentorScore : learnerScore;
    if (roleScore < 50) {
      const roleName = role === 'MENTOR' ? 'Người dạy' : 'Người học';
      throw new HttpException(
        `Điểm uy tín ${roleName} của bạn hiện đang ở mức Cảnh báo (${roleScore}/100, yêu cầu tối thiểu 50 điểm). Quyền ${actionLabel} tạm thời bị khóa.`,
        HttpStatus.FORBIDDEN,
      );
    }
  }
}
