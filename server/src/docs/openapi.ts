export const openApiSpec = {
  openapi: '3.0.3',
  info: {
    title: 'DeskOps Multi-Tenant Service Desk & SLA Engine API',
    version: '2.0.0-beta.1',
    description:
      'Enterprise multi-tenant service desk, SLA engine, business-hours calendar, warehouse shutdown, and ticketing platform (Phase 2).',
    contact: {
      name: 'DeskOps Engineering Team',
      url: 'https://github.com/rushdv/deskops-phase2',
    },
  },
  servers: [
    {
      url: '/api/v1',
      description: 'API v1 Base Endpoint',
    },
  ],
  components: {
    securitySchemes: {
      BearerAuth: {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
        description: 'Provide verified JWT access token (Bearer <token>)',
      },
    },
    schemas: {
      StandardError: {
        type: 'object',
        properties: {
          success: { type: 'boolean', example: false },
          error: {
            type: 'object',
            properties: {
              code: { type: 'string', example: 'ERR_VALIDATION_FAILED' },
              message: { type: 'string', example: 'Detailed error explanation' },
            },
          },
        },
      },
      Ticket: {
        type: 'object',
        properties: {
          id: { type: 'string', format: 'uuid' },
          ticketNumber: { type: 'string', example: 'TICK-10026' },
          title: { type: 'string', example: 'Corridor Water Leak' },
          description: { type: 'string', example: 'Water dripping from 2nd floor ceiling' },
          category: { type: 'string', example: 'Plumbing' },
          priority: {
            type: 'string',
            enum: ['LOW', 'MEDIUM', 'HIGH', 'URGENT'],
            example: 'HIGH',
          },
          status: {
            type: 'string',
            enum: ['NEW', 'TRIAGED', 'ASSIGNED', 'IN_PROGRESS', 'ON_HOLD', 'RESOLVED', 'CLOSED'],
            example: 'IN_PROGRESS',
          },
          propertyId: { type: 'string', format: 'uuid' },
          unitId: { type: 'string', format: 'uuid' },
          createdById: { type: 'string', format: 'uuid' },
          assignedTechnicianId: { type: 'string', format: 'uuid', nullable: true },
          createdAt: { type: 'string', format: 'date-time' },
          updatedAt: { type: 'string', format: 'date-time' },
        },
      },
      Comment: {
        type: 'object',
        properties: {
          id: { type: 'string', format: 'uuid' },
          ticketId: { type: 'string', format: 'uuid' },
          authorId: { type: 'string', format: 'uuid' },
          content: { type: 'string', example: 'Parts ordered from plumbing supplier.' },
          visibility: { type: 'string', enum: ['PUBLIC', 'INTERNAL'], example: 'PUBLIC' },
          createdAt: { type: 'string', format: 'date-time' },
        },
      },
    },
  },
  security: [{ BearerAuth: [] }],
  paths: {
    '/health': {
      get: {
        summary: 'Service Health Check',
        tags: ['System'],
        security: [],
        responses: {
          '200': {
            description: 'API service is healthy and operational',
          },
        },
      },
    },
    '/auth/login': {
      post: {
        summary: 'Authenticate User & Resolve Tenant Session',
        tags: ['Authentication'],
        security: [],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['email', 'password'],
                properties: {
                  email: { type: 'string', example: 'admin@greenfield.com' },
                  password: { type: 'string', example: 'Password123!' },
                },
              },
            },
          },
        },
        responses: {
          '200': { description: 'Authenticated successfully with JWT access and refresh tokens' },
          '401': { description: 'Invalid credentials' },
        },
      },
    },
    '/tickets': {
      get: {
        summary: 'List Tenant Tickets (Scoped by User Role)',
        tags: ['Tickets'],
        responses: {
          '200': {
            description: 'List of tickets visible to current role',
          },
        },
      },
      post: {
        summary: 'Submit New Maintenance Ticket (Resident / Admin)',
        tags: ['Tickets'],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['propertyId', 'unitId', 'title', 'description', 'category'],
                properties: {
                  propertyId: { type: 'string' },
                  unitId: { type: 'string' },
                  title: { type: 'string' },
                  description: { type: 'string' },
                  category: { type: 'string', example: 'Plumbing' },
                  priority: { type: 'string', enum: ['LOW', 'MEDIUM', 'HIGH', 'URGENT'] },
                },
              },
            },
          },
        },
        responses: {
          '201': { description: 'Ticket created successfully with audit event' },
        },
      },
    },
    '/tickets/{id}': {
      get: {
        summary: 'Get Ticket Details & Audit Timeline',
        tags: ['Tickets'],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: {
          '200': { description: 'Ticket details retrieved' },
          '404': { description: 'Ticket not found or cross-tenant access denied' },
        },
      },
    },
    '/tickets/{id}/triage': {
      patch: {
        summary: 'Triage Ticket (Admin Only)',
        tags: ['Tickets'],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['category', 'priority'],
                properties: {
                  category: { type: 'string', example: 'Electrical' },
                  priority: { type: 'string', enum: ['LOW', 'MEDIUM', 'HIGH', 'URGENT'] },
                },
              },
            },
          },
        },
        responses: {
          '200': { description: 'Ticket triaged successfully' },
        },
      },
    },
    '/tickets/{id}/assign': {
      patch: {
        summary: 'Assign Technician with Concurrency Locking (Admin Only - AC-1.2)',
        tags: ['Tickets'],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['assignedTechnicianId'],
                properties: {
                  assignedTechnicianId: { type: 'string' },
                },
              },
            },
          },
        },
        responses: {
          '200': { description: 'Technician assigned successfully' },
          '422': { description: 'ERR_ILLEGAL_STATE_TRANSITION: Race condition conflict or illegal status' },
        },
      },
    },
    '/tickets/{id}/status': {
      patch: {
        summary: 'Update Ticket State Machine Status',
        tags: ['Tickets'],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['status'],
                properties: {
                  status: {
                    type: 'string',
                    enum: ['IN_PROGRESS', 'ON_HOLD', 'RESOLVED', 'CLOSED'],
                  },
                  notes: { type: 'string' },
                },
              },
            },
          },
        },
        responses: {
          '200': { description: 'Status updated successfully' },
        },
      },
    },
    '/tickets/{id}/merge': {
      post: {
        summary: 'CR-1: Merge Duplicate Ticket into Primary Ticket (Admin Only - AC-1.4)',
        tags: ['Tickets'],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['duplicateTicketId'],
                properties: {
                  duplicateTicketId: { type: 'string' },
                  reason: { type: 'string' },
                },
              },
            },
          },
        },
        responses: {
          '200': { description: 'Tickets merged, comments moved, duplicate closed, events logged' },
        },
      },
    },
    '/tickets/{id}/comments': {
      get: {
        summary: 'List Ticket Comments (Role-Filtered: Residents only see PUBLIC)',
        tags: ['Comments'],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: {
          '200': { description: 'Filtered comments list' },
        },
      },
      post: {
        summary: 'Post New Comment / Staff Note (FR-1.07)',
        tags: ['Comments'],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['content'],
                properties: {
                  content: { type: 'string' },
                  visibility: { type: 'string', enum: ['PUBLIC', 'INTERNAL'], default: 'PUBLIC' },
                },
              },
            },
          },
        },
        responses: {
          '201': { description: 'Comment created and COMMENT_ADDED audit event logged' },
        },
      },
    },
    '/attachments/presigned-url': {
      post: {
        summary: 'Request S3/R2 Presigned PUT Upload URL (FR-1.04)',
        tags: ['Attachments'],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['ticketId', 'fileName', 'fileSize', 'mimeType'],
                properties: {
                  ticketId: { type: 'string' },
                  fileName: { type: 'string', example: 'leak_photo.jpg' },
                  fileSize: { type: 'integer', example: 1048576 },
                  mimeType: { type: 'string', example: 'image/jpeg' },
                },
              },
            },
          },
        },
        responses: {
          '201': { description: 'Presigned upload URL generated successfully' },
        },
      },
    },
    '/attachments/{id}/confirm': {
      post: {
        summary: 'Confirm S3 Upload & Enqueue Thumbnail Worker Job',
        tags: ['Attachments'],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: {
          '200': { description: 'Attachment activated and queued for thumbnail generation' },
        },
      },
    },
    '/properties': {
      get: {
        summary: 'List Tenant Properties with Units',
        tags: ['Properties'],
        responses: {
          '200': { description: 'Properties and units list' },
        },
      },
    },
    '/ready': {
      get: {
        summary: 'Readiness Probe (PostgreSQL & Redis)',
        tags: ['Health'],
        security: [],
        responses: {
          '200': { description: 'Service is ready (database up)' },
          '503': { description: 'Service degraded (database down)' },
        },
      },
    },
    '/webhooks/inbound-email': {
      post: {
        summary: 'Inbound Email-to-Ticket Webhook (FR-1.05 — Postmark / Mailgun / Mock)',
        tags: ['Webhooks'],
        security: [],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['from', 'subject'],
                properties: {
                  from: { type: 'string', example: 'resident@greenfield.com' },
                  to: { type: 'string', example: 'support@greenfield.com' },
                  subject: { type: 'string', example: 'Re: [TICK-10001] Gas smell in kitchen' },
                  text: { type: 'string', example: 'Please send an engineer immediately.' },
                },
              },
            },
          },
        },
        responses: {
          '200': { description: 'Reply threaded onto existing ticket as PUBLIC comment' },
          '201': { description: 'New ticket created in NEW status' },
          '400': { description: 'Validation failed (missing from/subject)' },
        },
      },
    },
    '/admin/audit': {
      get: {
        summary: 'Tenant-Scoped Immutable Audit Trail (NFR-09)',
        tags: ['Admin'],
        parameters: [{ name: 'limit', in: 'query', schema: { type: 'integer', default: 50 } }],
        responses: {
          '200': { description: 'Audit event stream returned' },
          '403': { description: 'Forbidden (ORGANISATION_ADMIN required)' },
        },
      },
    },
    '/admin/dlq': {
      get: {
        summary: 'Inspect Dead-Letter Queue Failed Jobs (NFR-06)',
        tags: ['Admin'],
        responses: {
          '200': { description: 'List of failed jobs in tenant scope' },
        },
      },
    },
    '/admin/dlq/{queueName}/{jobId}/replay': {
      post: {
        summary: 'Replay a Failed Dead-Letter Job (NFR-06)',
        tags: ['Admin'],
        parameters: [
          {
            name: 'queueName',
            in: 'path',
            required: true,
            schema: {
              type: 'string',
              enum: ['thumbnailQueue', 'emailQueue', 'slaWarningQueue', 'slaEscalationQueue'],
            },
          },
          { name: 'jobId', in: 'path', required: true, schema: { type: 'string' } },
        ],
        responses: {
          '200': { description: 'Job re-queued for execution' },
          '404': { description: 'Job not found in tenant scope' },
        },
      },
    },
    '/analytics/summary': {
      get: {
        summary: 'Tenant Ticket & Technician Workload Analytics Summary',
        tags: ['Admin'],
        responses: {
          '200': { description: 'Analytics summary returned' },
        },
      },
    },
    '/calendars': {
      get: {
        summary: 'List Business Calendars & Holidays (FR-2.01)',
        tags: ['SLA & Calendars'],
        responses: {
          '200': { description: 'Tenant business calendars returned' },
          '403': { description: 'Forbidden for RESIDENT' },
        },
      },
      post: {
        summary: 'Create Business Calendar (FR-2.01)',
        tags: ['SLA & Calendars'],
        responses: {
          '201': { description: 'Business calendar created' },
          '400': { description: 'ERR_VALIDATION_FAILED' },
          '403': { description: 'Forbidden (ORGANISATION_ADMIN required)' },
        },
      },
    },
    '/calendars/{id}': {
      get: {
        summary: 'Get Business Calendar by ID',
        tags: ['SLA & Calendars'],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
        responses: {
          '200': { description: 'Calendar returned' },
          '404': { description: 'Calendar not found or cross-tenant' },
        },
      },
    },
    '/calendars/{id}/holidays': {
      post: {
        summary: 'Add Holiday to Business Calendar (FR-2.01)',
        tags: ['SLA & Calendars'],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
        responses: {
          '201': { description: 'Holiday added' },
          '404': { description: 'Calendar not found or cross-tenant' },
        },
      },
    },
    '/calendars/{id}/holidays/{holidayId}': {
      delete: {
        summary: 'Delete Holiday from Business Calendar',
        tags: ['SLA & Calendars'],
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
          { name: 'holidayId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
        ],
        responses: {
          '200': { description: 'Holiday deleted' },
          '404': { description: 'Holiday not found or cross-tenant' },
        },
      },
    },
    '/properties/{propertyId}/shutdown-windows': {
      get: {
        summary: 'List Per-Warehouse Shutdown Windows (FR-2.08 Sablewood Cold Storage)',
        tags: ['SLA & Calendars'],
        parameters: [{ name: 'propertyId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
        responses: {
          '200': { description: 'Shutdown windows returned' },
          '404': { description: 'Property not found or cross-tenant' },
        },
      },
      post: {
        summary: 'Create Per-Warehouse Shutdown Window (FR-2.08)',
        tags: ['SLA & Calendars'],
        parameters: [{ name: 'propertyId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
        responses: {
          '201': { description: 'Shutdown window created' },
          '404': { description: 'Property not found or cross-tenant' },
        },
      },
    },
    '/properties/{propertyId}/shutdown-windows/{windowId}': {
      delete: {
        summary: 'Delete Per-Warehouse Shutdown Window',
        tags: ['SLA & Calendars'],
        parameters: [
          { name: 'propertyId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
          { name: 'windowId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
        ],
        responses: {
          '200': { description: 'Shutdown window deleted' },
          '404': { description: 'Shutdown window not found or cross-tenant' },
        },
      },
    },
    '/sla-policies': {
      get: {
        summary: 'List Tenant SLA Policies (FR-2.01)',
        tags: ['SLA & Calendars'],
        responses: {
          '200': { description: 'SLA policies returned' },
        },
      },
      post: {
        summary: 'Create Tenant SLA Policy (FR-2.01)',
        tags: ['SLA & Calendars'],
        responses: {
          '201': { description: 'SLA policy created' },
          '400': { description: 'ERR_VALIDATION_FAILED' },
        },
      },
    },
    '/admin/clock': {
      get: {
        summary: 'Inspect ClockProvider State (FR-2.03, AC-2.1)',
        tags: ['Admin', 'Fake Clock'],
        responses: {
          '200': { description: 'Current system/fake clock state returned' },
        },
      },
    },
    '/admin/clock/set': {
      post: {
        summary: 'Set Fake Clock Timestamp (Non-Production Only)',
        tags: ['Admin', 'Fake Clock'],
        responses: {
          '200': { description: 'Fake clock timestamp updated' },
          '403': { description: 'ERR_FAKE_CLOCK_DISABLED in production' },
        },
      },
    },
    '/admin/clock/advance': {
      post: {
        summary: 'Advance Fake Clock & Trigger SLA Recovery Sweep (AC-2.1, AC-2.2)',
        tags: ['Admin', 'Fake Clock'],
        responses: {
          '200': { description: 'Fake clock advanced and sweep executed' },
          '403': { description: 'ERR_FAKE_CLOCK_DISABLED in production' },
        },
      },
    },
    '/admin/clock/reset': {
      post: {
        summary: 'Reset Fake Clock Back to System Time',
        tags: ['Admin', 'Fake Clock'],
        responses: {
          '200': { description: 'Clock reset to system mode' },
        },
      },
    },
    '/routing-rules': {
      get: {
        summary: 'List Ordered JSON Routing Rules (FR-2.04)',
        tags: ['Routing & Teams'],
        responses: { '200': { description: 'Routing rules returned' }, '403': { description: 'Forbidden' } },
      },
      post: {
        summary: 'Create JSON Routing Rule (FR-2.04)',
        tags: ['Routing & Teams'],
        responses: { '201': { description: 'Routing rule created' }, '400': { description: 'ERR_VALIDATION_FAILED' } },
      },
    },
    '/routing-rules/dry-run': {
      post: {
        summary: 'Dry-Run Sample Ticket Against Active Routing Rules (FR-2.05)',
        tags: ['Routing & Teams'],
        responses: { '200': { description: 'Read-only matched rule & evaluation trace' } },
      },
    },
    '/teams': {
      get: {
        summary: 'List Technician Teams & Members (FR-2.06)',
        tags: ['Routing & Teams'],
        responses: { '200': { description: 'Teams returned' } },
      },
      post: {
        summary: 'Create Technician Team (ROUND_ROBIN or LEAST_LOADED)',
        tags: ['Routing & Teams'],
        responses: { '201': { description: 'Team created' } },
      },
    },
    '/teams/{id}/members': {
      post: {
        summary: 'Add Technician to Team (FR-2.06)',
        tags: ['Routing & Teams'],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
        responses: { '201': { description: 'Member added' }, '404': { description: 'Team or technician not found' } },
      },
    },
    '/tickets/{id}/auto-assign': {
      post: {
        summary: 'Auto-Assign Ticket via Team Strategy (ROUND_ROBIN / LEAST_LOADED)',
        tags: ['Tickets', 'Routing & Teams'],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
        responses: {
          '200': { description: 'Ticket auto-assigned safely under row lock' },
          '422': { description: 'ERR_ILLEGAL_STATE_TRANSITION' },
        },
      },
    },
    '/surveys/rate': {
      get: {
        summary: 'One-Click Satisfaction Survey Rating (Signed Single-Use Token, FR-2.07)',
        tags: ['Surveys'],
        parameters: [
          { name: 'token', in: 'query', required: true, schema: { type: 'string' } },
          { name: 'rating', in: 'query', required: true, schema: { type: 'integer', minimum: 1, maximum: 5 } },
        ],
        responses: {
          '200': { description: 'Rating submitted' },
          '401': { description: 'ERR_INVALID_SURVEY_TOKEN' },
          '410': { description: 'ERR_SURVEY_TOKEN_USED_OR_EXPIRED' },
        },
      },
    },
    '/surveys/submit': {
      post: {
        summary: 'Submit Satisfaction Survey Rating with Optional Comment (FR-2.07)',
        tags: ['Surveys'],
        responses: { '200': { description: 'Rating recorded' }, '410': { description: 'Token already used/expired' } },
      },
    },
    '/surveys': {
      get: {
        summary: 'List Tenant Satisfaction Surveys (Admin)',
        tags: ['Surveys'],
        responses: { '200': { description: 'Tenant surveys returned' }, '403': { description: 'Forbidden' } },
      },
    },
  },
};
