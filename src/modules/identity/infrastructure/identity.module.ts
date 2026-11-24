import { Module } from '@nestjs/common';
import { INVITATION_NOTIFIER, INVITATION_TOKEN_GENERATOR } from '../application/ports/invitation-notifier.port';
import { ACCESS_TOKEN_ISSUER } from '../application/ports/access-token-issuer.port';
import { PASSWORD_HASHER } from '../application/ports/password-hasher.port';
import { PASSWORD_RESET_NOTIFIER } from '../application/ports/password-reset-notifier.port';
import { PASSWORD_RESET_TOKEN_GENERATOR } from '../application/ports/password-reset-token-generator.port';
import { REFRESH_TOKEN_GENERATOR } from '../application/ports/refresh-token-generator.port';
import { SessionIssuer } from '../application/session-issuer';
import { GetCurrentUserUseCase } from '../application/use-cases/get-current-user.use-case';
import { GetSettingsUseCase } from '../application/use-cases/get-settings.use-case';
import { LoginUseCase } from '../application/use-cases/login.use-case';
import { LogoutUseCase } from '../application/use-cases/logout.use-case';
import { RefreshSessionUseCase } from '../application/use-cases/refresh-session.use-case';
import { RegisterAccountUseCase } from '../application/use-cases/register-account.use-case';
import { RequestPasswordResetUseCase } from '../application/use-cases/request-password-reset.use-case';
import { ResetPasswordUseCase } from '../application/use-cases/reset-password.use-case';
import { UpdateSettingsUseCase } from '../application/use-cases/update-settings.use-case';
import {
  AcceptInvitationUseCase,
  GetInvitationUseCase,
  InviteAssistantUseCase,
  ListTeamUseCase,
  RemoveMemberUseCase,
  RevokeInvitationUseCase,
} from '../application/use-cases/team.use-cases';
import {
  INVITATION_REPOSITORY,
  TEAM_QUERY,
  PASSWORD_RESET_TOKEN_REPOSITORY,
  REFRESH_SESSION_REPOSITORY,
  TENANT_REPOSITORY,
  USER_REPOSITORY,
} from '../domain/repositories';
import { Argon2PasswordHasher } from './adapters/argon2-password-hasher';
import { CryptoInvitationTokenGenerator, CryptoPasswordResetTokenGenerator, CryptoRefreshTokenGenerator } from './adapters/crypto-token-generators';
import { EmailInvitationNotifier } from './adapters/email-invitation-notifier';
import { EmailPasswordResetNotifier } from './adapters/email-password-reset-notifier';
import { JwtAccessTokenIssuer } from './adapters/jwt-access-token-issuer';
import { AuthController } from './http/auth.controller';
import { RefreshCookie } from './http/refresh-cookie';
import { SettingsController } from './http/settings.controller';
import { InvitationsController, TeamController } from './http/team.controller';
import { PrismaInvitationRepository, PrismaTeamQuery } from './persistence/prisma-invitation.repository';
import { PrismaPasswordResetTokenRepository } from './persistence/prisma-password-reset-token.repository';
import { PrismaRefreshSessionRepository } from './persistence/prisma-refresh-session.repository';
import { PrismaTenantRepository } from './persistence/prisma-tenant.repository';
import { PrismaUserRepository } from './persistence/prisma-user.repository';

@Module({
  controllers: [AuthController, SettingsController, TeamController, InvitationsController],
  providers: [
    RegisterAccountUseCase,
    LoginUseCase,
    RefreshSessionUseCase,
    LogoutUseCase,
    GetCurrentUserUseCase,
    RequestPasswordResetUseCase,
    ResetPasswordUseCase,
    GetSettingsUseCase,
    UpdateSettingsUseCase,
    InviteAssistantUseCase,
    ListTeamUseCase,
    RevokeInvitationUseCase,
    RemoveMemberUseCase,
    GetInvitationUseCase,
    AcceptInvitationUseCase,
    SessionIssuer,
    RefreshCookie,
    { provide: USER_REPOSITORY, useClass: PrismaUserRepository },
    { provide: TENANT_REPOSITORY, useClass: PrismaTenantRepository },
    { provide: REFRESH_SESSION_REPOSITORY, useClass: PrismaRefreshSessionRepository },
    { provide: PASSWORD_RESET_TOKEN_REPOSITORY, useClass: PrismaPasswordResetTokenRepository },
    { provide: PASSWORD_HASHER, useClass: Argon2PasswordHasher },
    { provide: ACCESS_TOKEN_ISSUER, useClass: JwtAccessTokenIssuer },
    { provide: REFRESH_TOKEN_GENERATOR, useClass: CryptoRefreshTokenGenerator },
    { provide: PASSWORD_RESET_TOKEN_GENERATOR, useClass: CryptoPasswordResetTokenGenerator },
    { provide: PASSWORD_RESET_NOTIFIER, useClass: EmailPasswordResetNotifier },
    { provide: INVITATION_REPOSITORY, useClass: PrismaInvitationRepository },
    { provide: TEAM_QUERY, useClass: PrismaTeamQuery },
    { provide: INVITATION_TOKEN_GENERATOR, useClass: CryptoInvitationTokenGenerator },
    { provide: INVITATION_NOTIFIER, useClass: EmailInvitationNotifier },
  ],
})
export class IdentityModule {}
