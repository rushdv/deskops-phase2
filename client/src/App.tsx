import React, { useEffect, useState } from 'react';
import { api, setAuthToken } from './services/api.service';
import { connectSocket, disconnectSocket } from './services/socket.service';
import { Ticket, TicketComment, CommentVisibility, Property, TechnicianSummary, UserSession, TicketStatus, TicketPriority } from './types';
import { RoutingAdminPanel } from './components/RoutingAdminPanel';



export const App: React.FC = () => {
  const [currentUser, setCurrentUser] = useState<UserSession | null>(null);
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [properties, setProperties] = useState<Property[]>([]);
  const [technicians, setTechnicians] = useState<TechnicianSummary[]>([]);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  // Modals & form state
  const [showCreateModal, setShowCreateModal] = useState<boolean>(false);
  const [showTriageModal, setShowTriageModal] = useState<Ticket | null>(null);
  const [showAssignModal, setShowAssignModal] = useState<Ticket | null>(null);
  const [showResolveModal, setShowResolveModal] = useState<Ticket | null>(null);
  const [showTimelineModal, setShowTimelineModal] = useState<Ticket | null>(null);
  const [showMergeModal, setShowMergeModal] = useState<boolean>(false);
  const [mergePrimaryId, setMergePrimaryId] = useState<string>('');
  const [mergeDuplicateId, setMergeDuplicateId] = useState<string>('');

  // Admin tabs & operational views (NFR-06, NFR-09)
  const [activeTab, setActiveTab] = useState<'tickets' | 'analytics' | 'audit' | 'dlq' | 'routing'>('tickets');
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [dlqState, setDlqState] = useState<{ redisAvailable: boolean; jobs: any[] }>({ redisAvailable: false, jobs: [] });
  const [analytics, setAnalytics] = useState<any>(null);
  const [liveNotice, setLiveNotice] = useState<string | null>(null);

  // Attachments state (FR-1.04)
  const [ticketAttachments, setTicketAttachments] = useState<any[]>([]);
  const [uploadingAttachment, setUploadingAttachment] = useState<boolean>(false);

  //showTimelineModal
  const [commentsModalTicket, setCommentsModalTicket] = useState<Ticket | null>(null);
  const [ticketComments, setTicketComments] = useState<TicketComment[]>([]);
  const [commentText, setCommentText] = useState<string>('');
  const [commentVisibility, setCommentVisibility] = useState<CommentVisibility>('PUBLIC');
  const [commentsLoading, setCommentsLoading] = useState<boolean>(false);

  // Form inputs
  const [newTicket, setNewTicket] = useState({
    propertyId: '',
    unitId: '',
    title: '',
    description: '',
    category: 'Plumbing',
    priority: 'MEDIUM',
  });
  const [triageData, setTriageData] = useState({ category: 'Plumbing', priority: 'HIGH' });
  const [selectedTechId, setSelectedTechId] = useState<string>('');
  const [resolutionNotes, setResolutionNotes] = useState<string>('');

  const loginAs = async (email: string) => {
    setLoading(true);
    setError(null);
    setActiveTab('tickets');
    try {
      const data = await api.login(email, 'Password123!');
      setCurrentUser(data.user);
      await refreshData();
      connectSocket((eventName) => {
        setLiveNotice(`Live update received (${eventName})`);
        void refreshData();
        setTimeout(() => setLiveNotice(null), 3500);
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Login failed');
    } finally {
      setLoading(false);
    }
  };

  const logout = () => {
    disconnectSocket();
    setAuthToken(null);
    setCurrentUser(null);
    setTickets([]);
  };

  const loadAdminViews = async (tab: 'analytics' | 'audit' | 'dlq') => {
    setActiveTab(tab);
    try {
      if (tab === 'audit') {
        setAuditLogs(await api.getAuditLogs(50));
      } else if (tab === 'dlq') {
        setDlqState(await api.getDeadLetterJobs());
      } else if (tab === 'analytics') {
        setAnalytics(await api.getAnalyticsSummary());
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load admin view');
    }
  };

  const handleAttachmentUpload = async (ticketId: string, file: File) => {
    setUploadingAttachment(true);
    setError(null);
    try {
      const presigned = await api.presignAttachment({
        ticketId,
        fileName: file.name,
        mimeType: file.type || 'application/octet-stream',
        fileSize: file.size,
      });
      // Attempt direct PUT to presigned S3/R2 URL (gracefully continues in local mock mode)
      try {
        await fetch(presigned.uploadUrl, {
          method: 'PUT',
          headers: { 'Content-Type': file.type || 'application/octet-stream' },
          body: file,
        });
      } catch {
        // Local dev without live S3 bucket
      }
      await api.confirmAttachment(presigned.attachmentId);
      const list = await api.getTicketAttachments(ticketId);
      setTicketAttachments(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Attachment upload failed');
    } finally {
      setUploadingAttachment(false);
    }
  };

  const handleMergeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mergePrimaryId || !mergeDuplicateId) return;
    try {
      setLoading(true);
      await api.mergeTickets(mergePrimaryId, mergeDuplicateId, 'Merged duplicate via Admin UI');
      setShowMergeModal(false);
      setMergePrimaryId('');
      setMergeDuplicateId('');
      await refreshData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Merge failed');
    } finally {
      setLoading(false);
    }
  };

  const refreshData = async () => {
    try {
      const [ticketsData, propsData] = await Promise.all([
        api.getTickets(),
        api.getProperties(),
      ]);
      setTickets(ticketsData);
      setProperties(propsData);

      if (propsData.length > 0 && propsData[0].units.length > 0) {
        setNewTicket((prev) => ({
          ...prev,
          propertyId: prev.propertyId || propsData[0].id,
          unitId: prev.unitId || propsData[0].units[0].id,
        }));
      }

      // If admin, load technicians too
      try {
        const techs = await api.getTechnicians();
        setTechnicians(techs);
        if (techs.length > 0) setSelectedTechId(techs[0].id);
      } catch {
        // Not admin
      }
    } catch (err) {
      console.error('Failed to refresh data', err);
    }
  };

  // Initial check or default login
  useEffect(() => {
    loginAs('admin@greenfield.com');
  }, []);

  const handleCreateTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setLoading(true);
      await api.createTicket(newTicket);
      setShowCreateModal(false);
      setNewTicket({ ...newTicket, title: '', description: '' });
      await refreshData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Create ticket failed');
    } finally {
      setLoading(false);
    }
  };

  const handleTriageSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!showTriageModal) return;
    try {
      setLoading(true);
      await api.triageTicket(showTriageModal.id, triageData);
      setShowTriageModal(null);
      await refreshData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Triage failed');
    } finally {
      setLoading(false);
    }
  };

  const handleAssignSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!showAssignModal) return;
    try {
      setLoading(true);
      await api.assignTicket(showAssignModal.id, selectedTechId);
      setShowAssignModal(null);
      await refreshData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Assignment failed');
    } finally {
      setLoading(false);
    }
  };

  const handleStatusChange = async (ticketId: string, status: TicketStatus, notes?: string) => {
    try {
      setLoading(true);
      await api.updateTicketStatus(ticketId, status, notes);
      await refreshData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Status update failed');
    } finally {
      setLoading(false);
    }
  };

  const viewTimeline = async (ticket: Ticket) => {
    try {
      const [detail, attachments] = await Promise.all([
        api.getTicketDetail(ticket.id),
        api.getTicketAttachments(ticket.id).catch(() => []),
      ]);
      setTicketAttachments(attachments);
      setShowTimelineModal(detail);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to view timeline');
    }
  };
  //added
  const openCommentsModal = async (ticket: Ticket) => {
    setError(null);
    setCommentsModalTicket(ticket);
    setCommentText('');
    setCommentVisibility('PUBLIC');
    setCommentsLoading(true);
    try {
      const list = await api.getTicketComments(ticket.id);
      setTicketComments(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load comments');
    } finally {
      setCommentsLoading(false);
    }
  };

  const handleAddComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!commentsModalTicket || !commentText.trim()) return;
    setCommentsLoading(true);
    setError(null);
    try {
      const effectiveVisibility: CommentVisibility =
        currentUser?.role === 'RESIDENT' ? 'PUBLIC' : commentVisibility;
      await api.createTicketComment(commentsModalTicket.id, {
        content: commentText.trim(),
        visibility: effectiveVisibility,
      });
      setCommentText('');
      const updatedList = await api.getTicketComments(commentsModalTicket.id);
      setTicketComments(updatedList);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to post comment');
    } finally {
      setCommentsLoading(false);
    }
  };

  const getStatusBadge = (status: TicketStatus) => {
    const styles: Record<TicketStatus, { bg: string; color: string }> = {
      NEW: { bg: '#e0f2fe', color: '#0369a1' },
      TRIAGED: { bg: '#fef3c7', color: '#b45309' },
      ASSIGNED: { bg: '#ede9fe', color: '#6d28d9' },
      IN_PROGRESS: { bg: '#dbeafe', color: '#1d4ed8' },
      ON_HOLD: { bg: '#ffedd5', color: '#c2410c' },
      RESOLVED: { bg: '#dcfce7', color: '#15803d' },
      CLOSED: { bg: '#f1f5f9', color: '#475569' },
    };
    const s = styles[status] || { bg: '#f1f5f9', color: '#334155' };
    return (
      <span style={{
        backgroundColor: s.bg,
        color: s.color,
        padding: '0.25rem 0.6rem',
        borderRadius: '9999px',
        fontSize: '0.75rem',
        fontWeight: 600,
        textTransform: 'uppercase',
      }}>
        {status.replace('_', ' ')}
      </span>
    );
  };

  const getPriorityBadge = (priority: TicketPriority) => {
    const colors: Record<TicketPriority, string> = {
      LOW: '#64748b',
      MEDIUM: '#2563eb',
      HIGH: '#ea580c',
      URGENT: '#dc2626',
    };
    return (
      <span style={{ color: colors[priority] || '#64748b', fontWeight: 600, fontSize: '0.8rem' }}>
        &bull; {priority}
      </span>
    );
  };

  return (
    <div style={{
      fontFamily: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
      backgroundColor: '#f8fafc',
      minHeight: '100vh',
      color: '#0f172a',
    }}>
      {/* Top Navbar */}
      <header style={{
        backgroundColor: '#ffffff',
        borderBottom: '1px solid #e2e8f0',
        padding: '1rem 2rem',
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
          <div style={{
            width: '36px',
            height: '36px',
            borderRadius: '8px',
            backgroundColor: '#2563eb',
            color: '#fff',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontWeight: 800,
            fontSize: '1.2rem',
          }}>
            D
          </div>
          <div>
            <div style={{ fontWeight: 800, fontSize: '1.25rem', letterSpacing: '-0.02em' }}>
              DeskOps
            </div>
            <div style={{ fontSize: '0.75rem', color: '#64748b' }}>
              Greenfield Facilities &bull; Phase 1 Core
            </div>
          </div>
        </div>

        {/* Demo Role Switcher */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
          <span style={{ fontSize: '0.8rem', color: '#64748b', fontWeight: 500 }}>
            Switch Persona:
          </span>
          <button
            onClick={() => loginAs('admin@greenfield.com')}
            style={{
              padding: '0.4rem 0.75rem',
              borderRadius: '6px',
              border: currentUser?.email === 'admin@greenfield.com' ? '2px solid #2563eb' : '1px solid #cbd5e1',
              backgroundColor: currentUser?.email === 'admin@greenfield.com' ? '#eff6ff' : '#ffffff',
              color: '#1e293b',
              cursor: 'pointer',
              fontWeight: 600,
              fontSize: '0.75rem',
            }}
          >
            👤 Alice Admin
          </button>
          <button
            onClick={() => loginAs('tech@greenfield.com')}
            style={{
              padding: '0.4rem 0.75rem',
              borderRadius: '6px',
              border: currentUser?.email === 'tech@greenfield.com' ? '2px solid #2563eb' : '1px solid #cbd5e1',
              backgroundColor: currentUser?.email === 'tech@greenfield.com' ? '#eff6ff' : '#ffffff',
              color: '#1e293b',
              cursor: 'pointer',
              fontWeight: 600,
              fontSize: '0.75rem',
            }}
          >
            🛠️ Bob Tech (Hazard)
          </button>
          <button
            onClick={() => loginAs('tech2@greenfield.com')}
            style={{
              padding: '0.4rem 0.75rem',
              borderRadius: '6px',
              border: currentUser?.email === 'tech2@greenfield.com' ? '2px solid #2563eb' : '1px solid #cbd5e1',
              backgroundColor: currentUser?.email === 'tech2@greenfield.com' ? '#eff6ff' : '#ffffff',
              color: '#1e293b',
              cursor: 'pointer',
              fontWeight: 600,
              fontSize: '0.75rem',
            }}
          >
            🔧 Charlie Tech
          </button>
          <button
            onClick={() => loginAs('resident@greenfield.com')}
            style={{
              padding: '0.4rem 0.75rem',
              borderRadius: '6px',
              border: currentUser?.email === 'resident@greenfield.com' ? '2px solid #2563eb' : '1px solid #cbd5e1',
              backgroundColor: currentUser?.email === 'resident@greenfield.com' ? '#eff6ff' : '#ffffff',
              color: '#1e293b',
              cursor: 'pointer',
              fontWeight: 600,
              fontSize: '0.75rem',
            }}
          >
            🏠 Rachel Resident
          </button>
          <button
            onClick={() => loginAs('admin@sablewood.com')}
            style={{
              padding: '0.4rem 0.75rem',
              borderRadius: '6px',
              border: currentUser?.email === 'admin@sablewood.com' ? '2px solid #0f766e' : '1px solid #cbd5e1',
              backgroundColor: currentUser?.email === 'admin@sablewood.com' ? '#ccfbf1' : '#ffffff',
              color: '#1e293b',
              cursor: 'pointer',
              fontWeight: 600,
              fontSize: '0.75rem',
            }}
          >
            ❄️ Farhan (Sablewood)
          </button>
          {currentUser && (
            <button
              onClick={logout}
              style={{
                padding: '0.4rem 0.6rem',
                borderRadius: '6px',
                border: '1px solid #e2e8f0',
                backgroundColor: '#f8fafc',
                color: '#64748b',
                cursor: 'pointer',
                fontWeight: 600,
                fontSize: '0.75rem',
              }}
            >
              Sign Out
            </button>
          )}
        </div>
      </header>

      {/* Main Content Area */}
      <main style={{ maxWidth: '1200px', margin: '2rem auto', padding: '0 1.5rem' }}>
        {error && (
          <div style={{
            backgroundColor: '#fef2f2',
            border: '1px solid #fecaca',
            color: '#991b1b',
            padding: '0.75rem 1rem',
            borderRadius: '8px',
            marginBottom: '1.5rem',
            fontSize: '0.875rem',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
          }}>
            <span>{error}</span>
            <button onClick={() => setError(null)} style={{ background: 'none', border: 'none', cursor: 'pointer', fontWeight: 'bold' }}>&times;</button>
          </div>
        )}

        {/* Header Bar */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem' }}>
          <div>
            <h2 style={{ margin: 0, fontSize: '1.5rem', fontWeight: 700 }}>
              {currentUser?.role === 'ORGANISATION_ADMIN' && 'Admin Service Desk & Triage'}
              {currentUser?.role === 'TECHNICIAN' && 'Technician Workbench'}
              {currentUser?.role === 'RESIDENT' && 'Resident Maintenance Portal'}
              {!currentUser && 'DeskOps Service Desk'}
            </h2>
            <p style={{ margin: '0.25rem 0 0 0', color: '#64748b', fontSize: '0.875rem' }}>
              {currentUser ? (
                <>Logged in as <strong>{currentUser.name}</strong> ({currentUser.role}) &bull; Tenant: {currentUser.email.endsWith('@sablewood.com') ? 'Sablewood Cold Storage' : 'Greenfield Facilities'}</>
              ) : (
                <>Please start backend on port 5000 (<code>cd server && npm run dev</code>) and click a user above to load tickets.</>
              )}
            </p>
          </div>

          <div style={{ display: 'flex', gap: '0.75rem' }}>
            <button
              onClick={refreshData}
              disabled={loading || !currentUser}
              style={{
                padding: '0.5rem 1rem',
                backgroundColor: '#ffffff',
                border: '1px solid #cbd5e1',
                borderRadius: '6px',
                cursor: currentUser ? 'pointer' : 'not-allowed',
                fontWeight: 600,
                fontSize: '0.875rem',
                opacity: currentUser ? 1 : 0.6,
              }}
            >
              🔄 Refresh
            </button>
            {(currentUser?.role === 'RESIDENT' || currentUser?.role === 'ORGANISATION_ADMIN') && (
              <button
                onClick={() => setShowCreateModal(true)}
                style={{
                  padding: '0.5rem 1rem',
                  backgroundColor: '#2563eb',
                  color: '#ffffff',
                  border: 'none',
                  borderRadius: '6px',
                  cursor: 'pointer',
                  fontWeight: 600,
                  fontSize: '0.875rem',
                }}
              >
                + New Request
              </button>
            )}
          </div>
        </div>

        {liveNotice && (
          <div style={{
            backgroundColor: '#ecfdf5',
            border: '1px solid #a7f3d0',
            color: '#065f46',
            padding: '0.6rem 1rem',
            borderRadius: '8px',
            marginBottom: '1rem',
            fontSize: '0.85rem',
            fontWeight: 600,
          }}>
            ⚡ {liveNotice}
          </div>
        )}

        {/* Admin Operational Tabs */}
        {currentUser?.role === 'ORGANISATION_ADMIN' && (
          <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '1.25rem', flexWrap: 'wrap' }}>
            <button
              onClick={() => setActiveTab('tickets')}
              style={{
                padding: '0.45rem 0.9rem',
                borderRadius: '6px',
                border: '1px solid #cbd5e1',
                backgroundColor: activeTab === 'tickets' ? '#2563eb' : '#ffffff',
                color: activeTab === 'tickets' ? '#ffffff' : '#1e293b',
                cursor: 'pointer',
                fontWeight: 600,
                fontSize: '0.8rem',
              }}
            >
              📋 Tickets
            </button>
            <button
              onClick={() => void loadAdminViews('analytics')}
              style={{
                padding: '0.45rem 0.9rem',
                borderRadius: '6px',
                border: '1px solid #cbd5e1',
                backgroundColor: activeTab === 'analytics' ? '#2563eb' : '#ffffff',
                color: activeTab === 'analytics' ? '#ffffff' : '#1e293b',
                cursor: 'pointer',
                fontWeight: 600,
                fontSize: '0.8rem',
              }}
            >
              📊 Analytics
            </button>
            <button
              onClick={() => void loadAdminViews('audit')}
              style={{
                padding: '0.45rem 0.9rem',
                borderRadius: '6px',
                border: '1px solid #cbd5e1',
                backgroundColor: activeTab === 'audit' ? '#2563eb' : '#ffffff',
                color: activeTab === 'audit' ? '#ffffff' : '#1e293b',
                cursor: 'pointer',
                fontWeight: 600,
                fontSize: '0.8rem',
              }}
            >
              🛡️ Audit Log
            </button>
            <button
              onClick={() => void loadAdminViews('dlq')}
              style={{
                padding: '0.45rem 0.9rem',
                borderRadius: '6px',
                border: '1px solid #cbd5e1',
                backgroundColor: activeTab === 'dlq' ? '#2563eb' : '#ffffff',
                color: activeTab === 'dlq' ? '#ffffff' : '#1e293b',
                cursor: 'pointer',
                fontWeight: 600,
                fontSize: '0.8rem',
              }}
            >
              ⚙️ Dead-Letter Queue
            </button>
            <button
              onClick={() => setActiveTab('routing')}
              style={{
                padding: '0.45rem 0.9rem',
                borderRadius: '6px',
                border: '1px solid #cbd5e1',
                backgroundColor: activeTab === 'routing' ? '#2563eb' : '#ffffff',
                color: activeTab === 'routing' ? '#ffffff' : '#1e293b',
                cursor: 'pointer',
                fontWeight: 600,
                fontSize: '0.8rem',
              }}
            >
              🔀 Routing & Teams
            </button>
            <button
              onClick={() => setShowMergeModal(true)}
              style={{
                padding: '0.45rem 0.9rem',
                borderRadius: '6px',
                border: '1px solid #cbd5e1',
                backgroundColor: '#fff7ed',
                color: '#9a3412',
                cursor: 'pointer',
                fontWeight: 600,
                fontSize: '0.8rem',
                marginLeft: 'auto',
              }}
            >
              🔀 Merge Duplicate (CR-1)
            </button>
          </div>
        )}

        {/* Admin Routing Rules & Dry-Run Tester Panel (FR-2.04, FR-2.05, FR-2.06) */}
        {activeTab === 'routing' && currentUser?.role === 'ORGANISATION_ADMIN' && (
          <RoutingAdminPanel properties={properties} onError={(msg) => setError(msg)} />
        )}

        {/* Admin Analytics Panel */}
        {activeTab === 'analytics' && analytics && (
          <div style={{ backgroundColor: '#ffffff', borderRadius: '10px', border: '1px solid #e2e8f0', padding: '1.5rem', marginBottom: '1.5rem' }}>
            <h3 style={{ marginTop: 0 }}>Tenant Analytics Summary</h3>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: '1rem', marginBottom: '1.25rem' }}>
              <div style={{ padding: '1rem', borderRadius: '8px', backgroundColor: '#f8fafc', border: '1px solid #e2e8f0' }}>
                <div style={{ fontSize: '0.75rem', color: '#64748b' }}>Total Tickets</div>
                <div style={{ fontSize: '1.5rem', fontWeight: 700 }}>{analytics.totalTickets}</div>
              </div>
              <div style={{ padding: '1rem', borderRadius: '8px', backgroundColor: '#eff6ff', border: '1px solid #bfdbfe' }}>
                <div style={{ fontSize: '0.75rem', color: '#1d4ed8' }}>Open</div>
                <div style={{ fontSize: '1.5rem', fontWeight: 700 }}>{analytics.openCount}</div>
              </div>
              <div style={{ padding: '1rem', borderRadius: '8px', backgroundColor: '#f0fdf4', border: '1px solid #bbf7d0' }}>
                <div style={{ fontSize: '0.75rem', color: '#15803d' }}>Resolved</div>
                <div style={{ fontSize: '1.5rem', fontWeight: 700 }}>{analytics.resolvedCount}</div>
              </div>
              <div style={{ padding: '1rem', borderRadius: '8px', backgroundColor: '#f1f5f9', border: '1px solid #cbd5e1' }}>
                <div style={{ fontSize: '0.75rem', color: '#475569' }}>Closed</div>
                <div style={{ fontSize: '1.5rem', fontWeight: 700 }}>{analytics.closedCount}</div>
              </div>
            </div>
            <div style={{ fontSize: '0.85rem', color: '#334155' }}>
              <strong>Technician Active Workload:</strong>{' '}
              {(analytics.technicianWorkload || []).map((t: any) => `${t.name} (${t.activeTickets})`).join(' • ') || 'None'}
            </div>
          </div>
        )}

        {/* Admin Audit Log Panel (NFR-09) */}
        {activeTab === 'audit' && (
          <div style={{ backgroundColor: '#ffffff', borderRadius: '10px', border: '1px solid #e2e8f0', padding: '1.5rem', marginBottom: '1.5rem' }}>
            <h3 style={{ marginTop: 0 }}>Immutable Audit Trail (NFR-09)</h3>
            <div style={{ maxHeight: '420px', overflowY: 'auto' }}>
              {auditLogs.map((ev) => (
                <div key={ev.id} style={{ padding: '0.65rem 0', borderBottom: '1px solid #f1f5f9', fontSize: '0.85rem' }}>
                  <strong>{ev.ticket?.ticketNumber}</strong> &bull; <span style={{ color: '#2563eb' }}>{ev.eventType}</span>
                  {ev.fromStatus && ev.toStatus ? ` (${ev.fromStatus} → ${ev.toStatus})` : ''} &bull; by{' '}
                  <strong>{ev.actor?.name}</strong> at {new Date(ev.createdAt).toLocaleString()}
                </div>
              ))}
              {auditLogs.length === 0 && <div style={{ color: '#64748b' }}>No audit events recorded yet.</div>}
            </div>
          </div>
        )}

        {/* Admin Dead-Letter Queue Panel (NFR-06) */}
        {activeTab === 'dlq' && (
          <div style={{ backgroundColor: '#ffffff', borderRadius: '10px', border: '1px solid #e2e8f0', padding: '1.5rem', marginBottom: '1.5rem' }}>
            <h3 style={{ marginTop: 0 }}>Background Job Dead-Letter Queue (NFR-06)</h3>
            <div style={{ fontSize: '0.85rem', color: '#475569', marginBottom: '1rem' }}>
              Redis Queue Broker: <strong>{dlqState.redisAvailable ? 'Connected' : 'Offline (start Redis for live queue inspection)'}</strong>
            </div>
            {dlqState.jobs.length === 0 ? (
              <div style={{ color: '#15803d', fontSize: '0.875rem' }}>No failed jobs in the dead-letter queue.</div>
            ) : (
              dlqState.jobs.map((job) => (
                <div key={`${job.queue}-${job.id}`} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0.75rem', border: '1px solid #fecaca', borderRadius: '8px', marginBottom: '0.5rem' }}>
                  <div style={{ fontSize: '0.85rem' }}>
                    <strong>[{job.queue}] #{job.id}</strong> — {job.name} (attempts: {job.attemptsMade})
                    <div style={{ color: '#991b1b', fontSize: '0.8rem' }}>{job.failedReason}</div>
                  </div>
                  <button
                    onClick={async () => {
                      await api.replayDeadLetterJob(job.queue, job.id);
                      await loadAdminViews('dlq');
                    }}
                    style={{ padding: '0.4rem 0.75rem', backgroundColor: '#2563eb', color: '#fff', border: 'none', borderRadius: '6px', cursor: 'pointer', fontSize: '0.8rem' }}
                  >
                    Replay Job
                  </button>
                </div>
              ))
            )}
          </div>
        )}

        {/* Tickets Table / Cards */}
        {activeTab === 'tickets' && (
        <div style={{
          backgroundColor: '#ffffff',
          borderRadius: '10px',
          border: '1px solid #e2e8f0',
          boxShadow: '0 1px 3px 0 rgb(0 0 0 / 0.1)',
          overflow: 'hidden',
        }}>
          {!currentUser ? (
            <div style={{ padding: '3.5rem 2rem', textAlign: 'center', color: '#475569' }}>
              <div style={{ fontSize: '2.5rem', marginBottom: '0.75rem' }}>🏢</div>
              <h3 style={{ margin: '0 0 0.5rem 0', fontSize: '1.25rem', color: '#1e293b' }}>Backend Server Not Connected</h3>
              <p style={{ color: '#64748b', maxWidth: '520px', margin: '0 auto 1.5rem auto', lineHeight: 1.5, fontSize: '0.875rem' }}>
                The frontend could not connect to <strong>http://localhost:5000</strong>. Run <code>cd server && npm run dev</code> in a terminal to start the API, then click one of the demo users at the top.
              </p>
              <div style={{ display: 'flex', gap: '0.75rem', justifyContent: 'center' }}>
                <button
                  onClick={() => loginAs('admin@greenfield.com')}
                  style={{
                    padding: '0.5rem 1.25rem',
                    backgroundColor: '#2563eb',
                    color: '#ffffff',
                    borderRadius: '6px',
                    border: 'none',
                    fontWeight: 600,
                    cursor: 'pointer',
                    fontSize: '0.875rem',
                  }}
                >
                  👤 Login as Alice Admin
                </button>
              </div>
            </div>
          ) : tickets.length === 0 ? (
            <div style={{ padding: '3rem', textAlign: 'center', color: '#64748b' }}>
              No tickets found for this persona.
            </div>
          ) : (
            <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.875rem' }}>
              <thead>
                <tr style={{ backgroundColor: '#f8fafc', borderBottom: '1px solid #e2e8f0', color: '#475569' }}>
                  <th style={{ padding: '0.875rem 1rem' }}>Ticket</th>
                  <th style={{ padding: '0.875rem 1rem' }}>Title & Description</th>
                  <th style={{ padding: '0.875rem 1rem' }}>Location</th>
                  <th style={{ padding: '0.875rem 1rem' }}>Status</th>
                  <th style={{ padding: '0.875rem 1rem' }}>Assignee</th>
                  <th style={{ padding: '0.875rem 1rem', textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {tickets.map((t) => (
                  <tr key={t.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                    <td style={{ padding: '1rem', fontWeight: 600, color: '#2563eb' }}>
                      {t.ticketNumber}
                    </td>
                    <td style={{ padding: '1rem' }}>
                      <div style={{ fontWeight: 600, color: '#1e293b' }}>{t.title}</div>
                      <div style={{ color: '#64748b', fontSize: '0.8rem', marginTop: '0.2rem' }}>
                        Category: <strong>{t.category}</strong> {getPriorityBadge(t.priority)}
                      </div>
                      <div style={{ color: '#475569', fontSize: '0.8rem', marginTop: '0.25rem' }}>
                        {t.description}
                      </div>
                    </td>
                    <td style={{ padding: '1rem', color: '#334155' }}>
                      <div>{t.property.name}</div>
                      <div style={{ color: '#64748b', fontSize: '0.8rem' }}>{t.unit.unitNumber}</div>
                    </td>
                    <td style={{ padding: '1rem' }}>
                      {getStatusBadge(t.status)}
                    </td>
                    <td style={{ padding: '1rem', color: '#334155' }}>
                      {t.assignedTechnician ? (
                        <span style={{ fontWeight: 500 }}>🛠️ {t.assignedTechnician.name}</span>
                      ) : (
                        <span style={{ color: '#94a3b8', fontStyle: 'italic' }}>Unassigned</span>
                      )}
                    </td>
                    <td style={{ padding: '1rem', textAlign: 'right' }}>
                      <div style={{ display: 'inline-flex', gap: '0.4rem', justifyContent: 'flex-end' }}>
                        {/* Admin Action 1: Triage */}
                        {currentUser?.role === 'ORGANISATION_ADMIN' && t.status === 'NEW' && (
                          <button
                            onClick={() => {
                              setShowTriageModal(t);
                              setTriageData({ category: t.category, priority: t.priority });
                            }}
                            style={{
                              padding: '0.3rem 0.6rem',
                              borderRadius: '4px',
                              border: '1px solid #b45309',
                              backgroundColor: '#fef3c7',
                              color: '#92400e',
                              fontSize: '0.75rem',
                              fontWeight: 600,
                              cursor: 'pointer',
                            }}
                          >
                            Triage
                          </button>
                        )}

                        {/* Admin Action 2: Assign */}
                        {currentUser?.role === 'ORGANISATION_ADMIN' && t.status === 'TRIAGED' && (
                          <button
                            onClick={() => setShowAssignModal(t)}
                            style={{
                              padding: '0.3rem 0.6rem',
                              borderRadius: '4px',
                              border: '1px solid #6d28d9',
                              backgroundColor: '#ede9fe',
                              color: '#5b21b6',
                              fontSize: '0.75rem',
                              fontWeight: 600,
                              cursor: 'pointer',
                            }}
                          >
                            Assign Tech
                          </button>
                        )}

                        {/* Technician Action 1: Start Work */}
                        {currentUser?.role === 'TECHNICIAN' && t.status === 'ASSIGNED' && (
                          <button
                            onClick={() => handleStatusChange(t.id, 'IN_PROGRESS')}
                            style={{
                              padding: '0.3rem 0.6rem',
                              borderRadius: '4px',
                              backgroundColor: '#2563eb',
                              color: '#ffffff',
                              border: 'none',
                              fontSize: '0.75rem',
                              fontWeight: 600,
                              cursor: 'pointer',
                            }}
                          >
                            Start Work
                          </button>
                        )}

                        {/* Technician Action 2: Put on Hold */}
                        {currentUser?.role === 'TECHNICIAN' && t.status === 'IN_PROGRESS' && (
                          <button
                            onClick={() => handleStatusChange(t.id, 'ON_HOLD', 'Waiting on replacement parts')}
                            style={{
                              padding: '0.3rem 0.6rem',
                              borderRadius: '4px',
                              border: '1px solid #c2410c',
                              backgroundColor: '#ffedd5',
                              color: '#9a3412',
                              fontSize: '0.75rem',
                              fontWeight: 600,
                              cursor: 'pointer',
                            }}
                          >
                            Hold
                          </button>
                        )}

                        {/* Technician Action 3: Resume Work */}
                        {currentUser?.role === 'TECHNICIAN' && t.status === 'ON_HOLD' && (
                          <button
                            onClick={() => handleStatusChange(t.id, 'IN_PROGRESS', 'Parts arrived; work resumed')}
                            style={{
                              padding: '0.3rem 0.6rem',
                              borderRadius: '4px',
                              backgroundColor: '#2563eb',
                              color: '#ffffff',
                              border: 'none',
                              fontSize: '0.75rem',
                              fontWeight: 600,
                              cursor: 'pointer',
                            }}
                          >
                            Resume
                          </button>
                        )}

                        {/* Technician Action 4: Resolve */}
                        {currentUser?.role === 'TECHNICIAN' && t.status === 'IN_PROGRESS' && (
                          <button
                            onClick={() => {
                              setShowResolveModal(t);
                              setResolutionNotes('Work verified and resolved.');
                            }}
                            style={{
                              padding: '0.3rem 0.6rem',
                              borderRadius: '4px',
                              backgroundColor: '#16a34a',
                              color: '#ffffff',
                              border: 'none',
                              fontSize: '0.75rem',
                              fontWeight: 600,
                              cursor: 'pointer',
                            }}
                          >
                            Resolve
                          </button>
                        )}

                        {/* Resident Action: Close or Reopen */}
                        {currentUser?.role === 'RESIDENT' && t.status === 'RESOLVED' && (
                          <>
                            <button
                              onClick={() => handleStatusChange(t.id, 'CLOSED', 'Resident approved resolution')}
                              style={{
                                padding: '0.3rem 0.6rem',
                                borderRadius: '4px',
                                backgroundColor: '#16a34a',
                                color: '#ffffff',
                                border: 'none',
                                fontSize: '0.75rem',
                                fontWeight: 600,
                                cursor: 'pointer',
                              }}
                            >
                              Approve & Close
                            </button>
                            <button
                              onClick={() => handleStatusChange(t.id, 'IN_PROGRESS', 'Resident requested reopen')}
                              style={{
                                padding: '0.3rem 0.6rem',
                                borderRadius: '4px',
                                border: '1px solid #dc2626',
                                backgroundColor: '#fef2f2',
                                color: '#b91c1c',
                                fontSize: '0.75rem',
                                fontWeight: 600,
                                cursor: 'pointer',
                              }}
                            >
                              Reopen
                            </button>
                          </>
                        )}
                          {/* Ticket Comments */}
  <button
    onClick={() => openCommentsModal(t)}
    style={{
      padding: '0.3rem 0.6rem',
      borderRadius: '4px',
      border: '1px solid #2563eb',
      backgroundColor: '#eff6ff',
      color: '#1d4ed8',
      fontSize: '0.75rem',
      fontWeight: 600,
      cursor: 'pointer',
    }}
  >
    💬 Comments
  </button>
                        {/* Timeline Audit Viewer */}
                        <button
                          onClick={() => viewTimeline(t)}
                          style={{
                            padding: '0.3rem 0.6rem',
                            borderRadius: '4px',
                            border: '1px solid #cbd5e1',
                            backgroundColor: '#ffffff',
                            color: '#475569',
                            fontSize: '0.75rem',
                            fontWeight: 600,
                            cursor: 'pointer',
                          }}
                        >
                          📜 Timeline
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
        )}
      </main>

      {/* --- MODAL 1: Create Ticket --- */}
      {showCreateModal && (
        <div style={modalBackdropStyle}>
          <div style={modalContentStyle}>
            <h3 style={{ margin: '0 0 1rem 0' }}>Submit New Maintenance Request</h3>
            <form onSubmit={handleCreateTicket}>
              <div style={{ marginBottom: '1rem' }}>
                <label style={labelStyle}>Property</label>
                <select
                  value={newTicket.propertyId}
                  onChange={(e) => {
                    const prop = properties.find((p) => p.id === e.target.value);
                    setNewTicket({
                      ...newTicket,
                      propertyId: e.target.value,
                      unitId: prop?.units[0]?.id || '',
                    });
                  }}
                  style={inputStyle}
                >
                  {properties.map((p) => (
                    <option key={p.id} value={p.id}>{p.name} ({p.code})</option>
                  ))}
                </select>
              </div>

              <div style={{ marginBottom: '1rem' }}>
                <label style={labelStyle}>Unit Number</label>
                <select
                  value={newTicket.unitId}
                  onChange={(e) => setNewTicket({ ...newTicket, unitId: e.target.value })}
                  style={inputStyle}
                >
                  {properties.find((p) => p.id === newTicket.propertyId)?.units.map((u) => (
                    <option key={u.id} value={u.id}>{u.unitNumber}</option>
                  ))}
                </select>
              </div>

              <div style={{ marginBottom: '1rem' }}>
                <label style={labelStyle}>Category</label>
                <select
                  value={newTicket.category}
                  onChange={(e) => setNewTicket({ ...newTicket, category: e.target.value })}
                  style={inputStyle}
                >
                  <option value="Plumbing">Plumbing</option>
                  <option value="Electrical">Electrical</option>
                  <option value="HVAC">HVAC</option>
                  <option value="Carpentry">Carpentry</option>
                  <option value="General">General Maintenance</option>
                </select>
              </div>

              <div style={{ marginBottom: '1rem' }}>
                <label style={labelStyle}>Request Title</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Water leak under bathroom sink"
                  value={newTicket.title}
                  onChange={(e) => setNewTicket({ ...newTicket, title: e.target.value })}
                  style={inputStyle}
                />
              </div>

              <div style={{ marginBottom: '1.5rem' }}>
                <label style={labelStyle}>Description</label>
                <textarea
                  rows={3}
                  required
                  placeholder="Please provide details of the issue..."
                  value={newTicket.description}
                  onChange={(e) => setNewTicket({ ...newTicket, description: e.target.value })}
                  style={inputStyle}
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem' }}>
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  style={secondaryBtnStyle}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={loading}
                  style={primaryBtnStyle}
                >
                  Submit Request
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* --- MODAL 2: Triage Ticket --- */}
      {showTriageModal && (
        <div style={modalBackdropStyle}>
          <div style={modalContentStyle}>
            <h3 style={{ margin: '0 0 1rem 0' }}>Triage Ticket: {showTriageModal.ticketNumber}</h3>
            <form onSubmit={handleTriageSubmit}>
              <div style={{ marginBottom: '1rem' }}>
                <label style={labelStyle}>Assigned Category</label>
                <select
                  value={triageData.category}
                  onChange={(e) => setTriageData({ ...triageData, category: e.target.value })}
                  style={inputStyle}
                >
                  <option value="Plumbing">Plumbing</option>
                  <option value="Electrical">Electrical</option>
                  <option value="HVAC">HVAC</option>
                  <option value="Carpentry">Carpentry</option>
                  <option value="General">General Maintenance</option>
                </select>
              </div>

              <div style={{ marginBottom: '1.5rem' }}>
                <label style={labelStyle}>Priority Level</label>
                <select
                  value={triageData.priority}
                  onChange={(e) => setTriageData({ ...triageData, priority: e.target.value })}
                  style={inputStyle}
                >
                  <option value="LOW">LOW</option>
                  <option value="MEDIUM">MEDIUM</option>
                  <option value="HIGH">HIGH</option>
                  <option value="URGENT">URGENT</option>
                </select>
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem' }}>
                <button
                  type="button"
                  onClick={() => setShowTriageModal(null)}
                  style={secondaryBtnStyle}
                >
                  Cancel
                </button>
                <button type="submit" disabled={loading} style={primaryBtnStyle}>
                  Confirm Triage
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* --- MODAL 3: Assign Technician --- */}
      {showAssignModal && (
        <div style={modalBackdropStyle}>
          <div style={modalContentStyle}>
            <h3 style={{ margin: '0 0 1rem 0' }}>Assign Technician: {showAssignModal.ticketNumber}</h3>
            <form onSubmit={handleAssignSubmit}>
              <div style={{ marginBottom: '1.5rem' }}>
                <label style={labelStyle}>Select Field Technician</label>
                <select
                  value={selectedTechId}
                  onChange={(e) => setSelectedTechId(e.target.value)}
                  style={inputStyle}
                >
                  {technicians.map((tech) => (
                    <option key={tech.id} value={tech.id}>
                      {tech.name} ({tech.email}) &bull; Skills: {tech.technicianProfile?.skills.map((s) => s.skill).join(', ') || 'General'}
                    </option>
                  ))}
                </select>
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem' }}>
                <button
                  type="button"
                  onClick={() => setShowAssignModal(null)}
                  style={secondaryBtnStyle}
                >
                  Cancel
                </button>
                <button type="submit" disabled={loading} style={primaryBtnStyle}>
                  Confirm Assignment
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* --- MODAL 4: Resolve Notes --- */}
      {showResolveModal && (
        <div style={modalBackdropStyle}>
          <div style={modalContentStyle}>
            <h3 style={{ margin: '0 0 1rem 0' }}>Resolve Ticket: {showResolveModal.ticketNumber}</h3>
            <div style={{ marginBottom: '1.5rem' }}>
              <label style={labelStyle}>Resolution Notes</label>
              <textarea
                rows={3}
                required
                value={resolutionNotes}
                onChange={(e) => setResolutionNotes(e.target.value)}
                style={inputStyle}
              />
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem' }}>
              <button
                type="button"
                onClick={() => setShowResolveModal(null)}
                style={secondaryBtnStyle}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  handleStatusChange(showResolveModal.id, 'RESOLVED', resolutionNotes);
                  setShowResolveModal(null);
                }}
                disabled={loading}
                style={{ ...primaryBtnStyle, backgroundColor: '#16a34a' }}
              >
                Mark as Resolved
              </button>
            </div>
          </div>
        </div>
      )}

      {/* --- MODAL 5: Audit Event Timeline --- */}
      {showTimelineModal && (
        <div style={modalBackdropStyle}>
          <div style={{ ...modalContentStyle, maxWidth: '600px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
              <h3 style={{ margin: 0 }}>
                Timeline: {showTimelineModal.ticketNumber}
              </h3>
              <button
                onClick={() => setShowTimelineModal(null)}
                style={{ background: 'none', border: 'none', fontSize: '1.25rem', cursor: 'pointer' }}
              >
                &times;
              </button>
            </div>
            <div style={{ color: '#64748b', fontSize: '0.85rem', marginBottom: '1.25rem' }}>
              {showTimelineModal.title} &bull; Property: <strong>{showTimelineModal.property.name}</strong>
            </div>

            <div style={{ maxHeight: '350px', overflowY: 'auto', paddingRight: '0.5rem' }}>
              {showTimelineModal.events?.map((ev, idx) => (
                <div
                  key={ev.id}
                  style={{
                    position: 'relative',
                    paddingLeft: '1.5rem',
                    paddingBottom: '1.25rem',
                    borderLeft: idx === (showTimelineModal.events?.length || 0) - 1 ? 'none' : '2px solid #e2e8f0',
                  }}
                >
                  <div style={{
                    position: 'absolute',
                    left: '-6px',
                    top: '2px',
                    width: '10px',
                    height: '10px',
                    borderRadius: '50%',
                    backgroundColor: '#2563eb',
                  }} />
                  <div style={{ fontSize: '0.8rem', color: '#64748b' }}>
                    {new Date(ev.createdAt).toLocaleString()} &bull; <strong>{ev.actor.name}</strong>
                  </div>
                  <div style={{ fontWeight: 600, fontSize: '0.875rem', marginTop: '0.2rem' }}>
                    {ev.eventType}
                    {ev.fromStatus && ev.toStatus && ` (${ev.fromStatus} → ${ev.toStatus})`}
                  </div>
                  {ev.metadata && (
                    <div style={{ fontSize: '0.8rem', color: '#475569', marginTop: '0.25rem', backgroundColor: '#f1f5f9', padding: '0.4rem', borderRadius: '4px' }}>
                      {JSON.stringify(ev.metadata)}
                    </div>
                  )}
                </div>
              ))}
            </div>

            {/* Attachments Section (FR-1.04) */}
            <div style={{ marginTop: '1.25rem', paddingTop: '1rem', borderTop: '1px solid #e2e8f0' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
                <strong style={{ fontSize: '0.9rem' }}>Attachments (Images / PDF)</strong>
                <label style={{ fontSize: '0.8rem', color: '#2563eb', cursor: 'pointer', fontWeight: 600 }}>
                  {uploadingAttachment ? 'Uploading...' : '+ Upload File'}
                  <input
                    type="file"
                    accept="image/*,application/pdf"
                    disabled={uploadingAttachment}
                    style={{ display: 'none' }}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f && showTimelineModal) void handleAttachmentUpload(showTimelineModal.id, f);
                    }}
                  />
                </label>
              </div>
              {ticketAttachments.length === 0 ? (
                <div style={{ fontSize: '0.8rem', color: '#64748b' }}>No attachments uploaded yet.</div>
              ) : (
                ticketAttachments.map((att) => (
                  <div key={att.id} style={{ fontSize: '0.8rem', padding: '0.35rem 0', display: 'flex', justifyContent: 'space-between' }}>
                    <span>📎 {att.fileName} ({Math.round(att.fileSize / 1024)} KB)</span>
                    <span style={{ color: '#64748b' }}>{att.status}</span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* --- MODAL: Merge Duplicate Tickets (CR-1) --- */}
      {showMergeModal && (
        <div style={modalBackdropStyle}>
          <div style={modalContentStyle}>
            <h3 style={{ marginTop: 0 }}>Merge Duplicate Ticket (CR-1)</h3>
            <form onSubmit={handleMergeSubmit}>
              <div style={{ marginBottom: '0.75rem' }}>
                <label style={labelStyle}>Primary Ticket (Keep Open)</label>
                <select value={mergePrimaryId} onChange={(e) => setMergePrimaryId(e.target.value)} style={inputStyle} required>
                  <option value="">Select primary ticket...</option>
                  {tickets.filter((t) => t.status !== 'CLOSED').map((t) => (
                    <option key={t.id} value={t.id}>{t.ticketNumber} — {t.title}</option>
                  ))}
                </select>
              </div>
              <div style={{ marginBottom: '1rem' }}>
                <label style={labelStyle}>Duplicate Ticket (Will Close & Transfer Comments/Watchers)</label>
                <select value={mergeDuplicateId} onChange={(e) => setMergeDuplicateId(e.target.value)} style={inputStyle} required>
                  <option value="">Select duplicate ticket...</option>
                  {tickets.filter((t) => t.status !== 'CLOSED' && t.id !== mergePrimaryId).map((t) => (
                    <option key={t.id} value={t.id}>{t.ticketNumber} — {t.title}</option>
                  ))}
                </select>
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem' }}>
                <button type="button" onClick={() => setShowMergeModal(false)} style={{ padding: '0.5rem 1rem', borderRadius: '6px', border: '1px solid #cbd5e1', background: '#fff', cursor: 'pointer' }}>Cancel</button>
                <button type="submit" style={{ padding: '0.5rem 1rem', borderRadius: '6px', border: 'none', background: '#ea580c', color: '#fff', fontWeight: 600, cursor: 'pointer' }}>Merge Tickets</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* --- MODAL: Ticket Comments --- */}
      {commentsModalTicket && (
        <div style={modalBackdropStyle}>
          <div style={{ ...modalContentStyle, maxWidth: '560px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
              <h3 style={{ margin: 0 }}>
                Comments &bull; {commentsModalTicket.ticketNumber}
              </h3>
              <button
                onClick={() => {
                  setCommentsModalTicket(null);
                  setTicketComments([]);
                  setCommentText('');
                }}
                style={{ background: 'none', border: 'none', fontSize: '1.25rem', cursor: 'pointer' }}
              >
                &times;
              </button>
            </div>

            <div style={{ maxHeight: '280px', overflowY: 'auto', marginBottom: '1.25rem', paddingRight: '0.25rem' }}>
              {commentsLoading && ticketComments.length === 0 ? (
                <div style={{ color: '#64748b', fontSize: '0.875rem' }}>Loading comments...</div>
              ) : ticketComments.length === 0 ? (
                <div style={{ color: '#64748b', fontSize: '0.875rem', padding: '0.75rem 0' }}>
                  No comments yet on this ticket.
                </div>
              ) : (
                ticketComments.map((c) => (
                  <div
                    key={c.id}
                    style={{
                      padding: '0.75rem',
                      borderRadius: '8px',
                      border: '1px solid #e2e8f0',
                      backgroundColor: c.visibility === 'INTERNAL' ? '#fffbeb' : '#f8fafc',
                      marginBottom: '0.65rem',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.78rem', color: '#64748b' }}>
                      <span>
                        <strong>{c.author.name}</strong> &bull; {new Date(c.createdAt).toLocaleString()}
                      </span>
                      <span
                        style={{
                          padding: '0.15rem 0.5rem',
                          borderRadius: '9999px',
                          fontSize: '0.7rem',
                          fontWeight: 700,
                          backgroundColor: c.visibility === 'INTERNAL' ? '#fef3c7' : '#e0f2fe',
                          color: c.visibility === 'INTERNAL' ? '#92400e' : '#0369a1',
                        }}
                      >
                        {c.visibility}
                      </span>
                    </div>
                    <div style={{ marginTop: '0.35rem', fontSize: '0.875rem', color: '#1e293b', whiteSpace: 'pre-wrap' }}>
                      {c.content}
                    </div>
                  </div>
                ))
              )}
            </div>

            <form onSubmit={handleAddComment}>
              {currentUser?.role !== 'RESIDENT' && (
                <div style={{ marginBottom: '0.75rem' }}>
                  <label style={labelStyle}>Visibility</label>
                  <select
                    value={commentVisibility}
                    onChange={(e) => setCommentVisibility(e.target.value as CommentVisibility)}
                    style={inputStyle}
                  >
                    <option value="PUBLIC">PUBLIC (Visible to Resident & Staff)</option>
                    <option value="INTERNAL">INTERNAL (Staff Only)</option>
                  </select>
                </div>
              )}

              <div style={{ marginBottom: '1rem' }}>
                <label style={labelStyle}>Add Comment</label>
                <textarea
                  rows={3}
                  required
                  placeholder="Write an update or note..."
                  value={commentText}
                  onChange={(e) => setCommentText(e.target.value)}
                  style={inputStyle}
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem' }}>
                <button
                  type="button"
                  onClick={() => {
                    setCommentsModalTicket(null);
                    setTicketComments([]);
                    setCommentText('');
                  }}
                  style={secondaryBtnStyle}
                >
                  Close
                </button>
                <button type="submit" disabled={commentsLoading} style={primaryBtnStyle}>
                  {commentsLoading ? 'Posting...' : 'Post Comment'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

const modalBackdropStyle: React.CSSProperties = {
  position: 'fixed',
  top: 0,
  left: 0,
  right: 0,
  bottom: 0,
  backgroundColor: 'rgba(15, 23, 42, 0.5)',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  zIndex: 1000,
  padding: '1rem',
};

const modalContentStyle: React.CSSProperties = {
  backgroundColor: '#ffffff',
  borderRadius: '12px',
  padding: '2rem',
  width: '100%',
  maxWidth: '480px',
  boxShadow: '0 20px 25px -5px rgb(0 0 0 / 0.1), 0 8px 10px -6px rgb(0 0 0 / 0.1)',
};

const labelStyle: React.CSSProperties = {
  display: 'block',
  fontSize: '0.8rem',
  fontWeight: 600,
  color: '#334155',
  marginBottom: '0.4rem',
};

const inputStyle: React.CSSProperties = {
  width: '100%',
  padding: '0.5rem 0.75rem',
  borderRadius: '6px',
  border: '1px solid #cbd5e1',
  fontSize: '0.875rem',
  boxSizing: 'border-box',
};

const primaryBtnStyle: React.CSSProperties = {
  padding: '0.5rem 1rem',
  backgroundColor: '#2563eb',
  color: '#ffffff',
  border: 'none',
  borderRadius: '6px',
  fontWeight: 600,
  fontSize: '0.875rem',
  cursor: 'pointer',
};

const secondaryBtnStyle: React.CSSProperties = {
  padding: '0.5rem 1rem',
  backgroundColor: '#ffffff',
  color: '#475569',
  border: '1px solid #cbd5e1',
  borderRadius: '6px',
  fontWeight: 600,
  fontSize: '0.875rem',
  cursor: 'pointer',
};

export default App;
