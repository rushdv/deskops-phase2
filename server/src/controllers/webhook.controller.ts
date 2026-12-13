import { Request, Response } from 'express';
import { WebhookService } from '../services/webhook.service.js';

/**
 * Normalizes inbound email webhook payloads across Postmark, Mailgun, and mock formats (FR-1.05).
 */
export const receiveInboundEmail = async (req: Request, res: Response): Promise<void> => {
  try {
    const body = (req.body ?? {}) as Record<string, unknown>;

    const from =
      (typeof body.from === 'string' && body.from) ||
      (typeof body.From === 'string' && body.From) ||
      (typeof body.sender === 'string' && body.sender) ||
      '';
    const to =
      (typeof body.to === 'string' && body.to) ||
      (typeof body.To === 'string' && body.To) ||
      (typeof body.recipient === 'string' && body.recipient) ||
      undefined;
    const subject =
      (typeof body.subject === 'string' && body.subject) ||
      (typeof body.Subject === 'string' && body.Subject) ||
      '';
    const text =
      (typeof body.text === 'string' && body.text) ||
      (typeof body.TextBody === 'string' && body.TextBody) ||
      (typeof body['body-plain'] === 'string' && body['body-plain']) ||
      undefined;
    const html =
      (typeof body.html === 'string' && body.html) ||
      (typeof body.HtmlBody === 'string' && body.HtmlBody) ||
      (typeof body['body-html'] === 'string' && body['body-html']) ||
      undefined;

    if (!from.trim()) {
      res.status(400).json({
        success: false,
        error: { code: 'ERR_VALIDATION_FAILED', message: 'Field "from" is required' },
      });
      return;
    }

    if (!subject.trim()) {
      res.status(400).json({
        success: false,
        error: { code: 'ERR_VALIDATION_FAILED', message: 'Field "subject" is required' },
      });
      return;
    }

    const result = await WebhookService.handleInboundEmail({ from, to, subject, text, html });
    const statusCode = result.action === 'CREATED_TICKET' ? 201 : 200;

    res.status(statusCode).json({
      success: true,
      data: result,
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      error: {
        code: 'ERR_WEBHOOK_PROCESSING_FAILED',
        message: err instanceof Error ? err.message : 'Failed to process inbound email',
      },
    });
  }
};
