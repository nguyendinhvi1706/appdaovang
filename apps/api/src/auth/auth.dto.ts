import { IsEmail, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import { MIN_PASSWORD } from './session.service';

const tooShort = { message: `Mật khẩu cần ít nhất ${MIN_PASSWORD} ký tự` };
// bcrypt chỉ đọc 72 byte đầu, dài hơn là vô ích
const tooLong = { message: 'Mật khẩu tối đa 72 ký tự' };

export class RegisterDto {
  @IsEmail({}, { message: 'Email không hợp lệ' }) @MaxLength(200)
  email: string;

  @IsString() @MinLength(MIN_PASSWORD, tooShort) @MaxLength(72, tooLong)
  password: string;

  @IsOptional() @IsString() @MaxLength(80)
  name?: string;
}

export class LoginDto {
  @IsEmail({}, { message: 'Email không hợp lệ' }) @MaxLength(200)
  email: string;

  @IsString() @MaxLength(200)
  password: string;
}

export class PasswordDto {
  @IsString() @MaxLength(200)
  current: string;

  @IsString() @MinLength(MIN_PASSWORD, tooShort) @MaxLength(72, tooLong)
  next: string;
}
