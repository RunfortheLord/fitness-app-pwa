import { Navigate, useLocation } from 'react-router-dom'

export function RunRedirect() {
  const { search, hash } = useLocation()
  return <Navigate to={{ pathname: '/run', search, hash }} replace />
}
