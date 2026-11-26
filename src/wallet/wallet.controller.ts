import { Body, Controller, Get, Post, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import type { AuthedRequest } from '../auth/jwt-auth.guard';
import { TransferDto } from './dto/transfer.dto';
import { WalletService } from './wallet.service';

@UseGuards(JwtAuthGuard)
@Controller('wallet')
export class WalletController {
  constructor(private readonly wallet: WalletService) {}

  @Get()
  getWallet(@Req() req: AuthedRequest) {
    return this.wallet.getWallet(req.user.sub);
  }

  @Post('transfer')
  transfer(@Req() req: AuthedRequest, @Body() dto: TransferDto) {
    return this.wallet.transfer(req.user.sub, dto);
  }

  @Get('transactions')
  transactions(@Req() req: AuthedRequest) {
    return this.wallet.transactions(req.user.sub);
  }
}