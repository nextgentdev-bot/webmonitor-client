import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import toast from 'react-hot-toast'
import './TrafficCheckPage.css'

const numberFormat = new Intl.NumberFormat()
const compactFormat = new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 })

function displayNumber(value, digits = 0) {
  if (value == null || !Number.isFinite(Number(value))) return '—'
  return Number(value).toLocaleString(undefined, { maximumFractionDigits: digits })
}

function addDays(isoDate, days) {
  const date = new Date(`${isoDate}T00:00:00.000Z`)
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}

const RANGE_PRESETS = [
  { key: 'today', label: 'Today' },
  { key: '7d', label: '7 days' },
  { key: '28d', label: '28 days' },
  { key: '90d', label: '90 days' },
  { key: 'month', label: 'This month' }
]

function presetRange(key, today) {
  if (!today) return null
  if (key === 'today') return [today, today]
  if (key === '7d') return [addDays(today, -6), today]
  if (key === '28d') return [addDays(today, -27), today]
  if (key === '90d') return [addDays(today, -89), today]
  if (key === 'month') return [`${today.slice(0, 8)}01`, today]
  return null
}

function formatShortDate(isoDate) {
  if (!isoDate) return ''
  const date = new Date(`${isoDate}T00:00:00.000Z`)
  return date.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
}

function formatRange(from, to) {
  if (!from || !to) return ''
  return from === to ? formatShortDate(from) : `${formatShortDate(from)} – ${formatShortDate(to)}`
}

function smoothPath(points, top, bottom) {
  if (points.length < 2) return ''
  const clamp = (value) => Math.min(bottom, Math.max(top, value))
  let path = `M${points[0].x},${points[0].y}`
  for (let index = 0; index < points.length - 1; index += 1) {
    const p0 = points[index - 1] || points[index]
    const p1 = points[index]
    const p2 = points[index + 1]
    const p3 = points[index + 2] || p2
    const tension = 0.18
    path += ` C${p1.x + (p2.x - p0.x) * tension},${clamp(p1.y + (p2.y - p0.y) * tension)} ${p2.x - (p3.x - p1.x) * tension},${clamp(p2.y - (p3.y - p1.y) * tension)} ${p2.x},${p2.y}`
  }
  return path
}

function Icon({ name }) {
  const paths = {
    refresh: <><path d="M20 11a8 8 0 0 0-14.5-4.2L4 8.5" /><path d="M4 4v4.5h4.5" /><path d="M4 13a8 8 0 0 0 14.5 4.2L20 15.5" /><path d="M20 20v-4.5h-4.5" /></>,
    google: <><path d="M12 3a9 9 0 1 0 9 9h-9" /></>,
    play: <path d="M7 4.5v15l12-7.5-12-7.5Z" />,
    stop: <rect x="6" y="6" width="12" height="12" rx="2" />,
    search: <><circle cx="11" cy="11" r="6.5" /><path d="m20 20-4.2-4.2" /></>,
    trash: <><path d="M4 7h16" /><path d="M9 7V4.5h6V7" /><path d="m6.5 7 .8 12.5h9.4L17.5 7" /></>,
    globe: <><circle cx="12" cy="12" r="9" /><path d="M3 12h18" /><path d="M12 3c2.6 2.6 3.9 5.6 3.9 9s-1.3 6.4-3.9 9c-2.6-2.6-3.9-5.6-3.9-9S9.4 5.6 12 3Z" /></>,
    link: <><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1" /><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" /></>,
    pulse: <path d="M3 12h4l2.5-6 4 12 2.5-6H21" />,
    users: <><circle cx="9" cy="8" r="3.2" /><path d="M3 19c.6-3.3 3-5 6-5s5.4 1.7 6 5" /><path d="M16 5.2a3.2 3.2 0 0 1 0 5.6" /><path d="M18 14.2c1.8.6 2.7 2.2 3 4.8" /></>,
    check: <path d="m5 12.5 4.5 4.5L19 7.5" />
  }
  return <svg className="tp-icon" viewBox="0 0 24 24" aria-hidden="true">{paths[name]}</svg>
}

function Delta({ value, previous }) {
  if (previous == null) return null
  if (previous === 0 && value === 0) return <span className="tp-delta is-flat">no change</span>
  if (previous === 0) return <span className="tp-delta is-up" title="No traffic in the previous period">new</span>
  const pct = (value - previous) / previous * 100
  if (Math.abs(pct) < 0.05) return <span className="tp-delta is-flat">0%</span>
  return <span className={`tp-delta ${pct > 0 ? 'is-up' : 'is-down'}`} title={`Previous period: ${numberFormat.format(previous)}`}>
    {pct > 0 ? '▲' : '▼'} {displayNumber(Math.abs(pct), 1)}%
  </span>
}

function Kpi({ label, value, previous, hint }) {
  return <div className="tp-kpi">
    <span className="tp-kpi-label">{label}</span>
    <strong title={numberFormat.format(value)}>{value >= 100000 ? compactFormat.format(value) : numberFormat.format(value)}</strong>
    <div className="tp-kpi-foot">
      <Delta value={value} previous={previous} />
      {hint && <small>{hint}</small>}
    </div>
  </div>
}

function BreakdownList({ title, rows, totalSessions }) {
  return <section className="tp-breakdown">
    <h5>{title}</h5>
    {!rows?.length
      ? <small className="tp-muted">No breakdown data for this period.</small>
      : <ul>{rows.map((row) => {
        const share = totalSessions ? row.sessions / totalSessions * 100 : 0
        return <li key={row.name}>
          <div><span>{row.name || '(not set)'}</span><strong>{numberFormat.format(row.sessions)}<em>{displayNumber(share, 1)}%</em></strong></div>
          <span className="tp-bar"><i style={{ width: `${Math.min(100, share)}%` }} /></span>
        </li>
      })}</ul>}
  </section>
}

function SearchPerformanceChart({ daily, startDate, endDate }) {
  const [hover, setHover] = useState(null)
  const rowsByDate = new Map((daily || []).map((row) => [row.date, row]))
  const rangeLength = Date.parse(`${endDate}T00:00:00.000Z`) - Date.parse(`${startDate}T00:00:00.000Z`)
  const dayCount = Math.floor(rangeLength / 86400000) + 1
  const values = dayCount > 0 && dayCount <= 10000
    ? Array.from({ length: dayCount }, (_, index) => {
      const date = addDays(startDate, index)
      const row = rowsByDate.get(date)
      return { date, clicks: row?.clicks || 0, impressions: row?.impressions || 0 }
    })
    : [...(daily || [])].sort((first, second) => first.date.localeCompare(second.date))
  const width = 720
  const height = 210
  const left = 44
  const right = width - 48
  const top = 28
  const bottom = height - 28
  const maxClicks = Math.max(1, ...values.map((item) => item.clicks))
  const maxImpressions = Math.max(1, ...values.map((item) => item.impressions))
  const clickPoints = values.map((item, index) => ({
    ...item,
    x: values.length === 1 ? (left + right) / 2 : left + index * (right - left) / (values.length - 1),
    y: bottom - item.clicks / maxClicks * (bottom - top)
  }))
  const impressionPoints = values.map((item, index) => ({
    ...item,
    x: values.length === 1 ? (left + right) / 2 : left + index * (right - left) / (values.length - 1),
    y: bottom - item.impressions / maxImpressions * (bottom - top)
  }))
  if (!values.length) return null
  const clickLine = smoothPath(clickPoints, top, bottom)
  const impressionLine = smoothPath(impressionPoints, top, bottom)
  const active = hover == null ? null : values[hover]
  const labelIndexes = [...new Set(Array.from({ length: Math.min(6, values.length) }, (_, index) => (
    values.length === 1 ? 0 : Math.round(index * (values.length - 1) / (Math.min(6, values.length) - 1))
  )))]

  function moveHover(event) {
    const bounds = event.currentTarget.getBoundingClientRect()
    if (!bounds.width) return
    const cursorX = left + (event.clientX - bounds.left) / bounds.width * (right - left)
    let low = 0
    let high = values.length - 1
    while (low < high) {
      const middle = Math.floor((low + high) / 2)
      if (clickPoints[middle].x < cursorX) low = middle + 1
      else high = middle
    }
    const previous = Math.max(0, low - 1)
    setHover(Math.abs(clickPoints[previous].x - cursorX) <= Math.abs(clickPoints[low].x - cursorX) ? previous : low)
  }

  function handleChartKeyDown(event) {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    event.preventDefault()
    const current = hover ?? 0
    setHover(Math.max(0, Math.min(values.length - 1, current + (event.key === 'ArrowRight' ? 1 : -1))))
  }

  return <div className="tp-chart">
    <div className="tp-chart-head">
      <strong>Clicks and impressions</strong>
      <small>Search Console · {formatRange(startDate, endDate)}</small>
    </div>
    <div className="tp-chart-body">
      <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`Search Console clicks and impressions from ${startDate} to ${endDate}`}>
        <text className="tp-axis-title" x={left} y="12">Clicks</text>
        <text className="tp-axis-title" x={right} y="12" textAnchor="end">Impressions</text>
        {[0, 1, 2, 3].map((step) => {
          const fraction = 1 - step / 3
          const y = bottom - fraction * (bottom - top)
          return <g key={step}>
            <line className="tp-grid" x1={left} x2={right} y1={y} y2={y} />
            <text className="tp-axis-value" x={left - 7} y={y + 4} textAnchor="end">{compactFormat.format(Math.round(maxClicks * fraction))}</text>
            <text className="tp-axis-value" x={right + 7} y={y + 4}>{compactFormat.format(Math.round(maxImpressions * fraction))}</text>
          </g>
        })}
        {values.length > 1 && <>
          <path className="tp-chart-clicks-line" d={clickLine} />
          <path className="tp-chart-impressions-line" d={impressionLine} />
        </>}
        {active && <>
          <line className="tp-guide" x1={clickPoints[hover].x} x2={clickPoints[hover].x} y1={top} y2={bottom} />
          <circle className="tp-chart-clicks-dot is-active" cx={clickPoints[hover].x} cy={clickPoints[hover].y} r="5" />
          <circle className="tp-chart-impressions-dot is-active" cx={impressionPoints[hover].x} cy={impressionPoints[hover].y} r="5" />
        </>}
        <rect className="tp-chart-hit-area" x={left} y={top} width={right - left} height={bottom - top} fill="transparent" tabIndex="0" aria-label="Explore chart values with the pointer or arrow keys" onPointerMove={moveHover} onPointerLeave={() => setHover(null)} onFocus={() => setHover(0)} onBlur={() => setHover(null)} onKeyDown={handleChartKeyDown} />
      </svg>
      {active && <div className="tp-chart-tooltip" style={{ left: `${Math.max(12, Math.min(88, clickPoints[hover].x / width * 100))}%`, top: `${Math.max(16, Math.min(88, Math.min(clickPoints[hover].y, impressionPoints[hover].y) / height * 100))}%` }}>
        <strong>{formatShortDate(active.date)}</strong>
        <span><i className="tp-chart-key is-clicks" />Clicks <b>{numberFormat.format(active.clicks)}</b></span>
        <span><i className="tp-chart-key is-impressions" />Impressions <b>{numberFormat.format(active.impressions)}</b></span>
      </div>}
    </div>
    <div className="tp-month-labels" style={{ gridTemplateColumns: `repeat(${labelIndexes.length}, minmax(0, 1fr))` }}>
      {labelIndexes.map((index) => {
        const date = new Date(`${values[index].date}T00:00:00.000Z`)
        return <span key={values[index].date} className={hover === index ? 'is-active' : ''}>{date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' })}</span>
      })}
    </div>
  </div>
}

function AnalyticsPanel({ analytics, overview, comparison, searchConsoleDaily, searchConsoleStartDate, searchConsoleEndDate, startDate, endDate, comparisonStartDate, comparisonEndDate, label }) {
  return <section className="tp-panel tp-panel-ga" aria-label="GA4 traffic">
    <header className="tp-panel-head">
      <div className="tp-source"><span className="tp-source-badge is-ga">GA4</span><strong>Google Analytics</strong></div>
      <small>{label ? `${label} · ` : ''}{formatRange(startDate, endDate)}{comparison && comparisonStartDate ? ` · vs ${formatRange(comparisonStartDate, comparisonEndDate)}` : ''}</small>
    </header>
    <div className="tp-kpis">
      <Kpi label="Sessions" value={analytics.sessions} previous={comparison?.sessions} />
      <Kpi label="Unique visitors" value={analytics.users} previous={comparison?.users} />
      <Kpi label="Page views" value={analytics.pageViews} previous={comparison?.pageViews} />
      <Kpi label="New users" value={analytics.newUsers} previous={comparison?.newUsers} />
    </div>
    {Array.isArray(searchConsoleDaily) && <SearchPerformanceChart daily={searchConsoleDaily} startDate={searchConsoleStartDate} endDate={searchConsoleEndDate} />}
    {overview && <>
      <div className="tp-breakdowns">
        <BreakdownList title="Top channels" rows={overview.channels} totalSessions={analytics.sessions} />
        <BreakdownList title="Top countries" rows={overview.countries} totalSessions={analytics.sessions} />
      </div>
    </>}
  </section>
}

function SearchConsolePanel({ searchConsole, daily, startDate, endDate, label }) {
  return <section className="tp-panel tp-panel-sc" aria-label="Search Console performance">
    <header className="tp-panel-head">
      <div className="tp-source"><span className="tp-source-badge is-sc">GSC</span><strong>Search Console</strong></div>
      <small>{label ? `${label} · ` : ''}{formatRange(startDate, endDate)}</small>
    </header>
    <div className="tp-kpis">
      <Kpi label="Clicks" value={searchConsole.clicks} />
      <Kpi label="Impressions" value={searchConsole.impressions} />
      <div className="tp-kpi"><span className="tp-kpi-label">Avg. CTR</span><strong>{displayNumber(searchConsole.ctr * 100, 2)}%</strong></div>
      <div className="tp-kpi"><span className="tp-kpi-label">Avg. position</span><strong>{displayNumber(searchConsole.position, 1)}</strong></div>
    </div>
    {Array.isArray(daily) && <SearchPerformanceChart daily={daily} startDate={startDate} endDate={endDate} />}
  </section>
}

function StatusPill({ status }) {
  if (status === 'pending') return <span className="tp-pill is-running"><i />Queued</span>
  if (status === 'processing') return <span className="tp-pill is-running"><i />Checking</span>
  if (status === 'failed') return <span className="tp-pill is-error"><i />Failed</span>
  if (status === 'cancelled') return <span className="tp-pill"><i />Cancelled</span>
  if (status === 'completed') return <span className="tp-pill is-done"><i />Updated</span>
  return <span className="tp-pill"><i />Not checked</span>
}

function isMapped(website) {
  return Boolean(website.traffic?.analyticsPropertyId || website.traffic?.searchConsoleSiteUrl)
}

function TrafficCheckPage({ request, refreshKey, googleStatus, googleBusy, onConnect, workerOnline }) {
  const [data, setData] = useState(null)
  const [properties, setProperties] = useState({ analytics: [], searchConsole: [] })
  const [sourceErrors, setSourceErrors] = useState({ analytics: '', searchConsole: '' })
  const [loading, setLoading] = useState(true)
  const [discovering, setDiscovering] = useState(false)
  const [discoveryAttempted, setDiscoveryAttempted] = useState(false)
  const [savingWebsiteId, setSavingWebsiteId] = useState('')
  const [deletingWebsiteId, setDeletingWebsiteId] = useState('')
  const [starting, setStarting] = useState(false)
  const [cancelling, setCancelling] = useState(false)
  const [pageError, setPageError] = useState('')
  const [websiteSearch, setWebsiteSearch] = useState('')
  const [bulkRunRangeDrafts, setBulkRunRangeDrafts] = useState({})
  const [reportRangeDrafts, setReportRangeDrafts] = useState({})
  const [customReports, setCustomReports] = useState({})
  const [updatingWebsiteId, setUpdatingWebsiteId] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const discoveryRefreshKey = useRef(null)
  const websiteSearchInputRef = useRef(null)

  const loadStatus = useCallback(async () => {
    const status = await request('/traffic/status')
    setData(status)
    return status
  }, [request])

  const discover = useCallback(async () => {
    setDiscovering(true)
    setDiscoveryAttempted(true)
    setPageError('')
    try {
      const result = await request('/traffic/discover', { method: 'POST', body: '{}' })
      setProperties({
        analytics: result.analytics.properties,
        searchConsole: result.searchConsole.sites
      })
      setSourceErrors({
        analytics: result.analytics.error,
        searchConsole: result.searchConsole.error
      })
      setData((current) => current ? { ...current, websites: result.websites.map((website) => ({
        ...current.websites.find((item) => item._id === website._id),
        ...website
      })) } : current)
    } catch (error) {
      setPageError(error.message)
    } finally {
      setDiscovering(false)
    }
  }, [request])

  useEffect(() => {
    let active = true
    request('/traffic/status')
      .then((status) => {
        if (!active) return
        setData(status)
      })
      .catch((error) => { if (active) setPageError(error.message) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [request, refreshKey])

  useEffect(() => {
    if (!googleStatus?.connected || !data || (discoveryAttempted && discoveryRefreshKey.current === refreshKey)) return undefined
    const timer = setTimeout(() => {
      discoveryRefreshKey.current = refreshKey
      discover()
    }, 0)
    return () => clearTimeout(timer)
  }, [data, discoveryAttempted, discover, googleStatus?.connected, refreshKey])

  useEffect(() => {
    const interval = data?.run?.status === 'running' ? 5000 : 30000
    const refreshStatus = () => {
      if (document.visibilityState !== 'hidden') {
        loadStatus().then(() => setPageError('')).catch((error) => setPageError(error.message))
      }
    }
    const timer = setInterval(() => {
      refreshStatus()
    }, interval)
    document.addEventListener('visibilitychange', refreshStatus)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', refreshStatus)
    }
  }, [data?.run?._id, data?.run?.status, loadStatus])

  const mappedCount = useMemo(() => (data?.websites || []).filter((website) => website.active && (
    website.traffic?.analyticsPropertyId || website.traffic?.searchConsoleSiteUrl
  )).length, [data?.websites])
  const filteredWebsites = useMemo(() => {
    const needle = websiteSearch.trim().toLowerCase()
    return (data?.websites || []).filter((website) => {
      if (statusFilter === 'mapped' && !(website.active && isMapped(website))) return false
      if (statusFilter === 'unmapped' && !(website.active && !isMapped(website))) return false
      if (statusFilter === 'paused' && website.active) return false
      return !needle || `${website.name} ${website.url}`.toLowerCase().includes(needle)
    })
  }, [data?.websites, websiteSearch, statusFilter])
  const unmappedCount = useMemo(() => (data?.websites || []).filter((website) => website.active && (
    !website.traffic?.analyticsPropertyId && !website.traffic?.searchConsoleSiteUrl
  )).length, [data?.websites])
  const realtimeSummary = useMemo(() => {
    const refreshedWebsites = (data?.websites || []).filter((website) => (
      website.active && website.traffic?.analyticsPropertyId && website.traffic?.realtimeUpdatedAt
    ))
    const latestUpdatedAt = refreshedWebsites
      .map((website) => website.traffic.realtimeUpdatedAt)
      .sort((first, second) => Date.parse(second) - Date.parse(first))[0] || ''
    return { count: refreshedWebsites.length, latestUpdatedAt }
  }, [data?.websites])
  const pausedCount = useMemo(() => (data?.websites || []).filter((website) => !website.active).length, [data?.websites])
  const liveUsersTotal = useMemo(() => (data?.websites || []).reduce((sum, website) => (
    website.active && website.traffic?.analyticsPropertyId
      ? sum + (Number(website.traffic.realtimeActiveUsers ?? website.traffic.analytics?.activeUsers) || 0)
      : sum
  ), 0), [data?.websites])
  const run = data?.run
  const progress = run?.total ? Math.min(100, Math.round((run.completed / run.total) * 100)) : 0
  const bulkRunRanges = {
    analyticsStartDate: bulkRunRangeDrafts.analyticsStartDate ?? data?.today ?? '',
    analyticsEndDate: bulkRunRangeDrafts.analyticsEndDate ?? data?.today ?? '',
    searchConsoleStartDate: bulkRunRangeDrafts.searchConsoleStartDate ?? data?.today ?? '',
    searchConsoleEndDate: bulkRunRangeDrafts.searchConsoleEndDate ?? data?.today ?? ''
  }
  const validBulkRunRanges = Boolean(data?.today)
    && Boolean(bulkRunRanges.analyticsStartDate && bulkRunRanges.analyticsEndDate && bulkRunRanges.searchConsoleStartDate && bulkRunRanges.searchConsoleEndDate)
    && bulkRunRanges.analyticsStartDate <= bulkRunRanges.analyticsEndDate
    && bulkRunRanges.analyticsEndDate <= data.today
    && bulkRunRanges.searchConsoleStartDate <= bulkRunRanges.searchConsoleEndDate
    && bulkRunRanges.searchConsoleEndDate <= data.today

  function changeBulkRunRange(field, value) {
    setBulkRunRangeDrafts((current) => ({ ...current, [field]: value }))
  }

  function getReportRanges(website) {
    const saved = website.traffic?.reportRanges || {}
    const draft = reportRangeDrafts[website._id] || {}
    const today = data?.today || ''
    return {
      analyticsStartDate: draft.analyticsStartDate ?? saved.analyticsStartDate ?? today,
      analyticsEndDate: draft.analyticsEndDate ?? saved.analyticsEndDate ?? today,
      searchConsoleStartDate: draft.searchConsoleStartDate ?? saved.searchConsoleStartDate ?? today,
      searchConsoleEndDate: draft.searchConsoleEndDate ?? saved.searchConsoleEndDate ?? today
    }
  }

  function changeReportRange(websiteId, field, value) {
    setReportRangeDrafts((current) => ({
      ...current,
      [websiteId]: { ...current[websiteId], [field]: value }
    }))
  }

  function applyPreset(websiteId, presetKey) {
    const range = presetRange(presetKey, data?.today)
    if (!range) return
    setReportRangeDrafts((current) => ({
      ...current,
      [websiteId]: {
        ...current[websiteId],
        analyticsStartDate: range[0],
        analyticsEndDate: range[1],
        searchConsoleStartDate: range[0],
        searchConsoleEndDate: range[1]
      }
    }))
  }

  async function updateWebsiteReport(website, ranges) {
    setUpdatingWebsiteId(website._id)
    try {
      const report = await request(`/traffic/sites/${website._id}/report`, {
        method: 'POST',
        body: JSON.stringify(ranges)
      })
      setCustomReports((current) => ({ ...current, [website._id]: report }))
      setData((current) => ({
        ...current,
        websites: current.websites.map((item) => item._id === website._id
          ? { ...item, traffic: { ...item.traffic, reportRanges: report.reportRanges } }
          : item)
      }))
    } catch (error) {
      toast.error(error.message)
    } finally {
      setUpdatingWebsiteId('')
    }
  }

  async function saveMapping(website, field, value) {
    setSavingWebsiteId(website._id)
    try {
      const saved = await request(`/traffic/sites/${website._id}`, {
        method: 'PATCH',
        body: JSON.stringify({ [field]: value })
      })
      setData((current) => ({
        ...current,
        websites: current.websites.map((item) => item._id === saved._id ? saved : item)
      }))
      setCustomReports((current) => {
        const reports = { ...current }
        delete reports[website._id]
        return reports
      })
    } catch (error) {
      toast.error(error.message)
    } finally {
      setSavingWebsiteId('')
    }
  }

  async function deleteWebsite(website) {
    if (!window.confirm(`Remove "${website.name}" from Traffic Check? This will not affect Site Check or Domain & Hosting.`)) return
    setDeletingWebsiteId(website._id)
    try {
      await request(`/traffic/sites/${website._id}`, { method: 'DELETE' })
      setCustomReports((current) => {
        const reports = { ...current }
        delete reports[website._id]
        return reports
      })
      await loadStatus()
      toast.success('Traffic website removed.')
    } catch (error) {
      toast.error(error.message)
    } finally {
      setDeletingWebsiteId('')
    }
  }

  async function startRun() {
    setStarting(true)
    try {
      const ranges = getBulkRunRanges()
      const result = await request('/traffic/runs', {
        method: 'POST',
        body: JSON.stringify({
          analyticsRange: { startDate: ranges.analyticsStartDate, endDate: ranges.analyticsEndDate },
          searchConsoleRange: { startDate: ranges.searchConsoleStartDate, endDate: ranges.searchConsoleEndDate }
        })
      })
      if (!result.created && result.reason) toast(result.reason)
      else toast.success(`Traffic Check queued for ${result.run.total} websites. GA4: ${formatRange(ranges.analyticsStartDate, ranges.analyticsEndDate)} · Search Console: ${formatRange(ranges.searchConsoleStartDate, ranges.searchConsoleEndDate)}`)
      await loadStatus()
    } catch (error) {
      toast.error(error.message)
    } finally {
      setStarting(false)
    }
  }

  function getBulkRunRanges() {
    const today = data?.today || ''
    return {
      analyticsStartDate: bulkRunRangeDrafts.analyticsStartDate ?? today,
      analyticsEndDate: bulkRunRangeDrafts.analyticsEndDate ?? today,
      searchConsoleStartDate: bulkRunRangeDrafts.searchConsoleStartDate ?? today,
      searchConsoleEndDate: bulkRunRangeDrafts.searchConsoleEndDate ?? today
    }
  }

  async function cancelRun() {
    if (!run?._id) return
    setCancelling(true)
    try {
      await request(`/traffic/runs/${run._id}/cancel`, { method: 'POST', body: '{}' })
      toast.success('Traffic Check cancelled.')
      await loadStatus()
    } catch (error) {
      toast.error(error.message)
    } finally {
      setCancelling(false)
    }
  }

  const filterOptions = [
    { key: 'all', label: 'All', count: data?.websites?.length || 0 },
    { key: 'mapped', label: 'Mapped', count: mappedCount },
    { key: 'unmapped', label: 'Unmapped', count: unmappedCount },
    { key: 'paused', label: 'Paused', count: pausedCount }
  ]
  const connected = Boolean(googleStatus?.connected)

  return <section className="tp" aria-labelledby="traffic-title">
    <header className="tp-hero">
      <div className="tp-hero-glow" aria-hidden="true" />
      <div className="tp-hero-copy">
        <span className="tp-eyebrow"><i aria-hidden="true" />Google traffic sources</span>
        <h2 id="traffic-title">Traffic Check</h2>
        <p>Choose separate GA4 and Search Console ranges for Run all checks, or set a custom range and update one website at a time.</p>
      </div>
      <div className="tp-hero-actions">
        <button className="tp-btn tp-btn-ghost" type="button" onClick={onConnect} disabled={googleBusy || (!connected && !googleStatus?.configured)}>
          <Icon name="google" />{googleBusy ? 'Opening Google…' : connected ? 'Update permissions' : 'Connect Google'}
        </button>
        <button className="tp-btn tp-btn-ghost" type="button" onClick={discover} disabled={discovering || !connected}>
          <span className={discovering ? 'tp-spin' : ''}><Icon name="refresh" /></span>{discovering ? 'Finding…' : 'Refresh properties'}
        </button>
        {run?.status === 'running'
          ? <button className="tp-btn tp-btn-danger" type="button" onClick={cancelRun} disabled={cancelling}><Icon name="stop" />{cancelling ? 'Cancelling…' : 'Cancel run'}</button>
          : <button className="tp-btn tp-btn-primary" type="button" onClick={startRun} disabled={starting || !connected || mappedCount === 0 || !validBulkRunRanges} aria-busy={starting}>
            <Icon name="play" />{starting ? 'Queueing…' : `Run all checks${mappedCount ? ` · ${mappedCount}` : ''}`}
          </button>}
      </div>
    </header>

    <section className="tp-run-range-panel" aria-label="Run all date ranges">
      <div className="tp-run-range-heading">
        <div><strong>Run all date ranges</strong><small>These ranges apply to every eligible website in the bulk run.</small></div>
        <span>GA4 and Search Console ranges are independent</span>
      </div>
      <div className="tp-run-range-groups">
        <fieldset>
          <legend><b className="tp-source-badge is-ga">GA4</b> Analytics</legend>
          <label>From<input type="date" value={bulkRunRanges.analyticsStartDate} max={data?.today || undefined} onChange={(event) => changeBulkRunRange('analyticsStartDate', event.target.value)} disabled={!data?.today || starting || run?.status === 'running'} /></label>
          <label>To<input type="date" value={bulkRunRanges.analyticsEndDate} min={bulkRunRanges.analyticsStartDate || undefined} max={data?.today || undefined} onChange={(event) => changeBulkRunRange('analyticsEndDate', event.target.value)} disabled={!data?.today || starting || run?.status === 'running'} /></label>
        </fieldset>
        <fieldset>
          <legend><b className="tp-source-badge is-sc">GSC</b> Search Console</legend>
          <label>From<input type="date" value={bulkRunRanges.searchConsoleStartDate} max={data?.today || undefined} onChange={(event) => changeBulkRunRange('searchConsoleStartDate', event.target.value)} disabled={!data?.today || starting || run?.status === 'running'} /></label>
          <label>To<input type="date" value={bulkRunRanges.searchConsoleEndDate} min={bulkRunRanges.searchConsoleStartDate || undefined} max={data?.today || undefined} onChange={(event) => changeBulkRunRange('searchConsoleEndDate', event.target.value)} disabled={!data?.today || starting || run?.status === 'running'} /></label>
        </fieldset>
      </div>
      {!validBulkRunRanges && <small className="tp-run-range-error">Choose valid date ranges through today before running all checks.</small>}
    </section>

    {pageError && <p className="tp-alert is-error" role="alert">{pageError}</p>}
    {!googleStatus?.configured && googleStatus && <p className="tp-alert is-error">Google OAuth is not configured on the server. Add the existing OAuth client settings before connecting.</p>}
    {googleStatus?.connectionError && <p className="tp-alert is-error">The saved Google connection needs to be authorized again: {googleStatus.connectionError}</p>}
    {googleStatus?.configured && !googleStatus.connected && <p className="tp-alert">Connect the Google account that can access your GA4 properties and Search Console sites. If it is already connected, use Update permissions to approve the new read-only access.</p>}

    <div className="tp-stats">
      <div className="tp-stat">
        <span>Connection</span>
        <strong className={connected ? 'is-ok' : 'is-off'}><i aria-hidden="true" />{connected ? 'Connected' : 'Not connected'}</strong>
        <small>{connected ? googleStatus.email : 'Google account required'}</small>
      </div>
      <div className="tp-stat">
        <span>Websites</span>
        <strong>{numberFormat.format(data?.websites?.length || 0)}</strong>
        <small>{mappedCount} mapped · {unmappedCount} unmapped</small>
      </div>
      <div className="tp-stat">
        <span>Live visitors</span>
        <strong className="tp-live"><i aria-hidden="true" />{realtimeSummary.count ? numberFormat.format(liveUsersTotal) : '—'}</strong>
        <small>{realtimeSummary.latestUpdatedAt ? `Updated ${new Date(realtimeSummary.latestUpdatedAt).toLocaleTimeString()}` : 'Waiting for first refresh'}</small>
      </div>
      <div className="tp-stat">
        <span>Worker</span>
        <strong className={workerOnline ? 'is-ok' : 'is-off'}><i aria-hidden="true" />{workerOnline ? 'Online' : 'Offline'}</strong>
        <small>{workerOnline ? 'Realtime refresh every 10 min' : 'Queued reports will wait'}</small>
      </div>
    </div>

    {run?.status === 'running' && <section className="tp-progress" aria-label="Traffic check progress">
      <div className="tp-progress-top">
        <strong><span className="tp-spin tp-spin-sm" aria-hidden="true" />Traffic checks running</strong>
        <span>{run.completed} of {run.total} websites{run.failed ? ` · ${run.failed} failed` : ''} · <b>{progress}%</b></span>
      </div>
      <div className="tp-progress-track" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow={progress}><span style={{ width: `${progress}%` }} /></div>
      <small>GA4: {formatRange(run.analyticsStartDate || run.startDate, run.analyticsEndDate || run.endDate)} · Search Console: {formatRange(run.searchConsoleStartDate || run.startDate, run.searchConsoleEndDate || run.endDate)}</small>
    </section>}

    <section className="tp-list" aria-label="Google property mappings">
      <div className="tp-toolbar">
        <div className="tp-filters" role="group" aria-label="Filter websites">
          {filterOptions.map((option) => <button key={option.key} type="button" className={statusFilter === option.key ? 'is-active' : ''} aria-pressed={statusFilter === option.key} onClick={() => setStatusFilter(option.key)}>
            {option.label}<em>{option.count}</em>
          </button>)}
        </div>
        <div className="tp-search">
          <Icon name="search" />
          <input ref={websiteSearchInputRef} type="search" value={websiteSearch} onChange={(event) => setWebsiteSearch(event.target.value)} placeholder="Search websites…" aria-label="Search Traffic Check websites" />
          {websiteSearch && <button type="button" aria-label="Clear website search" onClick={() => { setWebsiteSearch(''); websiteSearchInputRef.current?.focus() }}>×</button>}
        </div>
      </div>

      {sourceErrors.analytics && <p className="tp-alert is-error"><strong>GA4 discovery:</strong> {sourceErrors.analytics}</p>}
      {sourceErrors.searchConsole && <p className="tp-alert is-error"><strong>Search Console discovery:</strong> {sourceErrors.searchConsole}</p>}

      {loading
        ? <div className="tp-skeletons" aria-busy="true">{[0, 1, 2].map((item) => <div key={item} className="tp-skeleton" />)}</div>
        : !data?.websites?.length
          ? <div className="tp-empty"><Icon name="globe" /><strong>No Traffic Check websites yet</strong><p>Use Add / Import and choose the Traffic Check destination.</p></div>
          : !filteredWebsites.length
            ? <div className="tp-empty"><Icon name="search" /><strong>No websites found</strong><p>{websiteSearch.trim() ? `Nothing matches “${websiteSearch.trim()}”.` : 'No websites in this filter.'}</p></div>
            : <div className="tp-cards">{filteredWebsites.map((website) => {
              const traffic = website.traffic || {}
              const busy = savingWebsiteId === website._id || updatingWebsiteId === website._id || ['pending', 'processing'].includes(traffic.status)
              const activeUsers = traffic.realtimeActiveUsers ?? traffic.analytics?.activeUsers
              const ranges = getReportRanges(website)
              const customReport = customReports[website._id] || traffic.customReport
              const isValidRange = (from, to) => Boolean(from && to && from <= to && to <= (data?.today || ''))
              const validReportRanges = isValidRange(ranges.analyticsStartDate, ranges.analyticsEndDate)
                && isValidRange(ranges.searchConsoleStartDate, ranges.searchConsoleEndDate)
              const reportBusy = updatingWebsiteId === website._id
              const mapped = isMapped(website)
              const hostname = (() => { try { return new URL(website.url).hostname.replace(/^www\./, '') } catch { return website.url } })()
              const report = customReport || {
                analytics: traffic.analytics,
                analyticsStartDate: traffic.analyticsStartDate || traffic.startDate,
                analyticsEndDate: traffic.analyticsEndDate || traffic.endDate,
                searchConsole: traffic.searchConsole,
                searchConsoleStartDate: traffic.searchConsoleStartDate || traffic.startDate,
                searchConsoleEndDate: traffic.searchConsoleEndDate || traffic.endDate,
                analyticsError: traffic.analyticsError,
                searchConsoleError: traffic.searchConsoleError,
                searchConsoleOverviewError: ''
              }
              const reportLabel = customReport ? 'Custom report' : 'Last check'
              const hasResults = Boolean(report.analytics || report.searchConsole)
              const errors = [
                report.analyticsError && `GA4: ${report.analyticsError}`,
                report.analyticsOverviewError && `GA4 traffic overview: ${report.analyticsOverviewError}`,
                report.analyticsComparisonError && `GA4 previous-period comparison: ${report.analyticsComparisonError}`,
                report.searchConsoleError && `Search Console: ${report.searchConsoleError}`,
                report.searchConsoleOverviewError && `Search Console chart: ${report.searchConsoleOverviewError}`,
                traffic.realtimeError && `Realtime update: ${traffic.realtimeError}`
              ].filter(Boolean)
              return <article key={website._id} className={`tp-card${!website.active ? ' is-paused' : ''}${busy ? ' is-busy' : ''}`}>
                <header className="tp-card-head">
                  <span className="tp-avatar" aria-hidden="true">{(website.name || hostname).trim().charAt(0).toUpperCase()}</span>
                  <div className="tp-card-title">
                    <h3>{website.name}</h3>
                    <a href={website.url} target="_blank" rel="noreferrer"><Icon name="link" />{hostname}</a>
                  </div>
                  <div className="tp-card-badges">
                    {!website.active && <span className="tp-pill"><i />Paused</span>}
                    {activeUsers != null && <span className="tp-live-badge" title={traffic.realtimeUpdatedAt ? `Refreshed ${new Date(traffic.realtimeUpdatedAt).toLocaleTimeString()}` : 'At last Traffic Check'}><i aria-hidden="true" />{numberFormat.format(activeUsers)} live</span>}
                    <StatusPill status={traffic.status} />
                    <button className="tp-icon-btn is-danger" type="button" title="Remove from Traffic Check" aria-label={`Remove ${website.name} from Traffic Check`} onClick={() => deleteWebsite(website)} disabled={busy || Boolean(deletingWebsiteId)}>
                      {deletingWebsiteId === website._id ? <span className="tp-spin tp-spin-sm" /> : <Icon name="trash" />}
                    </button>
                  </div>
                </header>

                <div className="tp-card-body">
                  <aside className="tp-controls">
                    <div className="tp-field-group">
                      <h4>Property mapping</h4>
                      <label className="tp-field">
                        <span><b className="tp-source-badge is-ga">GA4</b>Analytics property</span>
                        <select aria-label={`GA4 property for ${website.name}`} value={traffic.analyticsPropertyId || ''} onChange={(event) => saveMapping(website, 'analyticsPropertyId', event.target.value)} disabled={busy || !connected}>
                          <option value="">Not mapped</option>
                          {traffic.analyticsPropertyId && !properties.analytics.some((property) => property.propertyId === traffic.analyticsPropertyId) && <option value={traffic.analyticsPropertyId}>{traffic.analyticsPropertyId} · saved mapping</option>}
                          {properties.analytics.map((property) => <option key={property.propertyId} value={property.propertyId}>{property.displayName} · {property.propertyId}</option>)}
                        </select>
                      </label>
                      <label className="tp-field">
                        <span><b className="tp-source-badge is-sc">GSC</b>Search Console property</span>
                        <select aria-label={`Search Console property for ${website.name}`} value={traffic.searchConsoleSiteUrl || ''} onChange={(event) => saveMapping(website, 'searchConsoleSiteUrl', event.target.value)} disabled={busy || !connected}>
                          <option value="">Not mapped</option>
                          {traffic.searchConsoleSiteUrl && !properties.searchConsole.some((site) => site.siteUrl === traffic.searchConsoleSiteUrl) && <option value={traffic.searchConsoleSiteUrl}>{traffic.searchConsoleSiteUrl} · saved mapping</option>}
                          {properties.searchConsole.map((site) => <option key={site.siteUrl} value={site.siteUrl}>{site.siteUrl}</option>)}
                        </select>
                      </label>
                    </div>

                    <div className="tp-field-group">
                      <h4>Date range</h4>
                      <div className="tp-presets" role="group" aria-label={`Quick ranges for ${website.name}`}>
                        {RANGE_PRESETS.map((preset) => <button key={preset.key} type="button" onClick={() => applyPreset(website._id, preset.key)} disabled={!connected || reportBusy}>{preset.label}</button>)}
                      </div>
                      <div className="tp-range">
                        <span className="tp-range-title"><b className="tp-source-badge is-ga">GA4</b></span>
                        <label><span>From</span><input type="date" aria-label={`GA4 start date for ${website.name}`} value={ranges.analyticsStartDate} max={data?.today || undefined} onChange={(event) => changeReportRange(website._id, 'analyticsStartDate', event.target.value)} disabled={!connected || reportBusy} /></label>
                        <label><span>To</span><input type="date" aria-label={`GA4 end date for ${website.name}`} value={ranges.analyticsEndDate} min={ranges.analyticsStartDate || undefined} max={data?.today || undefined} onChange={(event) => changeReportRange(website._id, 'analyticsEndDate', event.target.value)} disabled={!connected || reportBusy} /></label>
                      </div>
                      <div className="tp-range">
                        <span className="tp-range-title"><b className="tp-source-badge is-sc">GSC</b></span>
                        <label><span>From</span><input type="date" aria-label={`Search Console start date for ${website.name}`} value={ranges.searchConsoleStartDate} max={data?.today || undefined} onChange={(event) => changeReportRange(website._id, 'searchConsoleStartDate', event.target.value)} disabled={!connected || reportBusy} /></label>
                        <label><span>To</span><input type="date" aria-label={`Search Console end date for ${website.name}`} value={ranges.searchConsoleEndDate} min={ranges.searchConsoleStartDate || undefined} max={data?.today || undefined} onChange={(event) => changeReportRange(website._id, 'searchConsoleEndDate', event.target.value)} disabled={!connected || reportBusy} /></label>
                      </div>
                      <button className="tp-btn tp-btn-primary tp-btn-block" type="button" onClick={() => updateWebsiteReport(website, ranges)} disabled={!connected || !validReportRanges || !mapped || reportBusy || Boolean(updatingWebsiteId) || busy}>
                        {reportBusy ? <><span className="tp-spin tp-spin-sm" />Updating…</> : <><Icon name="pulse" />Update this website</>}
                      </button>
                      {!validReportRanges && <small className="tp-hint is-warn">Choose valid date ranges through today.</small>}
                      {!mapped && <small className="tp-hint">Map at least one property to run a report.</small>}
                    </div>
                  </aside>

                  <div className="tp-results">
                    {!hasResults && !errors.length && <div className="tp-results-empty">
                      <Icon name="pulse" />
                      <strong>No report yet</strong>
                      <p>{mapped ? 'Choose a date range and press “Update this website”.' : 'Map a GA4 or Search Console property to get started.'}</p>
                    </div>}
                    {report.analytics && <AnalyticsPanel
                      analytics={report.analytics}
                      overview={report.analyticsOverview}
                      comparison={report.analyticsComparison}
                      searchConsoleDaily={report.searchConsoleDaily}
                      searchConsoleStartDate={report.searchConsoleStartDate}
                      searchConsoleEndDate={report.searchConsoleEndDate}
                      startDate={report.analyticsStartDate}
                      endDate={report.analyticsEndDate}
                      comparisonStartDate={report.analyticsComparisonStartDate}
                      comparisonEndDate={report.analyticsComparisonEndDate}
                      label={reportLabel}
                    />}
                    {report.searchConsole && <SearchConsolePanel
                      searchConsole={report.searchConsole}
                      daily={report.analytics ? null : report.searchConsoleDaily}
                      startDate={report.searchConsoleStartDate}
                      endDate={report.searchConsoleEndDate}
                      label={reportLabel}
                    />}
                    {errors.length > 0 && <ul className="tp-errors">{errors.map((message) => <li key={message}>{message}</li>)}</ul>}
                  </div>
                </div>
              </article>
            })}</div>}
    </section>
  </section>
}

export default TrafficCheckPage