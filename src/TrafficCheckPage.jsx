import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import toast from 'react-hot-toast'
import './TrafficCheckPage.css'
import './TrafficCheckPremium.css'
import './TrafficCheckReport.css'

const numberFormat = new Intl.NumberFormat()
const compactFormat = new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 })

function displayNumber(value, digits = 0) {
  if (value == null || !Number.isFinite(Number(value))) return '—'
  return Number(value).toLocaleString(undefined, { maximumFractionDigits: digits })
}

function formatCount(value) {
  const numericValue = Number(value)
  return numericValue >= 1000 ? compactFormat.format(numericValue) : numberFormat.format(numericValue)
}

function formatDurationSeconds(value) {
  if (value == null || !Number.isFinite(Number(value))) return '—'
  const totalSeconds = Math.max(0, Math.round(Number(value)))
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  return minutes ? `${minutes}m ${seconds}s` : `${seconds}s`
}

function addDays(isoDate, days) {
  const date = new Date(`${isoDate}T00:00:00.000Z`)
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}

const ANALYTICS_RANGE_PRESETS = [
  { key: 'today', label: 'Today' },
  { key: 'yesterday', label: 'Yesterday' },
  { key: '7d', label: 'Last 7 days' },
  { key: '28d', label: 'Last 28 days' },
  { key: '90d', label: 'Last 90 days' }
]

const SEARCH_CONSOLE_RANGE_PRESETS = [
  { key: '24h', label: '24 hours' },
  { key: '7d', label: '7 days' },
  { key: '28d', label: '28 days' },
  { key: '3m', label: '3 months' }
]

const ANALYTICS_METRICS = [
  { key: 'activeUsers', label: 'Active users', category: 'User', dailyKey: 'activeUsers' },
  { key: 'averageEngagementTimePerActiveUser', label: 'Average engagement time per active user', category: 'User', formatValue: formatDurationSeconds },
  { key: 'engagedSessions', label: 'Engaged sessions', category: 'Session' },
  { key: 'engagementRate', label: 'Engagement rate', category: 'Session', formatValue: (value) => `${displayNumber(value * 100, 1)}%` },
  { key: 'eventCount', label: 'Event count', category: 'Event', dailyKey: 'eventCount' },
  { key: 'keyEvents', label: 'Key events', category: 'Event', dailyKey: 'keyEvents' },
  { key: 'newUsers', label: 'New users', category: 'User' },
  { key: 'sessions', label: 'Sessions', category: 'Session' },
  { key: 'users', label: 'Total users', category: 'User' },
  { key: 'pageViews', label: 'Views', category: 'Page / screen', dailyKey: 'pageViews' }
]

// One simple choice that sets both sources at once.
const QUICK_PERIODS = [
  { key: 'latest', label: 'Latest', ga: 'today', sc: '24h', hint: 'GA4: today. Search Console: latest hourly data; recent values may be incomplete and can change.' },
  { key: '7d', label: 'Last 7 days', ga: '7d', sc: '7d', hint: 'GA4 shows the last 7 complete days. Search Console uses its latest complete daily data; use 24 hours for fresher hourly data.' },
  { key: '28d', label: 'Last 28 days', ga: '28d', sc: '28d', hint: 'GA4 shows the last 28 complete days. Search Console uses its latest complete daily data; use 24 hours for fresher hourly data.' },
  { key: '3m', label: 'Last 3 months', ga: '90d', sc: '3m', hint: 'GA4 and Search Console use their latest available date ranges.' }
]

const GUIDE_KEY = 'webMonitor.trafficGuideHidden'

function readGuideHidden() {
  try { return window.localStorage.getItem(GUIDE_KEY) === '1' } catch { return false }
}

function writeGuideHidden(hidden) {
  try {
    if (hidden) window.localStorage.setItem(GUIDE_KEY, '1')
    else window.localStorage.removeItem(GUIDE_KEY)
  } catch { /* storage can be unavailable; the guide simply won't be remembered */ }
}

function subtractMonths(isoDate, months) {
  const date = new Date(`${isoDate}T00:00:00.000Z`)
  const day = date.getUTCDate()
  date.setUTCDate(1)
  date.setUTCMonth(date.getUTCMonth() - months)
  const lastDay = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate()
  date.setUTCDate(Math.min(day, lastDay))
  return date.toISOString().slice(0, 10)
}

function presetRange(source, key, today, searchConsoleToday = today) {
  const rangeToday = source === 'searchConsole' ? searchConsoleToday : today
  if (!rangeToday) return null
  if (source === 'searchConsole') {
    if (key === '24h') {
      const endDate = addDays(rangeToday, -1)
      return [endDate, endDate]
    }
    const endDate = addDays(rangeToday, -2)
    if (key === '7d') return [addDays(endDate, -6), endDate]
    if (key === '28d') return [addDays(endDate, -27), endDate]
    if (key === '3m') return [subtractMonths(endDate, 3), endDate]
    return null
  }
  const yesterday = addDays(today, -1)
  if (key === 'today') return [today, today]
  if (key === 'yesterday') return [yesterday, yesterday]
  if (key === '7d') return [addDays(yesterday, -6), yesterday]
  if (key === '28d') return [addDays(yesterday, -27), yesterday]
  if (key === '90d') return [addDays(yesterday, -89), yesterday]
  return null
}

function selectedPreset(source, startDate, endDate, today, customSelected, searchConsoleToday) {
  if (customSelected) return 'custom'
  const presets = source === 'searchConsole' ? SEARCH_CONSOLE_RANGE_PRESETS : ANALYTICS_RANGE_PRESETS
  return presets.find(({ key }) => {
    const range = presetRange(source, key, today, searchConsoleToday)
    return range?.[0] === startDate && range?.[1] === endDate
  })?.key || 'custom'
}

function RangePresetButtons({ source, selected, onSelect, disabled, label, hourlySearchConsole = false }) {
  const presets = source === 'searchConsole' ? SEARCH_CONSOLE_RANGE_PRESETS : ANALYTICS_RANGE_PRESETS
  return <div className={`tp-range-presets is-${source === 'searchConsole' ? 'sc' : 'ga'}`} role="group" aria-label={label}>
    {presets.map((preset) => {
      const presetLabel = source === 'searchConsole' && preset.key === '24h' && !hourlySearchConsole ? 'Latest day' : preset.label
      return <button key={preset.key} type="button" className={selected === preset.key ? 'is-active' : ''} aria-pressed={selected === preset.key} onClick={() => onSelect(preset.key)} disabled={disabled}>{presetLabel}</button>
    })}
    <button type="button" className={selected === 'custom' ? 'is-active' : ''} aria-pressed={selected === 'custom'} onClick={() => onSelect('custom')} disabled={disabled}>More</button>
  </div>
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
    check: <path d="m5 12.5 4.5 4.5L19 7.5" />,
    chevron: <path d="m6 9 6 6 6-6" />,
    filter: <path d="M4 5h16l-6.5 7.2v5.3L10.5 19v-6.8L4 5Z" />,
    help: <><circle cx="12" cy="12" r="9" /><path d="M9.6 9.4a2.5 2.5 0 1 1 3.6 2.2c-.8.4-1.2 1-1.2 1.9" /><path d="M12 17h.01" /></>,
    calendar: <><rect x="4" y="5" width="16" height="15" rx="2.5" /><path d="M4 10h16M8 3v4M16 3v4" /></>,
    rows: <><path d="M4 6h16M4 12h16M4 18h16" /></>
  }
  return <svg className="tp-icon" viewBox="0 0 24 24" aria-hidden="true">{paths[name]}</svg>
}

function TrafficSelectionIcon({ name }) {
  const paths = {
    run: <><path d="M20 7v5h-5" /><path d="M19 12a7 7 0 1 1-2-5" /></>,
    pause: <><path d="M8 5v14M16 5v14" /></>,
    resume: <path d="m8 5 11 7-11 7V5Z" />,
    delete: <><path d="M4 7h16M10 11v6M14 11v6" /><path d="m6 7 1 13h10l1-13M9 7V4h6v3" /></>
  }
  return <svg className="site-action-icon" viewBox="0 0 24 24" aria-hidden="true">{paths[name]}</svg>
}

function TrafficSelectionBar({ items, count, activeCount, pausedCount, running, runDisabled, workerOnline, starting, statusUpdating, deleting, deleteDisabled, onRun, onPause, onResume, onDelete, onClear, onRemove, onJump }) {
  const [open, setOpen] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const barRef = useRef(null)

  useEffect(() => {
    if (!open && !expanded) return undefined
    const onPointerDown = (event) => {
      if (!barRef.current?.contains(event.target)) {
        setOpen(false)
        setExpanded(false)
      }
    }
    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        setOpen(false)
        setExpanded(false)
      }
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open, expanded])

  return <div className={`selection-bar tp-selection-bar${expanded ? ' is-expanded' : ''}${open ? ' has-panel' : ''}`} ref={barRef} role="region" aria-label="Actions for selected Traffic Check websites">
    <button type="button" className="selection-tab" title="Open the selected websites action bar" aria-label={`Show actions for ${count} selected ${count === 1 ? 'website' : 'websites'}`} onClick={() => setExpanded(true)}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg><strong>{count}</strong>
    </button>
    {open && <div className="selection-panel" role="dialog" aria-label="Selected Traffic Check websites">
      <div className="selection-panel-head">
        <strong>Selected websites ({count})</strong>
        <button type="button" title="Remove all websites from the selection" onClick={() => { setOpen(false); onClear() }}>Clear all</button>
      </div>
      <ul className="selection-panel-list">
        {items.map(({ website, number }) => <li key={website._id}>
          <button type="button" className="selection-item" onClick={() => { setOpen(false); onJump(website._id) }} title="Go to this website in the list">
            <span className="selection-item-number">{String(number).padStart(2, '0')}</span>
            <span className="selection-item-text"><strong>{website.name}</strong><small>{website.url}</small></span>
            {!website.active && <span className="badge paused">Paused</span>}
          </button>
          <button type="button" className="selection-item-remove" aria-label={`Unmark ${website.name}`} title="Unmark" onClick={() => onRemove(website._id)}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
          </button>
        </li>)}
      </ul>
    </div>}
    <div className="selection-bar-info">
      <button type="button" className="selection-close" aria-label="Clear selection" title="Clear selection" onClick={onClear}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
      </button>
      <button type="button" className={`selection-count${open ? ' active' : ''}`} aria-expanded={open} aria-haspopup="dialog" title="Show the selected websites" onClick={() => setOpen((current) => !current)}>
        <strong>{count}</strong> selected<svg className="selection-caret" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 15 6-6 6 6" /></svg>
      </button>
    </div>
    <div className="selection-bar-actions">
      <button type="button" className="sel-action run" onClick={onRun} disabled={runDisabled || starting || running || statusUpdating || deleting} title={!workerOnline ? 'Worker offline' : running ? 'A Traffic Check is already running.' : 'Run Traffic Check for the selected websites'} aria-busy={starting}>
        {starting ? <span className="button-spinner" aria-hidden="true" /> : <TrafficSelectionIcon name="run" />}<span>{starting ? 'Queueing…' : 'Run'}</span>
      </button>
      <button type="button" className="sel-action" onClick={onPause} disabled={!activeCount || starting || statusUpdating || deleting} title="Pause selected Traffic Check websites">
        <TrafficSelectionIcon name="pause" /><span>Pause</span>
      </button>
      <button type="button" className="sel-action" onClick={onResume} disabled={!pausedCount || starting || statusUpdating || deleting} title="Resume selected Traffic Check websites">
        <TrafficSelectionIcon name="resume" /><span>Resume</span>
      </button>
      <button type="button" className="sel-action danger" onClick={onDelete} disabled={deleting || starting || statusUpdating || deleteDisabled} aria-busy={deleting} title="Delete selected Traffic Check websites">
        {deleting ? <span className="button-spinner" aria-hidden="true" /> : <TrafficSelectionIcon name="delete" />}<span>{deleting ? 'Deleting…' : 'Delete'}</span>
      </button>
    </div>
  </div>
}

function TrafficPauseDialog({ count, busy, onCancel, onSubmit }) {
  const [reason, setReason] = useState('')
  const textareaRef = useRef(null)
  const trimmedReason = reason.trim()
  const cancel = useEffectEvent(() => {
    if (!busy) onCancel()
  })

  useEffect(() => {
    const previouslyFocused = document.activeElement
    const previousBodyOverflow = document.body.style.overflow
    const previousHtmlOverflow = document.documentElement.style.overflow
    document.body.style.overflow = 'hidden'
    document.documentElement.style.overflow = 'hidden'
    textareaRef.current?.focus({ preventScroll: true })

    function handleKeyDown(event) {
      if (event.key === 'Escape') {
        event.preventDefault()
        cancel()
      }
    }

    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('keydown', handleKeyDown)
      document.body.style.overflow = previousBodyOverflow
      document.documentElement.style.overflow = previousHtmlOverflow
      if (previouslyFocused instanceof HTMLElement) previouslyFocused.focus({ preventScroll: true })
    }
  }, [])

  function submit(event) {
    event.preventDefault()
    if (trimmedReason && !busy) onSubmit(trimmedReason)
  }

  return <div className="confirmation-backdrop pause-dialog-backdrop" onMouseDown={(event) => {
    if (event.target === event.currentTarget && !busy) onCancel()
  }}>
    <form className="confirmation-dialog pause-dialog" role="dialog" aria-modal="true" aria-labelledby="traffic-pause-title" aria-describedby="traffic-pause-description" onSubmit={submit}>
      <button className="pause-detail-close" type="button" title="Close without pausing these websites" aria-label="Close pause dialog" onClick={onCancel} disabled={busy}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
      </button>
      <div className="pause-dialog-icon" aria-hidden="true"><TrafficSelectionIcon name="pause" /></div>
      <div className="pause-dialog-heading">
        <span>Pause Traffic Check</span>
        <h2 id="traffic-pause-title">{count} selected website{count === 1 ? '' : 's'}</h2>
      </div>
      <p id="traffic-pause-description">{count === 1 ? 'This website' : 'These websites'} will be skipped by Traffic Check until resumed.</p>
      <label className="pause-reason-field" htmlFor="traffic-pause-reason">
        <span>Pause reason <b>Required</b></span>
        <textarea id="traffic-pause-reason" ref={textareaRef} value={reason} onChange={(event) => setReason(event.target.value)} rows="4" placeholder="Why are these websites paused?" maxLength="300" required />
        <small><span>{trimmedReason ? `${reason.length}/300` : 'Please write a reason'}</span></small>
      </label>
      <div className="confirmation-actions">
        <button className="confirmation-cancel" type="button" title="Close without pausing these websites" onClick={onCancel} disabled={busy}>Cancel</button>
        <button className="confirmation-accept" type="submit" title="Pause the selected websites" disabled={!trimmedReason || busy}>{busy ? 'Pausing…' : 'Pause websites'}</button>
      </div>
    </form>
  </div>
}

function SourceMark({ kind }) {
  return <span className={`tp-source-mark is-${kind}`} aria-hidden="true">
    {kind === 'ga'
      ? <svg viewBox="0 0 24 24"><rect x="4" y="12" width="4" height="8" rx="2" /><rect x="10" y="7" width="4" height="13" rx="2" /><rect x="16" y="3" width="4" height="17" rx="2" /></svg>
      : <svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="6.5" /><path d="m20 20-4.2-4.2" /><path d="m8.5 12 2 -2 1.5 1.5 2.5 -3" /></svg>}
  </span>
}

function KpiSparkline({ daily, dailyKey }) {
  if (!dailyKey || !Array.isArray(daily) || daily.length < 2) return null
  const rows = [...daily].sort((a, b) => String(a.date).localeCompare(String(b.date)))
  const values = rows.map((row) => Number(row[dailyKey]) || 0)
  const width = 120
  const height = 32
  const maximum = Math.max(1, ...values)
  const points = values.map((value, index) => ({
    x: 2 + index * (width - 4) / (values.length - 1),
    y: height - 3 - value / maximum * (height - 8)
  }))
  const line = smoothPath(points, 2, height - 2)
  const area = `${line} L${points[points.length - 1].x},${height} L${points[0].x},${height} Z`
  return <svg className="tp-spark" viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" aria-hidden="true">
    <path className="tp-spark-area" d={area} />
    <path className="tp-spark-line" d={line} />
  </svg>
}

function Fold({ label, children, className = '' }) {
  const [open, setOpen] = useState(false)
  return <div className={`tp-fold${open ? ' is-open' : ''}${className ? ` ${className}` : ''}`}>
    <button type="button" className="tp-fold-toggle" aria-expanded={open} onClick={() => setOpen((current) => !current)}>
      <span>{open ? 'Hide' : 'Show'} {label}</span><Icon name="chevron" />
    </button>
    {open && <div className="tp-fold-body">{children}</div>}
  </div>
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

function Kpi({ label, value, previous, hint, formatValue }) {
  const numericValue = Number(value)
  const hasValue = value != null && Number.isFinite(numericValue)
  const formattedValue = !hasValue
    ? '—'
    : formatValue
      ? formatValue(numericValue)
      : formatCount(numericValue)
  const previousValue = previous == null ? null : Number(previous)
  return <div className="tp-kpi">
    <span className="tp-kpi-label">{label}</span>
    <strong title={!hasValue ? 'No data' : !formatValue && numericValue >= 1000 ? numberFormat.format(numericValue) : undefined}>{formattedValue}</strong>
    <div className="tp-kpi-foot">
      {hasValue && <Delta value={numericValue} previous={Number.isFinite(previousValue) ? previousValue : null} />}
      {hint && <small>{hint}</small>}
    </div>
  </div>
}

function BreakdownList({ title, rows, totalSessions, tone = 'channels' }) {
  return <section className={`tp-breakdown is-${tone}`}>
    <h5>{title}<small>by sessions</small></h5>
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

const SEARCH_CONSOLE_METRICS = [
  { key: 'clicks', label: 'Total clicks', hint: 'Visits from Google', className: 'clicks' },
  { key: 'impressions', label: 'Total impressions', hint: 'Times shown in Google', className: 'impressions' },
  { key: 'ctr', label: 'Average CTR', hint: 'Clicks ÷ impressions', className: 'ctr' },
  { key: 'position', label: 'Average position', hint: 'Lower is better', className: 'position' }
]

function searchConsoleMetricValue(metric, value) {
  if (metric === 'ctr') return `${displayNumber(value * 100, 1)}%`
  if (metric === 'position') return displayNumber(value, 1)
  return numberFormat.format(value)
}

function formatSearchConsoleHour(hour) {
  const start = new Date(hour)
  if (!Number.isFinite(start.getTime())) return hour
  const end = new Date(start.getTime() + 60 * 60 * 1000)
  const date = start.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })
  const startTime = start.toLocaleTimeString(undefined, { hour: 'numeric' })
  const endTime = end.toLocaleTimeString(undefined, { hour: 'numeric' })
  const timeZone = new Intl.DateTimeFormat(undefined, { timeZoneName: 'short' })
    .formatToParts(start)
    .find((part) => part.type === 'timeZoneName')?.value
  return `${date}, ${startTime}–${endTime}${timeZone ? ` ${timeZone}` : ''}`
}

function SearchPerformanceChart({ daily, startDate, endDate, dataState, selectedMetricKeys }) {
  const [hover, setHover] = useState(null)
  const hourly = dataState === 'hourly_all'
  const rowsByDate = new Map((daily || []).map((row) => [row.date, row]))
  const rangeLength = Date.parse(`${endDate}T00:00:00.000Z`) - Date.parse(`${startDate}T00:00:00.000Z`)
  const dayCount = Math.floor(rangeLength / 86400000) + 1
  const dailyValues = dayCount > 0 && dayCount <= 10000
    ? Array.from({ length: dayCount }, (_, index) => {
      const date = addDays(startDate, index)
      const row = rowsByDate.get(date)
      return { date, clicks: row?.clicks || 0, impressions: row?.impressions || 0, ctr: row?.ctr || 0, position: row?.position || 0 }
    })
    : [...(daily || [])].sort((first, second) => first.date.localeCompare(second.date))
  const values = hourly
    ? [...(daily || [])].sort((first, second) => Date.parse(first.hour) - Date.parse(second.hour))
    : dailyValues
  const width = 720
  const height = 165
  const left = 44
  const right = width - 48
  const top = 28
  const bottom = height - 28
  const xForIndex = (index) => values.length === 1
    ? (left + right) / 2
    : left + index * (right - left) / (values.length - 1)
  const selectedMetrics = SEARCH_CONSOLE_METRICS.filter((metric) => selectedMetricKeys.includes(metric.key))
  const series = selectedMetrics.map((metric) => {
    const valueFor = (row) => metric.key === 'ctr' ? row.ctr * 100 : row[metric.key]
    const maximum = Math.max(1, ...values.map(valueFor))
    const points = values.map((row, index) => ({
      ...row,
      x: xForIndex(index),
      y: bottom - valueFor(row) / maximum * (bottom - top)
    }))
    return { metric, points, path: smoothPath(points, top, bottom) }
  })
  const activeIndex = hover == null || !values.length ? null : Math.min(hover, values.length - 1)
  const active = activeIndex == null ? null : values[activeIndex]
  const labelCount = Math.min(6, values.length)
  const labelIndexes = [...new Set(Array.from({ length: labelCount }, (_, index) => (
    labelCount === 1 ? 0 : Math.round(index * (values.length - 1) / (labelCount - 1))
  )))]

  function moveHover(event) {
    const bounds = event.currentTarget.getBoundingClientRect()
    if (!bounds.width) return
    const cursorX = left + (event.clientX - bounds.left) / bounds.width * (right - left)
    let low = 0
    let high = values.length - 1
    while (low < high) {
      const middle = Math.floor((low + high) / 2)
      if (xForIndex(middle) < cursorX) low = middle + 1
      else high = middle
    }
    const previous = Math.max(0, low - 1)
    setHover(Math.abs(xForIndex(previous) - cursorX) <= Math.abs(xForIndex(low) - cursorX) ? previous : low)
  }

  function handleChartKeyDown(event) {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    event.preventDefault()
    const current = hover ?? 0
    setHover(Math.max(0, Math.min(values.length - 1, current + (event.key === 'ArrowRight' ? 1 : -1))))
  }

  if (!values.length) return <p className="tp-chart-empty">No {hourly ? 'hourly' : 'daily'} Search Console data is available for this range.</p>
  const activePoints = series.map(({ points }) => points[activeIndex]).filter(Boolean)
  const tooltipY = activePoints.length ? Math.min(...activePoints.map((point) => point.y)) : bottom

  return <div className={`tp-chart tp-sc-chart${hourly ? ' is-hourly' : ''}`}>
    <div className="tp-chart-head">
      <strong>{hourly ? 'Hourly' : 'Day by day'}</strong>
      <span className="tp-chart-legend">
        {selectedMetrics.map((metric) => <span key={metric.key}><i className={`tp-chart-key is-${metric.className}`} />{metric.label}</span>)}
      </span>
    </div>
    <div className="tp-chart-scroll"><div className="tp-chart-inner">
    <div className="tp-chart-body">
      <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`Search Console ${hourly ? 'hourly' : 'daily'} metrics from ${startDate} to ${endDate}`}>
        {[0, 1, 2, 3].map((step) => {
          const fraction = 1 - step / 3
          const y = bottom - fraction * (bottom - top)
          return <line key={step} className="tp-grid" x1={left} x2={right} y1={y} y2={y} />
        })}
        {series.map(({ metric, points, path }) => <g key={metric.key}>
          {values.length > 1 && <path className={`tp-sc-line is-${metric.className}`} d={path} />}
          {active && <circle className={`tp-sc-dot is-${metric.className}`} cx={points[activeIndex].x} cy={points[activeIndex].y} r="5" />}
        </g>)}
        {active && <line className="tp-guide" x1={xForIndex(activeIndex)} x2={xForIndex(activeIndex)} y1={top} y2={bottom} />}
        <rect className="tp-chart-hit-area" x={left} y={top} width={right - left} height={bottom - top} fill="transparent" tabIndex="0" aria-label="Explore chart values with the pointer or arrow keys" onPointerDown={moveHover} onPointerMove={moveHover} onPointerLeave={() => setHover(null)} onFocus={() => setHover(0)} onBlur={() => setHover(null)} onKeyDown={handleChartKeyDown} />
      </svg>
      {active && <div className="tp-chart-tooltip tp-sc-tooltip" style={{ left: `${Math.max(12, Math.min(88, xForIndex(activeIndex) / width * 100))}%`, top: `${Math.max(16, Math.min(88, tooltipY / height * 100))}%` }}>
        <strong>{hourly ? formatSearchConsoleHour(active.hour) : formatShortDate(active.date)}</strong>
        {selectedMetrics.map((metric) => <span key={metric.key}><i className={`tp-chart-key is-${metric.className}`} />{metric.label} <b>{searchConsoleMetricValue(metric.key, active[metric.key])}</b></span>)}
      </div>}
    </div>
    <div className="tp-month-labels" style={{ gridTemplateColumns: `repeat(${labelIndexes.length}, minmax(0, 1fr))` }}>
      {labelIndexes.map((index) => {
        const label = hourly
          ? new Date(values[index].hour).toLocaleTimeString(undefined, { hour: 'numeric' })
          : new Date(`${values[index].date}T00:00:00.000Z`).toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' })
        return <span key={hourly ? values[index].hour : values[index].date} className={activeIndex === index ? 'is-active' : ''}>{label}</span>
      })}
    </div>
    </div></div>
  </div>
}

function AnalyticsPanel({
  analytics,
  overview,
  comparison,
  daily,
  comparisonDaily,
  realtime,
  realtimeError,
  liveRealtimeActiveUsers,
  liveRealtimeMinutes,
  liveRealtimeCountries,
  realtimeUpdatedAt,
  startDate,
  endDate,
  comparisonStartDate,
  comparisonEndDate,
  label
}) {
  const [selectedMetricKeys, setSelectedMetricKeys] = useState(['activeUsers', 'eventCount', 'keyEvents', 'pageViews'])
  const [activeMetricSlot, setActiveMetricSlot] = useState(0)
  const [metricPickerSlot, setMetricPickerSlot] = useState(null)
  const [metricSearch, setMetricSearch] = useState('')
  const metricPickerButtonRefs = useRef([])
  const metricPickerRef = useRef(null)
  const selectedMetrics = selectedMetricKeys.map((key) => (
    ANALYTICS_METRICS.find((metric) => metric.key === key) || ANALYTICS_METRICS[0]
  ))
  const selectedMetric = selectedMetrics[activeMetricSlot]
  const metricPickerOpen = metricPickerSlot !== null
  const matchingMetrics = ANALYTICS_METRICS.filter((metric) => (
    `${metric.label} ${metric.category}`.toLowerCase().includes(metricSearch.trim().toLowerCase())
  ))

  useEffect(() => {
    if (!metricPickerOpen) return undefined
    const trigger = metricPickerButtonRefs.current[metricPickerSlot]
    metricPickerRef.current?.focus()
    function handleDialogKeyDown(event) {
      if (event.key === 'Escape') {
        setMetricPickerSlot(null)
        return
      }
      if (event.key !== 'Tab') return
      const buttons = metricPickerRef.current?.querySelectorAll('button:not(:disabled)')
      if (!buttons?.length) return
      const first = buttons[0]
      const last = buttons[buttons.length - 1]
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }
    document.addEventListener('keydown', handleDialogKeyDown)
    return () => {
      document.removeEventListener('keydown', handleDialogKeyDown)
      trigger?.focus()
    }
  }, [metricPickerOpen, metricPickerSlot])

  function closeMetricPicker() {
    setMetricPickerSlot(null)
    setMetricSearch('')
  }

  function formatSelectedValue(metric, value) {
    if (value == null || !Number.isFinite(Number(value))) return '—'
    const numericValue = Number(value)
    if (metric.formatValue) return metric.formatValue(numericValue)
    return formatCount(numericValue)
  }

  return <section className="tp-panel tp-panel-ga" aria-label="Website visitors from GA4">
    <header className="tp-panel-head">
      <div className="tp-source">
        <SourceMark kind="ga" />
        <div><strong>Website visitors<em className="tp-source-tag is-ga">GA4</em></strong><small>People who opened your website · from Google Analytics</small></div>
      </div>
      <span className="tp-period-tag">{label ? `${label} · ` : ''}{formatRange(startDate, endDate)}</span>
    </header>
    <div className="tp-ga-summary-chart">
      <div className="tp-kpis">
        {selectedMetrics.map((metric, index) => {
          const value = analytics[metric.key]
          const previous = comparison?.[metric.key]
          return <div
            key={index}
            className={`tp-kpi tp-kpi-configurable is-slot-${index}${index === activeMetricSlot ? ' tp-kpi-selected' : ''}`}
            role="group"
            aria-label={`Metric detail ${index + 1}: ${metric.label}`}
            onClick={() => setActiveMetricSlot(index)}
          >
            <button
              ref={(element) => { metricPickerButtonRefs.current[index] = element }}
              type="button"
              className="tp-metric-selector"
              aria-label={`Choose a metric for detail ${index + 1}; currently ${metric.label}`}
              aria-haspopup="dialog"
              aria-expanded={metricPickerOpen && metricPickerSlot === index}
              aria-pressed={index === activeMetricSlot}
              onClick={() => {
                setActiveMetricSlot(index)
                setMetricSearch('')
                setMetricPickerSlot(index)
              }}
            >
              <span>{metric.label}</span><Icon name="chevron" />
            </button>
            <button
              type="button"
              className="tp-kpi-value-select"
              aria-label={`Show ${metric.label} details and chart`}
              aria-pressed={index === activeMetricSlot}
              onClick={() => setActiveMetricSlot(index)}
            >
              <strong title={value == null ? 'No data' : Number(value) >= 1000 ? numberFormat.format(Number(value)) : undefined}>{formatSelectedValue(metric, value)}</strong>
              <span className="tp-kpi-foot">
                {value != null && <Delta value={Number(value)} previous={previous == null ? null : Number(previous)} />}
                {metric.key === 'activeUsers' && <small>Distinct active users in this period</small>}
              </span>
              <KpiSparkline daily={daily} dailyKey={metric.dailyKey} />
            </button>
          </div>
        })}
      </div>
      <Fold label="trend chart" className="tp-fold-flush">
        <AnalyticsTrendChart
          daily={daily}
          previousDaily={comparisonDaily}
          startDate={startDate}
          endDate={endDate}
          previousStartDate={comparisonStartDate}
          previousEndDate={comparisonEndDate}
          metric={selectedMetric}
        />
      </Fold>
    </div>
    {comparison && comparisonStartDate && <small className="tp-note">▲ ▼ show the change compared with {formatRange(comparisonStartDate, comparisonEndDate)}.</small>}
    <details className="tp-extra-metrics">
      <summary>More GA4 metrics</summary>
      <div className="tp-kpis">
        <Kpi label="Sessions" value={analytics.sessions} previous={comparison?.sessions} />
        <Kpi label="Total users" value={analytics.users} previous={comparison?.users} />
        <Kpi label="New users" value={analytics.newUsers} previous={comparison?.newUsers} />
        <Kpi label="Engaged sessions" value={analytics.engagedSessions} previous={comparison?.engagedSessions} />
        <Kpi label="Engagement rate" value={analytics.engagementRate * 100} previous={comparison ? comparison.engagementRate * 100 : null} hint="Percent of sessions that were engaged" />
        <Kpi label="Avg. engagement / active user" value={analytics.averageEngagementTimePerActiveUser} previous={comparison?.averageEngagementTimePerActiveUser} formatValue={formatDurationSeconds} />
      </div>
    </details>
    <AnalyticsRealtimePanel
      activeUsers={liveRealtimeActiveUsers ?? analytics.realtimeActiveUsers}
      breakdown={realtime}
      minutes={liveRealtimeMinutes}
      countries={liveRealtimeCountries}
      updatedAt={realtimeUpdatedAt}
      error={realtimeUpdatedAt ? realtimeError : realtimeError || analytics.realtimeError}
    />
    {overview && <Fold label="traffic sources & countries">
      <div className="tp-breakdowns">
        <BreakdownList title="Where visitors come from" rows={overview.channels} totalSessions={analytics.sessions} tone="channels" />
        <BreakdownList title="Visitors by country" rows={overview.countries} totalSessions={analytics.sessions} tone="countries" />
      </div>
    </Fold>}
    {metricPickerOpen && <div
      className="tp-metric-dialog-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) closeMetricPicker()
      }}
    >
      <section
        ref={metricPickerRef}
        className="tp-metric-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="tp-metric-dialog-title"
        tabIndex="-1"
      >
        <header className="tp-metric-dialog-head">
          <div>
            <h3 id="tp-metric-dialog-title">Choose a metric</h3>
            <p>Select a metric for this detail and the chart below.</p>
          </div>
          <button type="button" className="tp-icon-btn" aria-label="Close metric picker" onClick={closeMetricPicker}>×</button>
        </header>
        <label className="tp-metric-search">
          <Icon name="search" />
          <input
            type="search"
            autoFocus
            value={metricSearch}
            onChange={(event) => setMetricSearch(event.target.value)}
            placeholder="Search metrics"
            aria-label="Search metrics"
          />
        </label>
        <div className="tp-metric-options">
          {matchingMetrics.length
            ? matchingMetrics.map((metric) => <button
              key={metric.key}
              type="button"
              className={`tp-metric-option${metric.key === selectedMetrics[metricPickerSlot]?.key ? ' is-selected' : ''}`}
              aria-pressed={metric.key === selectedMetrics[metricPickerSlot]?.key}
              onClick={() => {
                const slot = metricPickerSlot
                if (slot === null) return
                setSelectedMetricKeys((current) => current.map((key, index) => index === slot ? metric.key : key))
                setActiveMetricSlot(slot)
                closeMetricPicker()
              }}
            >
              <span><strong>{metric.label}</strong><small>{metric.category}</small></span>
              {metric.key === selectedMetrics[metricPickerSlot]?.key && <Icon name="check" />}
            </button>)
            : <p className="tp-metric-no-results">No metrics match “{metricSearch.trim()}”.</p>}
        </div>
        <p className="tp-metric-dialog-note">Daily trends are available for Active users, Event count, Key events, and Views.</p>
      </section>
    </div>}
  </section>
}

function AnalyticsTrendChart({ daily, previousDaily, startDate, endDate, previousStartDate, previousEndDate, metric }) {
  const [hover, setHover] = useState(null)
  if (!Array.isArray(daily) || !startDate || !endDate) return null
  const valuesForRange = (rows, from, to) => {
    if (!Array.isArray(rows) || !from || !to) return []
    const first = Date.parse(`${from}T00:00:00.000Z`)
    const last = Date.parse(`${to}T00:00:00.000Z`)
    const dayCount = Math.floor((last - first) / 86400000) + 1
    if (dayCount <= 0) return []
    if (dayCount > 10000) return [...rows]
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((row) => ({ date: row.date, value: Number(row[metric.dailyKey]) || 0 }))
    const byDate = new Map(rows.map((row) => [row.date, row[metric.dailyKey]]))
    return Array.from({ length: dayCount }, (_, index) => {
      const date = addDays(from, index)
      return { date, value: byDate.get(date) || 0 }
    })
  }
  if (!metric.dailyKey) return <div className="tp-chart tp-ga-trend">
    <div className="tp-chart-head"><strong>{metric.label} by day</strong></div>
    <p className="tp-ga-trend-unavailable">Daily trend data isn’t available for this metric in the current report.</p>
  </div>
  const currentValues = valuesForRange(daily, startDate, endDate)
  const previousValues = valuesForRange(previousDaily, previousStartDate, previousEndDate)
  if (!currentValues.length) return null
  const width = 720
  const height = 150
  const left = 44
  const right = width - 18
  const top = 20
  const bottom = height - 24
  const maximum = Math.max(1, ...currentValues.map((row) => row.value), ...previousValues.map((row) => row.value))
  const toPoints = (values) => values.map((row, index) => ({
    ...row,
    x: values.length === 1 ? (left + right) / 2 : left + index * (right - left) / (values.length - 1),
    y: bottom - row.value / maximum * (bottom - top)
  }))
  const currentPoints = toPoints(currentValues)
  const previousPoints = toPoints(previousValues)
  const labelIndexes = [...new Set([0, Math.floor((currentValues.length - 1) / 2), currentValues.length - 1])]
  const currentLine = currentPoints.length > 1 ? smoothPath(currentPoints, top, bottom) : ''
  const currentArea = currentPoints.length > 1
    ? `${currentLine} L${currentPoints[currentPoints.length - 1].x},${bottom} L${currentPoints[0].x},${bottom} Z`
    : ''
  const previousIndex = hover == null || !previousPoints.length
    ? null
    : previousPoints.length === 1
      ? 0
      : Math.round(hover * (previousPoints.length - 1) / Math.max(1, currentPoints.length - 1))
  const active = hover == null ? null : currentValues[hover]
  const activePoint = hover == null ? null : currentPoints[hover]
  const activePrevious = previousIndex == null ? null : previousValues[previousIndex]
  const activePreviousPoint = previousIndex == null ? null : previousPoints[previousIndex]
  const formatMetricValue = (value) => metric.formatValue
    ? metric.formatValue(value)
    : value >= 100000 ? compactFormat.format(value) : numberFormat.format(value)

  function moveHover(event) {
    const bounds = event.currentTarget.getBoundingClientRect()
    if (!bounds.width) return
    const cursorX = left + (event.clientX - bounds.left) / bounds.width * (right - left)
    let low = 0
    let high = currentPoints.length - 1
    while (low < high) {
      const middle = Math.floor((low + high) / 2)
      if (currentPoints[middle].x < cursorX) low = middle + 1
      else high = middle
    }
    const previous = Math.max(0, low - 1)
    setHover(Math.abs(currentPoints[previous].x - cursorX) <= Math.abs(currentPoints[low].x - cursorX) ? previous : low)
  }

  function handleChartKeyDown(event) {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    event.preventDefault()
    const current = hover ?? 0
    setHover(Math.max(0, Math.min(currentValues.length - 1, current + (event.key === 'ArrowRight' ? 1 : -1))))
  }

  return <div className="tp-chart tp-ga-trend">
    <div className="tp-chart-head">
      <strong>{metric.label} by day</strong>
      <span className="tp-chart-legend">
        <span><i className="tp-chart-key is-clicks" />{formatRange(startDate, endDate)}</span>
        {previousPoints.length > 0 && <span><i className="tp-chart-key is-impressions" />Previous period</span>}
      </span>
    </div>
    <div className="tp-chart-body">
      <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`GA4 ${metric.label} from ${startDate} to ${endDate}`}>
      {currentArea && <path className="tp-ga-trend-area" d={currentArea} />}
      {[0, 1, 2, 3].map((step) => {
        const fraction = 1 - step / 3
        const y = bottom - fraction * (bottom - top)
        return <g key={step}>
          <line className="tp-grid" x1={left} x2={right} y1={y} y2={y} />
          <text className="tp-axis-value" x={left - 7} y={y + 4} textAnchor="end">{compactFormat.format(Math.round(maximum * fraction))}</text>
        </g>
      })}
      {previousPoints.length > 1 && <path className="tp-chart-impressions-line tp-ga-trend-previous" d={smoothPath(previousPoints, top, bottom)} />}
      {currentLine && <path className="tp-chart-clicks-line" d={currentLine} />}
      {currentPoints.length === 1 && <circle className="tp-chart-clicks-dot is-active" cx={currentPoints[0].x} cy={currentPoints[0].y} r="4" />}
      {activePoint && <>
        <line className="tp-guide" x1={activePoint.x} x2={activePoint.x} y1={top} y2={bottom} />
        <circle className="tp-chart-clicks-dot is-active" cx={activePoint.x} cy={activePoint.y} r="5" />
        {activePreviousPoint && <circle className="tp-chart-impressions-dot is-active" cx={activePreviousPoint.x} cy={activePreviousPoint.y} r="5" />}
      </>}
      <rect
        className="tp-chart-hit-area"
        x={left}
        y={top}
        width={right - left}
        height={bottom - top}
        fill="transparent"
        tabIndex="0"
        aria-label={`Explore daily ${metric.label} values with the pointer or arrow keys`}
        onPointerDown={moveHover}
        onPointerMove={moveHover}
        onPointerLeave={() => setHover(null)}
        onFocus={() => setHover(0)}
        onBlur={() => setHover(null)}
        onKeyDown={handleChartKeyDown}
      />
      </svg>
      {active && <div
        className="tp-chart-tooltip"
        style={{
          left: `${Math.max(12, Math.min(88, activePoint.x / width * 100))}%`,
          top: `${Math.max(16, Math.min(88, Math.min(activePoint.y, activePreviousPoint?.y ?? activePoint.y) / height * 100))}%`
        }}
      >
        <strong>{activePrevious ? `${formatShortDate(active.date)} vs ${formatShortDate(activePrevious.date)}` : formatShortDate(active.date)}</strong>
        <span><i className="tp-chart-key is-clicks" />Current period <b>{formatMetricValue(active.value)}</b></span>
        {activePrevious && <span><i className="tp-chart-key is-impressions" />Previous period <b>{formatMetricValue(activePrevious.value)}</b></span>}
      </div>}
    </div>
    <div className="tp-month-labels" style={{ gridTemplateColumns: `repeat(${labelIndexes.length}, minmax(0, 1fr))` }}>
      {labelIndexes.map((index) => <span key={currentValues[index].date} className={hover === index ? 'is-active' : ''}>{formatShortDate(currentValues[index].date)}</span>)}
    </div>
  </div>
}

function AnalyticsRealtimePanel({ activeUsers, breakdown, minutes: liveMinutes, countries: liveCountries, updatedAt, error }) {
  const [hoveredMinuteAgo, setHoveredMinuteAgo] = useState(null)
  const minutes = liveMinutes?.length ? liveMinutes : breakdown?.minutes || []
  const countries = updatedAt ? liveCountries || [] : breakdown?.countries || []
  const maximum = Math.max(1, ...minutes.map((item) => item.activeUsers))
  const hoveredMinuteIndex = minutes.findIndex((item) => item.minutesAgo === hoveredMinuteAgo)
  const hoveredMinute = hoveredMinuteIndex >= 0 ? minutes[hoveredMinuteIndex] : null

  function handleChartPointerMove(event) {
    if (!minutes.length) return
    const bounds = event.currentTarget.getBoundingClientRect()
    if (!bounds.width) return
    const progress = Math.max(0, Math.min(0.999999, (event.clientX - bounds.left) / bounds.width))
    const index = Math.min(minutes.length - 1, Math.floor(progress * minutes.length))
    setHoveredMinuteAgo(minutes[index].minutesAgo)
  }

  function handleBarKeyDown(event, index) {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    event.preventDefault()
    const nextIndex = Math.max(0, Math.min(minutes.length - 1, index + (event.key === 'ArrowRight' ? 1 : -1)))
    event.currentTarget.parentElement?.children[nextIndex]?.focus()
  }

  return <section className="tp-ga-realtime" aria-label="GA4 realtime report">
    <div className="tp-ga-realtime-main">
      <div className="tp-chart-head">
        <strong className="tp-live-title"><i className="tp-live-dot" aria-hidden="true" />Active users in last 30 minutes</strong>
        <span className="tp-chart-legend">{updatedAt ? `Updated ${new Date(updatedAt).toLocaleTimeString()}` : 'Waiting for the latest realtime snapshot'}</span>
      </div>
      <div className="tp-ga-realtime-figure">
        <strong className="tp-ga-realtime-total">{displayNumber(activeUsers)}</strong>
        <small className="tp-muted">Active users by minute · refreshes about once a minute</small>
      </div>
      {error
        ? <p className="tp-alert is-error">{error}</p>
        : <div
          className="tp-ga-realtime-chart"
          onPointerMove={handleChartPointerMove}
          onPointerLeave={() => setHoveredMinuteAgo(null)}
        >
          {hoveredMinute && <div
            className="tp-ga-realtime-tooltip"
            role="tooltip"
            style={{ left: `${Math.max(18, Math.min(82, (hoveredMinuteIndex + 0.5) / minutes.length * 100))}%` }}
          >
            <small>{hoveredMinute.minutesAgo === 0 ? 'Current minute' : `${hoveredMinute.minutesAgo} mins ago`}</small>
            <span>Active users <b>{numberFormat.format(hoveredMinute.activeUsers)}</b></span>
          </div>}
          <div className="tp-ga-realtime-bars" role="group" aria-label="Active users for each of the last 30 minutes">
            {minutes.map((item, index) => <button
              key={item.minutesAgo}
              type="button"
              aria-label={`${item.minutesAgo === 0 ? 'Current minute' : `${item.minutesAgo} mins ago`}: ${displayNumber(item.activeUsers)} active users`}
              aria-pressed={hoveredMinuteAgo === item.minutesAgo}
              tabIndex={index === 0 ? 0 : -1}
              onFocus={() => setHoveredMinuteAgo(item.minutesAgo)}
              onBlur={() => setHoveredMinuteAgo(null)}
              onKeyDown={(event) => handleBarKeyDown(event, index)}
              style={{ height: `${Math.max(3, item.activeUsers / maximum * 100)}%` }}
            />)}
          </div>
        </div>}
    </div>
    <div className="tp-ga-realtime-countries">
      <strong>Active users by country</strong>
      {!countries.length
        ? <small className="tp-muted">No country breakdown for this period.</small>
        : <ul>{countries.map((country) => <li key={country.name}>
          <span>{country.name || '(not set)'}</span><b>{numberFormat.format(country.activeUsers)}</b>
        </li>)}</ul>}
    </div>
  </section>
}

function SearchConsolePanel({ searchConsole, daily, startDate, endDate, label, dataState }) {
  const [selectedMetricKeys, setSelectedMetricKeys] = useState(SEARCH_CONSOLE_METRICS.map((metric) => metric.key))
  return <section className="tp-panel tp-panel-sc" aria-label="Google Search performance from Search Console">
    <header className="tp-panel-head">
      <div className="tp-source">
        <SourceMark kind="sc" />
        <div><strong>Google Search<em className="tp-source-tag is-sc">GSC</em></strong><small>How your website shows up in Google results · from Search Console</small></div>
      </div>
      <span className="tp-period-tag">{dataState === 'hourly_all' ? '24 hours · Latest available' : `${label ? `${label} · ` : ''}${formatRange(startDate, endDate)}`}</span>
    </header>
    <div className="tp-sc-metrics" aria-label="Select Search Console chart metrics">
      {SEARCH_CONSOLE_METRICS.map((metric) => {
        const selected = selectedMetricKeys.includes(metric.key)
        const value = metric.key === 'ctr'
          ? `${displayNumber(searchConsole.ctr * 100, 1)}%`
          : metric.key === 'position'
            ? displayNumber(searchConsole.position, 1)
            : formatCount(searchConsole[metric.key] || 0)
        return <button
          key={metric.key}
          type="button"
          className={`tp-sc-metric-card is-${metric.className}${selected ? ' is-selected' : ''}`}
          aria-pressed={selected}
          title={metric.key === 'clicks' || metric.key === 'impressions'
            ? numberFormat.format(searchConsole[metric.key] || 0)
            : undefined}
          onClick={() => setSelectedMetricKeys((current) => selected
            ? current.filter((key) => key !== metric.key)
            : [...current, metric.key])}
        >
          <span className="tp-sc-metric-label"><i aria-hidden="true">{selected ? '✓' : ''}</i>{metric.label}</span>
          <strong>{value}</strong>
          <small>{metric.hint}</small>
        </button>
      })}
    </div>
    {Array.isArray(daily) && <Fold label={dataState === 'hourly_all' ? 'hourly chart' : 'day-by-day chart'}>
      <p className="tp-sc-chart-hint">Click a metric card to show or hide its line. Hover the chart to see values for selected metrics.</p>
      <SearchPerformanceChart
        daily={daily}
        startDate={startDate}
        endDate={endDate}
        dataState={dataState}
        selectedMetricKeys={selectedMetricKeys}
      />
      {dataState === 'hourly_all' && <small className="tp-hint">Recent hourly data can be incomplete and may change before Google finalizes it.</small>}
    </Fold>}
  </section>
}

function StatusPill({ status }) {
  if (status === 'pending') return <span className="tp-pill is-running"><i />Waiting in queue</span>
  if (status === 'processing') return <span className="tp-pill is-running"><i />Checking now</span>
  if (status === 'failed') return <span className="tp-pill is-error"><i />Check failed</span>
  if (status === 'cancelled') return <span className="tp-pill"><i />Cancelled</span>
  if (status === 'completed') return <span className="tp-pill is-done"><i />Report ready</span>
  return <span className="tp-pill"><i />Not checked yet</span>
}

function isMapped(website) {
  return Boolean(website.traffic?.analyticsPropertyId || website.traffic?.searchConsoleSiteUrl)
}

function trafficSortValue(website, sortMode) {
  const traffic = website.traffic || {}
  const latest = traffic.latest
  const searchConsole = latest?.searchConsole || traffic.searchConsole || traffic.customReport?.searchConsole
  if (sortMode === 'ga-visits' || sortMode === 'high-reach') return latest?.analytics?.sessions
  if (sortMode === 'ga-visitors') return latest?.analytics?.users
  if (sortMode === 'gsc-clicks') return searchConsole?.clicks
  if (sortMode === 'gsc-impressions') return searchConsole?.impressions
  if (sortMode === 'live-users') return traffic.realtimeActiveUsers ?? traffic.analytics?.realtimeActiveUsers
  return null
}

function PeriodPicker({ today, searchConsoleToday, ranges, analyticsPreset, searchConsolePreset, onQuick, onPreset, onField, disabled, labelSuffix = '', hourlySearchConsole = false, dateModal = false, showMore = false }) {
  const [showDates, setShowDates] = useState(false)
  const [visibleCustomDates, setVisibleCustomDates] = useState({ analytics: false, searchConsole: false })
  const dateDialogRef = useRef(null)
  const closeDatePicker = useCallback(() => {
    setShowDates(false)
    setVisibleCustomDates({ analytics: false, searchConsole: false })
  }, [])
  const activeQuick = QUICK_PERIODS.find((option) => {
    const ga = presetRange('analytics', option.ga, today)
    const sc = presetRange('searchConsole', option.sc, today, searchConsoleToday)
    return Boolean(ga && sc)
      && ga[0] === ranges.analyticsStartDate && ga[1] === ranges.analyticsEndDate
      && sc[0] === ranges.searchConsoleStartDate && sc[1] === ranges.searchConsoleEndDate
  })?.key
  const maxDate = today || undefined
  const searchConsoleMaxDate = searchConsoleToday || today ? addDays(searchConsoleToday || today, -1) : undefined
  useEffect(() => {
    if (!dateModal || !showDates) return undefined
    const previousFocus = document.activeElement
    const previousBodyOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    dateDialogRef.current?.querySelector('button:not(:disabled)')?.focus({ preventScroll: true })
    function handleKeyDown(event) {
      if (event.key === 'Escape') {
        event.preventDefault()
        closeDatePicker()
      }
      if (event.key !== 'Tab') return
      const focusable = dateDialogRef.current?.querySelectorAll('button:not(:disabled), input:not(:disabled)')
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
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('keydown', handleKeyDown)
      document.body.style.overflow = previousBodyOverflow
      if (previousFocus instanceof HTMLElement) previousFocus.focus({ preventScroll: true })
    }
  }, [closeDatePicker, dateModal, showDates])
  const exactDateFields = <div className="tp-period-detail">
    <fieldset>
      <legend><b className="tp-source-badge is-ga">GA4</b>Website visitors</legend>
      <RangePresetButtons source="analytics" selected={analyticsPreset} onSelect={(key) => {
        onPreset('analytics', key)
        setVisibleCustomDates((current) => ({ ...current, analytics: key === 'custom' }))
      }} disabled={disabled} label={`Visitor date presets${labelSuffix}`} />
      {visibleCustomDates.analytics && <div className="tp-custom-date-fields" role="group" aria-label={`Custom GA4 date range${labelSuffix}`}>
        <label><span>From</span><input type="date" aria-label={`GA4 start date${labelSuffix}`} value={ranges.analyticsStartDate} max={maxDate} onChange={(event) => onField('analyticsStartDate', event.target.value)} disabled={disabled} /></label>
        <label><span>To</span><input type="date" aria-label={`GA4 end date${labelSuffix}`} value={ranges.analyticsEndDate} min={ranges.analyticsStartDate || undefined} max={maxDate} onChange={(event) => onField('analyticsEndDate', event.target.value)} disabled={disabled} /></label>
      </div>}
    </fieldset>
    <fieldset>
      <legend><b className="tp-source-badge is-sc">GSC</b>Google Search</legend>
      <RangePresetButtons source="searchConsole" selected={searchConsolePreset} onSelect={(key) => {
        onPreset('searchConsole', key)
        setVisibleCustomDates((current) => ({ ...current, searchConsole: key === 'custom' }))
      }} disabled={disabled} label={`Google Search date presets${labelSuffix}`} hourlySearchConsole={hourlySearchConsole} />
      {visibleCustomDates.searchConsole && <div className="tp-custom-date-fields" role="group" aria-label={`Custom Search Console date range${labelSuffix}`}>
        <label><span>From</span><input type="date" aria-label={`Search Console start date${labelSuffix}`} value={ranges.searchConsoleStartDate} max={searchConsoleMaxDate} onChange={(event) => onField('searchConsoleStartDate', event.target.value)} disabled={disabled} /></label>
        <label><span>To</span><input type="date" aria-label={`Search Console end date${labelSuffix}`} value={ranges.searchConsoleEndDate} min={ranges.searchConsoleStartDate || undefined} max={searchConsoleMaxDate} onChange={(event) => onField('searchConsoleEndDate', event.target.value)} disabled={disabled} /></label>
        <small className="tp-hint">Custom Search Console dates end no later than yesterday. Use 24 hours for the latest hourly data; recent values may change.</small>
      </div>}
    </fieldset>
  </div>
  return <div className="tp-period">
    <div className="tp-quick" role="group" aria-label={`Report period${labelSuffix}`}>
      {QUICK_PERIODS.map((option) => {
        const hint = option.key === 'latest' && !hourlySearchConsole
          ? 'GA4: today. Search Console: latest available day; recent data may be incomplete and can change.'
          : option.hint
        const label = hourlySearchConsole
          ? { latest: '24 hours', '7d': '7 days', '28d': '28 days', '3m': '3 months' }[option.key]
          : option.label
        return <button key={option.key} type="button" className={activeQuick === option.key ? 'is-active' : ''} aria-pressed={activeQuick === option.key} title={hint} onClick={() => onQuick(option.key)} disabled={disabled}>{label}</button>
      })}
      {showMore && <button type="button" className={!activeQuick ? 'is-active' : ''} aria-pressed={!activeQuick} onClick={() => setShowDates(true)} disabled={disabled}>More</button>}
    </div>
    {!dateModal && <button type="button" className="tp-link-btn" aria-expanded={showDates} onClick={() => showDates ? closeDatePicker() : setShowDates(true)} disabled={disabled}>
      <Icon name="calendar" />{showDates ? 'Hide exact dates' : 'Choose exact dates'}
    </button>}
    {showDates && !dateModal && exactDateFields}
    {showDates && dateModal && <div className="tp-date-dialog-backdrop" onMouseDown={(event) => {
      if (event.target === event.currentTarget) closeDatePicker()
    }}>
      <section ref={dateDialogRef} className="tp-date-dialog" role="dialog" aria-modal="true" aria-labelledby="tp-date-dialog-title">
        <header className="tp-date-dialog-head">
          <div>
            <span className="tp-date-dialog-kicker">REPORT PERIOD</span>
            <h3 id="tp-date-dialog-title">Choose exact dates</h3>
            <p>Set the date range for Google Analytics and Search Console reports.</p>
          </div>
          <button type="button" className="tp-icon-btn" aria-label="Close date range dialog" onClick={closeDatePicker}>×</button>
        </header>
        {exactDateFields}
        <footer className="tp-date-dialog-foot">
          <span><b>GA4</b> {formatRange(ranges.analyticsStartDate, ranges.analyticsEndDate) || 'Choose a range'} <i aria-hidden="true">·</i> <b>GSC</b> {formatRange(ranges.searchConsoleStartDate, ranges.searchConsoleEndDate) || 'Choose a range'}</span>
          <button type="button" className="tp-btn tp-btn-primary" onClick={closeDatePicker}>Done</button>
        </footer>
      </section>
    </div>}
  </div>
}

function GettingStarted({ connected, canConnect, googleBusy, onConnect, matchedCount, activeCount, hasReport, onHide, guideRef }) {
  const steps = [
    {
      key: 'connect',
      title: 'Connect Google',
      text: 'Sign in with the Google account that can see your Analytics and Search Console.',
      done: connected
    },
    {
      key: 'match',
      title: 'Match each website',
      text: 'In every website card, choose its Google Analytics property and Search Console site.',
      done: matchedCount > 0,
      note: activeCount ? `${matchedCount} of ${activeCount} matched` : ''
    },
    {
      key: 'check',
      title: 'Get the numbers',
      text: 'Pick a report period, then check all websites at once or one website at a time.',
      done: hasReport
    }
  ]
  const currentKey = steps.find((step) => !step.done)?.key
  return <section ref={guideRef} className="tp-intro" aria-label="How Traffic Check works">
    <header className="tp-intro-head">
      <div>
        <span className="tp-intro-kicker">YOUR QUICK START</span>
        <h3>From connection to insight</h3>
        <p>Three simple steps to bring website visits and Google Search performance together.</p>
      </div>
      <button type="button" className="tp-link-btn" onClick={onHide}>Hide guide</button>
    </header>
    <ol className="tp-steps">
      {steps.map((step, index) => <li key={step.key} className={`${step.done ? 'is-done' : ''}${currentKey === step.key ? ' is-current' : ''}`}>
        <span className="tp-step-mark" aria-hidden="true">{step.done ? <Icon name="check" /> : index + 1}</span>
        <div>
          <strong>{step.title}{step.done && <em>Done</em>}</strong>
          <p>{step.text}</p>
          {step.note && <small>{step.note}</small>}
          {step.key === 'connect' && !connected && <button type="button" className="tp-btn tp-btn-soft" onClick={onConnect} disabled={googleBusy || !canConnect}><Icon name="google" />{googleBusy ? 'Opening Google…' : 'Connect Google'}</button>}
        </div>
      </li>)}
    </ol>
    <details className="tp-glossary">
      <summary>What do these words mean?</summary>
      <dl>
        <div><dt>Google Analytics (GA4)</dt><dd>Counts the people who visit your website.</dd></div>
        <div><dt>Search Console (GSC)</dt><dd>Shows how your website appears in Google search results.</dd></div>
        <div><dt>Visits</dt><dd>Each time someone arrives on your website. One person can visit more than once.</dd></div>
        <div><dt>Impressions</dt><dd>How many times your website was shown in Google results.</dd></div>
        <div><dt>Click rate</dt><dd>The share of impressions that turned into a click.</dd></div>
        <div><dt>Average position</dt><dd>Where you usually rank in Google. 1 is the top, so lower is better.</dd></div>
        <div><dt>Live visitors</dt><dd>People on the website right now, refreshed about every minute.</dd></div>
        <div><dt>Matching a website</dt><dd>Telling Traffic Check which Google property belongs to which website.</dd></div>
      </dl>
    </details>
  </section>
}

function TrafficCheckPage({ request, refreshKey, googleStatus, googleBusy, onSummaryChange, onConnect, onConfigureTrafficSheet, workerOnline }) {
  const [data, setData] = useState(null)
  const [properties, setProperties] = useState({ analytics: [], searchConsole: [] })
  const [sourceErrors, setSourceErrors] = useState({ analytics: '', searchConsole: '' })
  const [loading, setLoading] = useState(true)
  const [discovering, setDiscovering] = useState(false)
  const [discoveryAttempted, setDiscoveryAttempted] = useState(false)
  const [savingWebsiteId, setSavingWebsiteId] = useState('')
  const [selectedWebsiteIds, setSelectedWebsiteIds] = useState([])
  const [selectionMode, setSelectionMode] = useState(false)
  const [bulkDeleting, setBulkDeleting] = useState(false)
  const [bulkStatusUpdating, setBulkStatusUpdating] = useState('')
  const [pauseDialogOpen, setPauseDialogOpen] = useState(false)
  const [starting, setStarting] = useState(false)
  const [cancelling, setCancelling] = useState(false)
  const [pageError, setPageError] = useState('')
  const [websiteSearch, setWebsiteSearch] = useState('')
  const [sortMode, setSortMode] = useState('order')
  const [bulkRunRangeDrafts, setBulkRunRangeDrafts] = useState({})
  const [bulkCustomRanges, setBulkCustomRanges] = useState({})
  const [reportRangeDrafts, setReportRangeDrafts] = useState({})
  const [reportCustomRanges, setReportCustomRanges] = useState({})
  const [customReports, setCustomReports] = useState({})
  const [updatingWebsiteId, setUpdatingWebsiteId] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const discoveryRefreshKey = useRef(null)
  const websiteSearchInputRef = useRef(null)
  const websiteListRef = useRef(null)
  const guideRef = useRef(null)
  const guideScrollTargetRef = useRef(null)
  const [guideHidden, setGuideHidden] = useState(readGuideHidden)
  const [openCards, setOpenCards] = useState({})
  const [jumpedWebsiteId, setJumpedWebsiteId] = useState(null)

  useEffect(() => {
    const scrollTarget = guideScrollTargetRef.current
    if (!scrollTarget) return undefined
    guideScrollTargetRef.current = null
    const frameId = window.requestAnimationFrame(() => {
      if (scrollTarget === 'guide') {
        guideRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      } else {
        window.scrollTo({ top: 0, behavior: 'smooth' })
      }
    })
    return () => window.cancelAnimationFrame(frameId)
  }, [guideHidden])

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
    const matches = (data?.websites || []).filter((website) => {
      if (statusFilter === 'paused' && website.active) return false
      if (statusFilter === 'mapped' && !(website.active && isMapped(website))) return false
      if (statusFilter === 'unmapped' && !(website.active && !isMapped(website))) return false
      if (statusFilter === 'realtime' && !(website.active && website.traffic?.analyticsPropertyId && website.traffic?.realtimeUpdatedAt)) return false
      return !needle || `${website.name} ${website.url}`.toLowerCase().includes(needle)
    })
    const metric = (value) => Number.isFinite(Number(value)) ? Number(value) : 0
    const websiteOrder = new Map((data?.websites || []).map((website, index) => [website._id, index]))
    return matches.sort((left, right) => {
      if (sortMode === 'order') return (websiteOrder.get(left._id) ?? 0) - (websiteOrder.get(right._id) ?? 0)
      const leftValue = trafficSortValue(left, sortMode)
      const rightValue = trafficSortValue(right, sortMode)
      const leftHasData = leftValue != null && Number.isFinite(Number(leftValue))
      const rightHasData = rightValue != null && Number.isFinite(Number(rightValue))
      if (leftHasData !== rightHasData) return leftHasData ? -1 : 1
      const valueOrder = metric(rightValue) - metric(leftValue)
      if (valueOrder) return valueOrder
      if (sortMode === 'high-reach') {
        const visitorOrder = metric(right.traffic?.latest?.analytics?.users) - metric(left.traffic?.latest?.analytics?.users)
        if (visitorOrder) return visitorOrder
      }
      return (websiteOrder.get(left._id) ?? 0) - (websiteOrder.get(right._id) ?? 0)
    })
  }, [data?.websites, sortMode, statusFilter, websiteSearch])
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
      ? sum + (Number(website.traffic.realtimeActiveUsers ?? website.traffic.analytics?.realtimeActiveUsers) || 0)
      : sum
  ), 0), [data?.websites])
  const websiteFilterOptions = [
    { key: 'all', label: 'All websites' },
    { key: 'unmapped', label: 'Needs setup' },
    { key: 'paused', label: 'Paused websites' }
  ]
  const websiteSortOptions = [
    { key: 'order', label: 'Website order' },
    { key: 'high-reach', label: 'High reach websites' },
    { key: 'live-users', label: 'Live users' },
    { key: 'ga-visits', label: 'GA4 visits' },
    { key: 'ga-visitors', label: 'GA4 visitors' },
    { key: 'gsc-clicks', label: 'GSC clicks' },
    { key: 'gsc-impressions', label: 'GSC impressions' }
  ]
  const filterFromSummary = useCallback((filter) => {
    setStatusFilter((current) => current === filter ? 'all' : filter)
    window.requestAnimationFrame(() => {
      websiteListRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    })
  }, [])
  const activeSiteCount = useMemo(() => (data?.websites || []).filter((website) => website.active).length, [data?.websites])
  const readyCoverage = activeSiteCount ? Math.round((mappedCount / activeSiteCount) * 100) : 0
  useEffect(() => {
    if (!data) {
      onSummaryChange?.(null)
      return
    }
    onSummaryChange?.({
      tracked: data.websites.length,
      ready: mappedCount,
      needsSetup: unmappedCount,
      paused: pausedCount,
      liveUsers: realtimeSummary.count ? liveUsersTotal : null,
      readyCoverage,
      active: activeSiteCount,
      statusFilter,
      filterFromSummary
    })
  }, [activeSiteCount, data, filterFromSummary, liveUsersTotal, mappedCount, onSummaryChange, pausedCount, readyCoverage, realtimeSummary.count, statusFilter, unmappedCount])
  const run = data?.run
  const progress = run?.total ? Math.min(100, Math.round((run.completed / run.total) * 100)) : 0
  const defaultAnalyticsRange = presetRange('analytics', 'today', data?.today)
  const defaultSearchConsoleRange = presetRange('searchConsole', '24h', data?.today, data?.searchConsoleToday)
  const searchConsoleMaxDate = data?.searchConsoleToday || data?.today
    ? addDays(data?.searchConsoleToday || data.today, -1)
    : ''
  const bulkRunRanges = {
    analyticsStartDate: bulkRunRangeDrafts.analyticsStartDate ?? defaultAnalyticsRange?.[0] ?? '',
    analyticsEndDate: bulkRunRangeDrafts.analyticsEndDate ?? defaultAnalyticsRange?.[1] ?? '',
    searchConsoleStartDate: bulkRunRangeDrafts.searchConsoleStartDate ?? defaultSearchConsoleRange?.[0] ?? '',
    searchConsoleEndDate: bulkRunRangeDrafts.searchConsoleEndDate ?? defaultSearchConsoleRange?.[1] ?? ''
  }
  const validBulkRunRanges = Boolean(data?.today)
    && Boolean(bulkRunRanges.analyticsStartDate && bulkRunRanges.analyticsEndDate && bulkRunRanges.searchConsoleStartDate && bulkRunRanges.searchConsoleEndDate)
    && bulkRunRanges.analyticsStartDate <= bulkRunRanges.analyticsEndDate
    && bulkRunRanges.analyticsEndDate <= data.today
    && bulkRunRanges.searchConsoleStartDate <= bulkRunRanges.searchConsoleEndDate
    && bulkRunRanges.searchConsoleEndDate <= searchConsoleMaxDate

  function changeBulkRunRange(field, value) {
    setBulkRunRangeDrafts((current) => ({ ...current, [field]: value }))
    const source = field.startsWith('analytics') ? 'analytics' : 'searchConsole'
    setBulkCustomRanges((current) => ({ ...current, [source]: true }))
  }

  function applyBulkPreset(source, presetKey) {
    if (presetKey === 'custom') {
      setBulkCustomRanges((current) => ({ ...current, [source]: true }))
      return
    }
    const range = presetRange(source, presetKey, data?.today, data?.searchConsoleToday)
    if (!range) return
    const prefix = source === 'analytics' ? 'analytics' : 'searchConsole'
    setBulkRunRangeDrafts((current) => ({
      ...current,
      [`${prefix}StartDate`]: range[0],
      [`${prefix}EndDate`]: range[1]
    }))
    setBulkCustomRanges((current) => ({ ...current, [source]: false }))
  }

  function getReportRanges(website) {
    const saved = website.traffic?.reportRanges || {}
    const draft = reportRangeDrafts[website._id] || {}
    const today = data?.today || ''
    const analyticsDefault = presetRange('analytics', '7d', today) || ['', '']
    const searchConsoleDefault = presetRange('searchConsole', '24h', today, data?.searchConsoleToday) || ['', '']
    return {
      analyticsStartDate: draft.analyticsStartDate ?? saved.analyticsStartDate ?? analyticsDefault[0],
      analyticsEndDate: draft.analyticsEndDate ?? saved.analyticsEndDate ?? analyticsDefault[1],
      searchConsoleStartDate: draft.searchConsoleStartDate ?? saved.searchConsoleStartDate ?? searchConsoleDefault[0],
      searchConsoleEndDate: draft.searchConsoleEndDate ?? saved.searchConsoleEndDate ?? searchConsoleDefault[1]
    }
  }

  function changeReportRange(websiteId, field, value) {
    setReportRangeDrafts((current) => ({
      ...current,
      [websiteId]: { ...current[websiteId], [field]: value }
    }))
    const source = field.startsWith('analytics') ? 'analytics' : 'searchConsole'
    setReportCustomRanges((current) => ({
      ...current,
      [websiteId]: { ...current[websiteId], [source]: true }
    }))
  }

  function applyReportPreset(websiteId, source, presetKey) {
    if (presetKey === 'custom') {
      setReportCustomRanges((current) => ({
        ...current,
        [websiteId]: { ...current[websiteId], [source]: true }
      }))
      return
    }
    const range = presetRange(source, presetKey, data?.today, data?.searchConsoleToday)
    if (!range) return
    const prefix = source === 'analytics' ? 'analytics' : 'searchConsole'
    setReportRangeDrafts((current) => ({
      ...current,
      [websiteId]: {
        ...current[websiteId],
        [`${prefix}StartDate`]: range[0],
        [`${prefix}EndDate`]: range[1]
      }
    }))
    setReportCustomRanges((current) => ({
      ...current,
      [websiteId]: { ...current[websiteId], [source]: false }
    }))
  }

  function getBulkRangePreset(source) {
    const prefix = source === 'analytics' ? 'analytics' : 'searchConsole'
    return selectedPreset(
      source,
      bulkRunRanges[`${prefix}StartDate`],
      bulkRunRanges[`${prefix}EndDate`],
      data?.today,
      bulkCustomRanges[source],
      data?.searchConsoleToday
    )
  }

  function getReportRangePreset(websiteId, source, ranges) {
    const prefix = source === 'analytics' ? 'analytics' : 'searchConsole'
    const customSelected = reportCustomRanges[websiteId]?.[source]
    return selectedPreset(
      source,
      ranges[`${prefix}StartDate`],
      ranges[`${prefix}EndDate`],
      data?.today,
      customSelected,
      data?.searchConsoleToday
    )
  }

  function getBulkRunRanges() {
    return bulkRunRanges
  }

  async function updateWebsiteReport(website, ranges) {
    setUpdatingWebsiteId(website._id)
    try {
      const report = await request(`/traffic/sites/${website._id}/report`, {
        method: 'POST',
        body: JSON.stringify({
          ...ranges,
          searchConsoleDataState: getReportRangePreset(website._id, 'searchConsole', ranges) === '24h'
            ? 'hourly_all'
            : 'all'
        })
      })
      setCustomReports((current) => ({ ...current, [website._id]: report }))
      setData((current) => ({
        ...current,
        websites: current.websites.map((item) => item._id === website._id
          ? { ...item, traffic: { ...item.traffic, reportRanges: report.reportRanges } }
          : item)
      }))
      if (report.sheetSyncError) toast.error(`Report loaded, but the Google Sheet could not be updated: ${report.sheetSyncError}`)
      else if (report.sheetSynced) toast.success('Traffic report updated in Google Sheets.')
      else if (report.sheetSyncPending) toast.success('Traffic report saved. Google Sheets sync is queued.')
      else {
        toast.error('Report loaded, but no Traffic Check sheet is configured. Add / import sites is open; set up its Traffic Check sheet.')
        onConfigureTrafficSheet()
      }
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

  function isBulkDeletable(website) {
    return savingWebsiteId !== website._id
      && updatingWebsiteId !== website._id
      && !['pending', 'processing'].includes(website.traffic?.status)
  }

  async function deleteWebsitesInBulk(websitesToDelete, confirmationMessage) {
    if (!websitesToDelete.length || !window.confirm(confirmationMessage)) return

    setBulkDeleting(true)
    try {
      const result = await request('/traffic/sites/bulk-delete', {
        method: 'POST',
        body: JSON.stringify({ ids: websitesToDelete.map((website) => website._id) })
      })
      const deletedIds = new Set(websitesToDelete.map((website) => website._id))
      const removeDeleted = (current) => Object.fromEntries(
        Object.entries(current).filter(([websiteId]) => !deletedIds.has(websiteId))
      )
      setSelectedWebsiteIds((current) => current.filter((websiteId) => !deletedIds.has(websiteId)))
      setCustomReports(removeDeleted)
      setReportRangeDrafts(removeDeleted)
      setReportCustomRanges(removeDeleted)
      setOpenCards(removeDeleted)
      await loadStatus()
      toast.success(`${result.deleted} website${result.deleted === 1 ? '' : 's'} removed from Traffic Check.`)
    } catch (error) {
      toast.error(error.message)
    } finally {
      setBulkDeleting(false)
    }
  }

  async function deleteSelectedWebsites() {
    const selectedWebsites = websites.filter((website) => (
      selectedWebsiteIds.includes(website._id)
      && isBulkDeletable(website)
    ))
    if (!selectedWebsites.length) return
    const count = selectedWebsites.length
    await deleteWebsitesInBulk(
      selectedWebsites,
      `Permanently remove ${count} selected website${count === 1 ? '' : 's'} from Traffic Check? This will not affect Site Check or Domain & Hosting.`
    )
  }

  async function deleteAllWebsites() {
    const websitesToDelete = websites.filter(isBulkDeletable)
    if (!websitesToDelete.length) return
    const unavailableCount = websites.length - websitesToDelete.length
    const busyNote = unavailableCount
      ? ` ${unavailableCount} website${unavailableCount === 1 ? ' is' : 's are'} currently busy and will be left unchanged.`
      : ''
    await deleteWebsitesInBulk(
      websitesToDelete,
      `Permanently remove all ${websitesToDelete.length} Traffic Check websites?${busyNote} This will not affect Site Check or Domain & Hosting.`
    )
  }

  async function startRun(websiteIds = null) {
    setStarting(true)
    try {
      const ranges = getBulkRunRanges()
      const result = await request('/traffic/runs', {
        method: 'POST',
        body: JSON.stringify({
          analyticsRange: { startDate: ranges.analyticsStartDate, endDate: ranges.analyticsEndDate },
          searchConsoleRange: { startDate: ranges.searchConsoleStartDate, endDate: ranges.searchConsoleEndDate },
          ...(websiteIds?.length ? { websiteIds } : {})
        })
      })
      if (!result.created && result.reason) toast(result.reason)
      else {
        const scope = websiteIds?.length ? 'selected ' : ''
        toast.success(`Traffic Check queued for ${result.run.total} ${scope}website${result.run.total === 1 ? '' : 's'}. GA4: ${formatRange(ranges.analyticsStartDate, ranges.analyticsEndDate)} · Search Console: ${formatRange(ranges.searchConsoleStartDate, ranges.searchConsoleEndDate)}`)
      }
      await loadStatus()
    } catch (error) {
      toast.error(error.message)
    } finally {
      setStarting(false)
    }
  }

  async function updateSelectedWebsiteStatus(action, websiteIds = selectedWebsiteIds, pauseReason = '') {
    const selectedIds = new Set(websiteIds)
    const websitesToUpdate = websites.filter((website) => (
      selectedIds.has(website._id)
      && (action === 'pause' ? website.active : !website.active)
      && !['pending', 'processing'].includes(website.traffic?.status)
      && updatingWebsiteId !== website._id
    ))
    if (!websitesToUpdate.length) return false

    setBulkStatusUpdating(action)
    try {
      const result = await request('/traffic/sites/bulk-action', {
        method: 'POST',
        body: JSON.stringify({
          action,
          ids: websitesToUpdate.map((website) => website._id),
          ...(action === 'pause' ? { pauseReason } : {})
        })
      })
      if (result.updated) {
        const verb = action === 'pause' ? 'paused' : 'resumed'
        toast.success(`${result.updated} Traffic Check website${result.updated === 1 ? '' : 's'} ${verb}.`)
      } else {
        toast('No selected websites could be updated.')
      }
      if (result.skipped) toast(`${result.skipped} busy or unavailable website${result.skipped === 1 ? ' was' : 's were'} skipped.`)
      await loadStatus()
      return Boolean(result.updated)
    } catch (error) {
      toast.error(error.message)
      return false
    } finally {
      setBulkStatusUpdating('')
    }
  }

  async function submitPauseReason(reason) {
    const updated = await updateSelectedWebsiteStatus('pause', selectedWebsiteIds, reason)
    if (updated) setPauseDialogOpen(false)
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

  function applyBulkQuick(key) {
    const option = QUICK_PERIODS.find((item) => item.key === key)
    if (!option) return
    applyBulkPreset('analytics', option.ga)
    applyBulkPreset('searchConsole', option.sc)
  }

  function applyReportQuick(websiteId, key) {
    const option = QUICK_PERIODS.find((item) => item.key === key)
    if (!option) return
    applyReportPreset(websiteId, 'analytics', option.ga)
    applyReportPreset(websiteId, 'searchConsole', option.sc)
  }

  function hideGuide() {
    writeGuideHidden(true)
    guideScrollTargetRef.current = 'top'
    setGuideHidden(true)
  }

  function showGuide() {
    writeGuideHidden(false)
    guideScrollTargetRef.current = 'guide'
    setGuideHidden(false)
  }

  const connected = Boolean(googleStatus?.connected)
  const websites = data?.websites || []
  const websiteIndexById = new Map(websites.map((website, index) => [website._id, index]))
  const selectedWebsiteIdSet = new Set(selectedWebsiteIds)
  const deletableSelectedCount = websites.filter((website) => selectedWebsiteIdSet.has(website._id) && isBulkDeletable(website)).length
  const deletableWebsiteCount = websites.filter(isBulkDeletable).length
  const deletableVisibleWebsites = filteredWebsites.filter(isBulkDeletable)
  const allVisibleWebsitesSelected = deletableVisibleWebsites.length > 0
    && deletableVisibleWebsites.every((website) => selectedWebsiteIdSet.has(website._id))
  const selectedWebsites = websites.filter((website) => selectedWebsiteIdSet.has(website._id))
  const selectedWebsiteItems = selectedWebsites.map((website) => ({
    website,
    number: (websiteIndexById.get(website._id) ?? 0) + 1
  }))
  const selectedIdleWebsites = selectedWebsites.filter((website) => (
    !['pending', 'processing'].includes(website.traffic?.status)
    && updatingWebsiteId !== website._id
  ))
  const selectedRunnableWebsiteIds = selectedIdleWebsites
    .filter((website) => website.active && isMapped(website))
    .map((website) => website._id)
  const selectedActiveCount = selectedIdleWebsites.filter((website) => website.active).length
  const selectedPausedCount = selectedIdleWebsites.filter((website) => !website.active).length
  const selectedActiveWebsites = selectedIdleWebsites.filter((website) => website.active)
  const activeCount = websites.filter((website) => website.active).length
  const hasAnyReport = websites.some((website) => website.traffic?.analytics || website.traffic?.searchConsole || website.traffic?.customReport)
  const defaultCardOpen = websites.length <= 3
  const isCardOpen = (websiteId) => openCards[websiteId] ?? defaultCardOpen
  const runBlockedReason = run?.status === 'running' ? ''
    : !connected ? 'Connect Google to get started.'
      : mappedCount === 0 ? 'Match at least one website to a Google property first.'
        : !validBulkRunRanges ? 'Choose valid dates; Search Console dates can end no later than yesterday.'
          : ''

  function toggleCard(websiteId) {
    setOpenCards((current) => ({ ...current, [websiteId]: !(current[websiteId] ?? defaultCardOpen) }))
  }

  function jumpToTrafficWebsite(websiteId) {
    const row = document.getElementById(`traffic-site-${websiteId}`)
    if (!row) return
    row.scrollIntoView({ behavior: 'smooth', block: 'center' })
    setJumpedWebsiteId(websiteId)
  }

  function toggleWebsiteSelection(websiteId) {
    setSelectedWebsiteIds((current) => current.includes(websiteId)
      ? current.filter((id) => id !== websiteId)
      : [...current, websiteId])
  }

  function toggleVisibleWebsiteSelection() {
    const visibleIds = new Set(deletableVisibleWebsites.map((website) => website._id))
    if (!visibleIds.size) return
    setSelectedWebsiteIds((current) => {
      if (deletableVisibleWebsites.every((website) => current.includes(website._id))) {
        return current.filter((websiteId) => !visibleIds.has(websiteId))
      }
      return [...new Set([...current, ...visibleIds])]
    })
  }

  function toggleSelectionMode() {
    if (selectionMode) setSelectedWebsiteIds([])
    setSelectionMode((current) => !current)
  }

  return <section className="tp" aria-labelledby="traffic-title">
    <section className="tp-overview" aria-label="Traffic Check overview">
      <header className="tp-hero">
        <div className="tp-ov-title">
          <span className="tp-ov-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M3 17l6-6 4 4 8-8" /><path d="M15 7h6v6" /></svg></span>
          <div>
            <h2 id="traffic-title">Traffic Check</h2>
            <button type="button" className="tp-guide-toggle" title={guideHidden ? 'Show the step-by-step guide' : 'Hide the step-by-step guide'} aria-expanded={!guideHidden} onClick={guideHidden ? showGuide : hideGuide}>{guideHidden ? 'How it works' : 'Hide guide'}</button>
          </div>
        </div>
        <div className="tp-stats" role="group" aria-label="Traffic Check summary">
          <div className="tp-stat is-static">
            <span>Tracked</span>
            <strong>{numberFormat.format(websites.length)}</strong>
            <small>websites</small>
          </div>
          <button type="button" className="tp-stat" aria-label={`Show ${mappedCount} ready websites`} aria-pressed={statusFilter === 'mapped'} onClick={() => filterFromSummary('mapped')}>
            <span>Ready</span>
            <strong className="is-ok">{numberFormat.format(mappedCount)}</strong>
            <small>matched to Google</small>
          </button>
          <button type="button" className="tp-stat" aria-label={`Show ${unmappedCount} websites that need setup`} aria-pressed={statusFilter === 'unmapped'} onClick={() => filterFromSummary('unmapped')}>
            <span>Needs setup</span>
            <strong className={unmappedCount ? 'is-warn' : 'is-ok'}>{numberFormat.format(unmappedCount)}</strong>
            <small>not matched to Google</small>
          </button>
          <button type="button" className="tp-stat" aria-label={`Show ${pausedCount} paused websites`} aria-pressed={statusFilter === 'paused'} onClick={() => filterFromSummary('paused')}>
            <span>Paused</span>
            <strong className={pausedCount ? 'is-warn' : 'is-ok'}>{numberFormat.format(pausedCount)}</strong>
            <small>click to view</small>
          </button>
          <div className="tp-stat is-static">
            <span>Active users · 30 min</span>
            <strong className="tp-live"><i aria-hidden="true" />{realtimeSummary.count ? numberFormat.format(liveUsersTotal) : '—'}</strong>
            <small>{realtimeSummary.latestUpdatedAt ? `Updated ${new Date(realtimeSummary.latestUpdatedAt).toLocaleTimeString()}` : 'Waiting for first refresh'}</small>
          </div>
        </div>
        <div className="tp-hero-side">
          <div className="tp-hero-actions">
            <button className="tp-btn tp-btn-ghost" type="button" onClick={discover} disabled={discovering || !connected} title="Look for new Google Analytics and Search Console properties">
              <span className={discovering ? 'tp-spin' : ''}><Icon name="refresh" /></span>{discovering ? 'Searching…' : 'Refresh properties'}
            </button>
            {run?.status === 'running'
              ? <button className="tp-btn tp-btn-danger" type="button" onClick={cancelRun} disabled={cancelling}><Icon name="stop" />{cancelling ? 'Cancelling…' : 'Cancel run'}</button>
              : <button className="tp-btn tp-btn-primary" type="button" onClick={() => startRun()} disabled={starting || !connected || mappedCount === 0 || !validBulkRunRanges} aria-busy={starting}>
                <Icon name="play" />{starting ? 'Queueing…' : `Check all websites${mappedCount ? ` (${mappedCount})` : ''}`}
              </button>}
          </div>
          {runBlockedReason && <small className="tp-hero-note">{runBlockedReason}</small>}
        </div>
      </header>
      <div className="tp-ov-strip">
        <div className="tp-overview-status" aria-label="Traffic Check connection status">
          <span className={connected ? 'is-ok' : 'is-off'}><i aria-hidden="true" />Google {connected ? 'Connected' : 'Not connected'}{connected && googleStatus.email ? ` · ${googleStatus.email}` : ''}</span>
          <span className={workerOnline ? 'is-ok' : 'is-off'}><i aria-hidden="true" />Worker {workerOnline ? 'Online' : 'Offline'}</span>
        </div>
        <p>See how many people visit each website and how they find you on Google.</p>
      </div>

      {run?.status === 'running' && <section className="tp-progress" aria-label="Traffic check progress">
        <div className="tp-progress-top">
          <strong><span className="tp-spin tp-spin-sm" aria-hidden="true" />Checking your websites</strong>
          <span>{run.completed} of {run.total} done{run.failed ? `, ${run.failed} failed` : ''} · <b>{progress}%</b></span>
        </div>
        <div className="tp-progress-track" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow={progress}><span style={{ width: `${progress}%` }} /></div>
        <small>Visitors: {formatRange(run.analyticsStartDate || run.startDate, run.analyticsEndDate || run.endDate)} · Google Search: {formatRange(run.searchConsoleStartDate || run.startDate, run.searchConsoleEndDate || run.endDate)}</small>
      </section>}

      <section className="tp-run-range-panel" aria-label="Report period for Check all websites">
        <div className="tp-run-range-heading">
          <div>
            <strong>Report period</strong>
            <small>Choose how far back to look. This is used when you press “Check all websites”.</small>
          </div>
          <span className="tp-period-summary">
            <b className="tp-source-badge is-ga">GA4</b>{formatRange(bulkRunRanges.analyticsStartDate, bulkRunRanges.analyticsEndDate) || '—'}
            <b className="tp-source-badge is-sc">GSC</b>{formatRange(bulkRunRanges.searchConsoleStartDate, bulkRunRanges.searchConsoleEndDate) || '—'}
          </span>
        </div>
        <PeriodPicker
          today={data?.today}
          searchConsoleToday={data?.searchConsoleToday}
          ranges={bulkRunRanges}
          analyticsPreset={getBulkRangePreset('analytics')}
          searchConsolePreset={getBulkRangePreset('searchConsole')}
          onQuick={applyBulkQuick}
          onPreset={applyBulkPreset}
          onField={changeBulkRunRange}
          disabled={!data?.today || starting || run?.status === 'running'}
          dateModal
          showMore
        />
        {!validBulkRunRanges && <small className="tp-run-range-error">Choose valid dates: GA4 can end today; Search Console can end no later than yesterday.</small>}
      </section>
    </section>

    {pageError && <p className="tp-alert is-error" role="alert">{pageError}</p>}
    {!googleStatus?.configured && googleStatus && <p className="tp-alert is-error">Google sign-in isn’t set up on the server yet. Add the Google OAuth client settings to the server, then come back to connect.</p>}
    {googleStatus?.connectionError && <p className="tp-alert is-error">Google needs you to sign in again: {googleStatus.connectionError}</p>}
    {googleStatus?.configured && !googleStatus.connected && <p className="tp-alert">Connect the Google account that can open your Analytics properties and Search Console sites. You can connect or switch accounts from Add / import sites.</p>}

    {!guideHidden && <GettingStarted
      connected={connected}
      canConnect={Boolean(googleStatus?.configured)}
      googleBusy={googleBusy}
      onConnect={onConnect}
      matchedCount={mappedCount}
      activeCount={activeCount}
      hasReport={hasAnyReport}
      onHide={hideGuide}
      guideRef={guideRef}
    />}

    <section ref={websiteListRef} className="tp-list" aria-label="Websites">
      <div className="tp-list-head">
        <div className="tp-list-title">
          <h2>Websites</h2>
          <p className="sr-only" aria-live="polite">{websiteSearch.trim() || statusFilter !== 'all' || sortMode !== 'order'
            ? `Showing ${filteredWebsites.length} of ${websites.length} websites${sortMode !== 'order' ? `, sorted by ${websiteSortOptions.find((option) => option.key === sortMode)?.label}` : ''}`
            : `${websites.length} ${websites.length === 1 ? 'website' : 'websites'} in Traffic Check`}</p>
        </div>
        <div className="tp-list-search-actions">
          <div className="tp-search">
            <Icon name="search" />
            <input ref={websiteSearchInputRef} type="search" value={websiteSearch} onChange={(event) => setWebsiteSearch(event.target.value)} placeholder="Search sites..." aria-label="Search Traffic Check websites" />
            {websiteSearch && <button type="button" aria-label="Clear website search" onClick={() => { setWebsiteSearch(''); websiteSearchInputRef.current?.focus() }}>×</button>}
          </div>
          <label className="tp-list-select-wrap">
            <span className="sr-only">Filter Traffic Check websites</span>
            <select className="tp-list-select" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)} aria-label="Filter Traffic Check websites" title="Filter websites">
              {websiteFilterOptions.map((option) => <option key={option.key} value={option.key}>{option.label}</option>)}
            </select>
          </label>
          <label className="tp-list-select-wrap tp-sort-select-wrap">
            <span className="sr-only">Sort Traffic Check websites</span>
            <select className="tp-list-select" value={sortMode} onChange={(event) => setSortMode(event.target.value)} aria-label="Sort Traffic Check websites" title="Sort by website order, GA4 or GSC metrics">
              {websiteSortOptions.map((option) => <option key={option.key} value={option.key}>{option.label}</option>)}
            </select>
          </label>
          <button type="button" className={`tp-btn tp-select-websites-button${selectionMode ? ' is-active' : ''}`} aria-pressed={selectionMode} title={selectionMode ? 'Finish selecting websites' : 'Select websites'} onClick={toggleSelectionMode}>
            <Icon name="check" />{selectionMode ? 'Done' : 'Select'}
          </button>
        </div>
      </div>

      {sourceErrors.analytics && <p className="tp-alert is-error"><strong>Google Analytics couldn’t load your properties:</strong> {sourceErrors.analytics}</p>}
      {sourceErrors.searchConsole && <p className="tp-alert is-error"><strong>Search Console couldn’t load your sites:</strong> {sourceErrors.searchConsole}</p>}

      <div className={`tp-websites-results${selectionMode ? ' is-select-mode' : ''}`}>
        {selectionMode && <div className="tp-selection-toolbar">
          <label className="tp-select-all">
            <input
              className="site-select"
              type="checkbox"
              checked={allVisibleWebsitesSelected}
              onChange={toggleVisibleWebsiteSelection}
              disabled={bulkDeleting || !deletableVisibleWebsites.length}
              aria-label="Select all available Traffic Check websites currently shown"
            />
            <span>Select all sites</span>
          </label>
          <div className="tp-selection-toolbar-actions">
            <button type="button" className="tp-selection-toolbar-delete" onClick={deleteSelectedWebsites} disabled={bulkDeleting || !deletableSelectedCount}>
              {bulkDeleting ? 'Deleting…' : `Delete selected (${deletableSelectedCount})`}
            </button>
            <button type="button" className="tp-selection-toolbar-delete" onClick={deleteAllWebsites} disabled={bulkDeleting || !deletableWebsiteCount} title="Remove every available website from Traffic Check">
              Delete all
            </button>
          </div>
        </div>}

        {loading
          ? <div className="site-list-skeleton tp-site-skeleton-list" role="status" aria-label="Loading Traffic Check websites">
            {Array.from({ length: 4 }, (_, index) => <div className="site-skeleton" key={index} aria-hidden="true">
              <span className="skeleton-block skeleton-dot" />
              <span className="skeleton-block skeleton-name" />
              <span className="skeleton-block skeleton-badge" />
              <span className="skeleton-block skeleton-line" />
            </div>)}
          </div>
          : !websites.length
            ? <div className="tp-empty"><Icon name="globe" /><strong>No websites in Traffic Check yet</strong><p>Open “Add / Import”, choose the Traffic Check destination, and add your first website.</p></div>
            : !filteredWebsites.length
              ? <div className="tp-empty"><Icon name="search" /><strong>No websites found</strong><p>{websiteSearch.trim() ? `Nothing matches “${websiteSearch.trim()}”.` : 'No websites in this filter.'}</p></div>
              : <div className="tp-cards">{filteredWebsites.map((website) => {
              const traffic = website.traffic || {}
              const busy = savingWebsiteId === website._id || updatingWebsiteId === website._id || ['pending', 'processing'].includes(traffic.status)
              const websiteNumber = (websiteIndexById.get(website._id) ?? 0) + 1
              const activeUsers = traffic.realtimeActiveUsers ?? traffic.analytics?.realtimeActiveUsers
              const latestAnalytics = traffic.latest?.analytics
              const latestSearchConsole = traffic.latest?.searchConsole
              const ranges = getReportRanges(website)
              const customReport = customReports[website._id] || traffic.customReport
              const rowSearchConsole = latestSearchConsole || traffic.searchConsole || customReport?.searchConsole
              const isValidRange = (from, to, maxDate) => Boolean(from && to && from <= to && to <= maxDate)
              const validReportRanges = isValidRange(ranges.analyticsStartDate, ranges.analyticsEndDate, data?.today || '')
                && isValidRange(ranges.searchConsoleStartDate, ranges.searchConsoleEndDate, searchConsoleMaxDate)
              const reportBusy = updatingWebsiteId === website._id
              const mapped = isMapped(website)
              const open = isCardOpen(website._id)
              const bodyId = `tp-body-${website._id}`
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
                report.analyticsError && `Google Analytics: ${report.analyticsError}`,
                report.analyticsOverviewError && `Visitor breakdown: ${report.analyticsOverviewError}`,
                report.analyticsComparisonError && `Previous-period comparison: ${report.analyticsComparisonError}`,
                report.analyticsDailyError && `GA4 daily chart: ${report.analyticsDailyError}`,
                report.analyticsComparisonDailyError && `GA4 comparison chart: ${report.analyticsComparisonDailyError}`,
                report.analyticsRealtimeError && `GA4 realtime breakdown: ${report.analyticsRealtimeError}`,
                report.searchConsoleError && `Search Console: ${report.searchConsoleError}`,
                report.searchConsoleOverviewError && `Search Console chart: ${report.searchConsoleOverviewError}`,
                traffic.realtimeError && `Live visitors: ${traffic.realtimeError}`
              ].filter(Boolean)
              return <article id={`traffic-site-${website._id}`} key={website._id} className={`tp-card${!website.active ? ' is-paused' : ''}${busy ? ' is-busy' : ''}${jumpedWebsiteId === website._id ? ' is-jump-highlight' : ''}`}>
                <header className="tp-card-head">
                  <div className="tp-card-id">
                    {selectionMode && <input className="site-select" type="checkbox" checked={selectedWebsiteIdSet.has(website._id)} onChange={() => toggleWebsiteSelection(website._id)} disabled={busy || bulkDeleting} aria-label={`Select ${website.name} for bulk removal`} />}
                    <span className="tp-site-number" aria-label={`Website ${websiteNumber}`}>{websiteNumber}</span>
                    <div className="tp-card-title">
                      <h3>{website.name}</h3>
                      <a href={website.url} target="_blank" rel="noreferrer" title={`Open ${website.url} in a new tab`}>{website.url}</a>
                    </div>
                  </div>
                  <div className="tp-card-badges">
                    {!website.active && <span className="tp-pill" title="Paused websites are skipped when you check all."><i />Paused</span>}
                    {website.active && !mapped && <span className="tp-pill is-warn"><i />Setup needed</span>}
                    {(sortMode === 'order' || sortMode === 'high-reach') && latestAnalytics
                      ? <div className="tp-traffic-metrics" aria-label="Latest GA4 visits and visitors">
                        <span><b>{compactFormat.format(latestAnalytics.sessions || 0)}</b> visits</span>
                        <span><b>{compactFormat.format(latestAnalytics.users || 0)}</b> visitors</span>
                      </div>
                      : (sortMode === 'order' || sortMode === 'high-reach') && rowSearchConsole && <div className="tp-traffic-metrics is-search-console" aria-label="Google Search clicks and impressions">
                        <span className="tp-traffic-source">GSC</span>
                        <span><b>{rowSearchConsole.clicks == null ? '—' : compactFormat.format(rowSearchConsole.clicks)}</b> clicks</span>
                        <span><b>{rowSearchConsole.impressions == null ? '—' : compactFormat.format(rowSearchConsole.impressions)}</b> impressions</span>
                      </div>}
                    {sortMode === 'ga-visits' && <div className="tp-traffic-metrics" aria-label="Latest GA4 visits">
                      <span><b>{latestAnalytics?.sessions == null ? '—' : compactFormat.format(latestAnalytics.sessions)}</b> visits</span>
                    </div>}
                    {sortMode === 'ga-visitors' && <div className="tp-traffic-metrics" aria-label="Latest GA4 visitors">
                      <span><b>{latestAnalytics?.users == null ? '—' : compactFormat.format(latestAnalytics.users)}</b> visitors</span>
                    </div>}
                    {sortMode === 'gsc-clicks' && <div className="tp-traffic-metrics" aria-label="Latest Google Search clicks">
                      <span><b>{rowSearchConsole?.clicks == null ? '—' : compactFormat.format(rowSearchConsole.clicks)}</b> clicks</span>
                    </div>}
                    {sortMode === 'gsc-impressions' && <div className="tp-traffic-metrics" aria-label="Latest Google Search impressions">
                      <span><b>{rowSearchConsole?.impressions == null ? '—' : compactFormat.format(rowSearchConsole.impressions)}</b> impressions</span>
                    </div>}
                    {sortMode === 'live-users' && activeUsers != null && <span className="tp-live-badge" title={traffic.realtimeUpdatedAt ? `Refreshed ${new Date(traffic.realtimeUpdatedAt).toLocaleTimeString()}` : 'At last Traffic Check'}><i aria-hidden="true" />{numberFormat.format(activeUsers)} active · 30m</span>}
                    {activeUsers != null && sortMode !== 'live-users' && <span className="tp-live-badge" title={traffic.realtimeUpdatedAt ? `Refreshed ${new Date(traffic.realtimeUpdatedAt).toLocaleTimeString()}` : 'At last Traffic Check'}><i aria-hidden="true" />{numberFormat.format(activeUsers)} active · 30m</span>}
                    {traffic.status !== 'completed' && <StatusPill status={traffic.status} />}
                    <button className={`tp-details-button${open ? ' is-open' : ''}`} type="button" title={`${open ? 'Hide' : 'Show'} details for ${website.name}`} aria-label={`${open ? 'Hide' : 'Show'} details for ${website.name}`} aria-expanded={open} aria-controls={bodyId} onClick={() => toggleCard(website._id)}>
                      <span>{open ? 'Hide details' : 'Show details'}</span>
                      <Icon name="chevron" />
                    </button>
                  </div>
                </header>

                {open && <div className="tp-card-body" id={bodyId}>
                  {!website.active && <div className="tp-paused-details">
                    <div className="pause-reason-card">
                      <span>Pause reason</span>
                      <strong>{website.pauseReason || 'No pause reason recorded.'}</strong>
                      {website.pausedAt && <small>Paused {new Date(website.pausedAt).toLocaleString()}</small>}
                    </div>
                    <button className="tp-btn tp-btn-ghost tp-paused-resume" type="button" onClick={() => updateSelectedWebsiteStatus('resume', [website._id])} disabled={busy || Boolean(bulkStatusUpdating)} title={`Resume ${website.name}`}>
                      <TrafficSelectionIcon name="resume" />Resume website
                    </button>
                  </div>}
                  <aside className="tp-controls">
                    <div className="tp-field-group">
                      <h4>1. Match to Google</h4>
                      <p className="tp-field-help">Tell Traffic Check which Google property belongs to this website.</p>
                      <label className="tp-field">
                        <span><b className="tp-source-badge is-ga">GA4</b>Analytics property</span>
                        <select aria-label={`GA4 property for ${website.name}`} value={traffic.analyticsPropertyId || ''} onChange={(event) => saveMapping(website, 'analyticsPropertyId', event.target.value)} disabled={busy || !connected}>
                          <option value="">Not matched</option>
                          {traffic.analyticsPropertyId && !properties.analytics.some((property) => property.propertyId === traffic.analyticsPropertyId) && <option value={traffic.analyticsPropertyId}>{traffic.analyticsPropertyId} · saved match</option>}
                          {properties.analytics.map((property) => <option key={property.propertyId} value={property.propertyId}>{property.displayName} · {property.propertyId}</option>)}
                        </select>
                      </label>
                      <label className="tp-field">
                        <span><b className="tp-source-badge is-sc">GSC</b>Search Console site</span>
                        <select aria-label={`Search Console property for ${website.name}`} value={traffic.searchConsoleSiteUrl || ''} onChange={(event) => saveMapping(website, 'searchConsoleSiteUrl', event.target.value)} disabled={busy || !connected}>
                          <option value="">Not matched</option>
                          {traffic.searchConsoleSiteUrl && !properties.searchConsole.some((site) => site.siteUrl === traffic.searchConsoleSiteUrl) && <option value={traffic.searchConsoleSiteUrl}>{traffic.searchConsoleSiteUrl} · saved match</option>}
                          {properties.searchConsole.map((site) => <option key={site.siteUrl} value={site.siteUrl}>{site.siteUrl}</option>)}
                        </select>
                      </label>
                      {!connected && <small className="tp-hint is-warn">Connect Google to pick a property.</small>}
                    </div>

                    <div className="tp-field-group">
                      <h4>2. Get a report</h4>
                      <p className="tp-field-help">Choose a period for this website only.</p>
                      <PeriodPicker
                        today={data?.today}
                        searchConsoleToday={data?.searchConsoleToday}
                        ranges={ranges}
                        analyticsPreset={getReportRangePreset(website._id, 'analytics', ranges)}
                        searchConsolePreset={getReportRangePreset(website._id, 'searchConsole', ranges)}
                        onQuick={(key) => applyReportQuick(website._id, key)}
                        onPreset={(source, key) => applyReportPreset(website._id, source, key)}
                        onField={(field, value) => changeReportRange(website._id, field, value)}
                        disabled={!connected || reportBusy}
                        labelSuffix={` for ${website.name}`}
                        hourlySearchConsole
                      />
                      <button className="tp-btn tp-btn-primary tp-btn-block" type="button" onClick={() => updateWebsiteReport(website, ranges)} disabled={!connected || !validReportRanges || !mapped || reportBusy || Boolean(updatingWebsiteId) || busy}>
                        {reportBusy ? <><span className="tp-spin tp-spin-sm" />Getting report…</> : <><Icon name="pulse" />Get this website’s report</>}
                      </button>
                      {!validReportRanges && <small className="tp-hint is-warn">GA4 dates may end today; Search Console dates may end no later than yesterday.</small>}
                      {!mapped && <small className="tp-hint">Match at least one property above to get a report.</small>}
                    </div>
                  </aside>

                  <div className="tp-results">
                    {!hasResults && !errors.length && <div className="tp-results-empty">
                      <Icon name="pulse" />
                      <strong>{mapped ? 'No report yet' : 'Match this website first'}</strong>
                      <p>{mapped ? 'Choose a period in “Get a report”, then press “Get this website’s report”.' : 'Pick its Analytics property or Search Console site under “Match to Google”. Then you can get a report.'}</p>
                    </div>}
                    {report.analytics && <AnalyticsPanel
                      analytics={report.analytics}
                      overview={report.analyticsOverview}
                      comparison={report.analyticsComparison}
                      daily={report.analyticsDaily}
                      comparisonDaily={report.analyticsComparisonDaily}
                      realtime={report.analyticsRealtime}
                      realtimeError={traffic.realtimeUpdatedAt
                        ? traffic.realtimeError
                        : traffic.realtimeError || report.analyticsRealtimeError}
                      liveRealtimeActiveUsers={traffic.realtimeActiveUsers}
                      liveRealtimeMinutes={traffic.realtimeMinutes}
                      liveRealtimeCountries={traffic.realtimeCountries}
                      realtimeUpdatedAt={traffic.realtimeUpdatedAt}
                      startDate={report.analyticsStartDate}
                      endDate={report.analyticsEndDate}
                      comparisonStartDate={report.analyticsComparisonStartDate}
                      comparisonEndDate={report.analyticsComparisonEndDate}
                      label={reportLabel}
                    />}
                    {report.searchConsole && <SearchConsolePanel
                      searchConsole={report.searchConsole}
                      daily={report.searchConsoleDaily}
                      dataState={report.searchConsoleDataState}
                      startDate={report.searchConsoleStartDate}
                      endDate={report.searchConsoleEndDate}
                      label={reportLabel}
                    />}
                    {errors.length > 0 && <ul className="tp-errors">{errors.map((message) => <li key={message}>{message}</li>)}</ul>}
                  </div>
                </div>}
              </article>
              })}</div>}
      </div>
    </section>
    {pauseDialogOpen && <TrafficPauseDialog
      count={selectedActiveWebsites.length}
      busy={bulkStatusUpdating === 'pause'}
      onCancel={() => setPauseDialogOpen(false)}
      onSubmit={submitPauseReason}
    />}
    {selectionMode && selectedWebsiteItems.length > 0 && <TrafficSelectionBar
      items={selectedWebsiteItems}
      count={selectedWebsiteItems.length}
      activeCount={selectedActiveCount}
      pausedCount={selectedPausedCount}
      running={run?.status === 'running'}
      runDisabled={!workerOnline || !connected || !validBulkRunRanges || selectedRunnableWebsiteIds.length === 0}
      workerOnline={workerOnline}
      starting={starting}
      statusUpdating={Boolean(bulkStatusUpdating)}
      deleting={bulkDeleting}
      deleteDisabled={!deletableSelectedCount}
      onRun={() => startRun(selectedRunnableWebsiteIds)}
      onPause={() => setPauseDialogOpen(true)}
      onResume={() => updateSelectedWebsiteStatus('resume')}
      onDelete={deleteSelectedWebsites}
      onClear={() => setSelectedWebsiteIds([])}
      onRemove={(websiteId) => setSelectedWebsiteIds((current) => current.filter((id) => id !== websiteId))}
      onJump={jumpToTrafficWebsite}
    />}
  </section>
}

export default TrafficCheckPage;