import React, { useEffect, useState, useCallback } from 'react';
import {
  LayoutDashboard,
  Users,
  Repeat,
  CalendarCheck,
  ClipboardCheck,
  PieChart,
  Target,
  UserCog,
  Bell,
  FileBarChart2,
  Bot,
  Settings,
  Sun,
  Moon,
  LogOut,
  Menu,
  X,
  Search,
  BarChart3,
  FileText,
  PhoneCall,
  UserSearch
} from 'lucide-react';
import { apiRequest } from './api';
import { LoginPage } from './pages/LoginPage';
import { AdminDashboard } from './pages/AdminDashboard';
import { StaffDashboard } from './pages/StaffDashboard';
import { ProductivityPage } from './pages/ProductivityPage';
import { ClientsPage } from './pages/ClientsPage';
import { ClientProfilePage } from './pages/ClientProfilePage';
import { Client360Page } from './pages/Client360Page';
import { ApplicationsPage } from './pages/ApplicationsPage';
import { ActivitiesPage } from './pages/ActivitiesPage';
import { SipsPage } from './pages/SipsPage';
import { FollowUpsPage } from './pages/FollowUpsPage';
import { TasksPage } from './pages/TasksPage';
import { PortfolioPage } from './pages/PortfolioPage';
import { LeadsPage } from './pages/LeadsPage';
import { StaffPage } from './pages/StaffPage';
import { NotificationsPage } from './pages/NotificationsPage';
import { ReportsPage } from './pages/ReportsPage';
import { AiAssistantPage } from './pages/AiAssistantPage';
import { AdminSettingsPage } from './pages/AdminSettingsPage';

function getInitials(name = '') {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0].toUpperCase())
    .join('') || 'KP';
}

export default function App() {
  const [user, setUser] = useState(null);
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [page, setPage] = useState('dashboard');
  const [selectedClientId, setSelectedClientId] = useState(null);
  const [unreadCount, setUnreadCount] = useState(0);
  const [reviewQueueCount, setReviewQueueCount] = useState(0);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [theme, setTheme] = useState(() => localStorage.getItem('kp_crm_theme') || 'light');

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('kp_crm_theme', theme);
  }, [theme]);

  const refreshNotifications = useCallback(async () => {
    try {
      const [nRes, tRes] = await Promise.all([
        apiRequest('/notifications'),
        apiRequest('/tasks/analytics')
      ]);
      setUnreadCount(nRes.unreadCount || 0);
      setReviewQueueCount(tRes.summary?.submittedForReview || 0);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    apiRequest('/auth/me')
      .then((res) => {
        setUser(res.user);
        refreshNotifications();
      })
      .catch(() => setUser(null))
      .finally(() => setCheckingAuth(false));
  }, [refreshNotifications]);

  async function handleLogout() {
    await apiRequest('/auth/logout', { method: 'POST' }).catch(() => {});
    setUser(null);
    setPage('dashboard');
    setSelectedClientId(null);
  }

  function navigate(target) {
    setSelectedClientId(null);
    setPage(target);
    setDrawerOpen(false);
  }

  function openClient(clientId) {
    setSelectedClientId(clientId);
    setPage('client-profile');
    setDrawerOpen(false);
  }

  function open360(clientId) {
    setSelectedClientId(clientId);
    setPage('client360');
    setDrawerOpen(false);
  }

  if (checkingAuth) {
    return <div style={{ padding: 40, textAlign: 'center' }}>Checking session...</div>;
  }

  if (!user) {
    return (
      <LoginPage
        onLogin={(loggedUser) => {
          setUser(loggedUser);
          setPage('dashboard');
          refreshNotifications();
        }}
      />
    );
  }

  const topNavItems = [
    { id: 'dashboard', label: user.role === 'admin' ? 'Dashboard' : 'My Dashboard', icon: LayoutDashboard },
    { id: 'productivity', label: 'Productivity', icon: BarChart3 },
    { id: 'clients', label: 'Client Master', icon: Users },
    { id: 'applications', label: 'Applications', icon: FileText },
    { id: 'activities', label: 'Activities', icon: PhoneCall },
    { id: 'client360', label: 'Client 360°', icon: UserSearch },
    {
      id: 'tasks',
      label: user.role === 'admin' ? 'Tasks' : 'My Tasks',
      icon: ClipboardCheck,
      badge: user.role === 'admin' ? reviewQueueCount : 0
    },
    { id: 'sips', label: 'SIPs', icon: Repeat },
    { id: 'leads', label: 'Leads', icon: Target },
    { id: 'reports', label: 'Reports', icon: FileBarChart2 },
    ...(user.role === 'admin' ? [{ id: 'staff', label: 'Staff', icon: UserCog }] : []),
    ...(user.role === 'admin' ? [{ id: 'settings', label: 'Settings', icon: Settings }] : [])
  ];

  const railItems = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'productivity', label: 'Firm, Sales & Ops Productivity', icon: BarChart3 },
    { id: 'clients', label: 'Client Master & Audit', icon: Users },
    { id: 'applications', label: 'Applications Register', icon: FileText },
    { id: 'activities', label: 'Activities & Quick Entry', icon: PhoneCall },
    { id: 'client360', label: 'Client 360° & Risk Signals', icon: UserSearch },
    { id: 'sips', label: 'SIP Monitoring', icon: Repeat },
    { id: 'tasks', label: user.role === 'admin' ? 'Task Allotment' : 'My Tasks', icon: ClipboardCheck },
    { id: 'followups', label: 'Follow-ups & Calendar', icon: CalendarCheck },
    { id: 'portfolio', label: 'Portfolios', icon: PieChart },
    { id: 'leads', label: 'Leads', icon: Target },
    { id: 'reports', label: 'Reports & Exports', icon: FileBarChart2 },
    { id: 'ai', label: 'AI Assistant', icon: Bot }
  ];

  const pageTitles = {
    dashboard: user.role === 'admin' ? 'Operations & Client Journeys' : 'My Tasks & Daily Workspace',
    productivity: 'Productivity Dashboard · Firm, Sales & Ops',
    clients: 'Client Master & Classification Audit',
    'client-profile': 'Client Portfolio & Service Profile',
    client360: 'Client 360° · Family & Risk Signals',
    applications: 'Applications Register (NSE / BSE / MF Central / RTA)',
    activities: 'Client Activities & Quick-Entry Log',
    sips: 'SIP Monitoring & Lifecycle',
    tasks: user.role === 'admin' ? 'Task Allotment & Proof Verification' : 'My Assigned Tasks & Proof Upload',
    followups: 'Follow-ups & Schedule Calendar',
    portfolio: 'Client Portfolio Overview',
    leads: 'Lead Pipeline & Conversion',
    staff: 'Staff & RM Management',
    notifications: 'Notifications & Automation Rules',
    reports: 'Business Reports & Exports',
    ai: 'AI Operations Assistant',
    settings: 'Security, Gmail SMTP & Audit Logs'
  };

  return (
    <div className="app-frame">
      <div className="app-canvas">
        {/* Top Horizontal Pill Header */}
        <header className="top-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <button className="mobile-menu-btn" onClick={() => setDrawerOpen(true)} aria-label="Open menu">
              <Menu size={18} />
            </button>
            <button
              className="brand-pill"
              onClick={() => navigate('dashboard')}
              title="Koncept Philosophy CRM · ARN-356395"
              style={{ border: '1px solid var(--border)' }}
            >
              <img src="/crm/koncept-logo.png" alt="Koncept Philosophy" />
            </button>
          </div>

          <nav className="top-nav-pills" aria-label="Primary CRM navigation">
            {topNavItems.map((it) => {
              const active = page === it.id || (page === 'client-profile' && it.id === 'clients');
              return (
                <button
                  key={it.id}
                  className={`top-nav-pill ${active ? 'active' : ''}`}
                  onClick={() => navigate(it.id)}
                >
                  <span>{it.label}</span>
                  {it.badge > 0 && <span className="top-nav-badge">{it.badge}</span>}
                </button>
              );
            })}
          </nav>

          <div className="header-actions">
            <button
              className="circle-btn"
              onClick={() => navigate('ai')}
              title="AI Operations Assistant"
              aria-label="Open AI Assistant"
            >
              <Search size={16} />
            </button>
            <button
              className="circle-btn"
              onClick={() => navigate('notifications')}
              title="Notifications"
              aria-label="Notifications"
            >
              <Bell size={16} />
              {unreadCount > 0 && <span className="circle-dot">{unreadCount}</span>}
            </button>
            <div className="user-chip" title={`${user.fullName} (${user.role})`}>
              <span className="avatar-circle">{getInitials(user.fullName)}</span>
              <div className="user-chip-text" style={{ lineHeight: 1.2 }}>
                <div style={{ fontSize: 12.5, fontWeight: 700 }}>{user.fullName}</div>
                <div style={{ fontSize: 10.5, color: 'var(--text-muted)', textTransform: 'uppercase' }}>{user.role}</div>
              </div>
            </div>
            <button
              className="circle-btn"
              onClick={handleLogout}
              title="Sign Out"
              aria-label="Sign Out"
            >
              <LogOut size={15} />
            </button>
          </div>
        </header>

        {/* Mobile / Tablet Drawer */}
        <div className={`mobile-drawer-backdrop ${drawerOpen ? 'open' : ''}`} onClick={() => setDrawerOpen(false)} />
        <aside className={`mobile-drawer ${drawerOpen ? 'open' : ''}`}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
            <div className="brand-pill"><img src="/crm/koncept-logo.png" alt="Koncept Philosophy" /></div>
            <button className="circle-btn sm" onClick={() => setDrawerOpen(false)}><X size={15} /></button>
          </div>
          {[...topNavItems, { id: 'ai', label: 'AI Assistant', icon: Bot }, { id: 'notifications', label: 'Notifications', icon: Bell, badge: unreadCount }].map((it) => {
            const Icon = it.icon;
            const active = page === it.id;
            return (
              <button
                key={it.id}
                className={`top-nav-pill ${active ? 'active' : ''}`}
                style={{ justifyContent: 'flex-start', width: '100%' }}
                onClick={() => navigate(it.id)}
              >
                <Icon size={16} />
                <span>{it.label}</span>
                {it.badge > 0 && <span className="top-nav-badge" style={{ marginLeft: 'auto' }}>{it.badge}</span>}
              </button>
            );
          })}
          <div style={{ marginTop: 'auto', display: 'flex', gap: 8, paddingTop: 12, borderTop: '1px solid var(--border)' }}>
            <button className="btn btn-sm" style={{ flex: 1 }} onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')}>
              {theme === 'light' ? <Moon size={14} /> : <Sun size={14} />} Theme
            </button>
            <button className="btn btn-sm btn-danger" style={{ flex: 1 }} onClick={handleLogout}>
              <LogOut size={14} /> Sign Out
            </button>
          </div>
        </aside>

        {/* Main Workspace Body */}
        <div className="workspace-body">
          <aside className="icon-rail" aria-label="Quick module dock">
            <div className="rail-group">
              {railItems.map((it) => {
                const Icon = it.icon;
                const active = page === it.id || (page === 'client-profile' && it.id === 'clients');
                return (
                  <button
                    key={it.id}
                    className={`rail-btn ${active ? 'active' : ''}`}
                    title={it.label}
                    aria-label={it.label}
                    onClick={() => navigate(it.id)}
                  >
                    <Icon size={17} />
                  </button>
                );
              })}
            </div>

            <div className="theme-pill" role="group" aria-label="Theme switch">
              <button
                className={theme === 'dark' ? 'active' : ''}
                onClick={() => setTheme('dark')}
                title="Dark mode"
                aria-label="Dark mode"
              >
                <Moon size={15} />
              </button>
              <button
                className={theme === 'light' ? 'active' : ''}
                onClick={() => setTheme('light')}
                title="Light mode"
                aria-label="Light mode"
              >
                <Sun size={15} />
              </button>
            </div>
          </aside>

          <main className="main-stage">
            <div className="page-hero-bar">
              <div className="page-hero-title">
                <h1>{pageTitles[page] || 'CRM'}</h1>
                <p>Koncept Philosophy · AMFI Registered Mutual Fund Distributor (ARN-356395)</p>
              </div>
            </div>

            {page === 'dashboard' &&
              (user.role === 'admin' ? (
                <AdminDashboard onNavigate={navigate} />
              ) : (
                <StaffDashboard onNavigate={navigate} />
              ))}
            {page === 'productivity' && <ProductivityPage onNavigate={navigate} onOpen360={open360} />}
            {page === 'clients' && <ClientsPage user={user} onOpenClient={openClient} onOpen360={open360} />}
            {page === 'applications' && <ApplicationsPage user={user} onOpen360={open360} />}
            {page === 'activities' && <ActivitiesPage user={user} onOpen360={open360} />}
            {page === 'client360' && (
              <Client360Page
                initialClientId={selectedClientId}
                onOpenFullProfile={openClient}
              />
            )}
            {page === 'client-profile' && selectedClientId && (
              <ClientProfilePage
                clientId={selectedClientId}
                user={user}
                onBack={() => navigate('clients')}
                onOpenClient={openClient}
              />
            )}
            {page === 'sips' && <SipsPage user={user} onOpenClient={openClient} />}
            {page === 'tasks' && <TasksPage user={user} onOpenClient={openClient} onChanged={refreshNotifications} />}
            {page === 'followups' && <FollowUpsPage user={user} onOpenClient={openClient} />}
            {page === 'portfolio' && <PortfolioPage onOpenClient={openClient} />}
            {page === 'leads' && <LeadsPage user={user} onOpenClient={openClient} />}
            {page === 'staff' && user.role === 'admin' && <StaffPage user={user} />}
            {page === 'notifications' && <NotificationsPage user={user} onChanged={refreshNotifications} />}
            {page === 'reports' && <ReportsPage user={user} />}
            {page === 'ai' && <AiAssistantPage />}
            {page === 'settings' && user.role === 'admin' && <AdminSettingsPage />}
          </main>
        </div>
      </div>
    </div>
  );
}
