import { Ticket, TicketComment, CommentVisibility, Property, TechnicianSummary, UserSession } from '../types';
let authToken: string | null = localStorage.getItem('deskops_token');
const API_BASE = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');
const apiUrl = (path: string) => `${API_BASE}${path}`;

export const setAuthToken = (token: string | null) => {
  authToken = token;
  if (token) {
    localStorage.setItem('deskops_token', token);
  } else {
    localStorage.removeItem('deskops_token');
  }
};

export const getAuthToken = () => authToken;

const authHeaders = () => ({
  'Content-Type': 'application/json',
  ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
});

export const api = {
  async login(email: string, password: string): Promise<{ accessToken: string; user: UserSession }> {
    const res = await fetch(apiUrl('/api/v1/auth/login'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    const json = await res.json();
    if (!res.ok) throw new Error(json.error?.message || 'Login failed');
    setAuthToken(json.data.accessToken);
    return json.data;
  },

  async getCurrentUser(): Promise<any> {
    const res = await fetch(apiUrl('/api/v1/auth/me'), { headers: authHeaders() });
    const json = await res.json();
    if (!res.ok) throw new Error(json.error?.message || 'Failed to fetch user');
    return json.data;
  },

  async getTickets(): Promise<Ticket[]> {
    const res = await fetch(apiUrl('/api/v1/tickets'), { headers: authHeaders() });
    const json = await res.json();
    if (!res.ok) throw new Error(json.error?.message || 'Failed to fetch tickets');
    return json.data;
  },

  async getTicketDetail(id: string): Promise<Ticket> {
    const res = await fetch(apiUrl(`/api/v1/tickets/${id}`), { headers: authHeaders() });
    const json = await res.json();
    if (!res.ok) throw new Error(json.error?.message || 'Failed to fetch ticket detail');
    return json.data;
  },

  async createTicket(payload: {
    propertyId: string;
    unitId: string;
    title: string;
    description: string;
    category: string;
    priority?: string;
  }): Promise<Ticket> {
    const res = await fetch(apiUrl('/api/v1/tickets'), {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify(payload),
    });
    const json = await res.json();
    if (!res.ok) throw new Error(json.error?.message || 'Failed to create ticket');
    return json.data;
  },

  async triageTicket(id: string, payload: { category: string; priority: string }): Promise<Ticket> {
    const res = await fetch(apiUrl(`/api/v1/tickets/${id}/triage`), {
      method: 'PATCH',
      headers: authHeaders(),
      body: JSON.stringify(payload),
    });
    const json = await res.json();
    if (!res.ok) throw new Error(json.error?.message || 'Failed to triage ticket');
    return json.data;
  },

  async assignTicket(id: string, assignedTechnicianId: string): Promise<Ticket> {
    const res = await fetch(apiUrl(`/api/v1/tickets/${id}/assign`), {
      method: 'PATCH',
      headers: authHeaders(),
      body: JSON.stringify({ assignedTechnicianId }),
    });
    const json = await res.json();
    if (!res.ok) throw new Error(json.error?.message || 'Failed to assign technician');
    return json.data;
  },

  async updateTicketStatus(id: string, status: string, notes?: string): Promise<Ticket> {
    const res = await fetch(apiUrl(`/api/v1/tickets/${id}/status`), {
      method: 'PATCH',
      headers: authHeaders(),
      body: JSON.stringify({ status, notes }),
    });
    const json = await res.json();
    if (!res.ok) throw new Error(json.error?.message || 'Failed to update ticket status');
    return json.data;
  },

  async getTicketComments(ticketId: string): Promise<TicketComment[]> {
    const res = await fetch(apiUrl(`/api/v1/tickets/${ticketId}/comments`), { headers: authHeaders() });
    const json = await res.json();
    if (!res.ok) throw new Error(json.error?.message || 'Failed to fetch comments');
    return json.data;
  },

  async createTicketComment(
    ticketId: string,
    payload: { content: string; visibility?: CommentVisibility }
  ): Promise<TicketComment> {
    const res = await fetch(apiUrl(`/api/v1/tickets/${ticketId}/comments`), {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify(payload),
    });
    const json = await res.json();
    if (!res.ok) throw new Error(json.error?.message || 'Failed to add comment');
    return json.data;
  },

  async getProperties(): Promise<Property[]> {
    const res = await fetch(apiUrl('/api/v1/properties'), { headers: authHeaders() });
    const json = await res.json();
    if (!res.ok) throw new Error(json.error?.message || 'Failed to fetch properties');
    return json.data;
  },

  async getTechnicians(): Promise<TechnicianSummary[]> {
    const res = await fetch(apiUrl('/api/v1/properties/technicians'), { headers: authHeaders() });
    const json = await res.json();
    if (!res.ok) throw new Error(json.error?.message || 'Failed to fetch technicians');
    return json.data;
  },

  async mergeTickets(primaryTicketId: string, duplicateTicketId: string, reason?: string): Promise<any> {
    const res = await fetch(apiUrl(`/api/v1/tickets/${primaryTicketId}/merge`), {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({ duplicateTicketId, reason }),
    });
    const json = await res.json();
    if (!res.ok) throw new Error(json.error?.message || 'Failed to merge tickets');
    return json.data;
  },

  async presignAttachment(payload: {
    ticketId: string;
    fileName: string;
    mimeType: string;
    fileSize: number;
  }): Promise<{ attachmentId: string; uploadUrl: string; storageKey: string; expiresIn: number }> {
    const res = await fetch(apiUrl('/api/v1/attachments/presigned-url'), {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify(payload),
    });
    const json = await res.json();
    if (!res.ok) throw new Error(json.error?.message || 'Failed to presign attachment');
    return json.data;
  },

  async confirmAttachment(attachmentId: string): Promise<any> {
    const res = await fetch(apiUrl(`/api/v1/attachments/${attachmentId}/confirm`), {
      method: 'POST',
      headers: authHeaders(),
    });
    const json = await res.json();
    if (!res.ok) throw new Error(json.error?.message || 'Failed to confirm attachment');
    return json.data;
  },

  async getTicketAttachments(ticketId: string): Promise<any[]> {
    const res = await fetch(apiUrl(`/api/v1/attachments/ticket/${ticketId}`), { headers: authHeaders() });
    const json = await res.json();
    if (!res.ok) throw new Error(json.error?.message || 'Failed to fetch attachments');
    return json.data;
  },

  async getAuditLogs(limit = 50): Promise<any[]> {
    const res = await fetch(apiUrl(`/api/v1/admin/audit?limit=${limit}`), { headers: authHeaders() });
    const json = await res.json();
    if (!res.ok) throw new Error(json.error?.message || 'Failed to fetch audit logs');
    return json.data;
  },

  async getDeadLetterJobs(): Promise<{ redisAvailable: boolean; jobs: any[] }> {
    const res = await fetch(apiUrl('/api/v1/admin/dlq'), { headers: authHeaders() });
    const json = await res.json();
    if (!res.ok) throw new Error(json.error?.message || 'Failed to fetch DLQ jobs');
    return json.data;
  },

  async replayDeadLetterJob(queueName: string, jobId: string): Promise<any> {
    const res = await fetch(apiUrl(`/api/v1/admin/dlq/${queueName}/${jobId}/replay`), {
      method: 'POST',
      headers: authHeaders(),
    });
    const json = await res.json();
    if (!res.ok) throw new Error(json.error?.message || 'Failed to replay DLQ job');
    return json.data;
  },

  async getAnalyticsSummary(): Promise<any> {
    const res = await fetch(apiUrl('/api/v1/analytics/summary'), { headers: authHeaders() });
    const json = await res.json();
    if (!res.ok) throw new Error(json.error?.message || 'Failed to fetch analytics');
    return json.data;
  },
};
