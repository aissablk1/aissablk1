// « Contributions en amont » : contributions publiques de aissablk1 à des projets TIERS, mises à jour par la CI.
// Quatre catégories, dans cet ordre :
//   Fusionné  : PR fusionnées ;
//   Accepté   : issues fermées en COMPLETED ;
//   En cours  : issues, PR et discussions ouvertes, une ligne par projet avec un compteur ;
//   Ailleurs  : contributions hors GitHub, lues dans contributions.json (les privées sont anonymisées).
// Externe = GitHub classe l'auteur CONTRIBUTOR / FIRST_TIME_CONTRIBUTOR / FIRST_TIMER / NONE sur le dépôt
// (ses propres dépôts et ceux de ses organisations sont OWNER / MEMBER / COLLABORATOR et sont exclus), dépôts publics seulement.
// Sorties : assets/upstream/*.svg (880), assets/m/upstream/*.svg (360), bloc UPSTREAM du README.
// Si l'API échoue, rien n'est réécrit (les fichiers de la veille restent en place) et le script sort en 0.
import { readFile, writeFile, mkdir, readdir, unlink } from "node:fs/promises";
import { join } from "node:path";
import { ASSETS, BG, LINE, INK, MUTED, F, M, esc, wrap, cell, rows, inject } from "./panels/tokens.mjs";

const LOGIN = "aissablk1";
const MAX = 6; // lignes au plus par catégorie
const EXTERNAL = new Set(["CONTRIBUTOR", "FIRST_TIME_CONTRIBUTOR", "FIRST_TIMER", "NONE"]);
const REPO = "repository{ nameWithOwner url stargazerCount isPrivate }";
const ISSUES = `query($q:String!,$after:String){ search(query:$q, type:ISSUE, first:100, after:$after){
  pageInfo{ hasNextPage endCursor } nodes{ __typename
  ... on PullRequest { title url state mergedAt createdAt authorAssociation ${REPO} }
  ... on Issue { title url state stateReason createdAt closedAt authorAssociation ${REPO} } } } }`;
const DISCUSSIONS = `query($q:String!,$after:String){ search(query:$q, type:DISCUSSION, first:100, after:$after){
  pageInfo{ hasNextPage endCursor } nodes{ ... on Discussion { __typename title url closed createdAt authorAssociation ${REPO} } } } }`;

async function search(query) {
  const nodes = [];
  let after = null;
  do {
    const r = await fetch("https://api.github.com/graphql", {
      method: "POST",
      headers: { Authorization: `bearer ${process.env.GITHUB_TOKEN}`, "Content-Type": "application/json", "User-Agent": LOGIN },
      body: JSON.stringify({ query, variables: { q: `author:${LOGIN} -user:${LOGIN}`, after } }),
      signal: AbortSignal.timeout(15000),
    });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const j = await r.json();
    if (j.errors) throw new Error(j.errors.map((e) => e.message).join(" ; "));
    nodes.push(...j.data.search.nodes);
    after = j.data.search.pageInfo.hasNextPage ? j.data.search.pageInfo.endCursor : null;
  } while (after);
  return nodes.filter((n) => n?.repository && EXTERNAL.has(n.authorAssociation) && !n.repository.isPrivate);
}

let items;
try {
  items = [...(await search(ISSUES)), ...(await search(DISCUSSIONS))];
} catch (err) {
  console.warn(`[upstream] API GitHub indisponible (${err.message}) — panneaux de la veille conservés.`);
  process.exit(0);
}
const elsewhere = JSON.parse(await readFile(join(ASSETS, "..", "contributions.json"), "utf8"));

const frDate = (iso) => new Date(iso).toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric", timeZone: "Europe/Paris" });
const clip = (s, max) => (s.length > max ? `${s.slice(0, max - 1)}…` : s);
const stars = (n) => `★ ${n.toLocaleString("fr-FR")}`;
const plural = (n, word) => `${n} ${word}${n > 1 ? "s" : ""}`;
const byDate = (a, b) => b.date.localeCompare(a.date);
// Object.groupBy exige Node 21 : la CI tourne en Node 20.
const groupBy = (list, key) => list.reduce((acc, x) => ((acc[key(x)] ??= []).push(x), acc), {});

// Une ligne = { project, kind, text, state, date, stars, url }. date (ISO) et stars sont facultatifs.
const merged = items
  .filter((n) => n.__typename === "PullRequest" && n.mergedAt)
  .map((n) => ({ project: n.repository.nameWithOwner, kind: "PR", text: n.title, state: "FUSIONNÉ", date: n.mergedAt, stars: n.repository.stargazerCount, url: n.url }))
  .sort(byDate);
const accepted = items
  .filter((n) => n.__typename === "Issue" && n.state === "CLOSED" && n.stateReason === "COMPLETED")
  .map((n) => ({ project: n.repository.nameWithOwner, kind: "ISSUE", text: n.title, state: "ACCEPTÉ", date: n.closedAt, stars: n.repository.stargazerCount, url: n.url }))
  .sort(byDate);

// En cours : regroupé par projet, avec un compteur par type, jamais les titres.
const open = items.filter((n) => (n.__typename === "Discussion" ? !n.closed : n.state === "OPEN"));
const KINDS = [["Issue", "issue"], ["PullRequest", "PR"], ["Discussion", "discussion"]];
const pending = Object.values(groupBy(open, (n) => n.repository.nameWithOwner))
  .map((list) => {
    const repo = list[0].repository;
    const counts = KINDS.map(([t, w]) => [list.filter((n) => n.__typename === t).length, w]).filter(([c]) => c);
    return {
      project: repo.nameWithOwner,
      kind: counts.map(([, w]) => w.toUpperCase()).join(" + "),
      text: counts.map(([c, w]) => (w === "PR" ? `${c} PR` : plural(c, w))).join(", "),
      state: "EN COURS",
      date: list.map((n) => n.createdAt).sort().at(-1),
      stars: repo.stargazerCount,
      url: `https://github.com/search?q=${encodeURIComponent(`repo:${repo.nameWithOwner} author:${LOGIN} is:open`)}&type=${counts.length === 1 && counts[0][1] === "discussion" ? "discussions" : "issues"}`,
    };
  })
  .sort(byDate);

// Ailleurs : une entrée privée ne montre que la plateforme et un compteur (ni titre, ni lien, ni numéro).
const STATES = { ouvert: "EN COURS", accepte: "ACCEPTÉ", refuse: "REFUSÉ" };
const others = [
  ...Object.entries(groupBy(elsewhere.filter((c) => c.private), (c) => c.platform)).map(([platform, list]) => ({
    project: platform, kind: "RAPPORT", text: plural(list.length, "rapport"), state: "PRIVÉ",
    date: list.map((c) => c.date).filter(Boolean).sort().at(-1),
  })),
  ...elsewhere.filter((c) => !c.private).map((c) => ({
    project: c.platform, kind: "HORS GITHUB", text: c.title, state: STATES[c.state] ?? "EN COURS", date: c.date, url: c.url,
  })),
].sort((a, b) => (b.date ?? "").localeCompare(a.date ?? ""));

const groups = [merged, accepted, pending, others];
const shown = groups.flatMap((g) => g.slice(0, MAX));

const svg = (W, H, label, body) => `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(label)}">
  <rect width="${W}" height="${H}" fill="${BG}"/>
  <rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" fill="none" stroke="${LINE}"/>
${body}</svg>
`;
const meta = (row) => [row.date && frDate(row.date), row.stars !== undefined && stars(row.stars)].filter(Boolean).join(" · ");
const tag = (row) => `${row.state} · ${row.kind}`;
const label = (row) => `${row.project} : ${row.text} (${[row.state.toLowerCase(), meta(row)].filter(Boolean).join(", ")})`;

const total = groups.reduce((s, g) => s + g.length, 0);
const pl = (n, one, many) => `${n} ${n > 1 ? many : one}`;
const summary = [pl(merged.length, "FUSIONNÉ", "FUSIONNÉS"), pl(accepted.length, "ACCEPTÉ", "ACCEPTÉS"), `${pending.length} EN COURS`, `${others.length} AILLEURS`].join(" · ");
const headLabel = `Contributions en amont : ${pl(merged.length, "pull request fusionnée", "pull requests fusionnées")}, ${pl(accepted.length, "issue acceptée", "issues acceptées")}, ${pl(pending.length, "projet en cours", "projets en cours")}, ${pl(others.length, "contribution hors GitHub", "contributions hors GitHub")}.`;

for (const dir of [`${ASSETS}/upstream`, `${ASSETS}/m/upstream`]) {
  await mkdir(dir, { recursive: true });
  for (const f of await readdir(dir)) if (f.endsWith(".svg")) await unlink(`${dir}/${f}`);
}

// En-tête (non cliquable).
await writeFile(`${ASSETS}/upstream/head.svg`, svg(880, 64, headLabel, `  <text x="40" y="38" ${M} font-size="11" letter-spacing="4" fill="${MUTED}">CONTRIBUTIONS EN AMONT</text>
  <text x="840" y="38" text-anchor="end" ${M} font-size="11" fill="${MUTED}">${esc(summary)}</text>
`));
await writeFile(`${ASSETS}/m/upstream/head.svg`, svg(360, 56, headLabel, `  <text x="20" y="34" ${M} font-size="10" letter-spacing="3" fill="${MUTED}">EN AMONT</text>
  <text x="340" y="34" text-anchor="end" ${M} font-size="10" fill="${MUTED}">${esc(pl(total, "CONTRIBUTION", "CONTRIBUTIONS"))}</text>
`));

// Une rangée par ligne, cliquable quand elle a un lien.
for (const [i, row] of shown.entries()) {
  await writeFile(`${ASSETS}/upstream/row-${i + 1}.svg`, svg(880, 72, label(row), `  <text x="40" y="30" ${M} font-size="13" fill="${INK}">${esc(clip(row.project, 56))}</text>
  <text x="840" y="30" text-anchor="end" ${M} font-size="11" fill="${MUTED}">${esc(tag(row))}</text>
  <text x="40" y="52" ${F} font-size="13" fill="${MUTED}">${esc(clip(row.text, 80))}</text>
  <text x="840" y="52" text-anchor="end" ${M} font-size="11" fill="${MUTED}">${esc(meta(row))}</text>
`));
  const lines = wrap(row.text, 50).slice(0, 2);
  if (wrap(row.text, 50).length > 2) lines[1] = clip(`${lines[1]} …`, 50);
  await writeFile(`${ASSETS}/m/upstream/row-${i + 1}.svg`, svg(360, 100, label(row), [
    `  <text x="20" y="28" ${M} font-size="12" fill="${INK}">${esc(clip(row.project, 30))}</text>`,
    ...lines.map((l, j) => `  <text x="20" y="${50 + j * 16}" ${F} font-size="12" fill="${MUTED}">${esc(l)}</text>`),
    `  <text x="20" y="86" ${M} font-size="9" fill="${MUTED}">${esc([tag(row), meta(row)].filter(Boolean).join(" · "))}</text>`,
  ].join("\n") + "\n"));
}

const cells = [
  cell({ desktop: "assets/upstream/head.svg", mobile: "assets/m/upstream/head.svg", alt: headLabel, width: "100%" }),
  ...shown.map((row, i) => cell({
    href: row.url,
    desktop: `assets/upstream/row-${i + 1}.svg`,
    mobile: `assets/m/upstream/row-${i + 1}.svg`,
    alt: label(row),
    width: "100%",
  })),
];
await inject("UPSTREAM", rows(cells));
console.log(`[upstream] ${summary.toLowerCase()} ; ${shown.length} lignes affichées.`);
