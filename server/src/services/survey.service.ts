import crypto from 'crypto';
import { SurveyStatus, TicketEventType } from '@prisma/client';
import prisma from '../lib/prisma.js';
import { config } from '../config/index.js';
import { clock } from '../lib/clock.js';
import { TenantContext } from '../types/auth.js';

const SURVEY_TTL_MS = 7 * 24 * 60 * 60 * 1000;

const getSigningSecret = (): string =>
  process.env.SURVEY_SIGNING_SECRET || config.jwtAccessSecret;

const hashToken = (rawToken: string): string =>
  crypto.createHash('sha256').update(rawToken).digest('hex');

const signPayload = (payload: string): string =>
  crypto.createHmac('sha256', getSigningSecret()).update(payload).digest('hex');

export const generateSignedSurveyToken = (ticketId: string): { rawToken: string; tokenHash: string } => {
  const nonce = crypto.randomBytes(24).toString('hex');
  const payload = `${ticketId}.${nonce}`;
  const signature = signPayload(payload);
  const rawToken = `${payload}.${signature}`;
  return {
    rawToken,
    tokenHash: hashToken(rawToken),
  };
};

export const verifySignedSurveyToken = (rawToken: string): boolean => {
  const parts = rawToken.split('.');
  if (parts.length !== 3) return false;
  const [ticketId, nonce, providedSig] = parts;
  if (!ticketId || !nonce || !providedSig) return false;

  const expectedSig = signPayload(`${ticketId}.${nonce}`);
  const providedBuf = Buffer.from(providedSig, 'hex');
  const expectedBuf = Buffer.from(expectedSig, 'hex');
  if (providedBuf.length !== expectedBuf.length || providedBuf.length === 0) {
    return false;
  }
  return crypto.timingSafeEqual(providedBuf, expectedBuf);
};

/**
 * Signed, single-use post-resolution satisfaction survey service (FR-2.07).
 * Only SHA-256 token hashes are persisted; replay or expired links return 410 Gone.
 */
export class SurveyService {
  static async createSurveyForResolvedTicket(
    organisationId: string,
    ticketId: string,
    residentId: string,
    actorId: string
  ) {
    const existing = await prisma.satisfactionSurvey.findUnique({
      where: { ticketId },
    });
    if (existing) {
      return { survey: existing, rawToken: null, ratingUrl: null };
    }

    const { rawToken, tokenHash } = generateSignedSurveyToken(ticketId);
    const expiresAt = new Date(clock.now().getTime() + SURVEY_TTL_MS);

    const survey = await prisma.$transaction(async (tx) => {
      const created = await tx.satisfactionSurvey.create({
        data: {
          organisationId,
          ticketId,
          residentId,
          tokenHash,
          status: SurveyStatus.PENDING,
          expiresAt,
        },
      });

      await tx.ticketEvent.create({
        data: {
          organisationId,
          ticketId,
          actorId,
          eventType: TicketEventType.SURVEY_SENT,
          metadata: {
            surveyId: created.id,
            expiresAt: expiresAt.toISOString(),
          },
        },
      });

      return created;
    });

    const ratingUrl = `${config.apiPrefix}/surveys/rate?token=${encodeURIComponent(rawToken)}`;
    return { survey, rawToken, ratingUrl };
  }

  static async submitSurveyRating(rawToken: string, rating: number, comment?: string) {
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
      throw new Error('ERR_VALIDATION_FAILED: Rating must be an integer between 1 and 5.');
    }

    if (!verifySignedSurveyToken(rawToken)) {
      throw new Error('ERR_INVALID_SURVEY_TOKEN: Survey token signature is invalid.');
    }

    const tokenHash = hashToken(rawToken);
    const now = clock.now();

    const result = await prisma.$transaction(async (tx) => {
      const updateRes = await tx.satisfactionSurvey.updateMany({
        where: {
          tokenHash,
          status: SurveyStatus.PENDING,
          usedAt: null,
          expiresAt: { gt: now },
        },
        data: {
          status: SurveyStatus.COMPLETED,
          rating,
          comment: comment ?? null,
          usedAt: now,
        },
      });

      if (updateRes.count === 0) {
        return null;
      }

      const survey = await tx.satisfactionSurvey.findUniqueOrThrow({
        where: { tokenHash },
      });

      await tx.ticketEvent.create({
        data: {
          organisationId: survey.organisationId,
          ticketId: survey.ticketId,
          actorId: survey.residentId,
          eventType: TicketEventType.SURVEY_SUBMITTED,
          metadata: {
            surveyId: survey.id,
            rating,
            comment: comment ?? null,
          },
        },
      });

      return survey;
    });

    if (!result) {
      throw new Error('ERR_SURVEY_TOKEN_USED_OR_EXPIRED: Survey link has already been used or expired.');
    }

    return result;
  }

  static async listSurveys(tenant: TenantContext) {
    return prisma.satisfactionSurvey.findMany({
      where: { organisationId: tenant.organisationId },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        ticketId: true,
        residentId: true,
        status: true,
        rating: true,
        comment: true,
        expiresAt: true,
        usedAt: true,
        createdAt: true,
        ticket: {
          select: {
            ticketNumber: true,
            title: true,
            status: true,
          },
        },
      },
    });
  }
}
