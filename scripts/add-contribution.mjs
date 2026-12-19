// Ajoute à contributions.json l'entrée décrite par une issue « Contribution hors GitHub »
// (.github/ISSUE_TEMPLATE/contribution.yml). Lancé par .github/workflows/contribution.yml.
// Lit l'événement GitHub depuis GITHUB_EVENT_PATH : le corps de l'issue n'est jamais interpolé dans le shell.
import { readFile, writeFile } from "node:fs/promises";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const FILE = join(dirname(fileURLToPath(import.meta.url)), "..", "contributions.json");
const { issue } = JSON.parse(await readFile(process.env.GITHUB_EVENT_PATH, "utf8"));

// Un formulaire d'issue rend chaque champ en « ### Libellé », une ligne vide, puis la valeur (« _No response_ » si vide).
const fields = {};
for (const [, label, value] of (issue.body ?? "").matchAll(/^### (.+)\r?\n\r?\n([\s\S]*?)(?=\r?\n### |$)/gm)) {
  const v = value.trim();
  fields[label.trim()] = v === "_No response_" ? "" : v;
}

const fail = (msg) => { console.error(`[contribution] ${msg}`); process.exit(1); };
const platform = fields["Plateforme"];
const state = { ouvert: "ouvert", "accepté": "accepte", "refusé": "refuse" }[fields["État"]];
const isPrivate = { oui: true, non: false }[fields["Privé"]];
const date = fields["Date"];
const url = fields["Lien"];
if (!platform || platform.length > 60) fail("plateforme absente ou trop longue (60 caractères au plus)");
if (!state) fail(`état inconnu : ${fields["État"]}`);
if (isPrivate === undefined) fail(`champ « Privé » inconnu : ${fields["Privé"]}`);
if (date && (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date)))) fail(`date invalide : ${date}`);
if (!isPrivate && url && !/^https:\/\/\S+$/.test(url)) fail(`lien invalide (https attendu) : ${url}`);

// Une contribution privée ne garde ni titre ni lien : rien d'identifiant n'entre dans le dépôt public.
const entry = { platform, state, private: isPrivate, ...(date && { date }) };
if (!isPrivate) Object.assign(entry, { title: fields["Titre"] || platform, ...(url && { url }) });

const list = JSON.parse(await readFile(FILE, "utf8"));
list.push(entry);
await writeFile(FILE, `[\n${list.map((e) => `  ${JSON.stringify(e)}`).join(",\n")}\n]\n`);
console.log(`[contribution] ajoutée : ${platform}${isPrivate ? " (privée)" : ""}`);
