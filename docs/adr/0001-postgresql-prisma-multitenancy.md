# ADR-0001: PostgreSQL + Prisma Multi-Tenant Isolation & Atomic Concurrency

- **Status:** Accepted
- **Date:** 2026-11-20
- **Deciders:** Team 6 (Shihab, Faizul)

## Context
DeskOps serves multiple facilities management companies from a single deployment. Cross-tenant data leakage is a release-blocking defect (`AC-1.1`), and concurrent technician assignments must never corrupt state (`AC-1.2`).

## Decision
1. Adopt the official **PostgreSQL 16 + Prisma ORM** stack with mandatory `organisationId` foreign keys and composite indexes (`@@index([organisationId, status])`) on every tenant-scoped table.
2. Derive `req.tenant.organisationId` strictly from the verified JWT session in `resolveTenant` middleware—never from client request parameters.
3. Return `404 Not Found` on any cross-tenant lookup by ID to prevent resource enumeration.
4. Enforce atomic technician assignment using conditional `tx.ticket.updateMany({ where: { id, organisationId, status: 'TRIAGED' } })` inside `prisma.$transaction`, guaranteeing exactly 1 winner out of 20 parallel requests.

## Consequences
- Zero cross-tenant leakage verified by `server/tests/tenantIsolation.test.ts`.
- Database-enforced concurrency safety verified by `server/tests/concurrency.test.ts`.
