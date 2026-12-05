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

export const GOOGLE_BUTTON_MAX_WIDTH = 400

let googleScript: HTMLScriptElement | undefined
let requestedLanguage: 'en' | 'bn' | undefined
let googleScriptPromise = Promise.resolve()

function loadGoogleIdentity(language: 'en' | 'bn'): Promise<void> {
  if (requestedLanguage === language) return googleScriptPromise
  requestedLanguage = language

  // The SDK's visible fallback label uses the script language, even when the iframe has the new locale.
  googleScriptPromise = googleScriptPromise.catch(() => {}).then(() => new Promise<void>((resolve, reject) => {
    googleScript?.remove()
    const script = document.createElement('script')
    googleScript = script
    script.src = `https://accounts.google.com/gsi/client?hl=${language}`
    script.async = true
    script.defer = true
    script.onload = () => resolve()
    script.onerror = () => {
      if (requestedLanguage === language) requestedLanguage = undefined
      reject(new Error('Google sign-in could not load. Check your connection and try again.'))
    }
    document.head.appendChild(script)
  }))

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
    let resizeObserver: ResizeObserver | undefined
    const buttonElement = buttonRef.current

    void loadGoogleIdentity(language)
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
        const identity = window.google.accounts.id
        let renderedWidth = 0
        const render = () => {
          const width = Math.min(GOOGLE_BUTTON_MAX_WIDTH, Math.floor(buttonElement.clientWidth))
          if (!width || width === renderedWidth) return
          renderedWidth = width
          buttonElement.replaceChildren()
          identity.renderButton(buttonElement, {
            theme: 'outline',
            size: 'large',
            text: mode === 'login' ? 'signin_with' : 'signup_with',
            shape: 'rectangular',
            width: String(width),
            locale: language,
          })
        }
        render()
        resizeObserver = new ResizeObserver(render)
        resizeObserver.observe(buttonElement)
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
      resizeObserver?.disconnect()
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
      className={`grid min-w-0 grid-cols-1 justify-items-center${disabled ? ' pointer-events-none opacity-50' : ''}`}
    />
  )
}
