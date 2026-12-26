import { PartialType } from '@nestjs/mapped-types';
import { IsBoolean, IsNumber, IsOptional, IsString } from 'class-validator';

export class CreateMt5AccountDto {
  @IsString()
  label: string;

  @IsString()
  login: string;

  @IsString()
  server: string;

  @IsOptional()
  @IsString()
  broker?: string;

  @IsOptional()
  @IsString()
  currency?: string;

  @IsOptional()
  @IsNumber()
  balance?: number;

  @IsOptional()
  @IsBoolean()
  isDefault?: boolean;
}

/** Sửa một phần, nhưng vẫn kiểm tra và bỏ các trường lạ */
export class UpdateMt5AccountDto extends PartialType(CreateMt5AccountDto) {}
