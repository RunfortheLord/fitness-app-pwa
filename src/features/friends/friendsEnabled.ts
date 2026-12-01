export const friendsEnabled =
  import.meta.env.DEV ||
  import.meta.env.VITE_DEPLOYMENT_CHANNEL === 'dev-stable'
