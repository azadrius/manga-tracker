import { describe, expect, it, vi } from "vitest";
import { findReleases, generateSecret, parseTrackedSeries, sendRelease, trackedSites } from "../src";

const tracked = {
  "asurascans.com__damn-reincarnation": 100,
  "asurascans.com__absolute-domination": 120,
  "manhuaus.com__martial-peak": 3800,
};

describe("findReleases", () => {
  it("lit l'accueil d'Asura (liens relatifs, 3 derniers chapitres par série)", () => {
    const links = [
      "/comics/damn-reincarnation-ce13e3a9/chapter/103",
      "/comics/damn-reincarnation-ce13e3a9/chapter/102",
      "/comics/damn-reincarnation-ce13e3a9/chapter/101",
      "/comics/absolute-domination-ce13e3a9/chapter/120",
      "/comics/man-of-the-aftermath-ce13e3a9/chapter/6",
    ];
    expect(findReleases(links, "https://asurascans.com/comics", tracked)).toEqual([
      {
        site: "asurascans.com",
        seriesSlug: "damn-reincarnation",
        chapter: 103,
        chapterUrl: "https://asurascans.com/comics/damn-reincarnation-ce13e3a9/chapter/103",
      },
    ]);
  });

  it("ignore les séries hors de la liste et les chapitres déjà connus", () => {
    const links = ["/comics/absolute-domination-ce13e3a9/chapter/119", "/comics/other-ce13e3a9/chapter/500"];
    expect(findReleases(links, "https://asurascans.com/", tracked)).toEqual([]);
  });

  it("retire l'ancre et ignore les liens invalides", () => {
    const links = ["http://[bad", "https://asurascans.com/comics/damn-reincarnation-ce13e3a9/chapter/104#resume"];
    expect(findReleases(links, "https://asurascans.com/", tracked)[0]?.chapterUrl).toBe(
      "https://asurascans.com/comics/damn-reincarnation-ce13e3a9/chapter/104",
    );
  });

  it("lit le menu des chapitres de Manhuaus", () => {
    const links = [
      "https://manhuaus.com/manga/martial-peak/chapter-3801/",
      "https://manhuaus.com/manga/martial-peak/chapter-3805/",
      "https://manhuaus.com/manga/martial-peak/chapter-3799/",
    ];
    expect(findReleases(links, "https://manhuaus.com/manga/martial-peak/chapter-3800/", tracked)).toMatchObject([
      { seriesSlug: "martial-peak", chapter: 3805 },
    ]);
  });
});

describe("séries suivies", () => {
  it("relit la liste publiée par l'appli", () => {
    expect(parseTrackedSeries(JSON.stringify(tracked))).toEqual(tracked);
    expect(parseTrackedSeries('{"a__b": "12", "c__d": 3}')).toEqual({ "c__d": 3 });
    expect(parseTrackedSeries("pas du json")).toBeNull();
    expect(parseTrackedSeries("[]")).toBeNull();
    expect(parseTrackedSeries(undefined)).toBeNull();
  });

  it("liste les sites concernés", () => {
    expect(trackedSites(tracked)).toEqual(new Set(["asurascans.com", "manhuaus.com"]));
  });
});

describe("sendRelease", () => {
  it("dépose la nouveauté dans users/{uid}/releases", async () => {
    const key = { uid: "abcDEF123456", secret: generateSecret() };
    const fetchMock = vi.fn().mockResolvedValue(new Response("{}", { status: 200 }));
    const release = { site: "manhuaus.com", seriesSlug: "martial-peak", chapter: 3805, chapterUrl: "https://x/" };
    expect(await sendRelease({ projectId: "demo", apiKey: "k" }, key, release, fetchMock)).toBe("saved");
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe(
      `https://firestore.googleapis.com/v1/projects/demo/databases/(default)/documents/users/${key.uid}/releases?key=k`,
    );
    const body = JSON.parse(init.body);
    expect(Object.keys(body.fields).sort()).toEqual(
      ["captureKey", "chapter", "chapterUrl", "seenAt", "seriesSlug", "site"],
    );
    expect(body.fields.chapter).toEqual({ doubleValue: 3805 });
  });

  it("signale une clé refusée", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response("{}", { status: 403 }));
    const release = { site: "a.com", seriesSlug: "b", chapter: 1, chapterUrl: "https://a.com/b/chapter-1" };
    expect(await sendRelease({ projectId: "demo", apiKey: "k" }, { uid: "abcdef", secret: generateSecret() }, release, fetchMock)).toBe(
      "invalid-key",
    );
  });
});
