function rels(value) {
  if (Array.isArray(value)) return value;
  if (typeof value === "string") return value.split(/\s+/).filter(Boolean);
  return [];
}

export function normalizeLink(link) {
  if (!link?.href) return null;
  return {
    text: link.text ?? link.shortText ?? null,
    shortText: link.shortText ?? null,
    href: link.href,
    rel: rels(link.rel),
    isExternal: Boolean(link.isExternal),
    isPremium: Boolean(link.isPremium)
  };
}

export function normalizeLogo(logo) {
  if (typeof logo === "string") {
    return {
      href: logo.replace(/^http:\/\//, "https://"),
      width: null,
      height: null,
      alt: "",
      rel: []
    };
  }
  if (!logo?.href) return null;
  return {
    href: logo.href.replace(/^http:\/\//, "https://"),
    width: logo.width ?? null,
    height: logo.height ?? null,
    alt: logo.alt ?? "",
    rel: rels(logo.rel)
  };
}

export function primaryLogo(logos = []) {
  return logos.find((logo) => logo.rel.includes("default")) ?? logos[0] ?? null;
}

export function normalizeLeague(league, fallbackSlug) {
  const slug = league?.slug ?? fallbackSlug ?? null;
  const logos = (league?.logos ?? []).map(normalizeLogo).filter(Boolean);
  return {
    id: league?.id ?? null,
    uid: league?.uid ?? null,
    slug,
    name: league?.name ?? null,
    abbreviation: league?.abbreviation ?? league?.shortName ?? null,
    shortName: league?.shortName ?? null,
    midsizeName: league?.midsizeName ?? null,
    season: league?.season ?? null,
    logo: primaryLogo(logos),
    logos,
    links: (league?.links ?? []).map(normalizeLink).filter(Boolean)
  };
}

export function normalizeTeam(team) {
  const logos = (team?.logos ?? []).map(normalizeLogo).filter(Boolean);
  if (team?.logo) {
    const logo = normalizeLogo(team.logo);
    if (logo && !logos.some((item) => item.href === logo.href)) logos.push(logo);
  }

  return {
    id: team?.id ?? null,
    uid: team?.uid ?? null,
    slug: team?.slug ?? null,
    location: team?.location ?? null,
    name: team?.name ?? null,
    nickname: team?.nickname ?? null,
    abbreviation: team?.abbreviation ?? null,
    displayName: team?.displayName ?? null,
    shortDisplayName: team?.shortDisplayName ?? null,
    color: team?.color ?? null,
    alternateColor: team?.alternateColor ?? null,
    isActive: team?.isActive ?? null,
    isNational: team?.isNational ?? null,
    logo: primaryLogo(logos),
    logos,
    links: (team?.links ?? []).map(normalizeLink).filter(Boolean)
  };
}

export function statsArrayToObject(stats = []) {
  return stats.reduce((acc, stat) => {
    const key = stat.name ?? stat.abbreviation ?? stat.shortDisplayName;
    if (key) {
      acc[key] = {
        value: stat.value ?? null,
        displayValue: stat.displayValue ?? null,
        abbreviation: stat.abbreviation ?? null,
        description: stat.description ?? null
      };
    }
    return acc;
  }, {});
}

export function normalizeStandingEntry(entry, index) {
  const stats = statsArrayToObject(entry?.stats ?? []);
  return {
    rank: stats.rank?.value ?? index + 1,
    team: normalizeTeam(entry?.team),
    note: entry?.note ?? null,
    stats
  };
}

export function normalizeStandings(payload) {
  const children = payload?.children ?? [];
  return {
    league: normalizeLeague(payload),
    season: payload?.season ?? null,
    seasons: payload?.seasons ?? [],
    groups: children.map((child) => ({
      id: child.id ?? null,
      uid: child.uid ?? null,
      name: child.name ?? null,
      abbreviation: child.abbreviation ?? null,
      standings: {
        id: child.standings?.id ?? null,
        name: child.standings?.name ?? null,
        displayName: child.standings?.displayName ?? null,
        season: child.standings?.season ?? null,
        seasonType: child.standings?.seasonType ?? null,
        seasonDisplayName: child.standings?.seasonDisplayName ?? null,
        links: (child.standings?.links ?? []).map(normalizeLink).filter(Boolean),
        entries: (child.standings?.entries ?? []).map(normalizeStandingEntry)
      }
    }))
  };
}

function normalizeCompetitor(competitor) {
  return {
    id: competitor?.id ?? null,
    uid: competitor?.uid ?? null,
    type: competitor?.type ?? null,
    order: competitor?.order ?? null,
    homeAway: competitor?.homeAway ?? null,
    winner: competitor?.winner ?? null,
    score: competitor?.score !== undefined ? Number(competitor.score) : null,
    form: competitor?.form ?? null,
    records: competitor?.records ?? [],
    team: normalizeTeam(competitor?.team)
  };
}

export function normalizeEvent(event) {
  const competition = event?.competitions?.[0] ?? {};
  return {
    id: event?.id ?? null,
    uid: event?.uid ?? null,
    date: event?.date ?? competition?.date ?? null,
    name: event?.name ?? null,
    shortName: event?.shortName ?? null,
    season: event?.season ?? null,
    status: event?.status ?? competition?.status ?? null,
    venue: competition?.venue ?? event?.venue ?? null,
    competitors: (competition?.competitors ?? []).map(normalizeCompetitor),
    details: competition?.details ?? [],
    headlines: competition?.headlines ?? [],
    odds: competition?.odds ?? [],
    broadcasts: competition?.broadcasts ?? [],
    links: (event?.links ?? []).map(normalizeLink).filter(Boolean)
  };
}

export function normalizeScoreboard(payload, filterState) {
  let events = (payload?.events ?? []).map(normalizeEvent);
  if (filterState) {
    events = events.filter((event) => event.status?.type?.state === filterState);
  }
  return {
    leagues: (payload?.leagues ?? []).map(normalizeLeague),
    season: payload?.season ?? null,
    day: payload?.day ?? null,
    eventCount: events.length,
    events
  };
}

export function collectImages(payload) {
  const images = [];
  const seen = new Set();

  const pushImage = (image, ownerType, ownerId, ownerName) => {
    const normalized = normalizeLogo(image);
    if (!normalized || seen.has(normalized.href)) return;
    seen.add(normalized.href);
    images.push({ ...normalized, ownerType, ownerId, ownerName });
  };

  const add = (source, ownerType, ownerId, ownerName) => {
    for (const logo of source ?? []) {
      pushImage(logo, ownerType, ownerId, ownerName);
    }
  };

  for (const league of payload?.leagues ?? []) {
    add(league.logos, "league", league.id, league.name);
    if (league.logo) pushImage(league.logo, "league", league.id, league.name);
  }

  for (const sport of payload?.sports ?? []) {
    for (const league of sport.leagues ?? []) {
      add(league.logos, "league", league.id, league.name);
      if (league.logo) pushImage(league.logo, "league", league.id, league.name);
      for (const teamEntry of league.teams ?? []) {
        const team = teamEntry.team ?? teamEntry;
        add(team.logos, "team", team.id, team.displayName ?? team.name);
        if (team.logo) pushImage(team.logo, "team", team.id, team.displayName ?? team.name);
      }
    }
  }

  if (payload?.team) add(payload.team.logos, "team", payload.team.id, payload.team.displayName);

  for (const event of payload?.events ?? []) {
    for (const competition of event.competitions ?? []) {
      for (const competitor of competition.competitors ?? []) {
        const team = competitor.team ?? {};
        add(team.logos, "team", team.id ?? competitor.id, team.displayName ?? team.name);
        if (team.logo) pushImage(team.logo, "team", team.id ?? competitor.id, team.displayName ?? team.name);
      }
      for (const odd of competition.odds ?? []) {
        add(odd?.provider?.logos, "provider", odd?.provider?.id, odd?.provider?.displayName ?? odd?.provider?.name);
        if (odd?.awayTeamOdds?.team?.logo) {
          pushImage(odd.awayTeamOdds.team.logo, "team", odd.awayTeamOdds.team.id, odd.awayTeamOdds.team.displayName);
        }
        if (odd?.homeTeamOdds?.team?.logo) {
          pushImage(odd.homeTeamOdds.team.logo, "team", odd.homeTeamOdds.team.id, odd.homeTeamOdds.team.displayName);
        }
      }
    }
  }

  for (const child of payload?.children ?? []) {
    for (const entry of child.standings?.entries ?? []) {
      add(entry.team?.logos, "team", entry.team?.id, entry.team?.displayName ?? entry.team?.name);
      if (entry.team?.logo) pushImage(entry.team.logo, "team", entry.team.id, entry.team.displayName ?? entry.team.name);
    }
  }

  return images;
}
