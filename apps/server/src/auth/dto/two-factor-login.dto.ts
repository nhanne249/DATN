import { IsNotEmpty, IsString, Matches, MaxLength } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class TwoFactorLoginDto {
  @ApiProperty({ description: 'challengeToken returned by POST /auth/login when requires2FA is true' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(2048)
  challengeToken: string;

  @ApiProperty({ example: '123456', description: 'Current TOTP code from the authenticator app' })
  @IsString()
  @Matches(/^\d{6}$/, { message: 'Mã xác thực gồm 6 chữ số' })
  code: string;
}
