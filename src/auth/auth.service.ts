import {
  ConflictException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import type { User, Wallet } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { PrismaService } from '../prisma/prisma.service';
import { LoginDto } from './dto/login.dto';
import { RegisterDto } from './dto/register.dto';

type UserWithWallet = User & { wallet: Wallet | null };

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
  ) {}

  async register(dto: RegisterDto) {
    const email = dto.email.toLowerCase();
    const existing = await this.prisma.user.findUnique({ where: { email } });
    if (existing) throw new ConflictException('Email already registered');

    const passwordHash = await bcrypt.hash(dto.password, 10);
    const user = await this.prisma.user.create({
      data: {
        email,
        fullName: dto.fullName,
        passwordHash,
        wallet: { create: {} },
      },
      include: { wallet: true },
    });

    return {
      user: this.toPublic(user),
      accessToken: await this.sign(user),
    };
  }

  async login(dto: LoginDto) {
    const user = await this.prisma.user.findUnique({
      where: { email: dto.email.toLowerCase() },
      include: { wallet: true },
    });
    const valid = user && (await bcrypt.compare(dto.password, user.passwordHash));
    if (!user || !valid) {
      throw new UnauthorizedException('Invalid email or password');
    }

    return {
      user: this.toPublic(user),
      accessToken: await this.sign(user),
    };
  }

  async me(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: { wallet: true },
    });
    if (!user) throw new UnauthorizedException();
    return this.toPublic(user);
  }

  private sign(user: User) {
    return this.jwt.signAsync({ sub: user.id, email: user.email });
  }

  private toPublic(user: UserWithWallet) {
    return {
      id: user.id,
      email: user.email,
      fullName: user.fullName,
      wallet: user.wallet && {
        id: user.wallet.id,
        balance: user.wallet.balance.toString(),
        currency: user.wallet.currency,
      },
    };
  }
}