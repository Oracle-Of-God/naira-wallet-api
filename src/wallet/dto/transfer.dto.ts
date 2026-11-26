import {
  IsEmail,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export class TransferDto {
  @IsEmail()
  toEmail!: string;

  @IsInt()
  @Min(100)
  @Max(1_000_000_000)
  amount!: number;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  reference?: string;
}