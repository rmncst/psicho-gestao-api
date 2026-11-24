import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, UseGuards } from '@nestjs/common';
import { ApiGoneResponse, ApiNotFoundResponse, ApiTags } from '@nestjs/swagger';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { ZodResponse } from 'nestjs-zod';
import { Public } from '../../../../shared/infrastructure/auth/public.decorator';
import {
  GetPublicConfirmationUseCase,
  RespondToConfirmationUseCase,
  type PublicConfirmationView,
} from '../../application/use-cases/public-confirmation.use-case';
import { ConfirmationTokenParamDto, PublicConfirmationResponseDto, RespondConfirmationDto } from './dto/confirmation.dto';

const present = (v: PublicConfirmationView) => ({
  ...v,
  startsAt: v.startsAt.toISOString(),
  endsAt: v.endsAt.toISOString(),
});

/** RF11 — public page `/c/:token`: no login, signed token, rate-limited per IP. */
@ApiTags('public')
@Public()
@UseGuards(ThrottlerGuard)
@Controller('public/confirmations')
export class PublicConfirmationsController {
  constructor(
    private readonly getConfirmation: GetPublicConfirmationUseCase,
    private readonly respond: RespondToConfirmationUseCase,
  ) {}

  @Get(':token')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @ZodResponse({ status: 200, type: PublicConfirmationResponseDto, description: 'Só primeiro nome, data/hora e modalidade' })
  @ApiNotFoundResponse({ description: 'CONFIRMATION_LINK_INVALID — link inválido ou substituído por um mais novo' })
  @ApiGoneResponse({ description: 'CONFIRMATION_LINK_EXPIRED — a sessão já começou' })
  async get(@Param() p: ConfirmationTokenParamDto) {
    return present(await this.getConfirmation.execute({ token: p.token }));
  }

  @Post(':token')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ZodResponse({ status: 200, type: PublicConfirmationResponseDto, description: 'CONFIRM confirma; DECLINE só sinaliza (não cancela)' })
  async answer(@Param() p: ConfirmationTokenParamDto, @Body() body: RespondConfirmationDto) {
    return present(await this.respond.execute({ token: p.token, answer: body.answer }));
  }
}
