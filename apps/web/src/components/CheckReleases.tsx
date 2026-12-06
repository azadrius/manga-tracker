import { APP_SOURCE, EXTENSION_SOURCE, type AppMessage, type CheckProgress, type ExtensionMessage } from "@manga-tracker/core";
import { useEffect, useState } from "react";

const send = (message: AppMessage) => window.postMessage(message, location.origin);

/**
 * Bouton « Vérifier les nouveautés » : demande à l'extension Chrome d'ouvrir la page de chaque série
 * (dans une fenêtre réduite) pour y lire le dernier chapitre sorti. Visible seulement si l'extension est là.
 */
export function CheckReleases() {
  const [ready, setReady] = useState(false);
  const [progress, setProgress] = useState<CheckProgress | null>(null);

  useEffect(() => {
    const onMessage = (event: MessageEvent<ExtensionMessage>) => {
      if (event.source !== window || event.data?.source !== EXTENSION_SOURCE) return;
      setReady(true);
      if (event.data.type === "progress") setProgress(event.data.progress);
    };
    window.addEventListener("message", onMessage);
    send({ source: APP_SOURCE, type: "ping" });
    return () => window.removeEventListener("message", onMessage);
  }, []);

  if (!ready) return null;
  const running = progress?.running ?? false;
  return (
    <div className="check-releases">
      <button
        disabled={running}
        onClick={() => {
          setProgress({ running: true, done: 0, total: 0 });
          send({ source: APP_SOURCE, type: "check-releases" });
        }}
      >
        {running ? "Vérification…" : "Vérifier les nouveautés"}
      </button>
      {running && progress!.total > 0 && (
        <span className="muted">
          {progress!.done} / {progress!.total} pages
        </span>
      )}
      {progress && !running && <span className="muted">Vérification terminée ✓</span>}
    </div>
  );
}
