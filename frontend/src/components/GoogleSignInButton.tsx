import { useEffect, useRef } from 'react'

interface GoogleCredentialResponse {
  credential?: string
}

interface GoogleIdentityApi {
  accounts: {
    id: {
      initialize: (options: {
        client_id: string
        callback: (response: GoogleCredentialResponse) => void
      }) => void
      renderButton: (
        element: HTMLElement,
        options: {
          theme: 'outline'
          size: 'large'
          text: 'signin_with' | 'signup_with'
          shape: 'rectangular'
          width: string
          locale: string
        },
      ) => void
    }
  }
}

declare global {
  interface Window {
    google?: GoogleIdentityApi
  }
}

let googleScriptPromise: Promise<void> | null = null

function loadGoogleIdentity(): Promise<void> {
  if (window.google?.accounts.id) return Promise.resolve()
  if (googleScriptPromise) return googleScriptPromise

  googleScriptPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script')
    script.src = 'https://accounts.google.com/gsi/client'
    script.async = true
    script.defer = true
    script.onload = () => resolve()
    script.onerror = () => {
      googleScriptPromise = null
      reject(new Error('Google sign-in could not load. Check your connection and try again.'))
    }
    document.head.appendChild(script)
  })

  return googleScriptPromise
}

export function GoogleSignInButton({
  clientId,
  language,
  mode,
  disabled,
  onCredential,
  onError,
}: {
  clientId: string
  language: 'en' | 'bn'
  mode: 'login' | 'register'
  disabled: boolean
  onCredential: (credential: string) => void
  onError: (message: string) => void
}) {
  const buttonRef = useRef<HTMLDivElement>(null)
  const handlersRef = useRef({ onCredential, onError })

  useEffect(() => {
    handlersRef.current = { onCredential, onError }
  }, [onCredential, onError])

  useEffect(() => {
    if (!clientId) return
    let active = true
    const buttonElement = buttonRef.current

    void loadGoogleIdentity()
      .then(() => {
        if (!active || !buttonElement || !window.google) return
        window.google.accounts.id.initialize({
          client_id: clientId,
          callback: (response) => {
            if (response.credential) {
              handlersRef.current.onCredential(response.credential)
            } else {
              handlersRef.current.onError('Google did not return an ID token. Please try again.')
            }
          },
        })
        buttonElement.replaceChildren()
        window.google.accounts.id.renderButton(buttonElement, {
          theme: 'outline',
          size: 'large',
          text: mode === 'login' ? 'signin_with' : 'signup_with',
          shape: 'rectangular',
          width: String(Math.max(240, Math.floor(buttonElement.clientWidth))),
          locale: language,
        })
      })
      .catch((error: unknown) => {
        if (active) {
          handlersRef.current.onError(
            error instanceof Error ? error.message : 'Google sign-in could not load.',
          )
        }
      })

    return () => {
      active = false
      buttonElement?.replaceChildren()
    }
  }, [clientId, language, mode])

  if (!clientId) {
    return (
      <p className="text-center text-xs text-slate-500">
        Google sign-in isn’t configured. Set `VITE_GOOGLE_CLIENT_ID` in the root environment file.
      </p>
    )
  }

  return (
    <div
      ref={buttonRef}
      aria-disabled={disabled}
      className={disabled ? 'pointer-events-none opacity-50' : undefined}
    />
  )
}
