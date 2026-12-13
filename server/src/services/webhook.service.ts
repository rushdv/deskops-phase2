import crypto from 'crypto';
import { CommentVisibility, TicketEventType, TicketPriority, TicketStatus } from '@prisma/client';
import prisma from '../lib/prisma.js';
import { emitTicketEvent } from '../lib/socket.js';

export interface InboundEmailPayload {
  from: string;
  to?: string;
  subject: string;
  text?: string;
  html?: string;
}

const TICKET_TOKEN_REGEX = /\b(TICK-[A-Za-z0-9-]+)\b/i;
const HAZARD_KEYWORDS = /\b(damp|gas|electrical|electric|fire|flood|leak)\b/i;

function extractEmailAddress(rawFrom: string): string {
  const match = rawFrom.match(/<([^>]+)>/);
  return (match ? match[1] : rawFrom).trim().toLowerCase();
}

function extractTicketNumber(subject: string): string | null {
  const match = subject.match(TICKET_TOKEN_REGEX);
  return match ? match[1].toUpperCase() : null;
}

function inferPriority(text: string): TicketPriority {
  return HAZARD_KEYWORDS.test(text) ? TicketPriority.URGENT : TicketPriority.MEDIUM;
}

function inferCategory(text: string): string {
  if (/\bgas\b/i.test(text)) return 'GAS_HAZARD';
  if (/\b(electrical|electric)\b/i.test(text)) return 'ELECTRICAL_HAZARD';
  if (/\b(damp|leak|flood)\b/i.test(text)) return 'DAMP_AND_LEAK';
  return 'GENERAL_MAINTENANCE';
}

export class WebhookService {
  static async handleInboundEmail(payload: InboundEmailPayload) {
    const senderEmail = extractEmailAddress(payload.from);
    const bodyText = (payload.text || payload.html || '').trim() || '(No message body)';
    const subject = payload.subject.trim() || 'Inbound Email Request';
    const ticketToken = extractTicketNumber(subject);

    let sender = await prisma.user.findFirst({
      where: { email: { equals: senderEmail, mode: 'insensitive' }, isActive: true },
      include: {
        residentProfile: {
          include: {
            unit: true,
          },
        },
      },
    });

    if (!sender) {
      sender = await prisma.user.findFirst({
        where: { isActive: true },
        include: {
          residentProfile: {
            include: {
              unit: true,
            },
          },
        },
      });
    }

    if (!sender) {
      throw new Error('No active user/organisation found to process inbound email.');
    }

    if (ticketToken) {
      const existingTicket = await prisma.ticket.findFirst({
        where: {
          organisationId: sender.organisationId,
          ticketNumber: { equals: ticketToken, mode: 'insensitive' },
        },
      });

      if (existingTicket) {
        const result = await prisma.$transaction(async (tx) => {
          const comment = await tx.comment.create({
            data: {
              organisationId: existingTicket.organisationId,
              ticketId: existingTicket.id,
              authorId: sender!.id,
              visibility: CommentVisibility.PUBLIC,
              content: bodyText,
            },
          });

          await tx.ticketEvent.create({
            data: {
              organisationId: existingTicket.organisationId,
              ticketId: existingTicket.id,
              actorId: sender!.id,
              eventType: TicketEventType.COMMENT_ADDED,
              metadata: {
                source: 'inbound_email_webhook',
                from: senderEmail,
                commentId: comment.id,
              },
            },
          });

          return { action: 'THREADED_COMMENT' as const, ticket: existingTicket, comment };
        });

        emitTicketEvent(existingTicket.organisationId, existingTicket.id, 'comment:added', {
          ticketId: existingTicket.id,
          comment: result.comment,
        });

        return result;
      }
    }

    const unit =
      sender.residentProfile?.unit ??
      (await prisma.unit.findFirst({
        where: { organisationId: sender.organisationId },
      }));

    if (!unit) {
      throw new Error('No unit found in organisation to create ticket from email.');
    }

    const combinedText = `${subject} ${bodyText}`;
    const generatedTicketNumber = `TICK-${Date.now().toString().slice(-5)}-${crypto
      .randomBytes(2)
      .toString('hex')
      .toUpperCase()}`;

    const createdTicket = await prisma.$transaction(async (tx) => {
      const ticket = await tx.ticket.create({
        data: {
          ticketNumber: generatedTicketNumber,
          organisationId: sender!.organisationId,
          propertyId: unit.propertyId,
          unitId: unit.id,
          createdById: sender!.id,
          title: subject,
          description: bodyText,
          category: inferCategory(combinedText),
          priority: inferPriority(combinedText),
          status: TicketStatus.NEW,
        },
      });

      await tx.ticketEvent.create({
        data: {
          organisationId: ticket.organisationId,
          ticketId: ticket.id,
          actorId: sender!.id,
          eventType: TicketEventType.STATUS_CHANGE,
          toStatus: TicketStatus.NEW,
          metadata: {
            source: 'inbound_email_webhook',
            from: senderEmail,
          },
        },
      });

      return ticket;
    });

    emitTicketEvent(createdTicket.organisationId, createdTicket.id, 'ticket:created', {
      ticketId: createdTicket.id,
      ticketNumber: createdTicket.ticketNumber,
      status: createdTicket.status,
      priority: createdTicket.priority,
    });

    return { action: 'CREATED_TICKET' as const, ticket: createdTicket };
  }
}
