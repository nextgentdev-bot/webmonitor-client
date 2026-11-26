import { Navigate, useLocation } from 'react-router-dom'

export default function HomeRedirect() {
  const location = useLocation()
  const isLegacyDomainRoute = location.hash === '#domain-hosting'
  return <Navigate to={{
    pathname: isLegacyDomainRoute ? '/domain-hosting-check' : '/site-check',
    search: location.search,
    hash: isLegacyDomainRoute ? '' : location.hash
  }} replace />
}
