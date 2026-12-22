import { Fragment, memo, useCallback, useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react'
import toast from 'react-hot-toast'
import { Link, NavLink, Navigate, useLocation, useNavigate } from 'react-router-dom'
import { summarizeIssue } from './issueSummary.js'
import TrafficCheckPage from './TrafficCheckPage.jsx'
import './App.css'
import './SiteCheckPage.css'
import './NavbarPremium.css'
import './SiteCheckPremium.css'
import './DomainHostingPremium.css'

const APP_ROUTES = {
  siteCheck: '/',
  domainHosting: '/domain-hosting-check',
  traffic: '/traffic-check'
}

const SHARED_INVENTORY_DELETE_NOTE = 'Website deletes are shared: deleting from either Site Check or Domain & Hosting removes the same website(s) from both pages.'

const API_BASE_URL = import.meta.env.DEV ? '' : (import.meta.env.VITE_API_URL || '').replace(/\/$/, '')
const apiUrl = (path) => `${API_BASE_URL}/api${path}`
const notifyError = (message) => toast.error(message, { id: 'app-error', duration: 5000 })
const notifySuccess = (message) => {
  toast.dismiss('app-error')
  toast.success(message)
}

function tokenExpiry(token) {
  try {
    const payload = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')))
    return typeof payload.exp === 'number' ? payload.exp * 1000 : null
  } catch {
    return null
  }
}

// The checks that can be paused one by one. Keys match the server (check-options.js).
const PAUSABLE_CHECKS = [
  { key: 'homepage', label: 'Homepage check', description: 'Homepage opens, returns a good HTTP status, SSL is valid and the page is not blank.' },
  { key: 'loadTime', label: 'Homepage loading time', description: 'Slow homepage and homepage timeout warnings.' },
  { key: 'news', label: 'News check', description: 'News / blog menu link on desktop and mobile.' },
  { key: 'contact', label: 'Contact check', description: 'Contact menu link on desktop and mobile.' }
]

// Paused checks of a website, with the reason that was saved when each one was paused.
function pausedChecksOf(website) {
  return PAUSABLE_CHECKS.filter((item) => website?.pausedChecks?.[item.key]?.paused).map((item) => ({ ...item, reason: website.pausedChecks[item.key].reason || '', pausedAt: website.pausedChecks[item.key].pausedAt }))
}

function resultLabel(status) {
  if (status === 'paused') return 'Paused'
  if (status === 'working') return 'OK'
  if (status === 'missing') return 'Missing'
  if (status === 'skipped') return 'Skipped'
  if (status === 'error') return 'Error'
  return 'Not checked'
}

function CheckResult({ label, result, pauseReason }) {
  const status = result?.status || 'pending'

  return <div className="check-result">
    <div className="check-result-heading">
      <strong>{label}</strong>
      <span className={`result-status ${status}`}>{resultLabel(status)}</span>
    </div>
    {status === 'paused' && <small>{pauseReason ? `Reason: ${pauseReason}` : 'Paused by you.'}</small>}
    {result?.statusCode != null && <small>HTTP {result.statusCode}</small>}
    {result?.error && <small className="result-error">{summarizeIssue(result.error).replace(/^Website:\s*/, '')}</small>}
    {result?.url && <a href={result.url} target="_blank" rel="noreferrer" title="Open the link that was checked in a new tab">Open checked link</a>}
  </div>
}

function HomepageResult({ check, homepageStatus, website }) {
  const paused = new Set(check.pausedChecks || [])
  const reasonOf = (key) => website?.pausedChecks?.[key]?.reason
  const homepagePaused = paused.has('homepage')
  return <div className="check-result">
    <div className="check-result-heading"><strong>Homepage</strong><span className={`result-status ${homepagePaused && !check.homepage?.suspended ? 'paused' : homepageStatus}`}>{homepagePaused && !check.homepage?.suspended ? 'Paused' : check.homepage?.suspended ? 'Suspended' : check.homepage?.statusCode ? `HTTP ${check.homepage.statusCode}` : 'Unavailable'}</span></div>
    <small>Load: {paused.has('loadTime') ? 'Paused' : check.homepage?.loadTimeMs != null ? `${check.homepage.loadTimeMs} ms` : 'Not measured'}</small>
    <small>SSL: {homepagePaused ? 'Paused' : check.homepage?.sslValid === true ? 'Valid' : check.homepage?.sslValid === false ? 'Invalid' : 'Unknown'}</small>
    <small>Content: {homepagePaused ? 'Paused' : check.homepage?.blank === true ? 'Possibly blank' : check.homepage?.blank === false ? 'Present' : 'Unknown'}</small>
    {check.homepage?.suspended && <small className="result-error">Account suspended</small>}
    {check.homepage?.verificationRequired && <small className="result-error">Browser verification blocked navigation checks</small>}
    {homepagePaused && reasonOf('homepage') && <small>Homepage check paused: {reasonOf('homepage')}</small>}
    {paused.has('loadTime') && reasonOf('loadTime') && <small>Loading time paused: {reasonOf('loadTime')}</small>}
  </div>
}

// Lists the checks paused for a website with their reasons, and opens the "manage checks" dialog.
function PausedChecksNote({ website, onManage }) {
  const paused = pausedChecksOf(website)
  if (!paused.length || !website.active) return null
  return <div className="paused-checks-note">
    <div className="paused-checks-note-head"><strong>{paused.length === 1 ? '1 check paused' : `${paused.length} checks paused`}</strong><button type="button" title={`Change which checks are paused for ${website.name}`} onClick={() => onManage(website)}>Manage checks</button></div>
    <ul>{paused.map(({ key, label, reason, pausedAt }) => <li key={key}><span>{label}</span><em>{reason || 'No reason recorded'}</em>{pausedAt && <small>Since {new Date(pausedAt).toLocaleDateString()}</small>}</li>)}</ul>
  </div>
}

const stripLabels = { ok: 'OK', bad: 'Failed', warn: 'Warning', skip: 'Skipped', pause: 'Paused', none: 'Not checked' }

function stripState(status) {
  if (status === 'working') return 'ok'
  if (status === 'missing' || status === 'error') return 'bad'
  if (status === 'warning') return 'warn'
  if (status === 'skipped') return 'skip'
  if (status === 'paused') return 'pause'
  return 'none'
}

function CheckStrip({ check, homepageStatus }) {
  const segments = [
    ['Homepage', check?.pausedChecks?.includes('homepage') ? 'paused' : check ? homepageStatus : undefined],
    ['Desktop contact', check?.desktop?.contact?.status],
    ['Desktop news', check?.desktop?.news?.status],
    ['Mobile contact', check?.mobile?.contact?.status],
    ['Mobile news', check?.mobile?.news?.status]
  ].map(([label, status]) => ({ label, state: stripState(status) }))

  return <span className="check-strip" role="img" aria-label={`Checks: ${segments.map(({ label, state }) => `${label} ${stripLabels[state]}`).join(', ')}`}>
    {segments.map(({ label, state }) => <span className={`strip-segment ${state}`} title={`${label}: ${stripLabels[state]}`} key={label} />)}
  </span>
}

const websiteResultStatus = (website) => !website.active ? 'paused' : website.currentCheck?.status || website.lastCheck?.status || 'not-checked'

function summarizeResults(websites) {
  let healthy = 0, issues = 0, unchecked = 0, cancelled = 0
  for (const website of websites) {
    const status = websiteResultStatus(website)
    const check = website.active ? website.lastCheck : null
    if (status === 'healthy') healthy += 1
    if (['warning', 'critical'].includes(status) || (check?.issues?.length || 0) > 0) issues += 1
    if (status === 'not-checked') unchecked += 1
    if (status === 'cancelled') cancelled += 1
  }
  return { healthy, issues, unchecked, cancelled }
}

function ThemeIcon({ theme }) {
  return theme === 'dark'
    ? <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.93 4.93l1.42 1.42M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.42-1.42M17.66 6.34l1.41-1.41" /></svg>
    : <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20.4 15.3A9 9 0 0 1 8.7 3.6 9 9 0 1 0 20.4 15.3Z" /></svg>
}

function GoogleConnectButton({ status, busy, onClick }) {
  const connected = Boolean(status?.connected)
  return <button
    type="button"
    className="google-connect-button"
    title={connected
      ? `Connected as ${status.email}. Click to select a Google account for all Google features.`
      : 'Connect a Google account for Sheets, Analytics, and Search Console.'}
    onClick={onClick}
    disabled={busy || !status?.configured}
    aria-busy={busy}
  >
    {busy ? 'Opening Google…' : connected ? 'Change Google account' : 'Connect Google'}
  </button>
}

function GoogleAccountConnectButton({ status, busy, onClick }) {
  if (!status || status.connected) return null
  return <button
    type="button"
    className="google-account-connect"
    title={status.configured ? 'Connect a Google account for Analytics, Search Console, and Sheets.' : 'Google sign-in is not configured on the server.'}
    onClick={onClick}
    disabled={busy || !status.configured}
    aria-busy={busy}
  >
    {busy ? 'Connecting…' : 'Connect account'}
  </button>
}

const NAV_ICONS = {
  siteCheck: <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 12h4l2.5-6 4 12 2.5-6H21" /></svg>,
  domainHosting: <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c2.6 2.7 3.9 5.7 3.9 9s-1.3 6.3-3.9 9c-2.6-2.7-3.9-5.7-3.9-9S9.4 5.7 12 3Z" /></svg>,
  traffic: <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2" /></svg>
}

function SectionNavigation({ onNavigate }) {
  return <nav className="top-nav" aria-label="Sections">
    <NavLink to={APP_ROUTES.siteCheck} title="Check site health" onClick={onNavigate}>{NAV_ICONS.siteCheck}<span>Site Check</span></NavLink>
    <NavLink to={APP_ROUTES.domainHosting} title="View domains and hosting" onClick={onNavigate}>{NAV_ICONS.domainHosting}<span>Domain &amp; Hosting</span></NavLink>
    <NavLink to={APP_ROUTES.traffic} title="View traffic reports" onClick={onNavigate}>{NAV_ICONS.traffic}<span>Traffic Check</span></NavLink>
  </nav>
}

function matchesProgressFilter(website, filter, count) {
  if (!filter) return true
  if (filter === 'paused') return !website.active
  if (!count || !website.active) return false
  const status = website.currentCheck?.status
  if (filter === 'checking') return status === 'processing'
  if (filter === 'queued') return status === 'pending'
  return !status
}

const issueCategories = ['Homepage load time', 'Homepage availability', 'News', 'Contact']

function issueCategory(issue) {
  if (issue.startsWith('Main website is slow') || issue.startsWith('Main website took longer')) return 'Homepage load time'
  if (issue.startsWith('Main website')) return 'Homepage availability'
  if (/^(Desktop|Mobile) News:/.test(issue)) return 'News'
  if (/^(Desktop|Mobile) Contact:/.test(issue)) return 'Contact'
  return null
}

function matchesResultsFilter(website, summaryFilter, issueFilter) {
  const check = website.active ? website.lastCheck : null
  const issues = check?.issues || []
  if (issueFilter) return issues.some((issue) => issueCategory(issue) === issueFilter)
  const status = websiteResultStatus(website)
  if (summaryFilter === 'healthy') return status === 'healthy'
  if (summaryFilter === 'issues') return ['warning', 'critical'].includes(status) || issues.length > 0
  if (summaryFilter === 'not-checked') return status === 'not-checked'
  if (summaryFilter === 'cancelled') return status === 'cancelled'
  return true
}

const CheckSummary = memo(function CheckSummary({ websites, summaryFilter, setSummaryFilter, issueFilter, setIssueFilter, onIssueFilterChange, issueSpreadsheetUrl, issueSheetSyncingCategory, onOpenIssueSheetSetup }) {
  const rows = websites.map((website) => {
    const check = website.active ? website.lastCheck : null
    const status = websiteResultStatus(website)
    return { website, check, status, issues: check?.issues || [] }
  })
  const issueRows = rows.filter(({ status, issues }) => ['warning', 'critical'].includes(status) || issues.length > 0)
  const categoryCounts = new Map(issueCategories.map((category) => [
    category,
    rows.filter(({ issues }) => issues.some((issue) => issueCategory(issue) === category)).length
  ]))
  const healthyCount = rows.filter(({ status }) => status === 'healthy').length
  const issueCount = issueRows.length
  const uncheckedCount = rows.filter(({ status }) => status === 'not-checked').length
  const cancelledCount = rows.filter(({ status }) => status === 'cancelled').length
  // Not checked / Cancelled buttons only appear while such websites exist (or while their filter is on, so it can be switched off).
  const summaryButtons = [
    { key: 'healthy', label: 'Healthy', count: healthyCount, className: '' },
    { key: 'issues', label: 'Needs attention', count: issueCount, className: issueCount ? 'has-issues' : '' },
    { key: 'not-checked', label: 'Not checked', count: uncheckedCount, className: '', optional: true },
    { key: 'cancelled', label: 'Cancelled', count: cancelledCount, className: '', optional: true }
  ].filter((button) => !button.optional || button.count > 0 || summaryFilter === button.key)

  return <section className="results-report" id="check-results" aria-labelledby="results-title">
    <div className="sc-res-bar">
      <h2 id="results-title">Results</h2>
      <div className="results-summary" role="group" aria-label="Result summary filters">
        {summaryButtons.map((button) => <button type="button" key={button.key} data-kind={button.key} className={`${button.className ? `${button.className} ` : ''}${summaryFilter === button.key ? 'active' : ''}`} aria-pressed={summaryFilter === button.key} title={`Show ${button.label.toLowerCase()} websites; click again to clear this filter`} onClick={() => { setSummaryFilter((current) => current === button.key ? '' : button.key); setIssueFilter('') }}>
          <i aria-hidden="true" /><span>{button.label}</span><strong>{button.count}</strong>
        </button>)}
      </div>
      <div className="fleet-bar" role="img" aria-label={`${healthyCount} healthy, ${issueCount} need attention, ${Math.max(0, rows.length - healthyCount - issueCount)} other`}>
        <span className="ok" style={{ flexGrow: healthyCount }} />
        <span className="bad" style={{ flexGrow: issueCount }} />
        <span className="none" style={{ flexGrow: Math.max(0, rows.length - healthyCount - issueCount) }} />
      </div>
      <div className="issue-filter-control">
        <select value={issueFilter} onChange={(event) => { setSummaryFilter(''); onIssueFilterChange(event.target.value) }} aria-label="Filter websites by issue type" title="Filter results to a specific type of issue">
          <option value="">All results ({rows.length})</option>
          {issueCategories.map((category) => <option value={category} key={category}>{category} ({categoryCounts.get(category)})</option>)}
        </select>
        {issueFilter && (issueSpreadsheetUrl
          ? <a className="google-sheet-link-button" href={issueSpreadsheetUrl} target="_blank" rel="noreferrer" title="Open the independent Site Check Issues spreadsheet">{issueSheetSyncingCategory === issueFilter ? 'Syncing…' : 'Open issue sheet'}</a>
          : <button className="google-sheet-link-button" type="button" onClick={onOpenIssueSheetSetup} title="Open the setup panel for a separate issue spreadsheet">Set up issue sheet</button>)}
      </div>
    </div>
  </section>
})

function displayDate(value) {
  if (!value || !Number.isFinite(Date.parse(value))) return 'Not available'
  return new Date(value).toLocaleString()
}

function domainStatusLabel(status) {
  if (status === 'processing') return 'Checking'
  if (status === 'pending') return 'Queued'
  if (status === 'failed') return 'Lookup failed'
  if (status === 'cancelled') return 'Cancelled'
  if (status === 'completed') return 'Updated'
  return 'Not checked'
}

function DomainCheckSummary({ website, onOpen }) {
  const domain = website.domainHosting || {}
  const result = domain.result
  const expiry = result?.daysUntilExpiry
  const expiryTone = typeof expiry !== 'number' ? 'neutral' : expiry < 8 ? 'bad' : expiry < 31 ? 'warn' : 'ok'
  return <section className="domain-check-summary" aria-label={`${website.name} domain and hosting status`}>
    <div className="domain-check-summary-head">
      <strong>Domain &amp; Hosting</strong>
      <span className={`domain-state ${domain.status || 'not-checked'}`}>{domainStatusLabel(domain.status)}</span>
      {domain.checkedAt && <span className="domain-checked-at">Updated {displayDate(domain.checkedAt)}</span>}
      <button type="button" className="domain-open-link" title={`Open domain and hosting details for ${website.name}`} onClick={() => onOpen(website._id)}>View details</button>
    </div>
    <div className="domain-check-summary-values">
      <span><small>Expiry</small><b className={expiryTone}>{result?.expiresAt ? `${displayDate(result.expiresAt)}${typeof expiry === 'number' ? ` (${expiry} days)` : ''}` : 'Unavailable'}</b></span>
      <span><small>Visible network</small><b>{result?.hosting?.provider || 'Unavailable'}</b></span>
      <span><small>Country</small><b>{result?.hosting?.country || 'Unavailable'}</b></span>
    </div>
    {domain.error && <p className="domain-error">{domain.error}</p>}
  </section>
}

function domainFindings(result) {
  const findings = []
  const add = (level, title, detail) => findings.push({ level, title, detail })
  if (typeof result.daysUntilExpiry === 'number') {
    if (result.daysUntilExpiry <= 0) add('critical', 'Domain expired', 'Check the registrar and renew it immediately.')
    else if (result.daysUntilExpiry <= 7) add('critical', 'Domain renewal due soon', `Expires in ${result.daysUntilExpiry} days.`)
    else if (result.daysUntilExpiry <= 30) add('warning', 'Domain renewal coming up', `Expires in ${result.daysUntilExpiry} days.`)
  }
  if (result.ssl) {
    if (result.ssl.hostnameMatches === false) add('critical', 'SSL name mismatch', 'The certificate does not cover this website hostname.')
    if (!result.ssl.authorized) add('critical', 'SSL certificate is not trusted', result.ssl.authorizationError || 'The certificate chain could not be verified.')
    if (typeof result.ssl.daysRemaining === 'number' && result.ssl.daysRemaining <= 30) {
      add(result.ssl.daysRemaining <= 0 ? 'critical' : 'warning', 'SSL certificate expiry', result.ssl.daysRemaining <= 0 ? 'The certificate has expired.' : `Expires in ${result.ssl.daysRemaining} days.`)
    }
  }
  if (result.dns && !result.dns.spf) add('warning', 'SPF record not found', 'Email-sending servers may not be explicitly authorized.')
  else if (typeof result.dns?.spfValid === 'boolean' && !result.dns.spfValid) add('warning', 'SPF records need review', result.dns.spfIssues?.join(' ') || 'A domain should publish exactly one valid SPF record.')
  if (result.dns?.dmarc && !result.dns.dmarc.valid) add('warning', 'DMARC record not found or invalid', result.dns.dmarc.recordCount > 1 ? 'Only one DMARC record should be published and its policy must be none, quarantine, or reject.' : 'Publish a valid DMARC policy to help protect email from spoofing.')
  else if (result.dns?.dmarc?.policy === 'none') add('warning', 'DMARC is monitoring only', 'The policy is p=none and does not ask receivers to quarantine or reject failing mail.')
  if (result.dns?.dkim && !result.dns.dkim.discoveredSelectors?.length) add('info', 'DKIM selector not detected', 'No record was found for the common selectors checked; your mail provider may use a different selector.')
  const mailExchangerProblems = result.dns?.mailExchangers?.filter((mx) => mx.exchange !== '.' && mx.reachable === false) || []
  if (mailExchangerProblems.length) add('warning', 'Mail exchanger host did not resolve', mailExchangerProblems.map((mx) => mx.exchange).join(', '))
  if (result.dns?.dnssec && !result.dns.dnssec.enabled) add('info', 'DNSSEC is not published', 'Consider enabling DNSSEC at the registrar and DNS provider.')
  if (result.dns?.caa && !result.dns.caa.length) add('info', 'CAA records not found', 'CAA can restrict which certificate authorities may issue certificates for this domain.')
  if (result.http?.statusCode && !result.http.redirectsToHttps) add('warning', 'HTTP does not redirect to HTTPS', 'Visitors may be able to reach the site without encrypted transport.')
  if (result.https?.statusCode && !result.https.hsts) add('info', 'HSTS header not found', 'Consider enabling Strict-Transport-Security after confirming HTTPS works correctly.')
  return findings
}

function domainSslStatus(result) {
  const ssl = result?.ssl
  if (!ssl) return { label: 'Not checked', tone: 'neutral' }
  if (ssl.authorized === false || ssl.hostnameMatches === false || (typeof ssl.daysRemaining === 'number' && ssl.daysRemaining <= 0)) {
    return { label: 'Untrusted', tone: 'bad' }
  }
  if (typeof ssl.daysRemaining === 'number' && ssl.daysRemaining <= 30) {
    return { label: `Expires in ${ssl.daysRemaining}d`, tone: 'warn' }
  }
  if (ssl.authorized === true && ssl.hostnameMatches === true) return { label: 'Trusted', tone: 'ok' }
  return { label: 'Review', tone: 'neutral' }
}

function DomainHostingReport({ websites, loading, run, running, cancelingRun, workerOnline, onRunAll, onCancelRun, onOpenSite, selectedWebsiteId, selectedIds, selectionMode, onToggleSelectionMode, onToggleMark, onSelectVisible, onDeleteSelected, onDeleteAll, deleting, selectedDeleteBusy, allDeleteBusy, onOpenActions, openSiteMenuId, closeWebsiteActions }) {
  const [filter, setFilter] = useState('')
  const searchInputRef = useRef(null)
  const [expandedId, setExpandedId] = useState(selectedWebsiteId || null)
  const filtered = websites.filter((website) => `${website.name} ${website.url} ${website.domainHosting?.result?.domain || ''}`.toLowerCase().includes(filter.trim().toLowerCase()))
  const selectedSet = new Set(selectedIds)
  const allFilteredSelected = filtered.length > 0 && filtered.every((website) => selectedSet.has(website._id))
  const progressPercent = run?.total ? Math.floor((run.completed / run.total) * 100) : 0
  const buttonLabel = running ? 'Checking domains...' : !workerOnline ? 'Worker offline' : 'Run all domain checks'
  const updatedCount = websites.filter((website) => website.domainHosting?.status === 'completed').length
  const renewalAlertCount = websites.filter((website) => typeof website.domainHosting?.result?.daysUntilExpiry === 'number' && website.domainHosting.result.daysUntilExpiry <= 30).length
  const attentionCount = websites.filter((website) => {
    const domain = website.domainHosting || {}
    return domain.status === 'failed' || Boolean(domain.result && domainFindings(domain.result).some(({ level }) => level === 'critical' || level === 'warning'))
  }).length

  return <section className="domain-report" aria-labelledby="domain-report-title">
    <div className="dh-overview" aria-label="Domain and hosting overview">
      <div className="dh-overview-top">
        <div className="dh-overview-title">
          <span className="dh-overview-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c2.6 2.7 3.9 5.7 3.9 9s-1.3 6.3-3.9 9c-2.6-2.7-3.9-5.7-3.9-9S9.4 5.7 12 3Z" /></svg></span>
          <div>
            <h2 id="domain-report-title">Domain &amp; Hosting</h2>
            <p>Registration, DNS, visible network and SSL details for your websites.</p>
            <small>Provider and country describe the public IP network; a CDN may hide the origin host.</small>
          </div>
        </div>
        <div className="dh-kpis" role="group" aria-label="Domain and hosting totals">
          <div><strong>{websites.length}</strong><span>Tracked</span></div>
          <div className="is-updated"><strong>{updatedCount}</strong><span>Updated</span></div>
          <div className="is-warning"><strong>{renewalAlertCount}</strong><span>Renewal alerts</span></div>
          <div className={attentionCount ? 'is-failed' : 'is-updated'} title="Includes failed lookups and domain, DNS, or SSL findings to review"><strong>{attentionCount}</strong><span>Needs attention</span></div>
        </div>
        <div className="dh-overview-actions">
          <button className="dh-run-button" type="button" onClick={onRunAll} disabled={running || !workerOnline || websites.length === 0} title={!workerOnline ? 'Start the persistent worker to run domain checks' : 'Look up domain registration, DNS, hosting and SSL details'} aria-busy={running}>
            {running && <span className="button-spinner" aria-hidden="true" />}{buttonLabel}
          </button>
        </div>
      </div>
      {!workerOnline && <p className="dh-worker-help">The persistent worker is offline. Domain checks need the worker to run.</p>}
      <div className="dh-run-progress" role={run?.status === 'running' ? 'status' : undefined}>
        <div className="dh-run-progress-head">
          <strong>{!run ? 'Ready for domain checks' : run.status === 'running' ? 'Domain checks running' : run.status === 'cancelled' ? 'Domain checks cancelled' : 'Last domain check complete'}</strong>
          <span>{run ? `${run.completed || 0} of ${run.total || 0} ${run.scope === 'selected' ? 'selected ' : ''}sites checked${run.failed ? ` · ${run.failed} failed` : ''}` : 'Run domain checks to look up your websites.'}</span>
          <b>{progressPercent}%</b>
          {run?.status === 'running' && <button className="dh-cancel-button" type="button" title="Stop the current domain and hosting check run" onClick={onCancelRun} disabled={cancelingRun} aria-busy={cancelingRun}>{cancelingRun && <span className="button-spinner" aria-hidden="true" />}{cancelingRun ? 'Cancelling...' : 'Cancel domain checks'}</button>}
        </div>
        <div className="dh-progress-track" role="progressbar" aria-label="Domain check progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow={progressPercent}><span style={{ width: `${progressPercent}%` }} /></div>
      </div>
    </div>
    <div className="section-heading domain-section-heading" id="domain-websites-list">
      <div>
        <h2>Websites</h2>
        <p className="muted">{filtered.length} of {websites.length} {websites.length === 1 ? 'site' : 'sites'}{filter ? ' match your search' : ' in your inventory'}</p>
      </div>
      <div className="site-list-search-actions domain-search-actions">
        <div className="search-field">
          <input ref={searchInputRef} className="search" type="search" value={filter} onChange={(event) => setFilter(event.target.value)} placeholder="Search domains..." aria-label="Search websites by name, URL or domain" />
          {filter && <button className="search-clear" type="button" aria-label="Clear domain search" title="Clear the domain search" onClick={() => { setFilter(''); searchInputRef.current?.focus() }}>×</button>}
        </div>
        <button className="selection-mode-toggle" type="button" aria-pressed={selectionMode} title={selectionMode ? 'Finish selecting websites and clear the selection' : 'Select websites for bulk actions'} onClick={onToggleSelectionMode}>
          <SiteActionIcon name="tick" />{selectionMode ? 'Done' : 'Select'}
        </button>
      </div>
    </div>
    {selectionMode && <div className="website-actions domain-website-actions">
      <label className="select-all-control">
        <input className="site-select" type="checkbox" aria-label="Select all filtered domain sites" title="Select or deselect every domain currently shown" checked={allFilteredSelected} onChange={(event) => onSelectVisible(filtered.map((website) => website._id), event.target.checked)} disabled={loading || filtered.length === 0} />
        <span>Select all sites</span>
      </label>
      <button className="delete-button" type="button" title="Permanently remove the selected websites" onClick={onDeleteSelected} disabled={!selectedIds.length || deleting} aria-busy={selectedDeleteBusy}>
        {selectedDeleteBusy && <span className="button-spinner" aria-hidden="true" />}{selectedDeleteBusy ? 'Deleting...' : `Delete selected (${selectedIds.length})`}
      </button>
      <button className="delete-button" type="button" title="Permanently remove every website from the shared list" onClick={onDeleteAll} disabled={deleting} aria-busy={allDeleteBusy}>
        {allDeleteBusy && <span className="button-spinner" aria-hidden="true" />}{allDeleteBusy ? 'Deleting...' : 'Delete all'}
      </button>
    </div>}
    <div className={`domain-sites-list${selectionMode ? ' is-select-mode' : ''}`}>
      {loading ? <p className="results-empty-state">Loading domain and hosting results...</p> : filtered.map((website, index) => {
        const domain = website.domainHosting || {}
        const result = domain.result
        const status = domain.status || 'not-checked'
        const expiry = result?.daysUntilExpiry
        const expiryTone = typeof expiry !== 'number' ? 'neutral' : expiry < 8 ? 'bad' : expiry < 31 ? 'warn' : 'ok'
        const sslStatus = domainSslStatus(result)
        const expanded = expandedId === website._id
        const marked = selectedSet.has(website._id)
        const findings = result ? domainFindings(result) : []
        const needsAttention = status === 'failed' || findings.some(({ level }) => level === 'critical' || level === 'warning')
        const addressRecords = [...(result?.dns?.addressRecords?.ipv4 || []), ...(result?.dns?.addressRecords?.ipv6 || [])]
        return <article className={`domain-site-card${needsAttention ? ' has-issues' : ''}`} id={`domain-result-${website._id}`} key={website._id}>
          <div className={`domain-site-controls${selectionMode ? ' is-select-mode' : ''}`}>
            {selectionMode && <input className="site-select" type="checkbox" aria-label={`Select ${website.name} for domain check`} checked={marked} onChange={() => onToggleMark(website._id)} />}
            <button type="button" className="domain-site-summary" aria-expanded={expanded} onClick={() => setExpandedId((current) => current === website._id ? null : website._id)}>
            <span className="domain-site-number">{String(index + 1).padStart(2, '0')}</span>
            <span className="domain-site-identity"><strong>{website.name}</strong><small>{website.url}</small></span>
            <span className={`domain-state ${status}`}>{domainStatusLabel(status)}</span>
            <span className="domain-site-expiry"><small>Expiry</small><b className={expiryTone}>{result?.expiresAt ? `${displayDate(result.expiresAt)}${typeof expiry === 'number' ? ` · ${expiry} days` : ''}` : 'Unavailable'}</b></span>
            <span className="domain-site-provider"><small>Hosting · Country</small><b>{[result?.hosting?.provider, result?.hosting?.country].filter(Boolean).join(' · ') || 'Unavailable'}</b></span>
            <span className={`domain-site-ssl ${sslStatus.tone}`}><small>SSL</small><b>{sslStatus.label}</b></span>
            <span className="domain-site-caret" aria-hidden="true">{expanded ? '−' : '+'}</span>
            </button>
            <button className="site-menu-trigger domain-site-menu-trigger" type="button" data-site-menu-trigger={website._id} aria-label={`Actions for ${website.name}`} aria-haspopup="dialog" aria-expanded={openSiteMenuId === website._id} onClick={(event) => openSiteMenuId === website._id ? closeWebsiteActions() : onOpenActions(event, website._id)}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="5" r="1.8" /><circle cx="12" cy="12" r="1.8" /><circle cx="12" cy="19" r="1.8" /></svg>
            </button>
          </div>
          {expanded && <div className="domain-site-details">
            {domain.checkedAt && <p className="domain-detail-meta">Last checked {displayDate(domain.checkedAt)}</p>}
            {domain.error && <p className="domain-error">{domain.error}</p>}
            {result ? <div className="domain-detail-grid">
              <div><small>Domain</small><strong>{result.domain || result.hostname}</strong></div>
              <div><small>Registrar</small><strong>{result.registrar || 'Not publicly listed'}</strong></div>
              <div><small>Registered</small><strong>{displayDate(result.registeredAt)}</strong></div>
              <div><small>Expires</small><strong className={expiryTone}>{displayDate(result.expiresAt)}{typeof expiry === 'number' ? ` (${expiry} days)` : ''}</strong></div>
              <div><small>Registry status</small><strong>{result.registryStatuses?.join(', ') || 'Not publicly listed'}</strong></div>
              <div><small>Transfer lock</small><strong>{result.registryStatuses?.some((item) => /(?:client|server) transfer prohibited/i.test(item)) ? 'Registry reports transfer prohibited' : 'Not reported'}</strong></div>
              {result.registryLink && <div><small>Public registry record</small><strong><a href={result.registryLink} target="_blank" rel="noreferrer">Open RDAP record</a></strong></div>}
              <div><small>Network / provider</small><strong>{result.hosting?.provider || 'Not identified'}</strong></div>
              <div><small>Country</small><strong>{result.hosting?.country || 'Not identified'}</strong></div>
              <div><small>Network ID</small><strong>{result.hosting?.network || 'Not available'}</strong></div>
              <div><small>CDN / proxy signal</small><strong>{result.cdn ? result.cdn.likely ? `Possible (${result.cdn.evidence.join(', ')})` : 'No common provider signature found' : 'Not checked'}</strong></div>
              <div><small>Visible IP addresses and TTL</small><strong>{addressRecords.map(({ address, ttl }) => `${address}${Number.isFinite(ttl) ? ` (TTL ${ttl}s)` : ''}`).join(', ') || 'Not found'}</strong></div>
              <div><small>CNAME records</small><strong>{result.dns?.cname ? result.dns.cname.join(', ') || 'Not found' : 'Not checked'}</strong></div>
              <div><small>Nameservers</small><strong>{result.nameservers?.join(', ') || 'Not publicly listed'}</strong></div>
              <div><small>Mail exchangers and resolution</small><strong>{result.dns?.mailExchangers?.map((mx) => `${mx.exchange === '.' ? 'Null MX (email not accepted)' : `${mx.exchange} (priority ${mx.priority}; ${mx.reachable ? 'resolves to an IP' : mx.reachable === false ? 'no IP found' : 'not checked'})`}`).join(', ') || 'Not found'}</strong></div>
              <div><small>SPF record</small><strong>{result.dns?.spf ? `${result.dns.spf}${result.dns.spfValid === true ? ' (basic syntax passed; single record)' : result.dns.spfValid === false ? ` (${result.dns.spfRecordCount} records; review)` : ''}` : 'Not found'}</strong></div>
              <div><small>DMARC</small><strong>{result.dns?.dmarc ? result.dns.dmarc.record ? `${result.dns.dmarc.record} (policy: ${result.dns.dmarc.policy || 'invalid'})` : 'Not found or invalid' : 'Not checked'}</strong></div>
              <div><small>DKIM common selectors</small><strong>{result.dns?.dkim ? result.dns.dkim.discoveredSelectors?.join(', ') || `None found (${result.dns.dkim.checkedSelectors?.length || 0} common selectors checked)` : 'Not checked'}</strong></div>
              <div><small>DNSSEC</small><strong>{result.dns?.dnssec ? result.dns.dnssec.enabled ? `DS records published (${result.dns.dnssec.dsRecords.length}); ${result.dns.dnssec.validated ? 'resolver validation succeeded' : 'validation not confirmed'}` : 'No DS records found' : 'Not checked'}</strong></div>
              <div><small>CAA records</small><strong>{result.dns?.caa ? result.dns.caa.map((record) => [record.issue && `issue ${record.issue}`, record.issuewild && `issuewild ${record.issuewild}`, record.iodef && `iodef ${record.iodef}`].filter(Boolean).join('; ')).filter(Boolean).join(' | ') || 'Not found' : 'Not checked'}</strong></div>
              <div><small>SSL issuer</small><strong>{result.ssl?.issuer || 'Not available'}</strong></div>
              <div><small>SSL verification</small><strong>{result.ssl ? result.ssl.authorized ? 'Trusted' : `Untrusted${result.ssl.authorizationError ? ` (${result.ssl.authorizationError})` : ''}` : 'Not available'}</strong></div>
              <div><small>Hostname covered</small><strong>{result.ssl?.hostnameMatches === true ? 'Yes' : result.ssl?.hostnameMatches === false ? 'No' : 'Not checked'}</strong></div>
              <div><small>Certificate names (SAN)</small><strong>{result.ssl?.subjectAltNames || 'Not available'}</strong></div>
              <div><small>SSL valid from</small><strong>{displayDate(result.ssl?.validFrom)}</strong></div>
              <div><small>SSL expires</small><strong>{displayDate(result.ssl?.validTo)}{typeof result.ssl?.daysRemaining === 'number' ? ` (${result.ssl.daysRemaining} days)` : ''}</strong></div>
              <div><small>Certificate chain</small><strong>{result.ssl?.chainLength ? `${result.ssl.chainLength} certificate${result.ssl.chainLength === 1 ? '' : 's'} observed` : 'Not available'}</strong></div>
              <div><small>TLS protocol / cipher</small><strong>{[result.ssl?.protocol, result.ssl?.cipher].filter(Boolean).join(' / ') || 'Not available'}</strong></div>
              <div><small>HTTP to HTTPS redirect</small><strong>{result.http?.statusCode ? result.http.redirectsToHttps ? `Detected (HTTP ${result.http.statusCode})` : `Not detected (HTTP ${result.http.statusCode})` : 'Not available'}</strong></div>
              <div><small>HSTS</small><strong>{result.https?.hsts || 'Not detected'}</strong></div>
              <div><small>HSTS options</small><strong>{result.https?.hsts ? `max-age ${result.https.hstsMaxAge ?? 'unspecified'}${result.https.hstsIncludesSubdomains ? '; includes subdomains' : ''}${result.https.hstsPreload ? '; preload' : ''}` : 'Not available'}</strong></div>
            </div> : <p className="results-empty">{status === 'pending' || status === 'processing' ? 'This domain lookup is waiting for the worker.' : status === 'cancelled' ? 'This domain lookup was cancelled. Run domain checks again to retry.' : 'No domain lookup result yet. Run all domain checks to load public details.'}</p>}
            {findings.length > 0 && <section className="domain-findings" aria-label="Domain and hosting recommendations">
              <strong>Items to review</strong>
              <ul>{findings.map((finding) => <li className={`is-${finding.level}`} key={finding.title}><b>{finding.title}</b><span>{finding.detail}</span></li>)}</ul>
            </section>}
            {result?.warnings?.length > 0 && <ul className="domain-warnings">{result.warnings.map((warning) => <li key={warning}>{warning}</li>)}</ul>}
            {domain.history?.length > 0 && <section className="domain-history" aria-label="Recent domain and hosting changes">
              <strong>Recent lookup history</strong>
              <ol>{domain.history.slice().reverse().map((entry, historyIndex) => <li key={`${entry.checkedAt}-${historyIndex}`}>
                <time dateTime={entry.checkedAt}>{displayDate(entry.checkedAt)}</time>
                <span>{entry.changes?.length ? entry.changes.join(' · ') : 'No monitored changes detected.'}</span>
              </li>)}</ol>
            </section>}
            <button type="button" className="domain-open-link" onClick={() => onOpenSite(website._id)}>Show latest result in Site Check</button>
          </div>}
        </article>
      })}
      {!loading && filtered.length === 0 && <p className="results-empty-state">{websites.length ? 'No domains match this filter.' : 'No websites to check yet.'}</p>}
    </div>
  </section>
}

// Keep the same object for websites whose data did not change, so memoized rows skip re-rendering.
function reuseWebsites(previous, next) {
  const previousById = new Map(previous.map((website) => [website._id, website]))
  let changed = previous.length !== next.length
  const merged = next.map((website, position) => {
    const old = previousById.get(website._id)
    if (old && JSON.stringify(old) === JSON.stringify(website)) {
      if (previous[position] !== old) changed = true
      return old
    }
    changed = true
    return website
  })
  return changed ? merged : previous
}

const SiteRow = memo(function SiteRow({ website, index, selectionMode, selected, highlighted, expanded: isExpanded, menuOpen, deleting, busy, onToggleSelect, onToggleExpand, onOpenActions, onCloseActions, onOpenPaused, onManageChecks, onOpenDomainHosting, onOpenRepair }) {
  const check = website.active ? website.lastCheck : null
  const currentCheck = website.active ? website.currentCheck : null
  const issues = website.active ? check?.issues || [] : []
  const homepageIssue = issues.some((issue) => issue.startsWith('Main website'))
  const homepageCritical = check?.homepage?.suspended || !check?.homepage?.statusCode || check.homepage.statusCode >= 500 || check.homepage.sslValid === false
  const repairEligible = website.active && check?.status === 'critical' && issues.length > 0
  const homepageStatus = homepageIssue ? (homepageCritical ? 'error' : 'warning') : 'working'
  const rowStatus = !website.active ? 'paused' : currentCheck?.status || check?.status || 'not-checked'
  const rowStatusLabel = rowStatus === 'processing' ? 'Checking' : rowStatus === 'pending' ? 'Queued' : rowStatus === 'cancelled' ? 'Cancelled' : rowStatus === 'not-checked' ? 'Not checked' : rowStatus === 'paused' ? 'Paused' : rowStatus.charAt(0).toUpperCase() + rowStatus.slice(1)
  const rowStatusClass = rowStatus === 'processing' ? 'checking' : rowStatus === 'pending' ? 'queued' : rowStatus
  const rowPercent = website.active ? ['healthy', 'warning', 'critical'].includes(rowStatus) ? 100 : ['processing', 'cancelled'].includes(rowStatus) ? currentCheck?.progressPercent || 0 : 0 : 0
  const rowStage = !website.active ? 'Paused' : currentCheck?.progressStage || (rowPercent === 100 ? 'Complete' : rowStatus === 'not-checked' ? 'Not started' : rowStatusLabel)
  return <article className={`site-entry ${website.active && (check?.status === 'warning' || check?.status === 'critical') ? 'has-issues' : ''}${busy ? ' is-busy' : ''}${highlighted ? ' is-jump-highlight' : ''}`} key={website._id} id={`result-${website._id}`} aria-busy={busy ? true : undefined}>
    <div className={`site-row${selectionMode ? ' is-select-mode' : ''}`}>
      {selectionMode && <input className="site-select" type="checkbox" aria-label={`Select ${website.name}`} title={`Add ${website.name} to the selected websites`} checked={selected} onChange={() => onToggleSelect(website._id)} disabled={deleting || Boolean(busy)} />}
      <span className="site-number" aria-label={`Website ${index + 1}`}>{index + 1}</span>
      <span className={`status ${website.active ? 'active' : 'paused'}`}></span>
      <div className="site-info"><strong>{website.name}</strong><a href={website.url} target="_blank" rel="noreferrer" title={`Open ${website.url} in a new tab`}>{website.url}</a>
        {website.active && pausedChecksOf(website).length > 0 && <span className="paused-check-tags">{pausedChecksOf(website).map(({ key, label, reason }) => <button type="button" key={key} className="paused-check-tag" title={`${label} paused: ${reason || 'No reason recorded'}`} onClick={() => onManageChecks(website)}>{label.replace(' check', '')} paused</button>)}</span>}
        {repairEligible && <button type="button" className="repair-site-link" onClick={() => onOpenRepair(website)} title={`Review repair options for ${website.name}`}>Review repair</button>}
      </div>
      {busy ? <span className="badge busy" role="status"><span className="button-spinner" aria-hidden="true" />{busy}...</span> : rowStatus === 'paused' ? <button type="button" className="badge paused paused-badge-button" title={website.pauseReason || 'Monitoring paused'} onClick={() => onOpenPaused(website)}>{rowStatusLabel}</button> : <span className={`badge ${rowStatusClass}`}>{rowStatusLabel}</span>}
      <CheckStrip check={check} homepageStatus={homepageStatus} />
      {!website.active ? <span className="issue-count neutral">0 issues</span> : issues.length > 0 ? <span className="issue-count">{issues.length} {issues.length === 1 ? 'issue' : 'issues'}</span> : <span className="issue-count" aria-hidden="true" />}
      <button className="details-button" type="button" title={`${isExpanded ? 'Hide' : 'Show'} the latest check results for ${website.name}`} aria-expanded={isExpanded} aria-label={`${isExpanded ? 'Hide' : 'View'} results for ${website.name}`} onClick={() => onToggleExpand(website._id)}>{isExpanded ? 'Hide results' : 'View results'}</button>
      <div className="site-actions-menu">
        <button className="site-menu-trigger" type="button" title={`Open actions for ${website.name}`} data-site-menu-trigger={website._id} aria-label={`Actions for ${website.name}`} aria-haspopup="dialog" aria-expanded={menuOpen} disabled={Boolean(busy)} onClick={(event) => menuOpen ? onCloseActions() : onOpenActions(event, website._id)}>
          {busy ? <span className="button-spinner" aria-hidden="true" /> : <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="5" r="1.8" /><circle cx="12" cy="12" r="1.8" /><circle cx="12" cy="19" r="1.8" /></svg>}
        </button>
      </div>
    </div>
    <div className={`site-progress ${['processing', 'pending'].includes(rowStatus) ? 'is-active' : ''}`}>
      <div><span>{rowStage}</span><span>{rowPercent}%</span></div>
      <div className="site-progress-track" role="progressbar" aria-label={`${website.name} check progress`} aria-valuemin="0" aria-valuemax="100" aria-valuenow={rowPercent}>
        <span className={rowStatus === 'processing' ? 'in-progress' : ''} style={{ width: `${rowPercent}%` }}></span>
      </div>
    </div>
    {isExpanded && <section className="check-details" aria-label={`${website.name} latest check results`}>
      <PausedChecksNote website={website} onManage={onManageChecks} />
      {!website.active ? <div className="pause-reason-card"><span>Pause reason</span><strong>{website.pauseReason || 'No reason recorded'}</strong>{website.pausedAt && <small>Paused {new Date(website.pausedAt).toLocaleString()}</small>}</div> : !check ? <p className="muted">No check has been run for this website yet.</p> : <>
        <div className="check-meta">{check.finishedAt ? `Checked ${new Date(check.finishedAt).toLocaleString()}` : 'Check is still running'}</div>
        <div className="check-grid">
          <HomepageResult check={check} homepageStatus={homepageStatus} website={website} />
          <CheckResult label="Desktop Contact" result={check.desktop?.contact} pauseReason={website.pausedChecks?.contact?.reason} />
          <CheckResult label="Desktop News" result={check.desktop?.news} pauseReason={website.pausedChecks?.news?.reason} />
          <CheckResult label="Mobile Contact" result={check.mobile?.contact} pauseReason={website.pausedChecks?.contact?.reason} />
          <CheckResult label="Mobile News" result={check.mobile?.news} pauseReason={website.pausedChecks?.news?.reason} />
        </div>
        <div className="issue-list">
          <strong>{issues.length ? 'Issues found' : 'No issues found'}</strong>
          {issues.length > 0 && <ul>{issues.map((issue, index) => <li key={`${index}-${issue}`}>{summarizeIssue(issue)}</li>)}</ul>}
        </div>
        {check.screenshots?.length > 0 && <div className="screenshot-links">{check.screenshots.map((image) => <a href={image} target="_blank" rel="noreferrer" title="Open this screenshot in a new tab" key={image}>Open issue screenshot</a>)}</div>}
      </>}
      <DomainCheckSummary website={website} onOpen={onOpenDomainHosting} />
    </section>}
  </article>
})

function SiteListSkeleton() {
  return <div className="site-list-skeleton" role="status" aria-label="Loading websites">
    {Array.from({ length: 4 }, (_, index) => <div className="site-skeleton" key={index} aria-hidden="true">
      <span className="skeleton-block skeleton-dot" />
      <span className="skeleton-block skeleton-name" />
      <span className="skeleton-block skeleton-badge" />
      <span className="skeleton-block skeleton-line" />
    </div>)}
  </div>
}

function SiteActionIcon({ name }) {
  const icons = {
    open: <><path d="M14 4h6v6" /><path d="m20 4-9 9" /><path d="M18 13v6a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h6" /></>,
    check: <><path d="M20 7v5h-5" /><path d="M19 12a7 7 0 1 1-2-5" /></>,
    copy: <><rect x="8" y="8" width="12" height="12" rx="1" /><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3" /></>,
    pause: <><path d="M8 5v14M16 5v14" /></>,
    play: <path d="m8 5 11 7-11 7V5Z" />,
    tick: <path d="m5 12.5 4.5 4.5L19 7.5" />,
    info: <><circle cx="12" cy="12" r="9" /><path d="M12 11v5M12 8h.01" /></>,
    delete: <><path d="M4 7h16M10 11v6M14 11v6" /><path d="m6 7 1 13h10l1-13M9 7V4h6v3" /></>
  }

  return <svg className="site-action-icon" viewBox="0 0 24 24" aria-hidden="true">{icons[name]}</svg>
}

function ConfirmationDialog({ confirmation, onConfirm, onCancel }) {
  const cancelButtonRef = useRef(null)
  const confirmButtonRef = useRef(null)
  const cancel = useEffectEvent(() => onCancel())

  useEffect(() => {
    if (!confirmation) return undefined
    const previouslyFocused = document.activeElement
    const previousOverflow = document.body.style.overflow
    const previousHtmlOverflow = document.documentElement.style.overflow
    document.body.style.overflow = 'hidden'
    document.documentElement.style.overflow = 'hidden'
    cancelButtonRef.current?.focus()

    function handleKeyDown(event) {
      if (event.key === 'Escape') {
        event.preventDefault()
        cancel()
      }
      if (event.key === 'Tab') {
        const first = cancelButtonRef.current
        const last = confirmButtonRef.current
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault()
          last?.focus()
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault()
          first?.focus()
        }
      }
    }

    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('keydown', handleKeyDown)
      document.body.style.overflow = previousOverflow
      document.documentElement.style.overflow = previousHtmlOverflow
      if (previouslyFocused instanceof HTMLElement) previouslyFocused.focus()
    }
  }, [confirmation])

  if (!confirmation) return null

  return <div className="confirmation-backdrop" onMouseDown={(event) => {
    if (event.target === event.currentTarget) onCancel()
  }}>
    <section className="confirmation-dialog" role="alertdialog" aria-modal="true" aria-labelledby="confirmation-title" aria-describedby={confirmation.note ? 'confirmation-description confirmation-note' : 'confirmation-description'}>
      <div className={`confirmation-icon ${confirmation.danger ? 'danger' : ''}`} aria-hidden="true">{confirmation.danger ? '!' : '?'}</div>
      <h2 id="confirmation-title">{confirmation.title}</h2>
      <p id="confirmation-description">{confirmation.description}</p>
      {confirmation.note && <p className="confirmation-note" id="confirmation-note">{confirmation.note}</p>}
      <div className="confirmation-actions">
        <button className="confirmation-cancel" type="button" title="Close this prompt without making the change" ref={cancelButtonRef} onClick={onCancel}>Keep it</button>
        <button className={`confirmation-accept ${confirmation.danger ? 'danger' : ''}`} type="button" title={confirmation.description} ref={confirmButtonRef} onClick={onConfirm}>{confirmation.confirmLabel}</button>
      </div>
    </section>
  </div>
}

function PauseWebsiteDialog({ website, onCancel, onSubmit }) {
  const [reason, setReason] = useState('')
  const formRef = useRef(null)
  const textareaRef = useRef(null)
  // Effect events keep this effect from re-running (and stealing focus / closing the mobile keyboard) every time the dashboard polls.
  const cancel = useEffectEvent(() => onCancel())

  useEffect(() => {
    if (!website) return undefined
    const previouslyFocused = document.activeElement
    const previousOverflow = document.body.style.overflow
    const previousHtmlOverflow = document.documentElement.style.overflow
    document.body.style.overflow = 'hidden'
    document.documentElement.style.overflow = 'hidden'
    textareaRef.current?.focus({ preventScroll: true })
    function handleKeyDown(event) {
      if (event.key === 'Escape') {
        event.preventDefault()
        cancel()
      }
      if (event.key === 'Tab') {
        const focusable = formRef.current?.querySelectorAll('textarea:not(:disabled), button:not(:disabled)')
        if (!focusable?.length) return
        const first = focusable[0]
        const last = focusable[focusable.length - 1]
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault()
          last.focus()
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault()
          first.focus()
        }
      }
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('keydown', handleKeyDown)
      document.body.style.overflow = previousOverflow
      document.documentElement.style.overflow = previousHtmlOverflow
      if (previouslyFocused instanceof HTMLElement) previouslyFocused.focus({ preventScroll: true })
    }
  }, [website])

  if (!website) return null
  const trimmedReason = reason.trim()

  function submit(event) {
    event.preventDefault()
    if (!trimmedReason) return
    onSubmit(trimmedReason)
  }

  return <div className="confirmation-backdrop pause-dialog-backdrop" onMouseDown={(event) => {
    if (event.target === event.currentTarget) onCancel()
  }}>
    <form ref={formRef} className="confirmation-dialog pause-dialog" role="dialog" aria-modal="true" aria-labelledby="pause-title" aria-describedby="pause-description" onSubmit={submit}>
      <button className="pause-detail-close" type="button" title="Close without pausing this website" aria-label="Close pause dialog" onClick={onCancel}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
      </button>
      <div className="pause-dialog-icon" aria-hidden="true"><SiteActionIcon name="pause" /></div>
      <div className="pause-dialog-heading">
        <span>Pause monitoring</span>
        <h2 id="pause-title">{website.name}</h2>
      </div>
      <p id="pause-description">{website.url}</p>
      <p className="pause-dialog-note">Scheduled and manual checks stop for this website, and any queued or running check is removed. Its last result is kept until you resume it.</p>
      <label className="pause-reason-field" htmlFor="pause-reason">
        <span>Pause reason <b>Required</b></span>
        <textarea id="pause-reason" ref={textareaRef} value={reason} onChange={(event) => setReason(event.target.value)} onKeyDown={(event) => {
          if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) submit(event)
        }} rows="4" placeholder="Example: Temporarily unavailable while the redesign is being deployed" maxLength="300" />
        <small><span>{trimmedReason ? `${reason.length}/300` : 'Please write a reason'}</span></small>
      </label>
      <div className="confirmation-actions">
        <button className="confirmation-cancel" type="button" title="Close without pausing this website" onClick={onCancel}>Cancel</button>
        <button className="confirmation-accept" type="submit" title="Pause monitoring for this website" disabled={!trimmedReason}>Pause website</button>
      </div>
    </form>
  </div>
}

function RepairWorkspacePage({ website, loading, onBack, onRunCheck, request }) {
  const [connector, setConnector] = useState({ state: 'loading', configured: false, accounts: [], servers: [] })
  const [cpanelServerId, setCpanelServerId] = useState('')
  const [cpanelUsername, setCpanelUsername] = useState('')
  const [apiToken, setApiToken] = useState('')
  const [connectorBusy, setConnectorBusy] = useState(false)
  const [connectorError, setConnectorError] = useState('')
  useEffect(() => {
    let active = true
    request('/repair/connectors/status')
      .then(async (status) => {
          if (!status.configured) return { state: 'not-configured', configured: false, message: status.message, accounts: [], servers: [] }
          const result = await request('/repair/connectors')
          return { state: 'ready', configured: true, accounts: result.connectors, servers: status.servers }
      })
      .then((result) => {
        if (active) {
          setConnector(result)
          setCpanelServerId((current) => current || result.servers[0]?.id || '')
        }
      })
      .catch((error) => { if (active) setConnector({ state: 'error', configured: false, message: error.message, accounts: [], servers: [] }) })
    return () => { active = false }
  }, [request])

  async function addCpanelConnector(event) {
    event.preventDefault()
    setConnectorBusy(true)
    setConnectorError('')
    try {
        const result = await request('/repair/connectors', {
          method: 'POST',
          body: JSON.stringify({ serverId: cpanelServerId, username: cpanelUsername, apiToken })
        })
        setConnector((current) => ({
          ...current,
          accounts: [...current.accounts.filter((account) => account.serverId !== result.connector.serverId || account.username !== result.connector.username), result.connector]
            .sort((first, second) => first.serverId.localeCompare(second.serverId) || first.username.localeCompare(second.username))
        }))
        setCpanelUsername('')
        setApiToken('')
        notifySuccess(`cPanel account ${result.connector.username} connected.`)
    } catch (error) {
        setConnectorError(error.message)
    } finally {
        setConnectorBusy(false)
    }
  }

  async function removeCpanelConnector(serverId, username) {
    if (!window.confirm(`Remove the saved cPanel token for ${username}? You must also revoke the token in that cPanel account if it should no longer work.`)) return
    setConnectorBusy(true)
    setConnectorError('')
    try {
        await request(`/repair/connectors/${encodeURIComponent(serverId)}/${encodeURIComponent(username)}`, { method: 'DELETE' })
        setConnector((current) => ({ ...current, accounts: current.accounts.filter((account) => account.serverId !== serverId || account.username !== username) }))
        notifySuccess(`cPanel account ${username} disconnected.`)
    } catch (error) {
        setConnectorError(error.message)
    } finally {
        setConnectorBusy(false)
    }
  }

  if (loading) return <section className="repair-workspace-page"><p className="muted">Loading website details…</p></section>
  if (!website) return <section className="repair-workspace-page"><button className="repair-back-button" type="button" onClick={onBack}>Back to Site Check</button><h2>Website not found</h2><p className="muted">This website may have been removed. Return to Site Check and open a current issue.</p></section>
  const check = website.active ? website.lastCheck : null
  const issues = check?.issues || []
  const hostname = new URL(website.url).hostname.toLowerCase().replace(/^www\./, '')
  const matchedAccounts = connector.accounts.filter((account) => account.domains.some((domain) => domain.replace(/^www\./, '') === hostname))
  const matchedAccount = matchedAccounts.length === 1 ? matchedAccounts[0] : null
  const connectorLabel = connector.state === 'loading'
    ? 'Checking cPanel connectors…'
    : connector.state === 'ready'
        ? matchedAccount ? `cPanel account connected · ${matchedAccount.username} · ${matchedAccount.serverLabel}` : matchedAccounts.length > 1 ? 'Multiple matching cPanel accounts' : `${connector.accounts.length} cPanel accounts connected`
        : connector.state === 'error'
          ? 'cPanel connector setup error'
          : 'Server setup required'

  return <section className="repair-workspace-page" aria-labelledby="repair-workspace-title">
    <button className="repair-back-button" type="button" onClick={onBack}>Back to Site Check</button>
    <div className="repair-workspace-card">
      <div className="repair-access-heading">
        <div className="repair-access-icon" aria-hidden="true">!</div>
        <span className={`repair-access-status ${matchedAccount ? 'is-connected' : ''}`}>{connectorLabel}</span>
      </div>
      <h2 id="repair-workspace-title">Repair workspace</h2>
      <p className="repair-workspace-name">{website.name}</p>
      <p className="repair-access-url">{website.url}</p>
      <ol className="repair-steps" aria-label="Repair process">
        <li aria-current={matchedAccount ? undefined : 'step'}><span>1</span><strong>Connect</strong><small>{matchedAccount ? 'Complete' : 'Waiting'}</small></li>
        <li><span>2</span><strong>Diagnose</strong></li>
        <li><span>3</span><strong>Approve fix</strong></li>
        <li><span>4</span><strong>Verify</strong></li>
      </ol>
      <div className="repair-access-waiting" role="status">
        <strong>{matchedAccount ? 'Account connected; diagnosis is not enabled yet' : matchedAccounts.length > 1 ? 'Multiple accounts match this domain' : 'Diagnosis is waiting for the cPanel connection'}</strong>
        <p>Site Check found the issues below from outside the server. No cPanel logs have been read and this website has not been changed.</p>
      </div>
      <section className="repair-account-status" aria-labelledby="repair-account-title">
        <h3 id="repair-account-title">cPanel account mapping</h3>
        {matchedAccount
          ? <p>This site matches cPanel account <code>{matchedAccount.username}</code> on {matchedAccount.serverLabel} ({matchedAccount.mainDomain}).</p>
          : connector.state === 'ready'
            ? matchedAccounts.length > 1
              ? <p>This domain appears in multiple connected accounts. Review the matching accounts below before proceeding.</p>
              : <p>No connected cPanel account contains this website's domain. Add the token for the cPanel account that hosts it.</p>
            : connector.message
              ? <p>{connector.message}</p>
              : <p>Connect the existing cPanel account for this website below.</p>}
      </section>
      {connector.configured && <section className="repair-connector-setup" aria-labelledby="repair-connector-title">
        <h3 id="repair-connector-title">Connect an existing cPanel account</h3>
        <p>Select the WHM server that hosts the account. Add one token per cPanel account—not per domain. The app tests the token, reads that account's domain list, then stores the token encrypted on the API server.</p>
        <form onSubmit={addCpanelConnector}>
          <label>WHM server<select required value={cpanelServerId} onChange={(event) => setCpanelServerId(event.target.value)} disabled={connectorBusy}>
            {connector.servers.map((server) => <option value={server.id} key={server.id}>{server.label}</option>)}
          </select></label>
          <label>cPanel username<input required autoComplete="off" maxLength="16" pattern="[A-Za-z0-9_]{1,16}" value={cpanelUsername} onChange={(event) => setCpanelUsername(event.target.value)} disabled={connectorBusy} /></label>
          <label>cPanel API token<input required type="password" autoComplete="new-password" value={apiToken} onChange={(event) => setApiToken(event.target.value)} disabled={connectorBusy} /></label>
          <button className="secondary" type="submit" disabled={connectorBusy || !cpanelServerId || !cpanelUsername || !apiToken} aria-busy={connectorBusy}>{connectorBusy ? 'Testing and saving…' : 'Test and connect account'}</button>
        </form>
        <p className="repair-token-warning">A cPanel API token can act with that account's API permissions. It is not a read-only token; the app currently only checks the account's domains.</p>
        {connectorError && <p className="repair-connector-error" role="alert">{connectorError}</p>}
        {connector.accounts.length > 0 && <ul className="repair-connector-list" aria-label="Connected cPanel accounts">
          {connector.accounts.map((account) => <li key={`${account.serverId}:${account.username}`}>
            <span><strong>{account.serverLabel} · <code>{account.username}</code></strong><small>{account.domains.join(', ')}</small></span>
            <button type="button" className="secondary" onClick={() => removeCpanelConnector(account.serverId, account.username)} disabled={connectorBusy}>Remove</button>
          </li>)}
        </ul>}
      </section>}
      <section className="repair-findings" aria-labelledby="repair-findings-title">
        <h3 id="repair-findings-title">Issues from the latest Site Check</h3>
        {issues.length
          ? <ul>{issues.map((issue, index) => <li key={`${index}-${issue}`}>{issue}</li>)}</ul>
          : <p>No issue details are available in the latest check.</p>}
        {check?.finishedAt && <small>Checked {new Date(check.finishedAt).toLocaleString()}</small>}
      </section>
      <h3>Next steps</h3>
      <ul className="repair-access-list">
        <li>Set the trusted cPanel server list and encryption key in the API server environment, then connect each existing cPanel account here.</li>
        <li>After server-side diagnostics and repair actions are implemented, the app can propose a specific change for your approval.</li>
        <li>You review and approve each proposed change; the app then verifies the site again.</li>
      </ul>
      <p className="repair-access-safety">No server-side diagnosis or repair has run. Connecting a cPanel account does not change WHM ownership or modify the website.</p>
      <div className="repair-workspace-actions">
        <button className="secondary" type="button" onClick={onBack}>Back to Site Check</button>
        <button className="primary" type="button" onClick={onRunCheck} disabled={!website.active}>Run Site Check again</button>
      </div>
    </div>
  </section>
}

function PauseChecksDialog({ website, onCancel, onSubmit }) {
  // Draft of every check: { paused, reason }. Only what changed is sent to the server.
  const [draft, setDraft] = useState(() => Object.fromEntries(PAUSABLE_CHECKS.map(({ key }) => [key, { paused: Boolean(website?.pausedChecks?.[key]?.paused), reason: website?.pausedChecks?.[key]?.reason || '' }])))
  const formRef = useRef(null)
  const cancel = useEffectEvent(() => onCancel())

  useEffect(() => {
    if (!website) return undefined
    const previouslyFocused = document.activeElement
    const previousOverflow = document.body.style.overflow
    const previousHtmlOverflow = document.documentElement.style.overflow
    document.body.style.overflow = 'hidden'
    document.documentElement.style.overflow = 'hidden'
    formRef.current?.querySelector('input[type="checkbox"]')?.focus({ preventScroll: true })
    function handleKeyDown(event) {
      if (event.key === 'Escape') {
        event.preventDefault()
        cancel()
      }
      if (event.key === 'Tab') {
        const focusable = formRef.current?.querySelectorAll('input:not(:disabled), button:not(:disabled)')
        if (!focusable?.length) return
        const first = focusable[0]
        const last = focusable[focusable.length - 1]
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault()
          last.focus()
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault()
          first.focus()
        }
      }
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('keydown', handleKeyDown)
      document.body.style.overflow = previousOverflow
      document.documentElement.style.overflow = previousHtmlOverflow
      if (previouslyFocused instanceof HTMLElement) previouslyFocused.focus({ preventScroll: true })
    }
  }, [website])

  if (!website) return null
  const saved = (key) => website.pausedChecks?.[key] || {}
  const changes = {}
  let missingReason = false
  for (const { key } of PAUSABLE_CHECKS) {
    const { paused, reason } = draft[key]
    const wasPaused = Boolean(saved(key).paused)
    const trimmed = reason.trim()
    if (paused && !trimmed) missingReason = true
    if (paused && (!wasPaused || trimmed !== (saved(key).reason || ''))) changes[key] = { paused: true, reason: trimmed }
    if (!paused && wasPaused) changes[key] = { paused: false }
  }
  const pausedCount = PAUSABLE_CHECKS.filter(({ key }) => draft[key].paused).length
  const allPaused = pausedCount === PAUSABLE_CHECKS.length
  const canSave = Object.keys(changes).length > 0 && !missingReason && !allPaused

  function setCheck(key, patch) {
    setDraft((current) => ({ ...current, [key]: { ...current[key], ...patch } }))
  }

  function submit(event) {
    event.preventDefault()
    if (canSave) onSubmit(changes)
  }

  const changeCount = Object.keys(changes).length
  const footerNote = allPaused ? 'At least one check must keep running.' : missingReason ? 'Add a reason for every paused check.' : changeCount ? `${changeCount} ${changeCount === 1 ? 'change' : 'changes'} to save` : 'No changes yet'

  return <div className="confirmation-backdrop pause-dialog-backdrop" onMouseDown={(event) => {
    if (event.target === event.currentTarget) onCancel()
  }}>
    <form ref={formRef} className="confirmation-dialog pause-dialog pause-checks-dialog" role="dialog" aria-modal="true" aria-labelledby="pause-checks-title" aria-describedby="pause-checks-description" onSubmit={submit}>
      <header className="pcd-header">
        <div className="pause-dialog-icon" aria-hidden="true"><SiteActionIcon name="pause" /></div>
        <div className="pcd-heading">
          <span className="pcd-eyebrow">Pause specific checks</span>
          <h2 id="pause-checks-title">{website.name}</h2>
          <a href={website.url} target="_blank" rel="noreferrer" title={website.url}>{website.url}</a>
        </div>
        <span className="pcd-summary" aria-live="polite"><strong>{pausedCount}</strong> of {PAUSABLE_CHECKS.length} paused</span>
        <button className="pause-detail-close" type="button" title="Close without saving check changes" aria-label="Close" onClick={onCancel}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
        </button>
      </header>
      <div className="pcd-body">
        <p id="pause-checks-description" className="pcd-note">Switch off the checks you want to skip. The website keeps being monitored, paused checks never create issues, and each one needs a reason.</p>
        <ul className="check-pause-list">
          {PAUSABLE_CHECKS.map(({ key, label, description }) => {
            const { paused, reason } = draft[key]
            const reasonMissing = paused && !reason.trim()
            return <li key={key} className={paused ? 'is-paused' : ''}>
              <label className="check-pause-toggle">
                <span className="pcd-copy"><strong>{label}</strong><small>{description}</small></span>
                <span className={`pcd-state ${paused ? 'paused' : 'running'}`}>{paused ? 'Paused' : 'Running'}</span>
                <span className="pcd-switch">
                  <input type="checkbox" role="switch" aria-label={`${label} is running`} title={`${paused ? 'Resume' : 'Pause'} the ${label.toLowerCase()}`} checked={!paused} onChange={(event) => {
                    setCheck(key, { paused: !event.target.checked })
                    if (!event.target.checked) requestAnimationFrame(() => formRef.current?.querySelector(`#pause-reason-${key}`)?.focus({ preventScroll: false }))
                  }} />
                  <span aria-hidden="true" />
                </span>
              </label>
              {paused && <div className="check-pause-reason">
                <label htmlFor={`pause-reason-${key}`}>Reason <b>Required</b></label>
                <input id={`pause-reason-${key}`} type="text" className={reasonMissing ? 'is-invalid' : ''} value={reason} maxLength="300" placeholder="Why is this check paused?" aria-label={`Reason for pausing ${label.toLowerCase()}`} title={`Enter why the ${label.toLowerCase()} is paused`} aria-invalid={reasonMissing} onChange={(event) => setCheck(key, { reason: event.target.value })} />
                <div className="check-pause-meta">
                  <small>{saved(key).paused && saved(key).pausedAt ? `Paused on ${dateOnly(saved(key).pausedAt)}, ${timeOnly(saved(key).pausedAt)}` : 'Will be paused when you save'}</small>
                  <small>{reason.length}/300</small>
                </div>
              </div>}
            </li>
          })}
        </ul>
        {allPaused && <p className="check-pause-warning" role="alert">All checks cannot be paused here. Use “Pause monitoring” to pause the whole website instead.</p>}
      </div>
      <footer className="pcd-footer">
        <span className={`pcd-footer-note${changeCount && !missingReason && !allPaused ? ' has-changes' : ''}`}>{footerNote}</span>
        <div className="confirmation-actions">
          <button className="confirmation-cancel" type="button" title="Discard unsaved check changes" onClick={onCancel}>Cancel</button>
          <button className="confirmation-accept" type="submit" title="Save the selected paused checks and reasons" disabled={!canSave}>Save changes</button>
        </div>
      </footer>
    </form>
  </div>
}

const dateOnly = (value) => value ? new Date(value).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : ''
const timeOnly = (value) => value ? new Date(value).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }) : ''

// Latest result of one paused check as small chips: one chip for homepage / loading time, Desktop + Mobile for news / contact.
function pausedCheckResult(website, checkKey) {
  const check = website.lastCheck
  if (!check) return [{ key: 'none', label: 'No result yet', tone: 'none' }]
  if (checkKey === 'homepage') {
    if (check.homepage?.statusCode != null) return [{ key: 'http', label: `HTTP ${check.homepage.statusCode}`, tone: check.homepage.statusCode >= 400 ? 'bad' : 'ok' }]
    return check.homepage?.error ? [{ key: 'err', label: summarizeIssue(check.homepage.error).replace(/^Website:\s*/, ''), tone: 'bad' }] : [{ key: 'none', label: 'Unavailable', tone: 'none' }]
  }
  if (checkKey === 'loadTime') {
    return check.homepage?.loadTimeMs != null
      ? [{ key: 'ms', label: `${check.homepage.loadTimeMs} ms`, tone: check.homepage.loadTimeMs >= 5000 ? 'bad' : 'ok' }]
      : [{ key: 'none', label: 'Not measured', tone: 'none' }]
  }
  const chips = [['desktop', 'Desktop'], ['mobile', 'Mobile']].map(([device, name]) => {
    const status = check[device]?.[checkKey]?.status
    if (!status) return null
    const tone = status === 'working' ? 'ok' : status === 'missing' || status === 'error' ? 'bad' : status === 'paused' ? 'paused' : 'none'
    return { key: device, label: `${name} · ${resultLabel(status)}`, tone }
  }).filter(Boolean)
  return chips.length ? chips : [{ key: 'none', label: 'No result yet', tone: 'none' }]
}

function PausedCheckSitesDialog({ checkKey, websites, onClose, onManage }) {
  const closeButtonRef = useRef(null)
  const [filter, setFilter] = useState('')
  const item = PAUSABLE_CHECKS.find(({ key }) => key === checkKey)
  const close = useEffectEvent(() => onClose())

  useEffect(() => {
    if (!item) return undefined
    const previouslyFocused = document.activeElement
    const previousBodyOverflow = document.body.style.overflow
    const previousHtmlOverflow = document.documentElement.style.overflow
    document.body.style.overflow = 'hidden'
    document.documentElement.style.overflow = 'hidden'
    closeButtonRef.current?.focus({ preventScroll: true })
    function handleKeyDown(event) {
      if (event.key === 'Escape') {
        event.preventDefault()
        close()
      }
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('keydown', handleKeyDown)
      document.body.style.overflow = previousBodyOverflow
      document.documentElement.style.overflow = previousHtmlOverflow
      if (previouslyFocused instanceof HTMLElement) previouslyFocused.focus({ preventScroll: true })
    }
  }, [item])

  if (!item) return null
  const pausedSites = websites.filter((website) => website.active && website.pausedChecks?.[checkKey]?.paused)
  const needle = filter.trim().toLowerCase()
  const visibleSites = needle ? pausedSites.filter((website) => `${website.name} ${website.url} ${website.pausedChecks?.[checkKey]?.reason || ''}`.toLowerCase().includes(needle)) : pausedSites

  return <div className="confirmation-backdrop pause-detail-backdrop" onMouseDown={(event) => {
    if (event.target === event.currentTarget) onClose()
  }}>
    <section className="confirmation-dialog paused-check-list-dialog" role="dialog" aria-modal="true" aria-labelledby="paused-check-list-title" aria-describedby="paused-check-list-description">
      <header className="pcl-header">
        <div className="pause-detail-icon" aria-hidden="true"><SiteActionIcon name="pause" /></div>
        <div className="pcl-heading">
          <span className="pause-detail-label">Specific check paused</span>
          <h2 id="paused-check-list-title">{item.label}</h2>
          <p id="paused-check-list-description">{item.description}</p>
        </div>
        <span className="pcl-count" aria-live="polite"><strong>{pausedSites.length}</strong>{pausedSites.length === 1 ? 'site paused' : 'sites paused'}</span>
        <button className="pause-detail-close" type="button" title="Close the paused checks list" aria-label="Close paused checks" onClick={onClose}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
        </button>
      </header>
      {pausedSites.length === 0 ? <div className="paused-check-empty">No websites have this check paused.</div> : <>
        {pausedSites.length > 4 && <div className="pcl-toolbar">
          <input type="search" value={filter} onChange={(event) => setFilter(event.target.value)} placeholder="Filter by website or reason…" aria-label="Filter paused sites" />
          <span>{visibleSites.length} of {pausedSites.length}</span>
        </div>}
        <div className="paused-check-table-wrap">
          <table className="paused-check-table">
            <thead><tr><th scope="col">Website</th><th scope="col">Pause reason</th><th scope="col">Latest result</th><th scope="col">Paused at</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
            <tbody>{visibleSites.length === 0 ? <tr className="pcl-no-match"><td colSpan="5">No paused sites match “{filter.trim()}”.</td></tr> : visibleSites.map((website) => {
              const pause = website.pausedChecks?.[checkKey] || {}
              return <tr key={website._id}>
                <td data-label="Website" className="pcl-site"><strong title={website.name}>{website.name}</strong><a href={website.url} target="_blank" rel="noreferrer" title={website.url}>{website.url}</a></td>
                <td data-label="Pause reason" className="pcl-reason"><span title={pause.reason || ''}>{pause.reason || <em>No reason recorded</em>}</span></td>
                <td data-label="Latest result" className="pcl-result"><div className="pcl-chips">{pausedCheckResult(website, checkKey).map((chip) => <span key={chip.key} className={`paused-check-result ${chip.tone}`}>{chip.label}</span>)}</div></td>
                <td data-label="Paused at" className="pcl-date">{pause.pausedAt ? <><strong>{dateOnly(pause.pausedAt)}</strong><small>{timeOnly(pause.pausedAt)}</small></> : <em>Not recorded</em>}</td>
                <td className="pcl-action"><button type="button" title={`Manage paused checks for ${website.name}`} onClick={() => { onClose(); onManage(website) }}>Manage</button></td>
              </tr>
            })}</tbody>
          </table>
        </div>
      </>}
      <div className="confirmation-actions">
        <button ref={closeButtonRef} className="confirmation-accept" type="button" title="Close the paused checks list" onClick={onClose}>Close</button>
      </div>
    </section>
  </div>
}

function PauseReasonDialog({ website, onClose, onResume }) {
  const closeButtonRef = useRef(null)
  const close = useEffectEvent(() => onClose())

  useEffect(() => {
    if (!website) return undefined
    const previouslyFocused = document.activeElement
    const previousBodyOverflow = document.body.style.overflow
    const previousHtmlOverflow = document.documentElement.style.overflow
    document.body.style.overflow = 'hidden'
    document.documentElement.style.overflow = 'hidden'
    closeButtonRef.current?.focus({ preventScroll: true })
    function handleKeyDown(event) {
      if (event.key === 'Escape') {
        event.preventDefault()
        close()
      }
    }
    function preventBackgroundScroll(event) {
      if (event.target instanceof Element && event.target.closest('.pause-detail-dialog')) return
      event.preventDefault()
    }
    document.addEventListener('keydown', handleKeyDown)
    document.addEventListener('wheel', preventBackgroundScroll, { passive: false })
    document.addEventListener('touchmove', preventBackgroundScroll, { passive: false })
    return () => {
      document.removeEventListener('keydown', handleKeyDown)
      document.removeEventListener('wheel', preventBackgroundScroll)
      document.removeEventListener('touchmove', preventBackgroundScroll)
      document.body.style.overflow = previousBodyOverflow
      document.documentElement.style.overflow = previousHtmlOverflow
      if (previouslyFocused instanceof HTMLElement) previouslyFocused.focus({ preventScroll: true })
    }
  }, [website])

  if (!website) return null

  return <div className="confirmation-backdrop pause-detail-backdrop" onMouseDown={(event) => {
    if (event.target === event.currentTarget) onClose()
  }}>
    <section className="confirmation-dialog pause-detail-dialog" role="dialog" aria-modal="true" aria-labelledby="pause-detail-title" aria-describedby="pause-detail-description">
      <button className="pause-detail-close" type="button" title="Close the pause reason" aria-label="Close pause reason" onClick={onClose}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
      </button>
      <div className="pause-detail-icon" aria-hidden="true"><SiteActionIcon name="pause" /></div>
      <span className="pause-detail-label">Monitoring paused</span>
      <h2 id="pause-detail-title">{website.name}</h2>
      <p id="pause-detail-description">{website.url}</p>
      <div className="pause-detail-reason">
        <span>Why this site is paused</span>
        <strong>{website.pauseReason || 'No pause reason recorded'}</strong>
      </div>
      {website.pausedAt && <small className="pause-detail-time">Paused on {new Date(website.pausedAt).toLocaleString()}</small>}
      <div className="confirmation-actions">
        <button className="confirmation-cancel" type="button" title="Resume checks for this website" onClick={() => onResume(website)}>Resume monitoring</button>
        <button ref={closeButtonRef} className="confirmation-accept" type="button" title="Close the pause reason" onClick={onClose}>Close</button>
      </div>
    </section>
  </div>
}

// A run of marked websites is named after what it checks, so "All websites checked" never appears after re-checking only a few sites.
function runProgressTitle(progress) {
  const selected = progress?.scope === 'selected'
  if (progress?.status === 'running') return selected ? 'Checking selected websites' : 'Checking websites'
  if (progress?.status === 'cancelled') return 'Last run cancelled'
  if (progress?.status === 'completed') return selected ? 'Selected websites checked' : 'All websites checked'
  return 'Website check progress'
}

function isCheckOpen(website) {
  return ['pending', 'processing'].includes(website?.currentCheck?.status)
}

// A check that is already being worked on cannot be moved; one that is still waiting in the queue can be sent to the front.
function isCheckProcessing(website) {
  return website?.currentCheck?.status === 'processing'
}

function SelectionBar({ items, count, activeCount, pausedCount, running, runDisabled, workerOnline, deleting, deleteBusy, onRun, onPause, onResume, onDelete, onClear, onRemove, onJump, runLabel = 'Run', runWhileRunningLabel = 'Run first', runDescription = 'checks' }) {
  const [open, setOpen] = useState(false)
  // On phones the bar rests as a small tab on the right edge and opens when tapped.
  const [expanded, setExpanded] = useState(false)
  const barRef = useRef(null)

  useEffect(() => {
    if (!open && !expanded) return undefined
    const onPointerDown = (event) => { if (!barRef.current?.contains(event.target)) { setOpen(false); setExpanded(false) } }
    const onKeyDown = (event) => { if (event.key === 'Escape') { setOpen(false); setExpanded(false) } }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open, expanded])

  return <div className={`selection-bar${expanded ? ' is-expanded' : ''}${open ? ' has-panel' : ''}`} ref={barRef} role="region" aria-label="Actions for selected websites">
    <button type="button" className="selection-tab" title="Open the selected websites action bar" aria-label={`Show actions for ${count} selected ${count === 1 ? 'website' : 'websites'}`} onClick={() => setExpanded(true)}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg><strong>{count}</strong>
    </button>
    {open && <div className="selection-panel" role="dialog" aria-label="Selected websites">
      <div className="selection-panel-head">
        <strong>Selected websites ({count})</strong>
        <button type="button" title="Remove all websites from the selection" onClick={() => { setOpen(false); onClear() }}>Clear all</button>
      </div>
      <ul className="selection-panel-list">
        {items.map(({ website, number }) => <li key={website._id}>
          <button type="button" className="selection-item" onClick={() => { setOpen(false); onJump(website._id) }} title="Go to this website in the results">
            <span className="selection-item-number">{String(number).padStart(2, '0')}</span>
            <span className="selection-item-text"><strong>{website.name}</strong><small>{website.url}</small></span>
            {!website.active && <span className="badge paused">Paused</span>}
          </button>
          <button type="button" className="selection-item-remove" aria-label={`Unmark ${website.name}`} title="Unmark" onClick={() => onRemove(website._id)}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
          </button>
        </li>)}
        {items.length === 0 && <li className="selection-panel-empty">The selected websites are not in the current list.</li>}
      </ul>
    </div>}
    <div className="selection-bar-info">
      <button type="button" className="selection-close" aria-label="Clear selection" title="Clear selection" onClick={onClear}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg></button>
      <button type="button" className={`selection-count${open ? ' active' : ''}`} aria-expanded={open} aria-haspopup="dialog" title="Show the selected websites" onClick={() => setOpen((current) => !current)}><strong>{count}</strong> selected<svg className="selection-caret" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 15 6-6 6 6" /></svg></button>
    </div>
    <div className="selection-bar-actions">
      <button type="button" className="sel-action run" onClick={onRun} disabled={runDisabled} title={!workerOnline ? 'Worker offline' : running ? 'A run is already in progress.' : `Run ${runDescription} for ${count} selected ${count === 1 ? 'website' : 'websites'}`}><SiteActionIcon name="check" /><span>{running ? runWhileRunningLabel : runLabel}</span></button>
      <button type="button" className="sel-action" onClick={onPause} disabled={!activeCount} title="Pause selected websites"><SiteActionIcon name="pause" /><span>Pause</span></button>
      <button type="button" className="sel-action" onClick={onResume} disabled={!pausedCount} title="Resume selected websites"><SiteActionIcon name="play" /><span>Resume</span></button>
      <button type="button" className="sel-action danger" onClick={onDelete} disabled={deleting} aria-busy={deleteBusy} title="Delete selected websites">{deleteBusy ? <span className="button-spinner" aria-hidden="true" /> : <SiteActionIcon name="delete" />}<span>Delete</span></button>
    </div>
  </div>
}

function App() {
  const location = useLocation()
  const navigate = useNavigate()
  const routePath = location.pathname.replace(/\/+$/, '') || '/'
  const repairPathMatch = routePath.match(/^\/repairs\/([^/]+)$/)
  const repairWebsiteId = repairPathMatch?.[1] || null
  const activeTab = routePath === APP_ROUTES.domainHosting
    ? 'domain-hosting'
    : routePath === APP_ROUTES.traffic
      ? 'traffic-check'
      : 'site-check'
  useLayoutEffect(() => {
    window.scrollTo(0, 0)
  }, [location.pathname])
  const [token, setToken] = useState(localStorage.getItem('monitor_token'))
  const [theme, setTheme] = useState(() => localStorage.getItem('monitor_theme') || 'light')
  const [credentials, setCredentials] = useState({ username: 'admin', password: '' })
  const [loginLoading, setLoginLoading] = useState(false)
  const [showPassword, setShowPassword] = useState(false)
  const [dashboard, setDashboard] = useState({ websites: [], stats: { total: 0, active: 0, latestRun: null, runProgress: { status: 'idle', total: 0, completed: 0, processing: 0, pending: 0, queued: 0, cancelled: 0, percent: 0 }, worker: { status: 'offline' } } })
  const [query, setQuery] = useState('')
  const searchInputRef = useRef(null)
  const [form, setForm] = useState({ name: '', url: '' })
  const [websiteDestination, setWebsiteDestination] = useState('site')
  const [trafficListRefreshKey, setTrafficListRefreshKey] = useState(0)
  const [addingWebsite, setAddingWebsite] = useState(false)
  const [bulk, setBulk] = useState('')
  const [importingUrls, setImportingUrls] = useState(false)
  const [siteIntroOpen, setSiteIntroOpen] = useState(false)
  const siteIntroRef = useRef(null)
  useEffect(() => {
    if (siteIntroOpen) siteIntroRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [siteIntroOpen])
  const [sheetUrl, setSheetUrl] = useState('')
  const [sheetImportStatus, setSheetImportStatus] = useState('')
  const [googleSheetStatus, setGoogleSheetStatus] = useState(null)
  const [trafficNavSummary, setTrafficNavSummary] = useState(null)
  const [googleSheetBusy, setGoogleSheetBusy] = useState(false)
  const [googleSheetSyncing, setGoogleSheetSyncing] = useState(false)
  const [domainSheetSyncing, setDomainSheetSyncing] = useState(false)
  const [issueSheetBusy, setIssueSheetBusy] = useState(false)
  const [issueSheetSyncingCategory, setIssueSheetSyncingCategory] = useState('')
  const [googleSheetMode, setGoogleSheetMode] = useState('new')
  const [googleSheetUrl, setGoogleSheetUrl] = useState('')
  const [googleSheetSetupOpen, setGoogleSheetSetupOpen] = useState(false)
  const [loading, setLoading] = useState(true)
  const [selectedWebsiteIds, setSelectedWebsiteIds] = useState([])
  const [siteSelectionMode, setSiteSelectionMode] = useState(false)
  const [selectedDomainIds, setSelectedDomainIds] = useState([])
  const [domainSelectionMode, setDomainSelectionMode] = useState(false)
  const [deletingWebsites, setDeletingWebsites] = useState(false)
  const [expandedWebsiteId, setExpandedWebsiteId] = useState(null)
  const [jumpedWebsiteId, setJumpedWebsiteId] = useState(null)
  const [domainRun, setDomainRun] = useState(null)
  const [domainRunBusy, setDomainRunBusy] = useState(false)
  const [cancelingDomainRun, setCancelingDomainRun] = useState(false)
  const [domainExpandedWebsiteId, setDomainExpandedWebsiteId] = useState(null)
  const domainRunSignatureRef = useRef('')
  const progressRequestActive = useRef(false)
  const progressSignatureRef = useRef('')
  const [cancelingRun, setCancelingRun] = useState(false)
  const [toolsOpen, setToolsOpen] = useState(false)
  const topbarWrapRef = useRef(null)
  const floatBarRef = useRef(null)
  const [openSiteMenuId, setOpenSiteMenuId] = useState(null)
  const [siteMenuClosing, setSiteMenuClosing] = useState(false)
  const [siteMenuPosition, setSiteMenuPosition] = useState(null)
  const [runningWebsiteId, setRunningWebsiteId] = useState(null)
  const [confirmation, setConfirmation] = useState(null)
  const confirmationResolver = useRef(null)
  const [pauseWebsite, setPauseWebsite] = useState(null)
  const [pauseReasonWebsite, setPauseReasonWebsite] = useState(null)
  const [checksWebsite, setChecksWebsite] = useState(null)
  const [pausedCheckDialogKey, setPausedCheckDialogKey] = useState(null)
  const [pausedCheckMenuOpen, setPausedCheckMenuOpen] = useState(false)
  const [summaryFilter, setSummaryFilter] = useState('')
  const [issueFilter, setIssueFilter] = useState('')
  const [navMenuOpen, setNavMenuOpen] = useState(false)
  const [progressFilter, setProgressFilter] = useState('')
  const [siteBusy, setSiteBusy] = useState({})
  const [bulkDeleteKind, setBulkDeleteKind] = useState('')
  const markSiteBusy = useCallback((ids, label) => setSiteBusy((current) => { const next = { ...current }; for (const id of ids) next[id] = label; return next }), [])
  const clearSiteBusy = useCallback((ids) => setSiteBusy((current) => { const next = { ...current }; for (const id of ids) delete next[id]; return next }), [])
  useEffect(() => {
    document.documentElement.dataset.theme = theme
    localStorage.setItem('monitor_theme', theme)
  }, [theme])

  // Show the floating navbar on desktop only while the normal navbar is scrolled out of view.
  useEffect(() => {
    const wrap = topbarWrapRef.current
    const bar = floatBarRef.current
    if (!token || !wrap || !bar) return undefined
    const mobileQuery = window.matchMedia('(max-width: 1040px)')
    const hideFloatingBar = () => {
      bar.classList.remove('is-visible')
      bar.inert = true
      bar.setAttribute('aria-hidden', 'true')
    }
    const observer = new IntersectionObserver(([entry]) => {
      if (mobileQuery.matches) {
        hideFloatingBar()
        return
      }
      const show = !entry.isIntersecting && entry.boundingClientRect.top < 0
      bar.classList.toggle('is-visible', show)
      bar.inert = !show
      if (!show) setNavMenuOpen(false)
      bar.setAttribute('aria-hidden', String(!show))
    })
    const handleBreakpointChange = () => {
      if (mobileQuery.matches) {
        observer.disconnect()
        hideFloatingBar()
        setNavMenuOpen(false)
      } else {
        observer.observe(wrap)
      }
    }
    if (mobileQuery.matches) hideFloatingBar()
    else observer.observe(wrap)
    mobileQuery.addEventListener('change', handleBreakpointChange)
    return () => {
      observer.disconnect()
      mobileQuery.removeEventListener('change', handleBreakpointChange)
    }
  }, [token])
  useEffect(() => {
    if (!navMenuOpen) return undefined
    const onKeyDown = (event) => { if (event.key === 'Escape') setNavMenuOpen(false) }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [navMenuOpen])
  useEffect(() => {
    if (!pausedCheckMenuOpen) return undefined
    const closeMenu = (event) => {
      if (event.type === 'keydown' && event.key === 'Escape') setPausedCheckMenuOpen(false)
      if (event.type === 'pointerdown' && !event.target.closest('.paused-check-progress-menu')) setPausedCheckMenuOpen(false)
    }
    window.addEventListener('keydown', closeMenu)
    window.addEventListener('pointerdown', closeMenu)
    return () => {
      window.removeEventListener('keydown', closeMenu)
      window.removeEventListener('pointerdown', closeMenu)
    }
  }, [pausedCheckMenuOpen])
  const toolsCloseButtonRef = useRef(null)
  const siteMenuCloseButtonRef = useRef(null)

  useEffect(() => {
    if (!siteMenuClosing || !openSiteMenuId) return undefined
    const timeoutId = window.setTimeout(() => {
      setOpenSiteMenuId(null)
      setSiteMenuClosing(false)
    }, 160)
    return () => window.clearTimeout(timeoutId)
  }, [siteMenuClosing, openSiteMenuId])

  useEffect(() => {
    if (!openSiteMenuId) return undefined
    const previouslyFocused = document.activeElement
    const previousBodyOverflow = document.body.style.overflow
    const previousDocumentOverflow = document.documentElement.style.overflow
    document.body.style.overflow = 'hidden'
    document.documentElement.style.overflow = 'hidden'
    siteMenuCloseButtonRef.current?.focus({ preventScroll: true })

    function handleKeyDown(event) {
      if (event.key === 'Escape') {
        event.preventDefault()
        setSiteMenuClosing(true)
      }
      if (event.key === 'Tab') {
        const dialog = siteMenuCloseButtonRef.current?.closest('.site-actions-dialog')
        const focusableElements = dialog?.querySelectorAll('button:not(:disabled), a[href]')
        if (!focusableElements?.length) return
        const first = focusableElements[0]
        const last = focusableElements[focusableElements.length - 1]
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault()
          last.focus()
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault()
          first.focus()
        }
      }
    }

    function preventBackgroundScroll(event) {
      if (event.target instanceof Element && event.target.closest('.site-actions-list')) return
      event.preventDefault()
    }

    function closeOnOutsidePointer(event) {
      if (!(event.target instanceof Element)) return
      if (event.target.closest('.site-actions-dialog, [data-site-menu-trigger]')) return
      setSiteMenuClosing(true)
    }

    document.addEventListener('keydown', handleKeyDown)
    document.addEventListener('pointerdown', closeOnOutsidePointer)
    document.addEventListener('wheel', preventBackgroundScroll, { capture: true, passive: false })
    document.addEventListener('touchmove', preventBackgroundScroll, { capture: true, passive: false })
    return () => {
      document.removeEventListener('keydown', handleKeyDown)
      document.removeEventListener('pointerdown', closeOnOutsidePointer)
      document.removeEventListener('wheel', preventBackgroundScroll, true)
      document.removeEventListener('touchmove', preventBackgroundScroll, true)
      document.body.style.overflow = previousBodyOverflow
      document.documentElement.style.overflow = previousDocumentOverflow
      if (previouslyFocused instanceof HTMLElement) previouslyFocused.focus()
    }
  }, [openSiteMenuId])

  useEffect(() => {
    if (!toolsOpen) return undefined
    const previouslyFocused = document.activeElement
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    toolsCloseButtonRef.current?.focus()

    function handleKeyDown(event) {
      if (event.key === 'Escape') setToolsOpen(false)
      if (event.key === 'Tab') {
        const dialog = toolsCloseButtonRef.current?.closest('.side-column')
        const focusableElements = dialog?.querySelectorAll('button:not(:disabled), input:not(:disabled), textarea:not(:disabled), [href], [tabindex]:not([tabindex="-1"])')
        if (!focusableElements?.length) return
        const first = focusableElements[0]
        const last = focusableElements[focusableElements.length - 1]
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault()
          last.focus()
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault()
          first.focus()
        }
      }
    }

    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('keydown', handleKeyDown)
      document.body.style.overflow = previousOverflow
      if (previouslyFocused instanceof HTMLElement) previouslyFocused.focus()
    }
  }, [toolsOpen])

  function askForConfirmation(details) {
    return new Promise((resolve) => {
      confirmationResolver.current = resolve
      setConfirmation(details)
    })
  }

  const resolveConfirmation = useCallback((confirmed) => {
    confirmationResolver.current?.(confirmed)
    confirmationResolver.current = null
    setConfirmation(null)
  }, [])
  const closePauseDialog = useCallback(() => setPauseWebsite(null), [])
  const closePauseReason = useCallback(() => setPauseReasonWebsite(null), [])
  const closeChecksDialog = useCallback(() => setChecksWebsite(null), [])
  const openChecksDialog = useCallback((website) => { setOpenSiteMenuId(null); setChecksWebsite(website) }, [])

  const request = useCallback(async (path, options = {}) => {
    const response = await fetch(apiUrl(path), { cache: 'no-store', ...options, headers: { 'content-type': 'application/json', Authorization: `Bearer ${token}`, ...(options.headers || {}) } })
    const data = await response.json().catch(() => ({}))
    if (response.status === 401) {
      localStorage.removeItem('monitor_token')
      setToken(null)
      throw new Error('Your session has expired. Please sign in again.')
    }
    if (!response.ok) {
      const error = new Error(data.error || 'Request failed.')
      error.code = data.code
      throw error
    }
    return data
  }, [token])

  async function loadDashboard(search = query) {
    if (!token) return
    try { const data = await request(`/dashboard?search=${encodeURIComponent(search)}`); setDashboard((current) => ({ ...data, websites: reuseWebsites(current.websites, data.websites) })); return true } catch (error) { notifyError(error.message); return false } finally { setLoading(false) }
  }

  function navigateDomainHosting(websiteId = null) {
    navigate(APP_ROUTES.domainHosting)
    if (websiteId) setDomainExpandedWebsiteId(websiteId)
    if (query) {
      setQuery('')
      loadDashboard('')
    }
    setNavMenuOpen(false)
  }

  function navigateSiteCheckDetails(websiteId) {
    navigate(APP_ROUTES.siteCheck)
    setExpandedWebsiteId(websiteId)
    window.setTimeout(() => jumpToSiteResult(websiteId), 100)
  }

  function jumpToSiteResult(websiteId) {
    const row = document.getElementById(`result-${websiteId}`)
    if (!row) return
    row.scrollIntoView({ behavior: 'smooth', block: 'center' })
    setJumpedWebsiteId(websiteId)
  }

  function scrollToSection(id) {
    window.setTimeout(() => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 80)
  }

  function openResultsFilter(filter) {
    const alreadyActive = summaryFilter === filter
    setSummaryFilter(alreadyActive ? '' : filter)
    setProgressFilter('')
    setIssueFilter('')
    if (query) {
      setQuery('')
      loadDashboard('')
    }
    setNavMenuOpen(false)
    scrollToSection('check-results')
  }

  function openProgressFilter(key) {
    setProgressFilter((current) => current === key ? '' : key)
    setSummaryFilter('')
    setIssueFilter('')
    setNavMenuOpen(false)
    scrollToSection('websites-list')
  }

  function openWebsitesView() {
    setNavMenuOpen(false)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  function jumpToProgress() {
    setNavMenuOpen(false)
    scrollToSection('run-progress')
  }

  // The token is the external session boundary for this dashboard.
  // eslint-disable-next-line react-hooks/set-state-in-effect, react-hooks/exhaustive-deps
  useEffect(() => { loadDashboard() }, [token])

  useEffect(() => {
    if (!token) return undefined
    let active = true
    const pollDomainRun = async () => {
      try {
        const data = await request('/domain-hosting/status')
        if (!active) return
        const nextRun = data.run || null
        const signature = nextRun ? `${nextRun._id}:${nextRun.status}:${nextRun.completed}:${nextRun.failed}` : ''
        if (signature !== domainRunSignatureRef.current) {
          domainRunSignatureRef.current = signature
          setDomainRun(nextRun)
          await loadDashboard(query)
        } else {
          setDomainRun(nextRun)
          if (nextRun?.status === 'running') await loadDashboard(query)
        }
      } catch (error) {
        if (active) notifyError(error.message)
      }
    }
    pollDomainRun()
    const timer = window.setInterval(pollDomainRun, domainRun?.status === 'running' ? 2000 : 10000)
    return () => {
      active = false
      window.clearInterval(timer)
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, domainRun?.status, query])

  useEffect(() => {
    if (!token) return
    // eslint-disable-next-line react-hooks/set-state-in-effect
    request('/google-sheets/status')
      .then((status) => {
        setGoogleSheetStatus(status)
        const scope = activeTab === 'traffic-check' ? 'traffic' : 'site'
        const url = scope === 'traffic' ? status.trafficSpreadsheetUrl : status.spreadsheetUrl
        setWebsiteDestination(scope)
        setGoogleSheetUrl(url || '')
        setGoogleSheetMode(url ? 'existing' : 'new')
        setGoogleSheetSetupOpen(true)
      })
      .catch((error) => notifyError(error.message))
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token])

  // Keeps "N waiting" and sync problems on the sheet card up to date while results are being written.
  useEffect(() => {
    if (!token || !(googleSheetStatus?.spreadsheetUrl || googleSheetStatus?.trafficSpreadsheetUrl || googleSheetStatus?.issueSpreadsheetUrl)) return undefined
    const timer = setInterval(() => {
      if (document.visibilityState === 'hidden') return
      request('/google-sheets/status').then(setGoogleSheetStatus).catch(() => {})
    }, 8000)
    return () => clearInterval(timer)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, googleSheetStatus?.spreadsheetUrl, googleSheetStatus?.trafficSpreadsheetUrl, googleSheetStatus?.issueSpreadsheetUrl])

  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const result = params.get('googleSheets')
    if (!result) return
    window.history.replaceState(null, '', `${window.location.pathname}${window.location.hash}`)
    if (result === 'connected') notifySuccess('Google account connected.')
    else notifyError(result === 'denied' ? 'Google account connection was cancelled.' : 'Could not connect the Google account.')
  }, [])

  useEffect(() => {
    if (!token) return undefined
    const expiresAt = tokenExpiry(token)
    if (expiresAt === null) return undefined
    const expireSession = () => {
      localStorage.removeItem('monitor_token')
      setToken(null)
      notifyError('Your session has expired. Please sign in again.')
    }
    const timeoutId = window.setTimeout(expireSession, Math.max(0, expiresAt - Date.now()))
    return () => window.clearTimeout(timeoutId)
  }, [token])

  const pollRunProgress = useEffectEvent(async () => {
    const runProgress = dashboard.stats.runProgress
    try {
      const worker = await request('/worker/status')
      setDashboard((current) => ({ ...current, stats: { ...current.stats, worker } }))
    } catch (error) { notifyError(error.message) }
    if (runProgress?.status !== 'running' || !runProgress.runId || progressRequestActive.current) return
    progressRequestActive.current = true
    try {
      const result = await request(`/runs/${runProgress.runId}/progress`)
      const checksByWebsite = new Map(result.checks.map((check) => [check.websiteId, check]))
      const progressSignature = `${result.status}|${result.checks.map((check) => `${check.websiteId}:${check.status}:${check.progressStage}`).join('|')}`
      const progressChanged = progressSignatureRef.current !== progressSignature
      setDashboard((current) => ({
        ...current,
        websites: reuseWebsites(current.websites, current.websites.map((website) => website.active
          ? { ...website, currentCheck: checksByWebsite.get(website._id) || website.currentCheck }
          : { ...website, currentCheck: null })),
        stats: { ...current.stats, runProgress: result }
      }))
      if (progressChanged || result.status !== 'running') {
        progressSignatureRef.current = progressSignature
        await loadDashboard(query)
      }
    } catch (error) { notifyError(error.message) } finally { progressRequestActive.current = false }
  })

  useEffect(() => {
    if (!token) return undefined
    const isRunning = dashboard.stats.runProgress?.status === 'running'
    const initialTimeoutId = isRunning ? window.setTimeout(() => { void pollRunProgress() }, 0) : null
    const intervalId = window.setInterval(() => { void pollRunProgress() }, isRunning ? 1500 : 3000)
    return () => {
      if (initialTimeoutId !== null) window.clearTimeout(initialTimeoutId)
      window.clearInterval(intervalId)
    }
  }, [token, dashboard.stats.runProgress?.status, dashboard.stats.runProgress?.runId])

  async function login(event) {
    event.preventDefault()
    setLoginLoading(true)
    toast.dismiss('app-error')
    try {
      const response = await fetch(apiUrl('/auth/login'), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(credentials) })
      const data = await response.json().catch(() => ({}))
      if (!response.ok) {
        notifyError(data.error || 'Login failed.')
        return
      }
      localStorage.setItem('monitor_token', data.token)
      setLoading(true)
      setToken(data.token)
    } catch (error) {
      notifyError(error.message || 'Login failed.')
    } finally {
      setLoginLoading(false)
    }
  }

  async function addWebsite(event) {
    event.preventDefault()
    const submittedForm = { ...form }
    setForm({ name: '', url: '' })
    setAddingWebsite(true)
    try {
      await request(websiteDestination === 'traffic' ? '/traffic/sites' : '/websites', { method: 'POST', body: JSON.stringify(submittedForm) })
      setToolsOpen(false)
      notifySuccess('Website added.')
      if (websiteDestination === 'traffic') setTrafficListRefreshKey((key) => key + 1)
      else await loadDashboard()
    } catch (error) { notifyError(error.message) } finally { setAddingWebsite(false) }
  }

  async function toggleWebsite(website) {
    setOpenSiteMenuId(null)
    setPauseReasonWebsite(null)
    if (website.active) {
      // Pausing always asks for a reason first.
      setPauseWebsite(website)
      return
    }
    setDashboard((current) => ({
      ...current,
      websites: current.websites.map((item) => item._id === website._id ? { ...item, active: true, pauseReason: '', pausedAt: null } : item),
      stats: { ...current.stats, active: current.stats.active + 1 }
    }))
    markSiteBusy([website._id], 'Resuming')
    try {
      await request(`/websites/${website._id}`, { method: 'PATCH', body: JSON.stringify({ active: true }) })
      notifySuccess(`${website.name} resumed.`)
      await loadDashboard(query)
    } catch (error) {
      setDashboard((current) => ({
        ...current,
        websites: current.websites.map((item) => item._id === website._id ? website : item),
        stats: { ...current.stats, active: Math.max(0, current.stats.active - 1) }
      }))
      notifyError(error.message)
    } finally { clearSiteBusy([website._id]) }
  }

  // Pause or resume single checks (homepage, loading time, news, contact) while the website stays active.
  async function submitCheckPause(changes) {
    if (!checksWebsite) return
    const website = checksWebsite
    setChecksWebsite(null)
    markSiteBusy([website._id], 'Updating checks')
    try {
      await request(`/websites/${website._id}/checks`, { method: 'PATCH', body: JSON.stringify({ checks: changes }) })
      const paused = Object.values(changes).filter((change) => change.paused).length
      const resumed = Object.keys(changes).length - paused
      notifySuccess([paused && `${paused} ${paused === 1 ? 'check' : 'checks'} paused`, resumed && `${resumed} ${resumed === 1 ? 'check' : 'checks'} resumed`].filter(Boolean).join(', ') + ` for ${website.name}.`)
      await loadDashboard(query)
    } catch (error) { notifyError(error.message) } finally { clearSiteBusy([website._id]) }
  }

  function openBulkPause(websiteIds = selectedWebsiteIds) {
    const markedIds = new Set(websiteIds)
    const ids = dashboard.websites.filter((website) => markedIds.has(website._id) && website.active).map((website) => website._id)
    if (!ids.length) { notifyError('All marked websites are already paused.'); return }
    setPauseWebsite({ _id: 'bulk', bulk: true, ids, name: `${ids.length} selected ${ids.length === 1 ? 'website' : 'websites'}`, url: 'The same reason is saved for each website.' })
  }

  async function bulkPause(target, reason) {
    const ids = target.ids
    const idSet = new Set(ids)
    const previous = dashboard.websites.filter((website) => idSet.has(website._id))
    setDashboard((current) => ({
      ...current,
      websites: current.websites.map((item) => idSet.has(item._id) ? { ...item, active: false, pauseReason: reason, pausedAt: new Date().toISOString(), currentCheck: null } : item),
      stats: { ...current.stats, active: Math.max(0, current.stats.active - ids.length) }
    }))
    setSelectedWebsiteIds((current) => current.filter((id) => !idSet.has(id)))
    setSelectedDomainIds((current) => current.filter((id) => !idSet.has(id)))
    markSiteBusy(ids, 'Pausing')
    try {
      await request('/websites/bulk-action', { method: 'POST', body: JSON.stringify({ action: 'pause', ids, pauseReason: reason }) })
      notifySuccess(`${ids.length} ${ids.length === 1 ? 'website' : 'websites'} paused.`)
      await loadDashboard(query)
    } catch (error) {
      const previousById = new Map(previous.map((website) => [website._id, website]))
      setDashboard((current) => ({
        ...current,
        websites: current.websites.map((item) => previousById.get(item._id) || item),
        stats: { ...current.stats, active: current.stats.active + ids.length }
      }))
      notifyError(error.message)
    } finally { clearSiteBusy(ids) }
  }

  async function resumeSelected(websiteIds = selectedWebsiteIds) {
    const markedIds = new Set(websiteIds)
    const ids = dashboard.websites.filter((website) => markedIds.has(website._id) && !website.active).map((website) => website._id)
    if (!ids.length) return
    markSiteBusy(ids, 'Resuming')
    try {
      await request('/websites/bulk-action', { method: 'POST', body: JSON.stringify({ action: 'activate', ids }) })
      notifySuccess(`${ids.length} ${ids.length === 1 ? 'website' : 'websites'} resumed.`)
      await loadDashboard(query)
    } catch (error) { notifyError(error.message) } finally { clearSiteBusy(ids) }
  }

  async function submitPauseReason(reason) {
    if (!pauseWebsite) return
    const website = pauseWebsite
    setPauseWebsite(null)
    if (website.bulk) { await bulkPause(website, reason); return }
    const active = false
    setDashboard((current) => ({
      ...current,
      websites: current.websites.map((item) => item._id === website._id
        ? { ...item, active, pauseReason: reason, pausedAt: new Date().toISOString(), currentCheck: null }
        : item),
      stats: { ...current.stats, active: Math.max(0, current.stats.active - 1) }
    }))
    setSelectedWebsiteIds((current) => current.filter((id) => id !== website._id))
    markSiteBusy([website._id], 'Pausing')
    try {
      await request(`/websites/${website._id}`, { method: 'PATCH', body: JSON.stringify({ active, pauseReason: reason }) })
      notifySuccess(`${website.name} paused.`)
      await loadDashboard(query)
    } catch (error) {
      setDashboard((current) => ({
        ...current,
        websites: current.websites.map((item) => item._id === website._id ? website : item),
        stats: { ...current.stats, active: current.stats.active + 1 }
      }))
      notifyError(error.message)
    } finally { clearSiteBusy([website._id]) }
  }

  async function deleteWebsite(website) {
    setOpenSiteMenuId(null)
    const confirmed = await askForConfirmation({
      title: `Delete ${website.name}?`,
      description: 'This website and its check history will be permanently deleted. This action cannot be undone.',
      note: SHARED_INVENTORY_DELETE_NOTE,
      confirmLabel: 'Delete website',
      danger: true
    })
    if (!confirmed) return
    setDeletingWebsites(true)
    markSiteBusy([website._id], 'Deleting')
    try {
      await request(`/websites/${website._id}`, { method: 'DELETE' })
      setSelectedWebsiteIds((current) => current.filter((id) => id !== website._id))
      setSelectedDomainIds((current) => current.filter((id) => id !== website._id))
      setExpandedWebsiteId((current) => current === website._id ? null : current)
      notifySuccess(`${website.name} deleted.`)
      await loadDashboard()
    } catch (error) { notifyError(error.message) } finally { setDeletingWebsites(false); clearSiteBusy([website._id]) }
  }

  async function runWebsiteCheck(website) {
    setOpenSiteMenuId(null)
    // A website that is being checked right now must not get a second check at the same time.
    if (isCheckProcessing(website)) {
      notifyError(`${website.name} is already being checked.`)
      return
    }
    const runInProgress = dashboard.stats.runProgress?.status === 'running'
    setRunningWebsiteId(website._id)
    markSiteBusy([website._id], 'Queueing')
    progressSignatureRef.current = ''
    setDashboard((current) => ({
      ...current,
      websites: current.websites.map((item) => item._id === website._id
        ? { ...item, currentCheck: { status: 'pending', progressPercent: 0, progressStage: 'Queued', mobileProgressPercent: 0 } }
        : item),
      // While a run is in progress this check joins it, so the run's own progress is left alone.
      stats: runInProgress ? current.stats : { ...current.stats, runProgress: { status: 'running', total: 1, completed: 0, processing: 0, pending: 1, queued: 1, cancelled: 0, percent: 0 } }
    }))
    if (googleSheetStatus?.spreadsheetUrl) {
      setGoogleSheetUrl(googleSheetStatus.spreadsheetUrl)
      setGoogleSheetMode('existing')
      setGoogleSheetSetupOpen(true)
    }
    try {
      const result = await request('/runs', { method: 'POST', body: JSON.stringify({ websiteIds: [website._id] }) })
      if (result.created) notifySuccess(result.prioritized ? `${website.name} will run first, ahead of the remaining checks.` : result.joined ? `${website.name} was added to the run in progress.` : `Check queued for ${website.name}.`)
      else notifyError(result.reason)
    } catch (error) { notifyError(error.message) } finally {
      await loadDashboard().catch(() => {})
      setRunningWebsiteId(null)
      clearSiteBusy([website._id])
    }
  }

  async function syncSheetNow() {
    setGoogleSheetSyncing(true)
    try {
      const result = await request('/google-sheets/sync-now', { method: 'POST' })
      notifySuccess(result.synced ? `${result.synced} ${result.synced === 1 ? 'result' : 'results'} written to the sheet.` : 'The sheet is up to date.')
    } catch (error) { notifyError(error.message) } finally {
      request('/google-sheets/status').then(setGoogleSheetStatus).catch(() => {})
      setGoogleSheetSyncing(false)
    }
  }

  async function syncDomainSheetNow() {
    setDomainSheetSyncing(true)
    try {
      const result = await request('/google-sheets/sync-domain-now', { method: 'POST' })
      setGoogleSheetStatus((current) => ({
        ...current,
        domainSpreadsheetUrl: result.spreadsheetUrl,
        domainSyncError: null
      }))
      notifySuccess(`${result.rows} website ${result.rows === 1 ? 'record' : 'records'} synced to the Domain & Hosting sheet.`)
    } catch (error) {
      notifyError(error.message)
    } finally {
      request('/google-sheets/status').then(setGoogleSheetStatus).catch(() => {})
      setDomainSheetSyncing(false)
    }
  }

  async function handleIssueFilterChange(category) {
    setIssueFilter(category)
    if (!category) return
    if (!googleSheetStatus?.connected) {
      setToolsOpen(true)
      notifyError('Connect or reconnect Google before syncing Site Check issues.')
      return
    }
    if (!googleSheetStatus?.issueSpreadsheetUrl) {
      setToolsOpen(true)
      notifyError('Create the independent Site Check Issues spreadsheet first. The selected category will sync after setup.')
      return
    }

    setIssueSheetSyncingCategory(category)
    try {
      const result = await request('/google-sheets/issues/sync', {
        method: 'POST',
        body: JSON.stringify({ category })
      })
      setGoogleSheetStatus((current) => ({
        ...current,
        issueSpreadsheetUrl: result.spreadsheetUrl,
        issueLastCategory: result.migrated ? 'All categories' : category,
        issueLastSyncAt: new Date().toISOString(),
        issueSyncError: null
      }))
      notifySuccess(result.migrated
        ? 'All four issue tabs updated; Website Name removed from each tab.'
        : `${result.rows} ${result.rows === 1 ? 'issue site' : 'issue sites'} synced to the ${category} tab.`)
    } catch (error) {
      notifyError(error.message)
    } finally {
      request('/google-sheets/status').then(setGoogleSheetStatus).catch(() => {})
      setIssueSheetSyncingCategory('')
    }
  }

  async function createIndependentIssueSheet() {
    setIssueSheetBusy(true)
    try {
      const result = await request('/google-sheets/issues/create', { method: 'POST' })
      setGoogleSheetStatus((current) => ({
        ...current,
        issueSpreadsheetUrl: result.spreadsheetUrl,
        issueSyncError: null,
        issueLastCategory: 'All categories',
        issueLastSyncAt: new Date().toISOString()
      }))
      notifySuccess('Independent Site Check Issues spreadsheet created and populated.')
    } catch (error) {
      notifyError(error.message)
      request('/google-sheets/status').then(setGoogleSheetStatus).catch(() => {})
    } finally {
      setIssueSheetBusy(false)
    }
  }

  async function stopIndependentIssueSheetSync() {
    setIssueSheetBusy(true)
    try {
      await request('/google-sheets/sync', {
        method: 'DELETE',
        body: JSON.stringify({ scope: 'issues' })
      })
      setGoogleSheetStatus((current) => ({ ...current, issueSpreadsheetUrl: null, issueSyncError: null }))
      notifySuccess('Issue spreadsheet sync stopped. The Google Sheet was not deleted.')
    } catch (error) {
      notifyError(error.message)
    } finally {
      setIssueSheetBusy(false)
    }
  }

  async function copyWebsiteUrl(website) {
    setOpenSiteMenuId(null)
    try {
      await navigator.clipboard.writeText(website.url)
      notifySuccess('Website URL copied.')
    } catch (error) {
      notifyError(error.message || 'Could not copy website URL.')
    }
  }

  const openWebsiteActions = useCallback((event, websiteId) => {
    const triggerRect = event.currentTarget.getBoundingClientRect()
    const viewportWidth = document.documentElement.clientWidth
    const viewportHeight = window.visualViewport?.height || window.innerHeight
    const mobile = viewportWidth <= 760
    const gutter = 16
    const dialogWidth = Math.min(mobile ? 440 : 320, viewportWidth - gutter * 2)
    const mobileHeight = Math.min(viewportHeight * 0.8, 600)
    const preferredRight = triggerRect.right + gutter
    const preferredLeft = triggerRect.left - dialogWidth - gutter
    const left = mobile
      ? (viewportWidth - dialogWidth) / 2
      : preferredRight + dialogWidth <= viewportWidth - gutter
        ? preferredRight
        : preferredLeft >= gutter
          ? preferredLeft
          : Math.max(gutter, Math.min(preferredRight, viewportWidth - dialogWidth - gutter))
    const availableBelow = Math.max(0, viewportHeight - triggerRect.bottom - gutter)
    const availableAbove = Math.max(0, triggerRect.top - gutter)
    const preferredHeight = Math.min(390, viewportHeight - gutter * 2)
    const mobileDialogHeight = Math.min(mobileHeight, 270)
    const openAbove = availableBelow < Math.min(preferredHeight, 340) && availableAbove > availableBelow
    const top = mobile
      ? (viewportHeight - mobileDialogHeight) / 2
      : openAbove
        ? Math.max(gutter, triggerRect.top - Math.min(preferredHeight, availableAbove))
        : triggerRect.bottom
    const maxHeight = mobile
      ? mobileHeight
      : Math.max(0, Math.min(640, openAbove ? availableAbove : availableBelow))

    setSiteMenuPosition({ top, left, width: dialogWidth, maxHeight })
    setSiteMenuClosing(false)
    setOpenSiteMenuId(websiteId)
  }, [])

  const closeWebsiteActions = useCallback(() => {
    setSiteMenuClosing(true)
  }, [])

  const activeMenuWebsite = dashboard.websites.find((website) => website._id === openSiteMenuId)
  const activeMenuWebsiteNumber = dashboard.websites.findIndex((website) => website._id === openSiteMenuId) + 1

  const toggleWebsiteSelection = useCallback((id) => {
    setSelectedWebsiteIds((current) => current.includes(id) ? current.filter((selectedId) => selectedId !== id) : [...current, id])
  }, [])

  const toggleWebsiteExpanded = useCallback((id) => {
    setExpandedWebsiteId((current) => current === id ? null : id)
  }, [])

  const selectedIdSet = new Set(selectedWebsiteIds)
  const toggleDomainSelection = useCallback((id) => {
    setSelectedDomainIds((current) => current.includes(id) ? current.filter((selectedId) => selectedId !== id) : [...current, id])
    setDomainSelectionMode(true)
  }, [])
  function toggleDomainSelectionMode() {
    if (domainSelectionMode) setSelectedDomainIds([])
    setDomainSelectionMode((current) => !current)
  }
  const selectVisibleDomains = useCallback((ids, checked) => {
    setSelectedDomainIds((current) => checked ? [...new Set([...current, ...ids])] : current.filter((id) => !ids.includes(id)))
  }, [])

  async function deleteSelectedWebsites() {
    if (!selectedWebsiteIds.length) return
    const confirmed = await askForConfirmation({
      title: `Delete ${selectedWebsiteIds.length} selected websites?`,
      description: 'Their check history will also be permanently deleted. This action cannot be undone.',
      note: SHARED_INVENTORY_DELETE_NOTE,
      confirmLabel: 'Delete websites',
      danger: true
    })
    if (!confirmed) return
    setDeletingWebsites(true)
    setBulkDeleteKind('selected')
    const busyIds = [...selectedWebsiteIds]
    markSiteBusy(busyIds, 'Deleting')
    try {
      const result = await request('/websites/bulk-action', { method: 'POST', body: JSON.stringify({ action: 'delete', ids: selectedWebsiteIds }) })
      const deletedIds = new Set(selectedWebsiteIds)
      setSelectedWebsiteIds([])
      setSelectedDomainIds((current) => current.filter((id) => !deletedIds.has(id)))
      notifySuccess(`${result.deleted} selected websites deleted.`)
      await loadDashboard()
    } catch (error) { notifyError(error.message) } finally { setDeletingWebsites(false); setBulkDeleteKind(''); clearSiteBusy(busyIds) }
  }

  async function deleteSelectedDomainWebsites() {
    if (!selectedDomainIds.length) return
    const ids = [...selectedDomainIds]
    const confirmed = await askForConfirmation({
      title: `Delete ${ids.length} selected websites?`,
      description: 'Their check history will also be permanently deleted. This action cannot be undone.',
      note: SHARED_INVENTORY_DELETE_NOTE,
      confirmLabel: 'Delete websites',
      danger: true
    })
    if (!confirmed) return
    setDeletingWebsites(true)
    setBulkDeleteKind('domain-selected')
    markSiteBusy(ids, 'Deleting')
    try {
      const result = await request('/websites/bulk-action', { method: 'POST', body: JSON.stringify({ action: 'delete', ids }) })
      const deletedIds = new Set(ids)
      setSelectedDomainIds((current) => current.filter((id) => !deletedIds.has(id)))
      setSelectedWebsiteIds((current) => current.filter((id) => !deletedIds.has(id)))
      notifySuccess(`${result.deleted} selected websites deleted.`)
      await loadDashboard()
    } catch (error) { notifyError(error.message) } finally { setDeletingWebsites(false); setBulkDeleteKind(''); clearSiteBusy(ids) }
  }

  async function deleteAllWebsites() {
    const confirmed = await askForConfirmation({
      title: 'Delete all websites?',
      description: 'All websites and their check history will be permanently deleted. This action cannot be undone.',
      note: SHARED_INVENTORY_DELETE_NOTE,
      confirmLabel: 'Delete all',
      danger: true
    })
    if (!confirmed) return
    setDeletingWebsites(true)
    setBulkDeleteKind('all')
    const busyIds = dashboard.websites.map((website) => website._id)
    markSiteBusy(busyIds, 'Deleting')
    try {
      const result = await request('/websites', { method: 'DELETE' })
      setSelectedWebsiteIds([])
      setSelectedDomainIds([])
      setQuery('')
      notifySuccess(`${result.deleted} websites deleted.`)
      await loadDashboard('')
    } catch (error) { notifyError(error.message) } finally { setDeletingWebsites(false); setBulkDeleteKind(''); clearSiteBusy(busyIds) }
  }

  async function runAll() {
    const pausedIds = new Set(dashboard.websites.filter((website) => !website.active).map((website) => website._id))
    const selectedIds = selectedWebsiteIds.filter((id) => !pausedIds.has(id))
    if (selectedWebsiteIds.length && !selectedIds.length) {
      notifyError('The marked websites are paused. Resume them or mark other websites.')
      return
    }
    progressSignatureRef.current = ''
    const selectedSet = new Set(selectedIds)
    const total = selectedIds.length || dashboard.websites.filter((website) => website.active).length
    const runInProgress = dashboard.stats.runProgress?.status === 'running'
    const queuedLook = { status: 'pending', progressPercent: 0, progressStage: runInProgress ? 'Priority queued' : 'Queued', mobileProgressPercent: 0 }
    setDashboard((current) => ({
      ...current,
      websites: current.websites.map((website) => {
        const included = selectedIds.length ? selectedSet.has(website._id) : website.active
        return included && !isCheckOpen(website) ? { ...website, currentCheck: queuedLook } : website
      }),
      stats: runInProgress ? current.stats : { ...current.stats, runProgress: { status: 'running', total, completed: 0, processing: 0, pending: total, queued: total, cancelled: 0, percent: 0 } }
    }))
    if (googleSheetStatus?.spreadsheetUrl) {
      setGoogleSheetUrl(googleSheetStatus.spreadsheetUrl)
      setGoogleSheetMode('existing')
      setGoogleSheetSetupOpen(true)
    }
    try {
      const selectedCount = selectedIds.length
      const result = await request('/runs', { method: 'POST', body: JSON.stringify(selectedCount ? { websiteIds: selectedIds } : {}) })
      if (result.created) {
        const skippedNote = result.skipped ? ` ${result.skipped} already being checked ${result.skipped === 1 ? 'was' : 'were'} skipped.` : ''
        const noun = result.total === 1 ? 'website' : 'websites'
        notifySuccess(result.prioritized
          ? `${result.total} marked ${noun} will run first. The rest of the run continues after them.${skippedNote}`
          : `${result.joined ? 'Added to the run in progress' : 'Run queued'}: ${result.total} ${selectedCount ? 'selected ' : ''}${noun}.${skippedNote}`)
      } else notifyError(result.reason)
      await loadDashboard()
    } catch (error) { notifyError(error.message) }
  }

  async function runAllDomainChecks(websiteIds = null) {
    setDomainRunBusy(true)
    try {
      const ids = Array.isArray(websiteIds) ? [...new Set(websiteIds)] : null
      const result = await request('/domain-hosting/runs', { method: 'POST', body: JSON.stringify(ids?.length ? { websiteIds: ids } : {}) })
      if (!result.created) {
        if (result.run) setDomainRun(result.run)
        notifyError(result.reason || 'Could not start the domain checks.')
        return
      }
      setDomainRun(result.run)
      domainRunSignatureRef.current = `${result.run._id}:${result.run.status}:${result.run.completed}:${result.run.failed}`
      notifySuccess(`Domain and hosting checks queued for ${result.run.total} ${result.run.total === 1 ? 'site' : 'sites'}${result.run.scope === 'selected' ? ' selected' : ''}.`)
      await loadDashboard(query)
    } catch (error) {
      notifyError(error.message)
    } finally {
      setDomainRunBusy(false)
    }
  }

  function runDomainCheckForSite(websiteId) {
    closeWebsiteActions()
    runAllDomainChecks([websiteId])
  }

  async function cancelCurrentRun() {
    const runId = dashboard.stats.runProgress?.runId
    if (!runId) return
    const confirmed = await askForConfirmation({
      title: 'Cancel this run?',
      description: 'Queued websites will not be checked. Active browser checks will stop shortly.',
      confirmLabel: 'Cancel run',
      danger: true
    })
    if (!confirmed) return
    setCancelingRun(true)
    try {
      await request(`/runs/${runId}/cancel`, { method: 'POST' })
      notifySuccess('Run cancelled. Active browser checks are stopping.')
      await loadDashboard(query)
    } catch (error) { notifyError(error.message) } finally { setCancelingRun(false) }
  }

  async function cancelDomainHostingRun() {
    const runId = domainRun?._id
    if (!runId || domainRun.status !== 'running') return
    const confirmed = await askForConfirmation({
      title: 'Cancel domain checks?',
      description: 'Queued lookups will stop. Any lookup already underway may finish, but its result will not be saved.',
      confirmLabel: 'Cancel domain checks',
      danger: true
    })
    if (!confirmed) return
    setCancelingDomainRun(true)
    try {
      const result = await request(`/domain-hosting/runs/${runId}/cancel`, { method: 'POST' })
      setDomainRun(result.run)
      domainRunSignatureRef.current = `${result.run._id}:${result.run.status}:${result.run.completed}:${result.run.failed}`
      notifySuccess('Domain & Hosting checks cancelled.')
      await loadDashboard(query)
    } catch (error) { notifyError(error.message) } finally { setCancelingDomainRun(false) }
  }

  async function importUrls(event) {
    event.preventDefault()
    const submittedUrls = bulk
    setBulk('')
    setImportingUrls(true)
    try {
      const preview = await request('/import/preview', { method: 'POST', body: JSON.stringify({ urls: submittedUrls, scope: websiteDestination }) })
      const rows = preview.rows.filter((row) => row.valid)
      if (!rows.length) throw new Error('No new valid URLs found.')
      await request('/import/commit', { method: 'POST', body: JSON.stringify({ rows, scope: websiteDestination }) })
      setToolsOpen(false)
      if (websiteDestination === 'traffic') {
        setTrafficListRefreshKey((key) => key + 1)
        notifySuccess(`${rows.length} traffic websites imported.`)
      } else {
        const refreshed = await loadDashboard()
        if (refreshed) notifySuccess(`${rows.length} websites imported.`)
      }
    } catch (error) { notifyError(error.message) } finally { setImportingUrls(false) }
  }

  async function importSheet(event) {
    event.preventDefault()
    const submittedSheetUrl = sheetUrl
    setSheetUrl('')
    setSheetImportStatus('fetching')
    try {
      const preview = await request('/import/google-sheet/preview', { method: 'POST', body: JSON.stringify({ url: submittedSheetUrl, scope: websiteDestination }) })
      const rows = preview.rows.filter((row) => row.valid)
      if (!rows.length) throw new Error(`No valid website URLs found in Google Sheets tab "${preview.tab}" (${preview.sourceCount} rows read). Add a URL column or check the selected tab.`)
      setSheetImportStatus('saving')
      const result = await request('/import/google-sheet/commit', { method: 'POST', body: JSON.stringify({ rows, scope: websiteDestination }) })
      setToolsOpen(false)
      if (websiteDestination === 'traffic') {
        setTrafficListRefreshKey((key) => key + 1)
        notifySuccess(`Read ${preview.sourceCount} rows from tab "${preview.tab}". Added ${result.added} traffic websites and updated ${result.updated} existing traffic websites.`)
      } else {
        const refreshed = await loadDashboard()
        if (refreshed) notifySuccess(`Read ${preview.sourceCount} rows from tab "${preview.tab}". Added ${result.added} new websites and synced ${result.updated} existing websites.`)
      }
    } catch (error) { notifyError(error.message) } finally { setSheetImportStatus('') }
  }

  async function connectGoogleAccount() {
    setGoogleSheetBusy(true)
    try {
      const result = await request('/google-sheets/oauth/url')
      window.location.assign(result.url)
    } catch (error) {
      if (error.code === 'GOOGLE_AUTH_REVOKED') {
        setGoogleSheetStatus((current) => ({
          ...current,
          connected: false,
          email: null,
          ...(websiteDestination === 'traffic'
            ? { trafficSpreadsheetUrl: null }
            : { spreadsheetUrl: null, domainSpreadsheetUrl: null, issueSpreadsheetUrl: null })
        }))
        setGoogleSheetUrl('')
        setGoogleSheetSetupOpen(false)
        setGoogleSheetMode('new')
      }
      notifyError(error.message)
      setGoogleSheetBusy(false)
    }
  }

  async function createGoogleResultsSheet(event) {
    event.preventDefault()
    setGoogleSheetBusy(true)
    try {
      const result = await request('/google-sheets/create', {
        method: 'POST',
        body: JSON.stringify({
          scope: websiteDestination,
          mode: googleSheetMode,
          ...(googleSheetMode === 'existing' ? { spreadsheetUrl: googleSheetUrl } : {})
        })
      })
      const urlKey = websiteDestination === 'traffic' ? 'trafficSpreadsheetUrl' : 'spreadsheetUrl'
      setGoogleSheetStatus((current) => ({
        ...current,
        [urlKey]: result.spreadsheetUrl,
        ...(websiteDestination === 'site' ? { domainSpreadsheetUrl: result.domainSpreadsheetUrl || null } : {})
      }))
      setGoogleSheetUrl(result.spreadsheetUrl)
      setGoogleSheetMode('existing')
      setGoogleSheetSetupOpen(true)
      const destination = websiteDestination === 'traffic' ? 'Traffic Check' : 'Site Check + Domain & Hosting'
      notifySuccess(result.created ? `New ${destination} sheet created.` : `${destination} sheet destination updated.`)
    } catch (error) {
      notifyError(error.message)
    } finally {
      setGoogleSheetBusy(false)
    }
  }

  async function copyGoogleSheetUrl() {
    try {
      await navigator.clipboard.writeText(openSheetUrl || configuredSheetUrl)
      notifySuccess('Google Sheet URL copied.')
    } catch (error) {
      notifyError(error.message || 'Could not copy the Google Sheet URL.')
    }
  }

  async function stopGoogleSheetSync() {
    setGoogleSheetBusy(true)
    try {
      await request('/google-sheets/sync', {
        method: 'DELETE',
        body: JSON.stringify({ scope: websiteDestination })
      })
      setGoogleSheetStatus((current) => websiteDestination === 'traffic'
        ? { ...current, trafficSpreadsheetUrl: null }
        : { ...current, spreadsheetUrl: null, domainSpreadsheetUrl: null })
      setGoogleSheetMode('new')
      setGoogleSheetSetupOpen(false)
      notifySuccess(`${websiteDestination === 'traffic' ? 'Traffic Check' : 'Site Check + Domain & Hosting'} sheet sync stopped. Your Google Sheet was not deleted.`)
    } catch (error) {
      notifyError(error.message)
    } finally {
      setGoogleSheetBusy(false)
    }
  }

  const nbCounts = summarizeResults(dashboard.websites)
  const nbProgress = dashboard.stats.runProgress || {}
  const nbWorkerOnline = dashboard.stats.worker?.status === 'online'
  const nbRunning = nbProgress.status === 'running'
  // While a run is in progress, marked websites can still be run: they go to the front of the queue. "Run all" stays blocked.
  const nbPriorityRun = nbRunning && selectedWebsiteIds.length > 0
  const nbRunDisabled = !nbWorkerOnline || (nbRunning && !nbPriorityRun)
  const nbRunLabel = !nbWorkerOnline ? (nbRunning ? 'Waiting for worker...' : 'Worker offline') : nbPriorityRun ? `Run marked first (${selectedWebsiteIds.length})` : nbRunning ? 'Site Checks running...' : selectedWebsiteIds.length ? `Run ${selectedWebsiteIds.length} selected Site Checks` : 'Run all Site Checks'
    const nbProgressDetail = `${nbProgress.processing || 0} checking · ${nbProgress.queued || 0} queued · ${Math.max(0, (nbProgress.pending || 0) - (nbProgress.queued || 0))} waiting`
  const nbProgressTitle = runProgressTitle(nbProgress)
  const pausedCount = dashboard.websites.filter((website) => !website.active).length
  // Server sends this list without the search filter; fall back to the visible list for older servers.
  const pausedCheckSites = (dashboard.pausedCheckWebsites || dashboard.websites).filter((website) => website.active)
  // The bar steps aside while the add/import sheet or the navigation menu is open, so it never covers them.
  const showSiteSelectionBar = activeTab === 'site-check' && selectedWebsiteIds.length > 0 && !toolsOpen && !navMenuOpen
  const showDomainSelectionBar = activeTab === 'domain-hosting' && selectedDomainIds.length > 0 && !toolsOpen && !navMenuOpen
  const showSelectionBar = showSiteSelectionBar || showDomainSelectionBar
  const selectedItems = dashboard.websites.flatMap((website, index) => selectedIdSet.has(website._id) ? [{ website, number: index + 1 }] : [])
  const selectedActiveCount = dashboard.websites.filter((website) => selectedIdSet.has(website._id) && website.active).length
  const selectedPausedCount = dashboard.websites.filter((website) => selectedIdSet.has(website._id) && !website.active).length
  const selectedDomainIdSet = new Set(selectedDomainIds)
  const selectedDomainItems = dashboard.websites.flatMap((website, index) => selectedDomainIdSet.has(website._id) ? [{ website, number: index + 1 }] : [])
  const selectedDomainActiveCount = dashboard.websites.filter((website) => selectedDomainIdSet.has(website._id) && website.active).length
  const selectedDomainPausedCount = dashboard.websites.filter((website) => selectedDomainIdSet.has(website._id) && !website.active).length
  const configuredSheetUrl = websiteDestination === 'traffic'
    ? googleSheetStatus?.trafficSpreadsheetUrl || null
    : googleSheetStatus?.spreadsheetUrl || null
  const openSheetUrl = websiteDestination === 'traffic'
    ? configuredSheetUrl
    : activeTab === 'domain-hosting'
      ? googleSheetStatus?.domainSpreadsheetUrl || null
      : configuredSheetUrl
  const sheetPanelTitle = websiteDestination === 'traffic'
    ? 'Traffic Check sheet'
    : 'Site Check + Domain/Hosting sheet'
  const openSheetLabel = websiteDestination === 'traffic'
    ? 'Open Traffic Check sheet'
    : activeTab === 'domain-hosting'
      ? 'Open Domain & Hosting sheet'
      : 'Open Site Check + Domain/Hosting sheet'
  const selectedSheetSyncError = websiteDestination === 'traffic'
    ? googleSheetStatus?.trafficSyncError
    : activeTab === 'domain-hosting'
      ? googleSheetStatus?.domainSyncError
      : googleSheetStatus?.lastSyncError
  const selectedSheetPending = websiteDestination === 'site' && activeTab !== 'domain-hosting' ? googleSheetStatus?.pending : 0
  function selectWebsiteDestination(scope) {
    setWebsiteDestination(scope)
    const url = scope === 'traffic' ? googleSheetStatus?.trafficSpreadsheetUrl : googleSheetStatus?.spreadsheetUrl
    setGoogleSheetUrl(url || '')
    setGoogleSheetMode(url ? 'existing' : 'new')
    setGoogleSheetSetupOpen(true)
  }
  const progressCounts = { checking: nbProgress.processing || 0, queued: nbProgress.queued || 0, waiting: Math.max(0, (nbProgress.pending || 0) - (nbProgress.queued || 0)), paused: pausedCount }
  const progressFilterCount = progressFilter ? progressCounts[progressFilter] : 0
  const progressChips = [
    { key: 'checking', label: 'checking', title: 'Show websites being checked right now' },
    { key: 'queued', label: 'queued', title: 'Show websites queued for checking' },
    { key: 'waiting', label: 'waiting', title: 'Show websites waiting for their turn' },
    { key: 'paused', label: 'paused', title: 'Show paused websites and their pause reasons' }
  ].map((chip) => ({ ...chip, count: progressCounts[chip.key] }))
  const listedWebsites = dashboard.websites.filter((website) => matchesResultsFilter(website, summaryFilter, issueFilter)
    && matchesProgressFilter(website, progressFilter, progressFilterCount))
  const websiteIndexById = new Map(dashboard.websites.map((website, index) => [website._id, index]))
  const navStats = [
    { key: 'tracked', label: 'Tracked', value: dashboard.stats.total, minor: true, title: 'Show all sites', onClick: openWebsitesView },
    { key: 'active', label: 'Active', value: dashboard.stats.active, minor: true, title: 'Show active sites', onClick: openWebsitesView },
    { key: 'paused', label: 'Paused', value: pausedCount, minor: true, title: 'Show paused sites', onClick: () => openProgressFilter('paused') },
    { key: 'healthy', label: 'Healthy', value: nbCounts.healthy, tone: 'ok', title: 'Show healthy sites', pressed: summaryFilter === 'healthy', onClick: () => openResultsFilter('healthy') },
    { key: 'issues', label: 'Attention', value: nbCounts.issues, tone: 'bad', title: 'Show sites needing attention', pressed: summaryFilter === 'issues', onClick: () => openResultsFilter('issues') },
    { key: 'not-checked', label: 'Not checked', value: nbCounts.unchecked, minor: true, optional: true, title: 'Show unchecked sites', pressed: summaryFilter === 'not-checked', onClick: () => openResultsFilter('not-checked') },
    { key: 'cancelled', label: 'Cancelled', value: nbCounts.cancelled, minor: true, optional: true, title: 'Show cancelled checks', pressed: summaryFilter === 'cancelled', onClick: () => openResultsFilter('cancelled') }
  ].filter((stat) => !stat.optional || stat.value > 0 || stat.pressed)
  const trafficNavStats = [
    { key: 'tracked', label: 'Tracked', value: trafficNavSummary?.tracked ?? '—', minor: true, title: 'Show all Traffic Check sites', pressed: trafficNavSummary?.statusFilter === 'all', onClick: () => trafficNavSummary?.filterFromSummary?.('all') },
    { key: 'ready', label: 'Ready', value: trafficNavSummary?.ready ?? '—', tone: 'ok', title: 'Show Google-matched sites', pressed: trafficNavSummary?.statusFilter === 'mapped', onClick: () => trafficNavSummary?.filterFromSummary?.('mapped') },
    { key: 'setup', label: 'Needs setup', value: trafficNavSummary?.needsSetup ?? '—', tone: 'warn', title: 'Show sites needing setup', pressed: trafficNavSummary?.statusFilter === 'unmapped', onClick: () => trafficNavSummary?.filterFromSummary?.('unmapped') },
    { key: 'paused', label: 'Paused', value: trafficNavSummary?.paused ?? '—', minor: true, title: 'Show paused Traffic Check sites', pressed: trafficNavSummary?.statusFilter === 'paused', onClick: () => trafficNavSummary?.filterFromSummary?.('paused') },
    { key: 'live-users', label: 'Live users', value: trafficNavSummary?.liveUsers ?? '—', title: 'Show sites with live users', pressed: trafficNavSummary?.statusFilter === 'realtime', onClick: () => trafficNavSummary?.filterFromSummary?.('realtime') }
  ]
  const visibleNavStats = activeTab === 'traffic-check' ? trafficNavStats : navStats
  const trafficReadinessPercent = trafficNavSummary?.readyCoverage || 0
  const trafficReadinessTitle = trafficNavSummary
    ? `Google match coverage: ${trafficNavSummary.ready}/${trafficNavSummary.active} active`
    : 'Loading Google match coverage'
  const toggleTheme = () => setTheme((current) => current === 'dark' ? 'light' : 'dark')
  const signOut = () => { localStorage.removeItem('monitor_token'); setToken(null) }

  if (![APP_ROUTES.siteCheck, APP_ROUTES.domainHosting, APP_ROUTES.traffic].includes(routePath) && !repairPathMatch) return <Navigate to={APP_ROUTES.siteCheck} replace />

  if (!token) return <main className="login-shell">
    <div className="login-panel">
      <button className="theme-toggle login-theme-toggle" type="button" aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`} title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`} onClick={() => setTheme((current) => current === 'dark' ? 'light' : 'dark')}>
        {theme === 'dark' ? <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.93 4.93l1.42 1.42M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.42-1.42M17.66 6.34l1.41-1.41" /></svg> : <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20.4 15.3A9 9 0 0 1 8.7 3.6 9 9 0 1 0 20.4 15.3Z" /></svg>}
      </button>
      <span className="brand-mark login-mark" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M3 12h4l2.5-6 4 12 2.5-6H21" /></svg></span>
      <h1>Sign in to Web Monitor</h1>
      <p className="muted">Track homepage uptime, SSL, and contact and news links on desktop and mobile.</p>
      <form onSubmit={login}>
        <label>Username<input value={credentials.username} onChange={(event) => setCredentials({ ...credentials, username: event.target.value })} /></label>
        <label>Password<div className="password-field"><input type={showPassword ? 'text' : 'password'} value={credentials.password} onChange={(event) => setCredentials({ ...credentials, password: event.target.value })} disabled={loginLoading} /><button type="button" className="password-toggle" aria-label={showPassword ? 'Hide password' : 'Show password'} aria-pressed={showPassword} onClick={() => setShowPassword((visible) => !visible)} disabled={loginLoading}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z" /><circle cx="12" cy="12" r="3" />{!showPassword && <path d="m4 4 16 16" />}</svg></button></div></label>
        <button className="primary" type="submit" disabled={loginLoading} aria-busy={loginLoading}>{loginLoading && <span className="button-spinner" aria-hidden="true" />}{loginLoading ? 'Signing in...' : 'Sign in'}</button>
      </form>
    </div>
  </main>

  return <main className={`app-shell page-${activeTab}${showSelectionBar ? ' has-selection' : ''}`}>
    <div className="topbar-wrap" ref={topbarWrapRef}>
    <header className="topbar">
      <Link className="brand brand-home-link" to="/" aria-label="Web Monitor home" title="Go to Site Check">
        <span className="brand-mark" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M3 12h4l2.5-6 4 12 2.5-6H21" /></svg></span>
        <div><h1>Web Monitor</h1><p>{activeTab === 'domain-hosting' ? 'Domain registration and hosting details' : activeTab === 'traffic-check' ? 'GA4 and Search Console reports' : 'Daily health checks for your websites'}</p></div>
      </Link>
      <button type="button" className="nb-burger" aria-label={navMenuOpen ? 'Close menu' : 'Open menu'} title={navMenuOpen ? 'Close the navigation menu' : 'Open the navigation menu'} aria-expanded={navMenuOpen} aria-controls="nav-menu" onClick={() => setNavMenuOpen((open) => !open)}>
        <svg viewBox="0 0 24 24" aria-hidden="true">{navMenuOpen ? <path d="M6 6l12 12M18 6 6 18" /> : <path d="M4 7h16M4 12h16M4 17h16" />}</svg>
      </button>
      <SectionNavigation />
      <div className="top-actions">
        <GoogleAccountConnectButton status={googleSheetStatus} busy={googleSheetBusy} onClick={connectGoogleAccount} />
        <span className={`live-dot ${dashboard.stats.worker?.status === 'online' ? '' : 'worker-offline'}`}><span className="live-pulse" aria-hidden="true" /><span><span className="live-label">Worker </span>{dashboard.stats.worker?.status || 'offline'}</span></span>
        <button className="theme-toggle" type="button" aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`} title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`} onClick={() => setTheme((current) => current === 'dark' ? 'light' : 'dark')}>
          {theme === 'dark' ? <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.93 4.93l1.42 1.42M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.42-1.42M17.66 6.34l1.41-1.41" /></svg> : <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20.4 15.3A9 9 0 0 1 8.7 3.6 9 9 0 1 0 20.4 15.3Z" /></svg>}
        </button>
        <button className="ghost sign-out" title="Sign out of Web Monitor" onClick={() => { localStorage.removeItem('monitor_token'); setToken(null) }}>Sign out</button>
      </div>
    </header>
    </div>
    <header className="topbar-float" ref={floatBarRef} aria-hidden="true">
      <Link className="brand brand-home-link" to="/" aria-label="Web Monitor home" title="Go to Site Check">
        <span className="brand-mark" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M3 12h4l2.5-6 4 12 2.5-6H21" /></svg></span>
        <span className="float-title">Web Monitor</span>
      </Link>
      <div className="nb-summary" role="group" aria-label="Monitoring summary">
        {visibleNavStats.map((stat) => <button type="button" key={stat.key} className={`nb-stat${stat.tone ? ` ${stat.tone}` : ''}${stat.minor ? ' nb-minor' : ''}`} aria-pressed={stat.pressed === undefined ? undefined : stat.pressed} title={stat.title} onClick={stat.onClick} disabled={activeTab === 'traffic-check' && !trafficNavSummary}>
          {stat.tone && <i aria-hidden="true" />}<strong>{stat.value}</strong><span>{stat.label}</span>
        </button>)}
        {activeTab === 'traffic-check'
          ? <button type="button" className="nb-progress" title={trafficReadinessTitle} aria-label={`Google property readiness ${trafficNavSummary ? `${trafficReadinessPercent}%` : 'loading'}`} aria-pressed={trafficNavSummary?.statusFilter === 'mapped'} onClick={() => trafficNavSummary?.filterFromSummary?.('mapped')} disabled={!trafficNavSummary}>
            <b>{trafficNavSummary ? `${trafficReadinessPercent}%` : '—'}</b><span className="nb-bar"><i style={{ width: `${trafficReadinessPercent}%` }} /></span>
          </button>
          : <button type="button" className="nb-progress" title={`${nbProgress.percent || 0}% Site Check progress`} aria-label={`Check progress ${nbProgress.percent || 0}%. ${nbProgressDetail}`} onClick={jumpToProgress}>
            <b>{nbProgress.percent || 0}%</b><span className="nb-bar"><i style={{ width: `${nbProgress.percent || 0}%` }} /></span>
          </button>}
      </div>
      <SectionNavigation />
      <GoogleAccountConnectButton status={googleSheetStatus} busy={googleSheetBusy} onClick={connectGoogleAccount} />
      <div className="nb-chips" aria-label="Quick status">
        {visibleNavStats.filter((stat) => stat.tone).map((stat) => <button type="button" key={stat.key} className={`nb-chip ${stat.tone}`} aria-label={`${stat.value} ${stat.label}`} aria-pressed={stat.pressed === undefined ? undefined : stat.pressed} title={stat.title} onClick={stat.onClick} disabled={activeTab === 'traffic-check' && !trafficNavSummary}><i aria-hidden="true" />{stat.value}</button>)}
      </div>
      <button type="button" className="nb-burger" aria-label={navMenuOpen ? 'Close menu' : 'Open menu'} title={navMenuOpen ? 'Close the navigation menu' : 'Open the navigation menu'} aria-expanded={navMenuOpen} aria-controls="nav-menu" onClick={() => setNavMenuOpen((open) => !open)}>
        <svg viewBox="0 0 24 24" aria-hidden="true">{navMenuOpen ? <path d="M6 6l12 12M18 6 6 18" /> : <path d="M4 7h16M4 12h16M4 17h16" />}</svg>
      </button>
    </header>
    {navMenuOpen && <>
      <div className="nb-backdrop" onClick={() => setNavMenuOpen(false)} />
      <div className="nb-menu" id="nav-menu" role="dialog" aria-label="Navigation menu">
        <SectionNavigation onNavigate={() => setNavMenuOpen(false)} />
        <GoogleAccountConnectButton status={googleSheetStatus} busy={googleSheetBusy} onClick={() => { setNavMenuOpen(false); connectGoogleAccount() }} />
        <div className="nb-menu-head"><span>{activeTab === 'traffic-check' ? 'Google setup' : 'Check progress'}</span></div>
        <div className="nb-menu-progress">
          {activeTab === 'traffic-check'
            ? <button type="button" className="nb-menu-progress-link" aria-label={`Google property readiness ${trafficNavSummary ? `${trafficReadinessPercent}%` : 'loading'}`} aria-pressed={trafficNavSummary?.statusFilter === 'mapped'} title={trafficReadinessTitle} onClick={() => trafficNavSummary?.filterFromSummary?.('mapped')} disabled={!trafficNavSummary}>
              <span className="nb-menu-progress-top"><span>Google property coverage</span><b>{trafficNavSummary ? `${trafficReadinessPercent}%` : '—'}</b></span>
              <span className="nb-bar"><i style={{ width: `${trafficReadinessPercent}%` }} /></span>
              <small>{trafficNavSummary ? `${trafficNavSummary.ready} of ${trafficNavSummary.active} active websites ready` : 'Loading Traffic Check summary'}</small>
            </button>
            : <>
              <button type="button" className="nb-menu-progress-link" title="View Site Check progress" onClick={jumpToProgress}>
                <span className="nb-menu-progress-top"><span>{nbProgressTitle}</span><b>{nbProgress.percent || 0}%</b></span>
                <span className="nb-bar"><i style={{ width: `${nbProgress.percent || 0}%` }} /></span>
                <small>{nbProgress.completed || 0} of {nbProgress.total || 0} {nbProgress.scope === 'selected' ? 'selected ' : ''}websites checked</small>
              </button>
              <div className="nb-menu-chips">{progressChips.map((chip) => <button type="button" key={chip.key} className={`progress-chip${progressFilter === chip.key ? ' active' : ''}`} aria-pressed={progressFilter === chip.key} title={chip.title} disabled={chip.count === 0 && progressFilter !== chip.key} onClick={() => openProgressFilter(chip.key)}>{chip.count} {chip.label}</button>)}</div>
            </>}
        </div>
        <div className="nb-menu-head">
          <span>Overview</span>
          <span className={`live-dot ${activeTab === 'traffic-check' ? googleSheetStatus?.connected ? '' : 'worker-offline' : nbWorkerOnline ? '' : 'worker-offline'}`}><span className="live-pulse" aria-hidden="true" /><span>{activeTab === 'traffic-check' ? `Google ${googleSheetStatus?.connected ? 'connected' : 'not connected'}` : `Worker ${dashboard.stats.worker?.status || 'offline'}`}</span></span>
        </div>
        <div className="nb-menu-grid">
          {visibleNavStats.map((stat) => <button type="button" key={stat.key} className={`nb-tile${stat.tone ? ` ${stat.tone}` : ''}`} aria-pressed={stat.pressed === undefined ? undefined : stat.pressed} title={stat.title} onClick={stat.onClick} disabled={activeTab === 'traffic-check' && !trafficNavSummary}>
            <span>{stat.tone && <i aria-hidden="true" />}{stat.label}</span><strong>{stat.value}</strong>
          </button>)}
        </div>
        {activeTab !== 'traffic-check' && <>
          <button type="button" className="primary nb-menu-run" title="Run Site Checks" onClick={() => { setNavMenuOpen(false); runAll() }} disabled={nbRunDisabled} aria-busy={nbRunning}>{nbRunning && <span className="button-spinner" aria-hidden="true" />}{nbRunLabel}</button>
          {nbRunning && <button type="button" className="cancel-button" title="Cancel Site Check run" onClick={cancelCurrentRun} disabled={cancelingRun} aria-busy={cancelingRun}>{cancelingRun && <span className="button-spinner" aria-hidden="true" />}{cancelingRun ? 'Cancelling...' : 'Cancel run'}</button>}
        </>}
        <div className="nb-menu-footer">
          <button type="button" className="nb-menu-btn" title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`} onClick={toggleTheme}><ThemeIcon theme={theme} />{theme === 'dark' ? 'Light mode' : 'Dark mode'}</button>
          <button type="button" className="nb-menu-btn" title="Sign out of Web Monitor" onClick={signOut}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 4H5a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h4M16 8l4 4-4 4M20 12H9" /></svg>Sign out</button>
        </div>
      </div>
    </>}
    {activeTab === 'traffic-check' ? <TrafficCheckPage
      request={request}
      refreshKey={trafficListRefreshKey}
      googleStatus={googleSheetStatus}
      googleBusy={googleSheetBusy}
      onSummaryChange={setTrafficNavSummary}
      onConnect={connectGoogleAccount}
      onConfigureTrafficSheet={() => {
        selectWebsiteDestination('traffic')
        setToolsOpen(true)
      }}
      workerOnline={dashboard.stats.worker?.status === 'online'}
    /> : repairPathMatch ? <RepairWorkspacePage
      website={dashboard.websites.find((website) => website._id === repairWebsiteId)}
      loading={loading}
      request={request}
      onBack={() => navigate(APP_ROUTES.siteCheck)}
      onRunCheck={() => {
        const website = dashboard.websites.find((item) => item._id === repairWebsiteId)
        if (website) runWebsiteCheck(website)
      }}
    /> : <>
    {activeTab === 'site-check' && <section className="sc-overview" ref={siteIntroRef} aria-label="Site Check overview">
      <div className="sc-ov-top">
        <div className="sc-ov-title">
          <span className="sc-ov-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M3 12h4l2.5-6 4 12 2.5-6H21" /></svg></span>
          <div>
            <h2>Site Check</h2>
            <button type="button" className="sc-guide-toggle" title={siteIntroOpen ? 'Hide the guide to result status bars' : 'Explain the result status bars and colors'} aria-expanded={siteIntroOpen} aria-controls="site-check-guide" onClick={() => setSiteIntroOpen((open) => !open)}>{siteIntroOpen ? 'Hide guide' : 'How to read results'}</button>
          </div>
        </div>
        <div className="sc-kpis" role="group" aria-label="Website totals">
          <div><strong>{dashboard.stats.total}</strong><span>Tracked</span></div>
          <div className="ok"><strong>{dashboard.stats.active}</strong><span>Active</span></div>
          <button type="button" className="sc-kpi-btn" title="Show paused websites" aria-pressed={progressFilter === 'paused'} onClick={() => openProgressFilter('paused')}><strong>{pausedCount}</strong><span>Paused</span></button>
          <div className="ok"><strong>{dashboard.stats.healthy || 0}</strong><span>Healthy</span></div>
        </div>
        <div className="sc-ov-actions">
          <button className="primary run-button" title="Start Site Checks for all websites, or prioritize the selected websites" onClick={runAll} disabled={nbRunDisabled} aria-busy={nbRunning && !nbPriorityRun}>{nbRunning && !nbPriorityRun && <span className="button-spinner" aria-hidden="true" />}{nbRunLabel}</button>
          {dashboard.stats.runProgress?.status === 'running' && <button className="cancel-button" title="Stop the current Site Check run" onClick={cancelCurrentRun} disabled={cancelingRun} aria-busy={cancelingRun}>{cancelingRun && <span className="button-spinner" aria-hidden="true" />}{cancelingRun ? 'Cancelling...' : 'Cancel run'}</button>}
        </div>
      </div>
      <div className="run-progress" id="run-progress" aria-label="Website check progress">
        <div className="progress-heading">
          <strong>{runProgressTitle(dashboard.stats.runProgress)}</strong>
          <div className="progress-breakdown">{progressChips.map((chip, index) => <Fragment key={chip.key}>{index > 0 && <span aria-hidden="true"> · </span>}<button type="button" className={`progress-chip${progressFilter === chip.key ? ' active' : ''}`} aria-pressed={progressFilter === chip.key} disabled={chip.count === 0 && progressFilter !== chip.key} title={chip.title} onClick={() => openProgressFilter(chip.key)}>{chip.count} {chip.label}</button></Fragment>)}</div>
          <span>{dashboard.stats.runProgress.completed} of {dashboard.stats.runProgress.total} {dashboard.stats.runProgress.scope === 'selected' ? 'selected ' : ''}checked</span>
          <b>{dashboard.stats.runProgress.percent}%</b>
          <div className="paused-check-progress-menu">
            <button className="paused-check-progress-trigger site-menu-trigger" type="button" aria-label="View paused specific checks" title="See which websites have each individual check paused" aria-haspopup="menu" aria-expanded={pausedCheckMenuOpen} onClick={() => setPausedCheckMenuOpen((current) => !current)}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="5" r="1.8" /><circle cx="12" cy="12" r="1.8" /><circle cx="12" cy="19" r="1.8" /></svg>
            </button>
            {pausedCheckMenuOpen && <div className="paused-check-progress-popover" role="menu" aria-label="Paused specific checks">
              <span className="paused-check-progress-label">Paused specific checks</span>
              {PAUSABLE_CHECKS.map(({ key, label }) => {
                const count = pausedCheckSites.filter((website) => website.pausedChecks?.[key]?.paused).length
                return <button type="button" role="menuitem" key={key} className={count ? '' : 'is-empty'} title={`View the ${count} website${count === 1 ? '' : 's'} with ${label.toLowerCase()} paused`} onClick={() => { setPausedCheckMenuOpen(false); setPausedCheckDialogKey(key) }}>
                  <span>{label}</span><b>{count}</b>
                </button>
              })}
            </div>}
          </div>
        </div>
        <div className="progress-track" role="progressbar" aria-label="Check completion" aria-valuemin="0" aria-valuemax="100" aria-valuenow={dashboard.stats.runProgress.percent}>
          <span style={{ width: `${dashboard.stats.runProgress.percent}%` }}></span>
        </div>
        {nbRunning && dashboard.stats.runProgress.priorityOpen > 0 && <p className="priority-note" role="status"><SiteActionIcon name="play" />{dashboard.stats.runProgress.priorityOpen} marked {dashboard.stats.runProgress.priorityOpen === 1 ? 'website is' : 'websites are'} running first. The rest of the run is waiting and continues right after.</p>}
        {dashboard.stats.worker?.status !== 'online' && <p className="worker-help">Worker is offline.</p>}
      </div>
      {siteIntroOpen && <div className="sc-guide" id="site-check-guide">
        <span className="sc-guide-title">Each row shows 5 bars</span>
        <ol>{['Homepage', 'Desktop contact', 'Desktop news', 'Mobile contact', 'Mobile news'].map((label, index) => <li key={label}><b>{index + 1}</b>{label}</li>)}</ol>
        <p className="sc-key"><span><i className="ok" />Working</span><span><i className="warn" />Warning</span><span><i className="bad" />Failed</span><span><i className="none" />Not checked</span></p>
      </div>}
      <CheckSummary websites={dashboard.websites} summaryFilter={summaryFilter} setSummaryFilter={setSummaryFilter} issueFilter={issueFilter} setIssueFilter={setIssueFilter} onIssueFilterChange={handleIssueFilterChange} issueSpreadsheetUrl={googleSheetStatus?.issueSpreadsheetUrl} issueSheetSyncingCategory={issueSheetSyncingCategory} onOpenIssueSheetSetup={() => setToolsOpen(true)} />
    </section>}
    <section className="workspace">
      <div className="main-column">
        {activeTab === 'domain-hosting'
          ? <>
          <DomainHostingReport
            key={domainExpandedWebsiteId || 'domain-report'}
            websites={dashboard.websites}
            loading={loading}
            run={domainRun}
            running={domainRunBusy || domainRun?.status === 'running'}
            cancelingRun={cancelingDomainRun}
            workerOnline={nbWorkerOnline}
            onRunAll={runAllDomainChecks}
            onCancelRun={cancelDomainHostingRun}
            onOpenSite={navigateSiteCheckDetails}
            selectedWebsiteId={domainExpandedWebsiteId}
            selectedIds={selectedDomainIds}
            selectionMode={domainSelectionMode}
            onToggleSelectionMode={toggleDomainSelectionMode}
            onToggleMark={toggleDomainSelection}
            onSelectVisible={selectVisibleDomains}
            onDeleteSelected={deleteSelectedDomainWebsites}
            onDeleteAll={deleteAllWebsites}
            deleting={deletingWebsites}
            selectedDeleteBusy={bulkDeleteKind === 'domain-selected'}
            allDeleteBusy={bulkDeleteKind === 'all'}
            onOpenActions={openWebsiteActions}
            openSiteMenuId={openSiteMenuId}
            closeWebsiteActions={closeWebsiteActions}
          />
          {showDomainSelectionBar && <SelectionBar
            items={selectedDomainItems}
            count={selectedDomainIds.length}
            activeCount={selectedDomainActiveCount}
            pausedCount={selectedDomainPausedCount}
            running={domainRunBusy || domainRun?.status === 'running'}
            runDisabled={!nbWorkerOnline || domainRunBusy || domainRun?.status === 'running'}
            workerOnline={nbWorkerOnline}
            deleting={deletingWebsites}
            deleteBusy={bulkDeleteKind === 'domain-selected'}
            onRun={() => runAllDomainChecks(selectedDomainIds)}
            onPause={() => openBulkPause(selectedDomainIds)}
            onResume={() => resumeSelected(selectedDomainIds)}
            onDelete={deleteSelectedDomainWebsites}
            onClear={() => setSelectedDomainIds([])}
            onRemove={toggleDomainSelection}
            onJump={(id) => document.getElementById(`domain-result-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })}
            runLabel="Run domain"
            runWhileRunningLabel="Checking"
            runDescription="domain checks"
          />}
          {activeMenuWebsite && siteMenuPosition && <div className={`site-actions-backdrop ${siteMenuClosing ? 'is-closing' : ''}`} onMouseDown={(event) => {
            if (event.target === event.currentTarget) closeWebsiteActions()
          }} onWheelCapture={(event) => {
            if (!event.target.closest('.site-actions-list')) event.preventDefault()
          }} onTouchMoveCapture={(event) => {
            if (!event.target.closest('.site-actions-list')) event.preventDefault()
          }}>
            <section className="site-actions-dialog" role="dialog" aria-modal="true" aria-labelledby="site-actions-title" aria-describedby="site-actions-url">
              <header className="site-actions-heading">
                <div className="site-actions-title-group">
                  <span className="site-actions-number" aria-label={`Website ${activeMenuWebsiteNumber}`}>#{String(activeMenuWebsiteNumber).padStart(2, '0')}</span>
                  <div><h2 id="site-actions-title">{activeMenuWebsite.name}</h2><p id="site-actions-url">{activeMenuWebsite.url}</p></div>
                </div>
                <button className="site-actions-close" type="button" ref={siteMenuCloseButtonRef} aria-label="Close website actions" title="Close website actions" onClick={closeWebsiteActions}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg></button>
              </header>
              <nav className="site-actions-list" aria-label="Domain and website actions">
                <a href={activeMenuWebsite.url} target="_blank" rel="noreferrer" title={`Open ${activeMenuWebsite.url} in a new tab`} onClick={() => setOpenSiteMenuId(null)}><SiteActionIcon name="open" />Open website</a>
                <button type="button" title={!nbWorkerOnline ? 'The worker must be online to run a domain check' : 'Run a domain and hosting lookup for this website'} onClick={() => runDomainCheckForSite(activeMenuWebsite._id)} disabled={!nbWorkerOnline || domainRunBusy || domainRun?.status === 'running'}><SiteActionIcon name="check" />{domainRunBusy || domainRun?.status === 'running' ? 'Domain check in progress' : 'Run domain check'}</button>
                <button type="button" title={`Open domain and hosting details for ${activeMenuWebsite.name}`} onClick={() => { setDomainExpandedWebsiteId(activeMenuWebsite._id); closeWebsiteActions() }}><SiteActionIcon name="info" />Show domain details</button>
                <button type="button" title={`${selectedDomainIds.includes(activeMenuWebsite._id) ? 'Remove' : 'Add'} this website ${selectedDomainIds.includes(activeMenuWebsite._id) ? 'from' : 'to'} the selection`} onClick={() => { toggleDomainSelection(activeMenuWebsite._id); closeWebsiteActions() }}><SiteActionIcon name="tick" />{selectedDomainIds.includes(activeMenuWebsite._id) ? 'Unmark website' : 'Mark website'}</button>
                <button type="button" title="Copy this website URL to the clipboard" onClick={() => copyWebsiteUrl(activeMenuWebsite)}><SiteActionIcon name="copy" />Copy URL</button>
                {!activeMenuWebsite.active && <button type="button" onClick={() => {
                  setSiteMenuClosing(false)
                  setOpenSiteMenuId(null)
                  setPauseReasonWebsite(activeMenuWebsite)
                }} title="View the reason this website is paused"><SiteActionIcon name="info" />Why paused?</button>}
                <button type="button" title={activeMenuWebsite.active ? 'Stop monitoring and checking this website' : 'Resume monitoring and checking this website'} onClick={() => toggleWebsite(activeMenuWebsite)}><SiteActionIcon name={activeMenuWebsite.active ? 'pause' : 'play'} />{activeMenuWebsite.active ? 'Pause monitoring' : 'Resume monitoring'}</button>
                <button className="danger" type="button" title="Permanently remove this website" onClick={() => deleteWebsite(activeMenuWebsite)} disabled={deletingWebsites}><SiteActionIcon name="delete" />Delete website</button>
              </nav>
            </section>
          </div>}
          </>
          : <>
        {progressFilter && <div className="progress-filter-banner" role="status">
          <span>Showing only <strong>{progressFilter}</strong> websites ({listedWebsites.length})</span>
          <button type="button" title="Remove the current progress filter and show every website" onClick={() => setProgressFilter('')}>Show all</button>
        </div>}
        <div className="section-heading" id="websites-list">
          <div><h2>Websites</h2><p className="muted">{dashboard.websites.length} {dashboard.websites.length === 1 ? 'site' : 'sites'}{query ? ' match your search' : ' in your inventory'}</p></div>
          <div className="site-list-search-actions">
            <div className="search-field">
              <input ref={searchInputRef} className="search" type="search" value={query} onChange={(event) => { setQuery(event.target.value); loadDashboard(event.target.value) }} placeholder="Search sites..." aria-label="Search sites" title="Search websites by name or URL" />
              {query && <button className="search-clear" type="button" aria-label="Clear search" title="Clear the website search" onClick={() => { setQuery(''); loadDashboard(''); searchInputRef.current?.focus() }}>×</button>}
            </div>
            <button
              className="selection-mode-toggle"
              type="button"
              aria-pressed={siteSelectionMode}
              title={siteSelectionMode ? 'Finish selecting websites and clear the selection' : 'Select websites for bulk actions'}
              onClick={() => {
                if (siteSelectionMode) setSelectedWebsiteIds([])
                setSiteSelectionMode((current) => !current)
              }}
            >
              <SiteActionIcon name="tick" />{siteSelectionMode ? 'Done' : 'Select'}
            </button>
          </div>
        </div>
        {siteSelectionMode && <div className="website-actions">
          <label className="select-all-control">
            <input
              className="site-select"
              type="checkbox"
              aria-label="Select all visible websites"
              title="Select or deselect every website currently shown"
              checked={listedWebsites.length > 0 && listedWebsites.every((website) => selectedWebsiteIds.includes(website._id))}
              onChange={(event) => setSelectedWebsiteIds((current) => event.target.checked
                ? [...new Set([...current, ...listedWebsites.map((website) => website._id)])]
                : current.filter((id) => !listedWebsites.some((website) => website._id === id)))}
              disabled={loading || deletingWebsites || listedWebsites.length === 0}
            />
            <span>Select all sites</span>
          </label>
          <button className="delete-button" title="Permanently remove the selected websites" onClick={deleteSelectedWebsites} disabled={!selectedWebsiteIds.length || deletingWebsites} aria-busy={bulkDeleteKind === 'selected'}>{bulkDeleteKind === 'selected' && <span className="button-spinner" aria-hidden="true" />}{bulkDeleteKind === 'selected' ? 'Deleting...' : `Delete selected (${selectedWebsiteIds.length})`}</button>
          <button className="delete-button" title="Permanently remove every website from the list" onClick={deleteAllWebsites} disabled={deletingWebsites} aria-busy={bulkDeleteKind === 'all'}>{bulkDeleteKind === 'all' && <span className="button-spinner" aria-hidden="true" />}{bulkDeleteKind === 'all' ? 'Deleting...' : 'Delete all'}</button>
        </div>}
        <div className={`site-list${siteSelectionMode ? ' is-select-mode' : ''}`}>
          {loading ? <SiteListSkeleton /> : listedWebsites.map((website) => <SiteRow
            key={website._id}
            website={website}
            index={websiteIndexById.get(website._id)}
            selectionMode={siteSelectionMode}
            selected={selectedIdSet.has(website._id)}
            highlighted={jumpedWebsiteId === website._id}
            expanded={expandedWebsiteId === website._id}
            menuOpen={openSiteMenuId === website._id}
            deleting={deletingWebsites}
            busy={siteBusy[website._id] || ''}
            onToggleSelect={toggleWebsiteSelection}
            onToggleExpand={toggleWebsiteExpanded}
            onOpenActions={openWebsiteActions}
            onCloseActions={closeWebsiteActions}
            onOpenPaused={setPauseReasonWebsite}
            onManageChecks={openChecksDialog}
            onOpenDomainHosting={navigateDomainHosting}
            onOpenRepair={(website) => navigate(`/repairs/${encodeURIComponent(website._id)}`)}
          />)}
          {!loading && !dashboard.websites.length && <p className="muted empty">No websites yet. Add your first monitored site.</p>}
          {!loading && dashboard.websites.length > 0 && (progressFilter || summaryFilter || issueFilter) && !listedWebsites.length && <p className="muted empty">{progressFilter ? `No websites are currently ${progressFilter}.` : 'No websites match these filters.'}</p>}
        </div>
        {showSiteSelectionBar && <SelectionBar
          items={selectedItems}
          count={selectedWebsiteIds.length}
          activeCount={selectedActiveCount}
          pausedCount={selectedPausedCount}
          running={nbRunning}
          runDisabled={nbRunDisabled}
          workerOnline={nbWorkerOnline}
          deleting={deletingWebsites}
          deleteBusy={bulkDeleteKind === 'selected'}
          onRun={runAll}
          onPause={() => openBulkPause(selectedWebsiteIds)}
          onResume={() => resumeSelected(selectedWebsiteIds)}
          onDelete={deleteSelectedWebsites}
          onClear={() => setSelectedWebsiteIds([])}
          onRemove={toggleWebsiteSelection}
          onJump={jumpToSiteResult}
        />}
        {activeMenuWebsite && siteMenuPosition && <div className={`site-actions-backdrop ${siteMenuClosing ? 'is-closing' : ''}`} onMouseDown={(event) => {
          if (event.target === event.currentTarget) closeWebsiteActions()
        }} onWheelCapture={(event) => {
          if (!event.target.closest('.site-actions-list')) event.preventDefault()
        }} onTouchMoveCapture={(event) => {
          if (!event.target.closest('.site-actions-list')) event.preventDefault()
        }}>
          <section className="site-actions-dialog" role="dialog" aria-modal="true" aria-labelledby="site-actions-title" aria-describedby="site-actions-url">
            <header className="site-actions-heading">
              <div className="site-actions-title-group">
                <span className="site-actions-number" aria-label={`Website ${activeMenuWebsiteNumber}`}>#{String(activeMenuWebsiteNumber).padStart(2, '0')}</span>
                <div><h2 id="site-actions-title">{activeMenuWebsite.name}</h2><p id="site-actions-url">{activeMenuWebsite.url}</p></div>
              </div>
              <button className="site-actions-close" type="button" ref={siteMenuCloseButtonRef} aria-label="Close website actions" title="Close website actions" onClick={closeWebsiteActions}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg></button>
            </header>
            <nav className="site-actions-list" aria-label="Website actions">
              <a href={activeMenuWebsite.url} target="_blank" rel="noreferrer" title={`Open ${activeMenuWebsite.url} in a new tab`} onClick={() => setOpenSiteMenuId(null)}><SiteActionIcon name="open" />Open website</a>
              <button type="button" title={!activeMenuWebsite.active ? 'Resume monitoring before running a check' : dashboard.stats.worker?.status !== 'online' ? 'The worker must be online to run a check' : isCheckProcessing(activeMenuWebsite) ? 'This website is already being checked' : isCheckOpen(activeMenuWebsite) ? 'Move this queued website to the front of the check queue' : 'Queue a check for this website'} onClick={() => runWebsiteCheck(activeMenuWebsite)} disabled={!activeMenuWebsite.active || dashboard.stats.worker?.status !== 'online' || runningWebsiteId === activeMenuWebsite._id || isCheckProcessing(activeMenuWebsite)}><SiteActionIcon name="check" />{runningWebsiteId === activeMenuWebsite._id ? 'Queueing check...' : isCheckProcessing(activeMenuWebsite) ? 'Check in progress' : isCheckOpen(activeMenuWebsite) ? 'Run this first' : 'Run check now'}</button>
              <button type="button" title={`${selectedWebsiteIds.includes(activeMenuWebsite._id) ? 'Remove' : 'Add'} this website ${selectedWebsiteIds.includes(activeMenuWebsite._id) ? 'from' : 'to'} the selection`} onClick={() => { toggleWebsiteSelection(activeMenuWebsite._id); closeWebsiteActions() }}><SiteActionIcon name="tick" />{selectedWebsiteIds.includes(activeMenuWebsite._id) ? 'Unmark website' : 'Mark website'}</button>
              <button type="button" title="Copy this website URL to the clipboard" onClick={() => copyWebsiteUrl(activeMenuWebsite)}><SiteActionIcon name="copy" />Copy URL</button>
              {!activeMenuWebsite.active && <button type="button" onClick={() => {
                setSiteMenuClosing(false)
                setOpenSiteMenuId(null)
                setPauseReasonWebsite(activeMenuWebsite)
              }} title="View the reason this website is paused"><SiteActionIcon name="info" />Why paused?</button>}
              <button type="button" onClick={() => openChecksDialog(activeMenuWebsite)} disabled={!activeMenuWebsite.active} title={activeMenuWebsite.active ? 'Choose whether to pause the homepage, loading time, news or contact check' : 'Resume monitoring before changing individual checks'}><SiteActionIcon name="pause" />Pause specific checks</button>
              <button type="button" title={activeMenuWebsite.active ? 'Stop monitoring and checking this website' : 'Resume monitoring and checking this website'} onClick={() => toggleWebsite(activeMenuWebsite)}><SiteActionIcon name={activeMenuWebsite.active ? 'pause' : 'play'} />{activeMenuWebsite.active ? 'Pause monitoring' : 'Resume monitoring'}</button>
              <button className="danger" type="button" title="Permanently remove this website" onClick={() => deleteWebsite(activeMenuWebsite)} disabled={deletingWebsites}><SiteActionIcon name="delete" />Delete website</button>
            </nav>
          </section>
        </div>}
          </>}
      </div>
    </section>
    </>}
    <div className={`tools-modal-backdrop ${toolsOpen ? 'tools-open' : ''}`} onMouseDown={(event) => {
      if (event.target === event.currentTarget) setToolsOpen(false)
    }}>
      <aside className="side-column" id="site-tools" role="dialog" aria-label="Add and import websites" aria-modal={toolsOpen || undefined} aria-hidden={!toolsOpen} aria-labelledby="tools-modal-title" onMouseDown={(event) => event.stopPropagation()}>
        <div className="tools-modal-heading">
          <h2 id="tools-modal-title">Add / import sites</h2>
          <button className="tools-modal-close" type="button" ref={toolsCloseButtonRef} aria-label="Close add and import sites" title="Close the add and import panel" onClick={() => setToolsOpen(false)}>×</button>
        </div>
        <nav className="website-destination-tabs" aria-label="Website destination">
          <button type="button" className={websiteDestination === 'site' ? 'active' : ''} aria-pressed={websiteDestination === 'site'} title="Set up a spreadsheet for Site Check and Domain & Hosting data" onClick={() => selectWebsiteDestination('site')}>Site Check + Domain/Hosting</button>
          <button type="button" className={websiteDestination === 'traffic' ? 'active' : ''} aria-pressed={websiteDestination === 'traffic'} title="Set up a separate spreadsheet for Traffic Check reports" onClick={() => selectWebsiteDestination('traffic')}>Traffic Check</button>
        </nav>
        <section className="tool-panel results-sheet-panel">
          <div className="results-sheet-header">
            <span className="results-sheet-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24"><rect x="4" y="3" width="16" height="18" rx="2" /><path d="M8 8h8M8 12h8M8 16h4" /></svg>
            </span>
            <div><h2>{sheetPanelTitle}</h2><p className="panel-sub">{websiteDestination === 'traffic' ? 'Save Traffic Check reports to their own spreadsheet' : 'Save Site Check and Domain & Hosting data together'}</p></div>
            {configuredSheetUrl && (activeTab !== 'domain-hosting' || openSheetUrl) && <span className={`results-sheet-badge${selectedSheetSyncError ? ' is-problem' : selectedSheetPending ? ' is-waiting' : ''}`}><span />{selectedSheetSyncError ? 'Sync problem' : selectedSheetPending ? `${selectedSheetPending} waiting` : 'Synced'}</span>}
          </div>
          {!googleSheetStatus ? <p className="muted results-sheet-copy">Checking Google Sheets connection…</p>
            : !googleSheetStatus.configured ? <p className="muted results-sheet-copy">Google Sheets is not configured on the server.</p>
              : !googleSheetStatus.connected ? <>
                <p className="muted results-sheet-copy">Connect Google to save {websiteDestination === 'traffic' ? 'Traffic Check reports' : 'Site Check and Domain & Hosting results'} to a sheet.</p>
                <GoogleConnectButton status={googleSheetStatus} busy={googleSheetBusy} onClick={connectGoogleAccount} />
              </> : <>
                <div className="results-sheet-account-row">
                  <p className="results-sheet-account">Connected as <strong>{googleSheetStatus.email}</strong></p>
                  <GoogleConnectButton status={googleSheetStatus} busy={googleSheetBusy} onClick={connectGoogleAccount} />
                </div>
                {openSheetUrl && <>
                  <a className="results-sheet-open" href={openSheetUrl} target="_blank" rel="noreferrer" title={`Open ${openSheetLabel} in a new tab`}>
                    <span>{openSheetLabel}</span><span aria-hidden="true">↗</span>
                  </a>
                </>}
                {websiteDestination === 'site' && activeTab === 'domain-hosting' && configuredSheetUrl && !openSheetUrl && <p className="results-sheet-copy">Sync saved Domain & Hosting results to create and open this worksheet.</p>}
                {websiteDestination === 'traffic' && !configuredSheetUrl && <p className="results-sheet-copy">Traffic Check reports use a separate spreadsheet. Create one or choose an existing spreadsheet below.</p>}
                {configuredSheetUrl && <>
                  <div className="google-sheet-actions">
                    {openSheetUrl && <button className="google-sheet-link-button" type="button" title="Copy the spreadsheet link to the clipboard" onClick={copyGoogleSheetUrl}>Copy link</button>}
                    <button className="google-sheet-link-button" type="button" onClick={() => {
                      setGoogleSheetMode('new')
                      setGoogleSheetSetupOpen(true)
                    }} title="Choose a different Google spreadsheet">Change destination</button>
                    {websiteDestination === 'site' && activeTab === 'site-check' && (googleSheetStatus.pending > 0 || googleSheetStatus.lastSyncError) && <button className="google-sheet-link-button" type="button" title="Retry syncing pending Site Check results to Google Sheets" onClick={syncSheetNow} disabled={googleSheetSyncing} aria-busy={googleSheetSyncing}>{googleSheetSyncing ? 'Syncing…' : 'Sync now'}</button>}
                    {websiteDestination === 'site' && activeTab === 'domain-hosting' && <button className="google-sheet-link-button" type="button" title="Sync Domain & Hosting results to Google Sheets" onClick={syncDomainSheetNow} disabled={domainSheetSyncing} aria-busy={domainSheetSyncing}>{domainSheetSyncing ? 'Syncing…' : 'Sync Domain & Hosting'}</button>}
                  </div>
                  {selectedSheetSyncError && <p className="results-sheet-problem" role="status">{sheetPanelTitle} sync failed: {selectedSheetSyncError}{websiteDestination === 'traffic' ? ' Get a report again to retry.' : activeTab === 'domain-hosting' ? ' Use Sync Domain & Hosting or run the domain check again.' : ' It will retry automatically.'}</p>}
                </>}
                {(!configuredSheetUrl || googleSheetSetupOpen) && <>
                  <p className="results-sheet-copy">{configuredSheetUrl ? 'Choose a new destination' : `Choose where to save ${websiteDestination === 'traffic' ? 'Traffic Check reports' : 'Site Check and Domain & Hosting results'}`}</p>
                  <div className="google-sheet-choices">
                    <button className={googleSheetMode === 'new' ? 'selected' : ''} type="button" title="Create and use a new Google spreadsheet" onClick={() => setGoogleSheetMode('new')} disabled={googleSheetBusy}>New sheet</button>
                    <button className={googleSheetMode === 'existing' ? 'selected' : ''} type="button" title="Use a Google spreadsheet that already exists" onClick={() => {
                      setGoogleSheetMode('existing')
                      if (configuredSheetUrl) setGoogleSheetUrl(configuredSheetUrl)
                    }} disabled={googleSheetBusy}>Existing sheet</button>
                  </div>
                  <form onSubmit={createGoogleResultsSheet} aria-busy={googleSheetBusy}>
                    {googleSheetMode === 'existing' && <>
                      <div className="google-sheet-url-input">
                        <input required type="url" aria-label="Existing Google Sheets URL" title="Paste a Google Sheets URL where you have edit access" placeholder="Paste Google Sheets link" value={googleSheetUrl} onChange={(event) => setGoogleSheetUrl(event.target.value)} disabled={googleSheetBusy} />
                        {googleSheetUrl && <button className="google-sheet-url-clear" type="button" aria-label="Clear Google Sheets URL" title="Clear URL" onClick={() => setGoogleSheetUrl('')} disabled={googleSheetBusy}><svg viewBox="0 0 16 16" aria-hidden="true"><path d="m4 4 8 8m0-8-8 8" /></svg></button>}
                      </div>
                      <small className="muted">{websiteDestination === 'traffic' ? 'Paste a different spreadsheet URL for Traffic Check. It will remain separate from Site Check + Domain/Hosting.' : 'Paste a spreadsheet link with edit access. Site Check results and Domain & Hosting reports are kept in this spreadsheet.'}</small>
                    </>}
                    <button className="secondary" type="submit" disabled={googleSheetBusy || (websiteDestination === 'site' && (loading || dashboard.websites.length === 0))} title={websiteDestination === 'site' && !dashboard.websites.length ? 'Add at least one website first' : googleSheetMode === 'new' ? 'Create a new spreadsheet and save results there' : 'Save results to the selected spreadsheet'} aria-busy={googleSheetBusy}>{googleSheetBusy && <span className="button-spinner" aria-hidden="true" />}{googleSheetBusy ? 'Saving…' : googleSheetMode === 'new' ? 'Create new sheet' : 'Use this sheet'}</button>
                    {websiteDestination === 'site' && !loading && dashboard.websites.length === 0 && <small className="muted">Add at least one website before saving Site Check and Domain & Hosting results.</small>}
                    {configuredSheetUrl && <button className="google-sheet-cancel" type="button" title="Close without changing the spreadsheet destination" onClick={() => setGoogleSheetSetupOpen(false)} disabled={googleSheetBusy}>Cancel</button>}
                  </form>
                </>}
                {configuredSheetUrl && <button className="google-sheet-stop" type="button" title="Stop automatically syncing results to this spreadsheet" onClick={stopGoogleSheetSync} disabled={googleSheetBusy} aria-busy={googleSheetBusy}>{googleSheetBusy && <span className="button-spinner" aria-hidden="true" />}{googleSheetBusy ? 'Please wait...' : 'Stop syncing'}</button>}
              </>}
        </section>
        {activeTab === 'site-check' && <section className="tool-panel results-sheet-panel issue-sheet-settings">
          <div className="results-sheet-header">
            <span className="results-sheet-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24"><rect x="4" y="3" width="16" height="18" rx="2" /><path d="M8 8h8M8 12h8M8 16h4" /></svg>
            </span>
            <div><h2>Independent Site Check Issues</h2><p className="panel-sub">A separate workbook, not connected to the Site Check + Domain &amp; Hosting sheet</p></div>
          </div>
          {!googleSheetStatus ? <p className="muted results-sheet-copy">Checking Google Sheets connection…</p>
            : !googleSheetStatus.configured ? <p className="muted results-sheet-copy">Google Sheets is not configured on the server.</p>
              : !googleSheetStatus.connected ? <>
                <p className="muted results-sheet-copy">Connect Google to create the independent issue workbook.</p>
                <GoogleConnectButton status={googleSheetStatus} busy={googleSheetBusy} onClick={connectGoogleAccount} />
              </> : googleSheetStatus.issueSpreadsheetUrl ? <>
                <a className="results-sheet-open" href={googleSheetStatus.issueSpreadsheetUrl} target="_blank" rel="noreferrer" title="Open the independent Site Check Issues spreadsheet">
                  <span>Open independent issue spreadsheet</span><span aria-hidden="true">↗</span>
                </a>
                {googleSheetStatus.issueLastCategory && <p className="results-sheet-copy">Last synced: {googleSheetStatus.issueLastCategory}{googleSheetStatus.issueLastSyncAt ? ` · ${displayDate(googleSheetStatus.issueLastSyncAt)}` : ''}</p>}
                {googleSheetStatus.issueSyncError && <p className="results-sheet-problem" role="status">Issue sheet sync failed: {googleSheetStatus.issueSyncError}</p>}
                <button className="google-sheet-stop" type="button" title="Stop syncing to this independent issue spreadsheet without deleting it" onClick={stopIndependentIssueSheetSync} disabled={issueSheetBusy} aria-busy={issueSheetBusy}>{issueSheetBusy ? 'Please wait...' : 'Stop issue-sheet sync'}</button>
              </> : <>
                <p className="muted results-sheet-copy">Create a new private workbook with separate tabs for Homepage load time, Homepage availability, News, and Contact. Existing issues are included; choosing a category in Results updates only its tab.</p>
                <button className="secondary" type="button" onClick={createIndependentIssueSheet} disabled={issueSheetBusy} aria-busy={issueSheetBusy}>{issueSheetBusy && <span className="button-spinner" aria-hidden="true" />}{issueSheetBusy ? 'Creating issue spreadsheet...' : 'Create independent issue spreadsheet'}</button>
                {googleSheetStatus.issueSyncError && <p className="results-sheet-problem" role="status">Issue sheet setup failed: {googleSheetStatus.issueSyncError}</p>}
              </>}
        </section>}
        <section className="tool-panel"><h2>Add a {websiteDestination === 'traffic' ? 'Traffic Check' : 'Site Check + Domain/Hosting'} website</h2><form onSubmit={addWebsite} aria-busy={addingWebsite}><input title="Optional label to identify this website in the list" placeholder="Display name (optional)" value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} disabled={addingWebsite} /><input required title="Enter the website URL to monitor" placeholder="https://example.com" value={form.url} onChange={(event) => setForm({ ...form, url: event.target.value })} disabled={addingWebsite} /><button className="secondary" type="submit" title="Add this website to monitoring" disabled={addingWebsite} aria-busy={addingWebsite}>{addingWebsite && <span className="button-spinner" aria-hidden="true" />}{addingWebsite ? 'Adding website...' : 'Add website'}</button></form></section>
        <section className="tool-panel"><h2>Import valid URLs</h2><form onSubmit={importUrls} aria-busy={importingUrls}><textarea rows="5" title="Enter one website URL per line, optionally using Name | URL" placeholder={'One URL per line\nName | https://example.com'} value={bulk} onChange={(event) => setBulk(event.target.value)} disabled={importingUrls} /><button className="secondary" type="submit" title="Add all valid URLs from the list" disabled={importingUrls} aria-busy={importingUrls}>{importingUrls && <span className="button-spinner" aria-hidden="true" />}{importingUrls ? 'Importing websites...' : 'Import valid URLs'}</button></form></section>
        <section className="tool-panel"><h2>Import websites from Google Sheets</h2><form onSubmit={importSheet} aria-busy={Boolean(sheetImportStatus)}><input required type="url" title="Paste a publicly viewable Google Sheet URL" placeholder="Paste Google Sheet URL" value={sheetUrl} onChange={(event) => setSheetUrl(event.target.value)} disabled={Boolean(sheetImportStatus)} /><small className="muted">Set sharing to Anyone with the link, Viewer. Add a gid to choose a tab. Without a gid, the “All site(s)” tab is preferred; otherwise the first tab is used.</small><button className="secondary" type="submit" title="Read the sheet and add its valid website URLs" disabled={Boolean(sheetImportStatus)} aria-busy={Boolean(sheetImportStatus)}>{sheetImportStatus && <span className="button-spinner" aria-hidden="true" />}{sheetImportStatus === 'fetching' ? 'Reading Google Sheet...' : sheetImportStatus === 'saving' ? 'Adding websites...' : 'Import from Google Sheet'}</button></form></section>
      </aside>
    </div>
    <button className="tools-fab" type="button" aria-label={toolsOpen ? 'Close add and import sites' : 'Open add and import sites'} title={toolsOpen ? 'Close the add and import panel' : 'Open the panel to add websites, import URLs or configure Google Sheets'} aria-haspopup="dialog" aria-expanded={toolsOpen} aria-controls="site-tools" onClick={() => {
      if (!toolsOpen) selectWebsiteDestination(activeTab === 'traffic-check' ? 'traffic' : 'site')
      setToolsOpen((open) => !open)
    }}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="6" y="2.5" width="12" height="19" rx="2.5" /><path d="M10 18.5h4" /></svg>
    </button>
    <ConfirmationDialog
      confirmation={confirmation}
      onConfirm={() => resolveConfirmation(true)}
      onCancel={() => resolveConfirmation(false)}
    />
    <PauseWebsiteDialog
      key={pauseWebsite?._id || 'pause-closed'}
      website={pauseWebsite}
      onCancel={closePauseDialog}
      onSubmit={submitPauseReason}
    />
    <PauseChecksDialog
      key={checksWebsite?._id || 'checks-closed'}
      website={checksWebsite}
      onCancel={closeChecksDialog}
      onSubmit={submitCheckPause}
    />
    <PausedCheckSitesDialog
      key={pausedCheckDialogKey || 'paused-closed'}
      checkKey={pausedCheckDialogKey}
      websites={pausedCheckSites}
      onClose={() => setPausedCheckDialogKey(null)}
      onManage={openChecksDialog}
    />
    <PauseReasonDialog
      website={pauseReasonWebsite}
      onClose={closePauseReason}
      onResume={toggleWebsite}
    />
  </main>
}

export default App;