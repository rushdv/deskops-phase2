import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import app from '../src/app.js';
import prisma from '../src/lib/prisma.js';
import { TicketEventType, TicketPriority } from '@prisma/client';

describe('FR-1.05 & FR-1.04: Inbound Email-to-Ticket Webhook & Attachments', () => {
  let residentToken: string;
  const createdTicketIds: string[] = [];

  beforeAll(async () => {
    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'resident@greenfield.com', password: 'Password123!' });
    expect(loginRes.status).toBe(200);
    residentToken = loginRes.body.data.accessToken;
  });

  afterAll(async () => {
    if (createdTicketIds.length > 0) {
      await prisma.attachment.deleteMany({ where: { ticketId: { in: createdTicketIds } } });
      await prisma.comment.deleteMany({ where: { ticketId: { in: createdTicketIds } } });
      await prisma.ticketEvent.deleteMany({ where: { ticketId: { in: createdTicketIds } } });
      await prisma.ticket.deleteMany({ where: { id: { in: createdTicketIds } } });
    }
  });

  it('FR-1.05: Rejects inbound email webhook missing "from" or "subject" with 400 ERR_VALIDATION_FAILED', async () => {
    const missingFrom = await request(app)
      .post('/api/v1/webhooks/inbound-email')
      .send({ subject: 'Broken radiator' });
    expect(missingFrom.status).toBe(400);
    expect(missingFrom.body.error.code).toBe('ERR_VALIDATION_FAILED');

    const missingSubject = await request(app)
      .post('/api/v1/webhooks/inbound-email')
      .send({ from: 'resident@greenfield.com' });
    expect(missingSubject.status).toBe(400);
    expect(missingSubject.body.error.code).toBe('ERR_VALIDATION_FAILED');
  });

  it('FR-1.05: Creates a new URGENT hazard ticket from a Postmark-style inbound email payload and threads a reply by ticket token', async () => {
    // 1. Create ticket via Postmark-style inbound email payload
    const createRes = await request(app)
      .post('/api/v1/webhooks/inbound-email')
      .send({
        From: 'Rachel Resident <resident@greenfield.com>',
        To: 'support@greenfield.com',
        Subject: 'Strong gas smell in kitchen',
        TextBody: 'Please send an engineer immediately, smelling gas near the stove.',
      });

    expect(createRes.status).toBe(201);
    expect(createRes.body.success).toBe(true);
    expect(createRes.body.data.action).toBe('CREATED_TICKET');

    const ticket = createRes.body.data.ticket;
    createdTicketIds.push(ticket.id);
    expect(ticket.priority).toBe(TicketPriority.URGENT);
    expect(ticket.category).toBe('GAS_HAZARD');

    // Verify STATUS_CHANGE audit event records inbound_email_webhook source
    const creationEvent = await prisma.ticketEvent.findFirstOrThrow({
      where: { ticketId: ticket.id, eventType: TicketEventType.STATUS_CHANGE },
    });
    expect((creationEvent.metadata as Record<string, unknown>).source).toBe('inbound_email_webhook');

    // 2. Thread reply onto the same ticket using reply token [TICK-...] in Mailgun-style payload
    const replyRes = await request(app)
      .post('/api/v1/webhooks/inbound-email')
      .send({
        sender: 'resident@greenfield.com',
        subject: `Re: [${ticket.ticketNumber}] Strong gas smell in kitchen`,
        'body-plain': 'Update: I have opened the kitchen windows while waiting.',
      });

    expect(replyRes.status).toBe(200);
    expect(replyRes.body.success).toBe(true);
    expect(replyRes.body.data.action).toBe('THREADED_COMMENT');
    expect(replyRes.body.data.ticket.id).toBe(ticket.id);
    expect(replyRes.body.data.comment.content).toContain('opened the kitchen windows');

    // Verify COMMENT_ADDED audit event exists
    const commentEvent = await prisma.ticketEvent.findFirstOrThrow({
      where: { ticketId: ticket.id, eventType: TicketEventType.COMMENT_ADDED },
    });
    expect((commentEvent.metadata as Record<string, unknown>).source).toBe('inbound_email_webhook');
  });

  it('FR-1.04: Presigns, confirms, lists attachments and rejects unsupported MIME types', async () => {
    // Create a ticket via inbound email first
    const createRes = await request(app)
      .post('/api/v1/webhooks/inbound-email')
      .send({
        from: 'resident@greenfield.com',
        subject: 'Ceiling damp patch near window',
        text: 'Attaching photo evidence of damp.',
      });
    expect(createRes.status).toBe(201);
    const ticketId = createRes.body.data.ticket.id;
    createdTicketIds.push(ticketId);

    // Reject disallowed MIME type
    const badMime = await request(app)
      .post('/api/v1/attachments/presigned-url')
      .set('Authorization', `Bearer ${residentToken}`)
      .send({
        ticketId,
        fileName: 'malware.exe',
        fileSize: 1024,
        mimeType: 'application/x-msdownload',
      });
    expect(badMime.status).toBe(400);

    // Request presigned URL for valid image
    const presign = await request(app)
      .post('/api/v1/attachments/presigned-url')
      .set('Authorization', `Bearer ${residentToken}`)
      .send({
        ticketId,
        fileName: 'damp-wall.png',
        fileSize: 2048,
        mimeType: 'image/png',
      });
    expect(presign.status).toBe(201);
    expect(presign.body.data.attachmentId).toBeDefined();
    expect(presign.body.data.uploadUrl).toContain('damp-wall.png');

    // Confirm upload
    const confirm = await request(app)
      .post(`/api/v1/attachments/${presign.body.data.attachmentId}/confirm`)
      .set('Authorization', `Bearer ${residentToken}`);
    expect(confirm.status).toBe(200);
    expect(confirm.body.data.status).toBe('ACTIVE');

    // List ticket attachments
    const list = await request(app)
      .get(`/api/v1/attachments/ticket/${ticketId}`)
      .set('Authorization', `Bearer ${residentToken}`);
    expect(list.status).toBe(200);
    expect(list.body.data).toHaveLength(1);
    expect(list.body.data[0].fileName).toBe('damp-wall.png');
  });
});
