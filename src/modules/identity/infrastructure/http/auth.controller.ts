import { Body, Controller, Get, HttpCode, HttpStatus, Post, Req, Res, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiCookieAuth, ApiNoContentResponse, ApiTags } from '@nestjs/swagger';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { ZodResponse } from 'nestjs-zod';
import { Captcha } from '../../../../shared/infrastructure/auth/captcha.guard';
import { Public } from '../../../../shared/infrastructure/auth/public.decorator';
import type { AuthSession } from '../../application/session-issuer';
import { GetCurrentUserUseCase } from '../../application/use-cases/get-current-user.use-case';
import { LoginUseCase } from '../../application/use-cases/login.use-case';
import { LogoutUseCase } from '../../application/use-cases/logout.use-case';
import { RefreshSessionUseCase } from '../../application/use-cases/refresh-session.use-case';
import { RegisterAccountUseCase } from '../../application/use-cases/register-account.use-case';
import { RequestPasswordResetUseCase } from '../../application/use-cases/request-password-reset.use-case';
import { ResetPasswordUseCase } from '../../application/use-cases/reset-password.use-case';
import { presentTenant, presentUser } from './auth.presenter';
import {
  AuthResponseDto,
  ForgotPasswordDto,
  LoginDto,
  MeResponseDto,
  RefreshResponseDto,
  RegisterDto,
  ResetPasswordDto,
} from './dto/auth.dto';
import { RefreshCookie } from './refresh-cookie';

@ApiTags('auth')
@Controller('auth')
@UseGuards(ThrottlerGuard)
export class AuthController {
  constructor(
    private readonly registerAccount: RegisterAccountUseCase,
    private readonly login: LoginUseCase,
    private readonly refreshSession: RefreshSessionUseCase,
    private readonly logout: LogoutUseCase,
    private readonly getCurrentUser: GetCurrentUserUseCase,
    private readonly requestPasswordReset: RequestPasswordResetUseCase,
    private readonly resetPassword: ResetPasswordUseCase,
    private readonly cookie: RefreshCookie,
  ) {}

  @Public()
  @Post('register')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @ZodResponse({ status: 201, type: AuthResponseDto, description: 'Conta e consultório criados' })
  async register(@Body() body: RegisterDto, @Res({ passthrough: true }) res: Response) {
    const { session, user, tenant } = await this.registerAccount.execute(body);
    this.cookie.write(res, session.refreshToken, session.refreshTokenExpiresAt);
    return {
      ...this.tokens(session),
      user: presentUser(user),
      tenant: presentTenant(tenant),
      role: session.identity.role,
    };
  }

  @Public()
  @Post('login')
  @Captcha('login')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ZodResponse({ status: 200, type: AuthResponseDto })
  async signIn(@Body() body: LoginDto, @Res({ passthrough: true }) res: Response) {
    const { session, user, tenant } = await this.login.execute(body);
    this.cookie.write(res, session.refreshToken, session.refreshTokenExpiresAt);
    return {
      ...this.tokens(session),
      user: presentUser(user),
      tenant: presentTenant(tenant),
      role: session.identity.role,
    };
  }

  @Public()
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  @ApiCookieAuth()
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @ZodResponse({ status: 200, type: RefreshResponseDto, description: 'Novo access token; o cookie de refresh é rotacionado' })
  async refresh(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    try {
      const session = await this.refreshSession.execute({ refreshToken: this.cookie.read(req) });
      this.cookie.write(res, session.refreshToken, session.refreshTokenExpiresAt);
      return this.tokens(session);
    } catch (e) {
      this.cookie.clear(res);
      throw e;
    }
  }

  @Public()
  @Post('logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiCookieAuth()
  @ApiNoContentResponse()
  async signOut(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<void> {
    await this.logout.execute({ refreshToken: this.cookie.read(req) });
    this.cookie.clear(res);
  }

  @Public()
  @Post('password/forgot')
  @Captcha('forgot_password')
  @HttpCode(HttpStatus.NO_CONTENT)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @ApiNoContentResponse({ description: 'Sempre 204: se o e-mail tiver conta, um link de redefinição é enviado' })
  async forgotPassword(@Body() body: ForgotPasswordDto): Promise<void> {
    await this.requestPasswordReset.execute(body);
  }

  @Public()
  @Post('password/reset')
  @Captcha('reset_password')
  @HttpCode(HttpStatus.NO_CONTENT)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiNoContentResponse({ description: 'Senha alterada; todas as sessões abertas são encerradas' })
  async resetPasswordWithToken(@Body() body: ResetPasswordDto, @Res({ passthrough: true }) res: Response): Promise<void> {
    await this.resetPassword.execute(body);
    this.cookie.clear(res);
  }

  @Get('me')
  @ApiBearerAuth()
  @ZodResponse({ status: 200, type: MeResponseDto })
  async me() {
    const { user, tenant, role } = await this.getCurrentUser.execute();
    return { user: presentUser(user), tenant: presentTenant(tenant), role };
  }

  private tokens(session: AuthSession) {
    return { accessToken: session.accessToken, tokenType: 'Bearer' as const, expiresIn: session.accessTokenExpiresIn };
  }
}
