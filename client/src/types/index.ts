export type RoleName = 'ORGANISATION_ADMIN' | 'TECHNICIAN' | 'RESIDENT';

export type TicketPriority = 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';

export type TicketStatus =
  | 'NEW'
  | 'TRIAGED'
  | 'ASSIGNED'
  | 'IN_PROGRESS'
  | 'ON_HOLD'
  | 'RESOLVED'
  | 'CLOSED';

export type CommentVisibility = 'PUBLIC' | 'INTERNAL';

export interface TicketComment {
  id: string;
  ticketId: string;
  organisationId: string;
  authorId: string;
  visibility: CommentVisibility;
  content: string;
  createdAt: string;
  updatedAt: string;
  author: {
    id: string;
    name: string;
    email: string;
    role?: { name: RoleName };
  };
}

export interface UserSession {
  userId: string;
  email: string;
  name: string;
  role: RoleName;
  organisationId: string;
}

export interface Unit {
  id: string;
  unitNumber: string;
  floor?: string;
}

export interface Property {
  id: string;
  name: string;
  code: string;
  address: string;
  units: Unit[];
}

export interface TechnicianSummary {
  id: string;
  name: string;
  email: string;
  technicianProfile?: {
    phone?: string;
    maxActiveTickets: number;
    skills: { skill: string }[];
  };
}

export interface TicketEvent {
  id: string;
  eventType: string;
  fromStatus?: TicketStatus | null;
  toStatus?: TicketStatus | null;
  metadata?: Record<string, any>;
  createdAt: string;
  actor: {
    id: string;
    name: string;
    email: string;
  };
}

export interface Ticket {
  id: string;
  ticketNumber: string;
  title: string;
  description: string;
  category: string;
  priority: TicketPriority;
  status: TicketStatus;
  property: { id: string; name: string; code: string };
  unit: { id: string; unitNumber: string };
  createdBy: { id: string; name: string; email: string };
  assignedTechnician?: { id: string; name: string; email: string } | null;
  resolvedAt?: string | null;
  closedAt?: string | null;
  createdAt: string;
  updatedAt: string;
  events?: TicketEvent[];
}

export interface BackendHealth {
  status: 'ok' | 'error';
  timestamp: string;
  uptime: number;
  environment: string;
}

export type AssignmentStrategy = 'ROUND_ROBIN' | 'LEAST_LOADED';

export interface RoutingRule {
  id: string;
  name: string;
  description?: string | null;
  priority: number;
  isActive: boolean;
  conditionsJson: {
    match: 'ALL' | 'ANY';
    clauses: Array<{
      field: string;
      operator: string;
      value: string | string[];
    }>;
  };
  actionsJson: {
    assignTeamId?: string;
    assignTeamSlug?: string;
    assignmentStrategy?: AssignmentStrategy;
    setPriority?: TicketPriority;
    autoAssign?: boolean;
    stopProcessing?: boolean;
  };
  createdAt: string;
}

export interface RoutingDryRunResult {
  candidate: {
    propertyId: string;
    propertyCode: string;
    category: string;
    priority: TicketPriority;
    title: string;
    description: string;
  };
  matchedRule: { id: string; name: string; priority: number } | null;
  evaluatedRules: Array<{
    ruleId: string;
    name: string;
    priority: number;
    matched: boolean;
    clauseResults: Array<{
      field: string;
      operator: string;
      expected: string | string[];
      actual: string;
      matched: boolean;
    }>;
  }>;
  simulatedActions: {
    teamId: string | null;
    teamName: string | null;
    teamSlug: string | null;
    assignmentStrategy: AssignmentStrategy | null;
    autoAssign: boolean;
    finalPriority: TicketPriority;
  } | null;
}

export interface TechnicianTeam {
  id: string;
  name: string;
  slug: string;
  assignmentStrategy: AssignmentStrategy;
  roundRobinCursor: number;
  isActive: boolean;
  members: Array<{
    id: string;
    joinOrder: number;
    technician: {
      id: string;
      user: { id: string; name: string; email: string };
    };
  }>;
}
