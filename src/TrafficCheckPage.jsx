import { useCallback, useEffect, useMemo, useState } from 'react'
import toast from 'react-hot-toast'

const numberFormat = new Intl.NumberFormat()

function displayNumber(value, digits = 0) {
  if (value == null || !Number.isFinite(Number(value))) return '—'
  return Number(value).toLocaleString(undefined, { maximumFractionDigits: digits })
}

function TrafficCheckPage({ request, googleStatus, googleBusy, onConnect, workerOnline }) {
  const [data, setData] = useState(null)
  const [properties, setProperties] = useState({ analytics: [], searchConsole: [] })
  const [sourceErrors, setSourceErrors] = useState({ analytics: '', searchConsole: '' })
  const [loading, setLoading] = useState(true)
  const [discovering, setDiscovering] = useState(false)
  const [discoveryAttempted, setDiscoveryAttempted] = useState(false)
  const [savingWebsiteId, setSavingWebsiteId] = useState('')
  const [starting, setStarting] = useState(false)
  const [cancelling, setCancelling] = useState(false)
  const [pageError, setPageError] = useState('')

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
      .then((status) => { if (active) setData(status) })
      .catch((error) => { if (active) setPageError(error.message) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [request])

  useEffect(() => {
    if (!googleStatus?.connected || !data || discoveryAttempted) return undefined
    const timer = setTimeout(() => { discover() }, 0)
    return () => clearTimeout(timer)
  }, [data, discoveryAttempted, discover, googleStatus?.connected])

  useEffect(() => {
    if (data?.run?.status !== 'running') return undefined
    const timer = setInterval(() => {
      if (document.visibilityState !== 'hidden') {
        loadStatus().then(() => setPageError('')).catch((error) => setPageError(error.message))
      }
    }, 5000)
    return () => clearInterval(timer)
  }, [data?.run?._id, data?.run?.status, loadStatus])

  const mappedCount = useMemo(() => (data?.websites || []).filter((website) => website.active && (
    website.traffic?.analyticsPropertyId || website.traffic?.searchConsoleSiteUrl
  )).length, [data?.websites])
  const unmappedCount = useMemo(() => (data?.websites || []).filter((website) => website.active && (
    !website.traffic?.analyticsPropertyId && !website.traffic?.searchConsoleSiteUrl
  )).length, [data?.websites])
  const run = data?.run
  const progress = run?.total ? Math.min(100, Math.round((run.completed / run.total) * 100)) : 0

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
    } catch (error) {
      toast.error(error.message)
    } finally {
      setSavingWebsiteId('')
    }
  }

  async function startRun() {
    setStarting(true)
    try {
      const result = await request('/traffic/runs', { method: 'POST', body: '{}' })
      if (!result.created && result.reason) toast(result.reason)
      else toast.success(`Traffic Check queued for ${result.run.total} websites.`)
      await loadStatus()
    } catch (error) {
      toast.error(error.message)
    } finally {
      setStarting(false)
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

  return <section className="traffic-page" aria-labelledby="traffic-title">
    <header className="traffic-page-header">
      <div>
        <span className="traffic-eyebrow">Google traffic sources</span>
        <h2 id="traffic-title">Traffic Check</h2>
        <p>Run GA4 visitor reports and Search Console search-performance reports together.</p>
      </div>
      <div className="traffic-page-actions">
        {googleStatus?.connected
          ? <button className="secondary" type="button" onClick={onConnect} disabled={googleBusy}>{googleBusy ? 'Opening Google…' : 'Update Google permissions'}</button>
          : <button className="secondary" type="button" onClick={onConnect} disabled={googleBusy || !googleStatus?.configured}>{googleBusy ? 'Opening Google…' : 'Connect Google account'}</button>}
        <button className="secondary" type="button" onClick={discover} disabled={discovering || !googleStatus?.connected}>
          {discovering ? 'Finding properties…' : 'Refresh property list'}
        </button>
        {run?.status === 'running'
          ? <button className="cancel-button" type="button" onClick={cancelRun} disabled={cancelling}>{cancelling ? 'Cancelling…' : 'Cancel run'}</button>
          : <button className="primary" type="button" onClick={startRun} disabled={starting || !googleStatus?.connected || mappedCount === 0} aria-busy={starting}>
            {starting ? 'Queueing…' : `Run both checks${mappedCount ? ` (${mappedCount})` : ''}`}
          </button>}
      </div>
    </header>

    {pageError && <p className="traffic-error" role="alert">{pageError}</p>}
    {!googleStatus?.configured && googleStatus && <p className="traffic-note is-error">Google OAuth is not configured on the server. Add the existing OAuth client settings before connecting.</p>}
    {googleStatus?.connectionError && <p className="traffic-note is-error">The saved Google connection needs to be authorized again: {googleStatus.connectionError}</p>}
    {googleStatus?.configured && !googleStatus.connected && <p className="traffic-note">Connect the Google account that can access your GA4 properties and Search Console sites. If it is already connected, use Update Google permissions to approve the new read-only access.</p>}
    {googleStatus?.connected && <p className="traffic-note">
      Connected as <strong>{googleStatus.email}</strong>. The report uses the latest 28 complete days, ending 3 days ago.
      {workerOnline ? '' : ' The worker is offline; queued reports will wait until it is running.'}
    </p>}

    {run?.status === 'running' && <section className="traffic-progress" aria-label="Traffic check progress">
      <div className="traffic-progress-heading">
        <strong>Traffic checks running</strong>
        <span>{run.completed} of {run.total} websites complete{run.failed ? ` · ${run.failed} failed` : ''}</span>
      </div>
      <div className="traffic-progress-track" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow={progress}>
        <span style={{ width: `${progress}%` }} />
      </div>
      <small>{run.startDate} to {run.endDate}</small>
    </section>}

    <section className="traffic-mapping-panel" aria-label="Google property mappings">
      <div className="traffic-panel-heading">
        <div><h3>Website property mappings</h3><p>Properties are matched automatically where names and URLs agree; choose another property when needed.</p></div>
        <span>{mappedCount} active mapped · {unmappedCount} unmapped</span>
      </div>
      {sourceErrors.analytics && <p className="traffic-source-error"><strong>GA4 discovery:</strong> {sourceErrors.analytics}</p>}
      {sourceErrors.searchConsole && <p className="traffic-source-error"><strong>Search Console discovery:</strong> {sourceErrors.searchConsole}</p>}
      {loading ? <p className="traffic-empty">Loading websites…</p> : !data?.websites?.length
        ? <p className="traffic-empty">Add websites from the Site Check page before mapping traffic properties.</p>
        : <div className="traffic-table-wrap">
          <table className="traffic-table">
            <thead><tr><th>Website</th><th>GA4 property</th><th>Search Console property</th><th>Latest results</th></tr></thead>
            <tbody>{data.websites.map((website) => {
              const traffic = website.traffic || {}
              const busy = savingWebsiteId === website._id || ['pending', 'processing'].includes(traffic.status)
              return <tr key={website._id} className={!website.active ? 'is-paused' : ''}>
                <td className="traffic-website-cell">
                  <strong>{website.name}</strong>
                  <a href={website.url} target="_blank" rel="noreferrer">{website.url}</a>
                  {!website.active && <small>Paused</small>}
                </td>
                <td>
                  <select aria-label={`GA4 property for ${website.name}`} value={traffic.analyticsPropertyId || ''} onChange={(event) => saveMapping(website, 'analyticsPropertyId', event.target.value)} disabled={busy || !googleStatus?.connected}>
                    <option value="">Not mapped</option>
                    {traffic.analyticsPropertyId && !properties.analytics.some((property) => property.propertyId === traffic.analyticsPropertyId) && <option value={traffic.analyticsPropertyId}>{traffic.analyticsPropertyId} · saved mapping</option>}
                    {properties.analytics.map((property) => <option key={property.propertyId} value={property.propertyId}>{property.displayName} · {property.propertyId}</option>)}
                  </select>
                </td>
                <td>
                  <select aria-label={`Search Console property for ${website.name}`} value={traffic.searchConsoleSiteUrl || ''} onChange={(event) => saveMapping(website, 'searchConsoleSiteUrl', event.target.value)} disabled={busy || !googleStatus?.connected}>
                    <option value="">Not mapped</option>
                    {traffic.searchConsoleSiteUrl && !properties.searchConsole.some((site) => site.siteUrl === traffic.searchConsoleSiteUrl) && <option value={traffic.searchConsoleSiteUrl}>{traffic.searchConsoleSiteUrl} · saved mapping</option>}
                    {properties.searchConsole.map((site) => <option key={site.siteUrl} value={site.siteUrl}>{site.siteUrl}</option>)}
                  </select>
                </td>
                <td className="traffic-results-cell">
                  {traffic.status === 'processing' || traffic.status === 'pending'
                    ? <span className="traffic-status-pill is-running">{traffic.status === 'pending' ? 'Queued' : 'Checking'}</span>
                    : traffic.status === 'failed' ? <span className="traffic-status-pill is-error">Failed</span>
                      : traffic.status === 'cancelled' ? <span className="traffic-status-pill">Cancelled</span>
                        : traffic.status === 'completed' ? <span className="traffic-status-pill is-done">Updated</span>
                          : <span className="traffic-status-pill">Not checked</span>}
                  {traffic.analytics && <small>GA4: {numberFormat.format(traffic.analytics.sessions)} sessions · {numberFormat.format(traffic.analytics.users)} users · {numberFormat.format(traffic.analytics.pageViews)} page views</small>}
                  {traffic.searchConsole && <small>Search: {numberFormat.format(traffic.searchConsole.clicks)} clicks · {numberFormat.format(traffic.searchConsole.impressions)} impressions · {displayNumber(traffic.searchConsole.ctr * 100, 2)}% CTR · avg. position {displayNumber(traffic.searchConsole.position, 1)}</small>}
                  {traffic.analyticsError && <small className="traffic-result-error">GA4: {traffic.analyticsError}</small>}
                  {traffic.searchConsoleError && <small className="traffic-result-error">Search Console: {traffic.searchConsoleError}</small>}
                  {traffic.startDate && traffic.endDate && <small>{traffic.startDate} to {traffic.endDate}</small>}
                </td>
              </tr>
            })}</tbody>
          </table>
        </div>}
    </section>
  </section>
}

export default TrafficCheckPage
