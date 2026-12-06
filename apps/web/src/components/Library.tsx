import { seriesKey } from "@manga-tracker/core";
import type { User } from "firebase/auth";
import { useEffect, useMemo, useState } from "react";
import { signOutUser } from "../lib/auth";
import { processInbox, processReleases } from "../lib/inbox";
import { isBehind, knownChapter, type Series } from "../lib/library";
import { useLibrary } from "../lib/useLibrary";
import { AddByUrl } from "./AddByUrl";
import { CaptureSettings } from "./CaptureSettings";
import { CheckReleases } from "./CheckReleases";
import { SeriesCard } from "./SeriesCard";

type Sort = "recent" | "title";

const sorters: Record<Sort, (a: Series, b: Series) => number> = {
  recent: (a, b) => (b.updatedAt?.toMillis() ?? Infinity) - (a.updatedAt?.toMillis() ?? Infinity),
  title: (a, b) => a.seriesTitle.localeCompare(b.seriesTitle, "fr"),
};

/** Ignore accents et majuscules pour la recherche. */
const normalize = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

/**
 * Sur iPhone, Safari coupe les connexions quand la page passe en arrière-plan.
 * On ne change de valeur qu'au retour après une vraie absence (>5 s), une seule fois
 * (pas à chaque événement focus/pageshow), pour relancer l'écoute de la boîte de réception.
 */
function useForegroundTick() {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let hiddenAt = 0;
    const onChange = () => {
      if (document.visibilityState === "hidden") hiddenAt = Date.now();
      else if (hiddenAt && Date.now() - hiddenAt > 5000) {
        hiddenAt = 0;
        setTick((t) => t + 1);
      }
    };
    const onOnline = () => setTick((t) => t + 1);
    document.addEventListener("visibilitychange", onChange);
    window.addEventListener("online", onOnline);
    return () => {
      document.removeEventListener("visibilitychange", onChange);
      window.removeEventListener("online", onOnline);
    };
  }, []);
  return tick;
}

export function Library({ user }: { user: User }) {
  const tick = useForegroundTick();
  const { series, error } = useLibrary(user.uid);
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<Sort>("recent");
  const [inboxError, setInboxError] = useState<Error | null>(null);

  // Range les chapitres envoyés par l'extension / le script Safari.
  useEffect(() => {
    setInboxError(null);
    const stopInbox = processInbox(user.uid, setInboxError);
    const stopReleases = processReleases(user.uid, setInboxError);
    return () => {
      stopInbox();
      stopReleases();
    };
  }, [user.uid, tick]);

  // Séries suivies et chapitre connu, lus dans la page par l'extension / le script Safari.
  const tracked = useMemo(
    () => JSON.stringify(Object.fromEntries((series ?? []).map((s) => [seriesKey(s), knownChapter(s)]))),
    [series],
  );
  const seriesUrls = useMemo(
    () => JSON.stringify(Object.fromEntries((series ?? []).map((s) => [seriesKey(s), s.seriesUrl]))),
    [series],
  );

  const visible = useMemo(() => {
    const q = normalize(search.trim());
    return (series ?? [])
      .filter((s) => !q || normalize(`${s.seriesTitle} ${s.site}`).includes(q))
      .sort(sorters[sort]);
  }, [series, search, sort]);
  const behind = visible.filter(isBehind);
  const upToDate = visible.filter((s) => !isBehind(s));

  return (
    <main className="library">
      <header>
        <h1>Mes mangas</h1>
        <button className="link" onClick={signOutUser} title={user.email ?? ""}>
          Déconnexion
        </button>
      </header>

      <AddByUrl uid={user.uid} />
      {series && series.length > 0 && <CheckReleases />}

      <div className="toolbar">
        <input type="search" placeholder="Rechercher…" value={search} onChange={(e) => setSearch(e.target.value)} />
        <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="Trier">
          <option value="recent">Lus récemment</option>
          <option value="title">A → Z</option>
        </select>
      </div>

      {(error ?? inboxError) && <p className="error">Erreur de synchronisation : {(error ?? inboxError)!.message}</p>}
      {series === null && !error && <p className="muted">Chargement…</p>}
      {series?.length === 0 && (
        <p className="muted empty">
          Ta liste est vide. Colle le lien d'un chapitre ci-dessus, ou installe l'extension pour un enregistrement
          automatique.
        </p>
      )}
      {series && series.length > 0 && (
        <>
          <p className="muted count">
            {visible.length} manga{visible.length > 1 ? "s" : ""}
          </p>
          {behind.length > 0 && (
            <>
              <h2 className="section new">Nouveaux chapitres · {behind.length}</h2>
              <ul className="list">
                {behind.map((s) => (
                  <SeriesCard key={s.id} uid={user.uid} series={s} />
                ))}
              </ul>
              {upToDate.length > 0 && <h2 className="section">Le reste de ta liste</h2>}
            </>
          )}
          <ul className="list">
            {upToDate.map((s) => (
              <SeriesCard key={s.id} uid={user.uid} series={s} />
            ))}
          </ul>
        </>
      )}

      {series && <div hidden data-tracked-series={tracked} data-series-urls={seriesUrls} />}

      <CaptureSettings uid={user.uid} />
    </main>
  );
}
