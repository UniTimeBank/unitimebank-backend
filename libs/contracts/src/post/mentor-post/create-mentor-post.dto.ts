import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsString,
  IsEnum,
  IsOptional,
  IsArray,
  ValidateNested,
  IsNotEmpty,
  MinLength,
  MaxLength,
  Matches,
} from 'class-validator';
import { Type } from 'class-transformer';
import { SessionType, SkillCategoryName, PostScheduleType } from '../enums';

export class PostTagDto {
  @ApiProperty({ example: 'Spring Boot', description: 'Tên kỹ năng' })
  @IsString()
  @IsNotEmpty()
  skillName: string;

  @ApiPropertyOptional({
    enum: SkillCategoryName,
    example: SkillCategoryName.PROGRAMMING,
    description: 'Danh mục kỹ năng',
  })
  @IsEnum(SkillCategoryName)
  @IsOptional()
  category?: SkillCategoryName;
}

export class TimeSlotDto {
  @ApiProperty({ example: 'MONDAY', description: 'Thứ trong tuần' })
  @IsString()
  @IsNotEmpty()
  dayOfWeek: string;

  @ApiProperty({ example: '19:00', description: 'Thời gian bắt đầu (HH:mm, bước nhảy 15 phút: :00, :15, :30, :45)' })
  @IsString()
  @IsNotEmpty()
  @Matches(/^([0-1]?[0-9]|2[0-3]):(00|15|30|45)$/, {
    message: 'startTime phải theo định dạng HH:mm với bước nhảy 15 phút (:00, :15, :30, :45)',
  })
  startTime: string;

  @ApiProperty({ example: '21:00', description: 'Thời gian kết thúc (HH:mm, bước nhảy 15 phút: :00, :15, :30, :45)' })
  @IsString()
  @IsNotEmpty()
  @Matches(/^([0-1]?[0-9]|2[0-3]):(00|15|30|45)$/, {
    message: 'endTime phải theo định dạng HH:mm với bước nhảy 15 phút (:00, :15, :30, :45)',
  })
  endTime: string;
}

export class CreateMentorPostDto {
  @ApiProperty({
    example: 'Hướng dẫn Spring Boot Microservices từ cơ bản đến nâng cao',
    description: 'Tiêu đề bài đăng nhận dạy',
  })
  @IsString({ message: 'Tiêu đề bài dạy phải là chuỗi ký tự.' })
  @IsNotEmpty({ message: 'Vui lòng nhập tiêu đề bài dạy.' })
  @MinLength(5, { message: 'Tiêu đề bài dạy phải có ít nhất 5 ký tự.' })
  @MaxLength(200, { message: 'Tiêu đề bài dạy không được vượt quá 200 ký tự.' })
  title: string;

  @ApiProperty({
    example: 'Khóa học hướng dẫn sinh viên xây dựng hệ thống kiến trúc Microservices thực chiến với Spring Boot, Docker và Kafka.',
    description: 'Mô tả chi tiết nội dung và lộ trình giảng dạy',
  })
  @IsString({ message: 'Mô tả chi tiết phải là chuỗi ký tự.' })
  @IsNotEmpty({ message: 'Vui lòng nhập mô tả chi tiết lộ trình học.' })
  @MinLength(10, { message: 'Mô tả chi tiết phải có ít nhất 10 ký tự.' })
  description: string;

  @ApiProperty({
    example: 'Hướng dẫn xây dựng Microservices thực chiến với Spring Boot & Docker.',
    description: 'Mô tả tóm tắt hiển thị trên thẻ card',
  })
  @IsString({ message: 'Mô tả tóm tắt phải là chuỗi ký tự.' })
  @IsNotEmpty({ message: 'Vui lòng nhập mô tả tóm tắt.' })
  @MinLength(5, { message: 'Mô tả tóm tắt phải có ít nhất 5 ký tự.' })
  @MaxLength(150, { message: 'Mô tả tóm tắt không được vượt quá 150 ký tự.' })
  shortDescription: string;

  @ApiPropertyOptional({
    enum: SessionType,
    default: SessionType.BOTH,
    example: SessionType.BOTH,
    description: 'Hình thức lớp học (ONE_ON_ONE, GROUP, BOTH)',
  })
  @IsEnum(SessionType)
  @IsOptional()
  sessionType?: SessionType;

  @ApiPropertyOptional({
    enum: PostScheduleType,
    default: PostScheduleType.ALWAYS_OPEN,
    example: PostScheduleType.ALWAYS_OPEN,
    description: 'Cơ chế lịch bài đăng (ALWAYS_OPEN: Luôn mở theo tuần, LIMITED_TIME: Có thời hạn theo đợt)',
  })
  @IsEnum(PostScheduleType)
  @IsOptional()
  scheduleType?: PostScheduleType;

  @ApiPropertyOptional({
    example: '2026-08-15',
    description: 'Ngày bắt đầu khóa học/đợt ôn tập (áp dụng khi scheduleType là LIMITED_TIME)',
  })
  @IsString()
  @IsOptional()
  startDate?: string;

  @ApiPropertyOptional({
    example: '2026-08-30',
    description: 'Ngày kết thúc khóa học/đợt ôn tập (áp dụng khi scheduleType là LIMITED_TIME)',
  })
  @IsString()
  @IsOptional()
  endDate?: string;

  @ApiPropertyOptional({
    example: '/images/categories/laptrinh/laptrinh2.webp',
    description: 'Ảnh bìa bài đăng (URL Cloudinary hoặc ảnh mẫu)',
  })
  @IsString()
  @IsOptional()
  coverImage?: string;

  @ApiProperty({
    type: [PostTagDto],
    description: 'Danh sách kỹ năng kèm danh mục',
  })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => PostTagDto)
  tags: PostTagDto[];

  @ApiPropertyOptional({
    type: [TimeSlotDto],
    description: 'Danh sách khung giờ rảnh nhận dạy',
  })
  @IsArray()
  @IsOptional()
  @ValidateNested({ each: true })
  @Type(() => TimeSlotDto)
  availableSlots?: TimeSlotDto[];
}
