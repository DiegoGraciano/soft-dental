import { Auth0Client } from "@auth0/auth0-spa-js"
import { auth0Settings } from "./provider"

let client: Auth0Client | undefined
let startup: Promise<boolean> | undefined

function returnTo() {
  return `${window.location.origin}${window.location.pathname}`
}

function getClient() {
  if (client) return client
  const domain = auth0Settings.domain.replace(/^https:\/\//i, "").replace(/\/$/, "").toLowerCase()
  if (!/^[a-z0-9][a-z0-9.-]*\.[a-z]{2,}$/.test(domain) || !auth0Settings.clientId || !auth0Settings.audience ||
    auth0Settings.clientId === auth0Settings.audience) {
    throw new Error("Falta completar Domain, Client ID e Identifier de la API de Auth0.")
  }
  client = new Auth0Client({
    domain,
    clientId: auth0Settings.clientId,
    cacheLocation: "memory",
    authorizationParams: { audience: auth0Settings.audience, redirect_uri: returnTo() },
  })
  return client
}

export function restoreAuth0Session() {
  startup ??= (async () => {
    const auth = getClient()
    const url = new URL(window.location.href)
    if (url.searchParams.has("state") && (url.searchParams.has("code") || url.searchParams.has("error"))) {
      try {
        await auth.handleRedirectCallback()
      } finally {
        for (const name of ["code", "state", "error", "error_description"]) url.searchParams.delete(name)
        window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`)
      }
    } else {
      await auth.checkSession()
    }
    return auth.isAuthenticated()
  })()
  return startup
}

export function signInWithAuth0() {
  return getClient().loginWithRedirect()
}

export function signOutOfAuth0() {
  return getClient().logout({ logoutParams: { returnTo: returnTo() } })
}

export async function getAuth0AccessToken() {
  return getClient().getTokenSilently()
}
