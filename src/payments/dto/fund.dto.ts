import { IsInt, Max, Min } from 'class-validator';

export class FundDto {
  @IsInt()
  @Min(10000)
  @Max(1_000_000_000)
  amount!: number;
}