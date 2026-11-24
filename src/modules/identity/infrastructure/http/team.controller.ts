import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post, Query, Res, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiNoContentResponse, ApiTags } from '@nestjs/swagger';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import type { Response } from 'express';
import { ZodResponse } from 'nestjs-zod';
import { Public } from '../../../../shared/infrastructure/auth/public.decorator';
import {
  AcceptInvitationUseCase,
  GetInvitationUseCase,
  InviteAssistantUseCase,
  ListTeamUseCase,
  RemoveMemberUseCase,
  RevokeInvitationUseCase,
} from '../../application/use-cases/team.use-cases';
import type { Invitation } from '../../domain/invitation.entity';
import { presentTenant, presentUser } from './auth.presenter';
import { RefreshCookie } from './refresh-cookie';
import {
  AcceptInvitationDto,
  AcceptInvitationResponseDto,
  InvitationResponseDto,
  InvitationTokenDto,
  InviteDto,
  PublicInvitationDto,
  TeamResponseDto,
} from './dto/team.dto';

const presentInvitation = (i: Invitation) => ({
  id: i.id, email: i.email.value, name: i.name, role: i.role, expiresAt: i.expiresAt.toISOString(), createdAt: i.createdAt.toISOString(),
});

/** RF22 — equipe (owner only). Assistants see agenda + financeiro; never clinical records. */
@ApiTags('team')
@ApiBearerAuth()
@Controller('team')
export class TeamController {
  constructor(
    private readonly invite: InviteAssistantUseCase,
    private readonly listTeam: ListTeamUseCase,
    private readonly revoke: RevokeInvitationUseCase,
    private readonly removeMember: RemoveMemberUseCase,
  ) {}

  @Get()
  @ZodResponse({ status: 200, type: TeamResponseDto })
  async list() {
    const { members, invitations } = await this.listTeam.execute();
    return { members: members.map((m) => ({ ...m, since: m.since.toISOString() })), invitations: invitations.map(presentInvitation) };
  }

  @Post('invitations')
  @ZodResponse({ status: 201, type: InvitationResponseDto, description: 'Envia o convite por e-mail (APP_URL/convite?token=…)' })
  async create(@Body() body: InviteDto) {
    return presentInvitation(await this.invite.execute(body));
  }

  @Delete('invitations/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse()
  async cancel(@Param('id', ParseUUIDPipe) id: string): Promise<void> {
    await this.revoke.execute({ id });
  }

  @Delete('members/:userId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse({ description: 'Remove a secretária e encerra as sessões dela neste consultório' })
  async remove(@Param('userId', ParseUUIDPipe) userId: string): Promise<void> {
    await this.removeMember.execute({ userId });
  }
}

/** Public side of the invitation (no login). */
@ApiTags('auth')
@Public()
@UseGuards(ThrottlerGuard)
@Controller('auth/invitations')
export class InvitationsController {
  constructor(
    private readonly getInvitation: GetInvitationUseCase,
    private readonly accept: AcceptInvitationUseCase,
    private readonly cookie: RefreshCookie,
  ) {}

  @Get()
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @ZodResponse({ status: 200, type: PublicInvitationDto })
  async show(@Query() q: InvitationTokenDto) {
    const { invitation, practiceName, hasAccount } = await this.getInvitation.execute({ token: q.token });
    return { practiceName, email: invitation.email.value, name: invitation.name, hasAccount, expiresAt: invitation.expiresAt.toISOString() };
  }

  @Post('accept')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @ZodResponse({ status: 200, type: AcceptInvitationResponseDto, description: 'Entra no consultório como ASSISTANT; já devolve a sessão' })
  async join(@Body() body: AcceptInvitationDto, @Res({ passthrough: true }) res: Response) {
    const { session, user, tenant } = await this.accept.execute(body);
    this.cookie.write(res, session.refreshToken, session.refreshTokenExpiresAt);
    return {
      accessToken: session.accessToken,
      tokenType: 'Bearer' as const,
      expiresIn: session.accessTokenExpiresIn,
      user: presentUser(user),
      tenant: presentTenant(tenant),
      role: session.identity.role,
    };
  }
}
