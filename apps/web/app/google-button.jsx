"use client";
import { useEffect, useRef, useState } from "react";
import { api } from "@soko/client";
export function GoogleButton({ session }) {
    const target = useRef(null);
    const [message, show] = useState("");
    const [ready, setReady] = useState(false);
    useEffect(() => {
        let active = true;
        const script = document.createElement("script");
        const unavailable = "Google is unavailable. Use a username and password instead.";
        async function load() {
            const profile = session ?? (await api.GET("/api/v1/identity")).data;
            if (!active)
                return;
            if (profile?.username) {
                show("Already signed in. Return to Campus market.");
                return;
            }
            const client_id = profile?.googleClientId;
            const nonce = profile?.googleNonce;
            if (!profile || !client_id || !nonce) {
                show("Google sign-in is not configured for this demo.");
                return;
            }
            const start = () => {
                const google = window.google;
                if (!active || !target.current)
                    return;
                if (!google) {
                    show(unavailable);
                    return;
                }
                google.accounts.id.initialize({
                    client_id,
                    nonce,
                    callback: async ({ credential }) => {
                        if (!active)
                            return;
                        show("Signing in with Google…");
                        try {
                            const result = await api.POST("/api/v1/identity", {
                                params: { header: { "X-CSRF": profile.csrf } },
                                body: { action: "google", credential },
                            });
                            if (result.data?.ok) {
                                location.assign("/");
                                return;
                            }
                            show(result.response.status === 429
                                ? "Wait a minute before trying again."
                                : "Google sign-in failed. Refresh and try again.");
                        }
                        catch {
                            show(unavailable);
                        }
                    },
                });
                google.accounts.id.renderButton(target.current, {
                    theme: "outline",
                    text: "continue_with",
                    shape: "pill",
                    size: "large",
                    width: Math.min(360, target.current.clientWidth),
                });
                setReady(true);
            };
            script.src = "https://accounts.google.com/gsi/client";
            script.async = true;
            script.onload = start;
            script.onerror = () => show(unavailable);
            document.head.append(script);
        }
        void load().catch(() => {
            if (active)
                show(unavailable);
        });
        return () => {
            active = false;
            script.remove();
        };
    }, [session]);
    return (<div className="google-entry">
      <div ref={target}/>
      {!ready && message && (<button type="button" disabled>
          Continue with Google
        </button>)}
      <p aria-live="polite">{message}</p>
    </div>);
}
