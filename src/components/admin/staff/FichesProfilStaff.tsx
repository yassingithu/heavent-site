import { useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Check, Download, FileUser, Mail, MessageCircle, MessageSquare, Pencil, Phone, Search, Trash2, X } from "lucide-react";
import EditionStaff from "./EditionStaff";
import { COULEURS, dateFr, enDataUrl, enteteDoc, esc, logo, nomFichier, photoCrewUrl, piedAgence, telechargerPdf, InfosAgence } from "@/lib/pdf";
import { aujourdhuiMaroc } from "@/lib/dateMaroc";

type StaffComplet = Record<string, any> & { id: string; nom: string; prenom: string; email: string };

const CHAMPS_PROFIL: [string, string][] = [
  ["age", "Âge"], ["genre", "Genre"], ["ville", "Ville"], ["telephone", "Téléphone"], ["email", "Email"],
  ["nationalite", "Nationalité"], ["langues", "Langues"], ["niveau_etudes", "Études"], ["permis", "Permis"],
];
/** Photo d'un candidat : lue par lien temporaire dans l'espace privé. */
function PhotoCrew({ fichier, alt, className }: { fichier: string; alt: string; className?: string }) {
  const [url, setUrl] = useState<string | null>(null);
  const [casse, setCasse] = useState(false);
  useEffect(() => { let actif = true; setCasse(false); photoCrewUrl(fichier).then((u) => { if (actif) setUrl(u); }); return () => { actif = false; }; }, [fichier]);
  return url && !casse ? <img src={url} alt={alt} className={className} onError={() => setCasse(true)} /> : <div className={className} />;
}

/** Petite photo ronde d'une ligne : le lien privé n'est demandé que lorsque la ligne apparaît à l'écran, gardé 50 min (le lien dure 1 h), jamais gardé en cas d'échec. */
const vignettes = new Map<string, { url: string; le: number }>();
/** Fichiers dont l'image a échoué (lien expiré ou fichier absent) : un seul nouvel essai toutes les 5 min, jamais en boucle. */
const echecs = new Map<string, number>();
const echecRecent = (fichier: string) => Date.now() - (echecs.get(fichier) ?? 0) < 5 * 60 * 1000;
const vignetteValide = (fichier: string) => { const v = vignettes.get(fichier); return v && Date.now() - v.le < 50 * 60 * 1000 ? v.url : null; };
function Vignette({ fichier, initiale, grande, grise }: { fichier?: string | null; initiale: string; grande?: boolean; grise?: boolean }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [url, setUrl] = useState<string | null>(fichier ? vignetteValide(fichier) : null);
  const [pret, setPret] = useState(!!url);
  const [essai, setEssai] = useState(0);
  useEffect(() => {
    if (!fichier || vignetteValide(fichier) || !ref.current) return;
    if (echecRecent(fichier) && essai === 0) return; // déjà échoué il y a peu : on garde la lettre
    let actif = true;
    const obs = new IntersectionObserver((entrees) => {
      if (!entrees.some((e) => e.isIntersecting)) return;
      obs.disconnect();
      photoCrewUrl(fichier).then((u) => { if (u) vignettes.set(fichier, { url: u, le: Date.now() }); if (actif) setUrl(u); });
    }, { rootMargin: "200px" });
    obs.observe(ref.current);
    return () => { actif = false; obs.disconnect(); };
  }, [fichier, essai]);
  return (
    <span ref={ref} aria-hidden="true" className={`grid flex-none place-items-center overflow-hidden rounded-none border border-[#DCCDAA] bg-[#FAF6EC] font-serif text-lg text-[#7A5F1F] ${grande ? "h-20 w-[60px]" : "h-14 w-[42px]"}`}>
      {url ? (
        <img src={url} alt="" loading="lazy" onLoad={() => setPret(true)}
          onError={() => {
            if (!fichier) return;
            const dejaEchoue = echecRecent(fichier);
            vignettes.delete(fichier); echecs.set(fichier, Date.now()); setUrl(null); setPret(false);
            if (!dejaEchoue) setEssai((n) => n + 1); // un seul nouvel essai (lien expiré), puis la lettre
          }}
          className={`col-start-1 row-start-1 h-full w-full object-cover object-[50%_15%] ${grise ? "grayscale" : ""} transition-opacity duration-200 ease-out motion-reduce:transition-none ${pret ? "opacity-100" : "opacity-0"}`} />
      ) : null}
      {!pret && <span className="col-start-1 row-start-1">{initiale}</span>}
    </span>
  );
}

export interface GestionCrews {
  /** Liste tenue à jour par l'écran parent : un changement recharge la liste ci-dessous. */
  personnes: unknown[];
  statutEnCours: string | null;
  /** Change le statut (l'e-mail d'approbation et sa confirmation restent gérés par le parent). */
  onStatut: (id: string, statut: string) => Promise<void> | void;
  onRemarques: (id: string, texte: string) => Promise<void> | void;
  onSupprimer: (id: string, nom: string) => void;
}
/** Numéro marocain ou international → lien WhatsApp (06… devient 2126…). */
const lienWhatsApp = (tel: string) => {
  let n = String(tel).replace(/[^\d+]/g, "").replace(/^\+/, "").replace(/^00/, "");
  if (/^0\d{9}$/.test(n)) n = "212" + n.slice(1);
  return /^\d{9,15}$/.test(n) ? `https://wa.me/${n}` : null;
};
const STATUT_LIBELLE: Record<string, string> = { en_attente: "À traiter", approuve: "Approuvé", refuse: "Refusé" };

const CHAMPS_TAILLES: [string, string][] = [
  ["taille", "Taille (cm)"], ["taille_haut", "Haut"], ["taille_pantalon", "Pantalon"], ["taille_confection", "Confection"],
  ["pointure", "Pointure"], ["couleur_cheveux", "Cheveux"], ["couleur_yeux", "Yeux"],
];

const valeur = (s: StaffComplet, k: string) => {
  const v = s[k];
  if (k === "permis") return v ? "Oui" : v === false ? "Non" : "";
  if (k === "age" && v) return `${v} ans`;
  return v ?? "";
};

const cssFiche = `
  .doc-heavent .profil { display: flex; gap: 20px; }
  .doc-heavent .photos { display: flex; flex-direction: column; gap: 10px; width: 210px; flex: none; }
  .doc-heavent .photos img { width: 210px; height: 270px; object-fit: cover; border: 1px solid #ece6d3; }
  .doc-heavent .photos .pp { height: 330px; }
  .doc-heavent .photos .vide { width: 210px; height: 270px; background: ${COULEURS.creme}; border: 1px dashed #d8cfb0; display: flex; align-items: center; justify-content: center; color: #aaa; }
  .doc-heavent .nomstaff { font-family: "Playfair Display", Georgia, serif; font-size: 28px; color: ${COULEURS.noir}; line-height: 1.1; }
  .doc-heavent .texte { white-space: pre-line; color: #444; }
`;

async function pageProfil(s: StaffComplet, logoSrc: string, agence: InfosAgence | null) {
  const [photo, pleinPied] = await Promise.all([photoCrewUrl(s.photo).then(enDataUrl), photoCrewUrl(s.photo_plein_pied).then(enDataUrl)]);
  const cases = (champs: [string, string][]) =>
    champs.filter(([k]) => valeur(s, k) !== "").map(([k, l]) => `<div class="case"><div class="etiquette">${l}</div><div class="v">${esc(valeur(s, k))}</div></div>`).join("");
  return `<div class="doc-heavent">
  ${enteteDoc(logoSrc, "FICHE PROFIL", `Éditée le ${dateFr(aujourdhuiMaroc())}`)}
  <div class="corps">
    <div class="profil">
      <div class="photos">
        ${photo ? `<img src="${photo}">` : `<div class="vide">Pas de photo</div>`}
        ${pleinPied ? `<img class="pp" src="${pleinPied}">` : ""}
      </div>
      <div style="flex:1">
        <div class="etiquette">Hôte / hôtesse</div>
        <div class="nomstaff">${esc(s.prenom)} ${esc(s.nom)}</div>
        <h2>Profil</h2><div class="grille">${cases(CHAMPS_PROFIL)}</div>
        <h2>Mensurations</h2><div class="grille">${cases(CHAMPS_TAILLES) || '<div class="texte">Non renseignées</div>'}</div>
        ${s.competences ? `<h2>Compétences</h2><div class="bloc texte">${esc(s.competences)}</div>` : ""}
        ${s.experience ? `<h2>Expérience</h2><div class="bloc texte">${esc(s.experience)}</div>` : ""}
        ${s.disponibilites ? `<h2>Disponibilités déclarées</h2><div class="texte">${esc(s.disponibilites)}</div>` : ""}
      </div>
    </div>
  </div>
  ${piedAgence(agence)}
</div>`;
}

/** Référence discrète d'un profil, imprimée sur la fiche client (jamais d'identifiant technique complet). */
export const referenceProfil = (id: string) => `HVT-${id.replace(/-/g, "").slice(0, 6).toUpperCase()}`;

const cssClient = `
  .doc-heavent[data-fiche="client"] .entete { padding: 22px 0 14px; border-bottom: 1px solid #A8933F; }
  .doc-heavent[data-fiche="client"] .entete img { height: 62px; }
  .doc-heavent[data-fiche="client"] .entete .titre .mot { font-size: 15px; letter-spacing: 7px; color: #8C6D22; }
  .doc-heavent[data-fiche="client"] .corps { padding-top: 30px; }
  .doc-heavent .cl { display: flex; gap: 34px; align-items: stretch; page-break-inside: avoid; }
  .doc-heavent .cl-photo { flex: none; }
  .doc-heavent .cl-photo img { display: block; width: auto; max-width: 390px; height: auto; max-height: 610px; border: 1px solid #EADFC8; }
  .doc-heavent .cl-photo .vide { width: 390px; height: 520px; background: #FBF6E9; border: 1px solid #EADFC8; display: flex; align-items: center; justify-content: center; font: 200px/1 "Playfair Display", Georgia, serif; color: #C8B560; }
  .doc-heavent .cl-droite { flex: 1; display: flex; flex-direction: column; }
  .doc-heavent .cl-nom { font-family: "Playfair Display", Georgia, serif; font-size: 52px; line-height: 1; color: #141414; margin: 6px 0 0; }
  .doc-heavent .cl-age { font-size: 12px; letter-spacing: 3px; text-transform: uppercase; color: #8C6D22; margin-top: 10px; }
  .doc-heavent .cl-filet { width: 40px; height: 1px; background: #A8933F; margin: 22px 0; }
  .doc-heavent .cl-taille .chiffre { font-family: "Playfair Display", Georgia, serif; font-size: 84px; line-height: 1; color: #141414; }
  .doc-heavent .cl-taille .u { font-size: 14px; letter-spacing: 3px; color: #8C6D22; margin-left: 6px; }
  .doc-heavent .cl-liste { margin-top: 26px; }
  .doc-heavent .cl-ligne { display: flex; justify-content: space-between; align-items: baseline; padding: 9px 0; border-bottom: 1px solid #EADFC8; }
  .doc-heavent .cl-ligne .e { font-size: 9.5px; letter-spacing: 2px; text-transform: uppercase; color: #8C6D22; }
  .doc-heavent .cl-ligne .v { font-size: 17px; color: #141414; }
  .doc-heavent .cl-bas { margin-top: auto; padding-top: 18px; }
  .doc-heavent .cl-bas img { display: block; height: 240px; width: auto; max-width: 100%; margin-bottom: 18px; }
  .doc-heavent .cl-ref { font-size: 9px; letter-spacing: 3px; color: #7A7260; }
`;

const LIGNES_CLIENT: [string, string][] = [
  ["taille_haut", "Haut"], ["taille_pantalon", "Pantalon"], ["taille_confection", "Taille vêtement"],
  ["pointure", "Pointure"], ["couleur_cheveux", "Cheveux"], ["couleur_yeux", "Yeux"],
];

/** Fiche à montrer aux clients : photo entière en vedette, prénom, âge, taille et mensurations. Ni contact, ni bio, ni données administratives (pied de page sans RC/ICE/IF). */
async function pageClient(s: StaffComplet, logoSrc: string, agence: InfosAgence | null) {
  const [photo, pleinPied] = await Promise.all([photoCrewUrl(s.photo).then(enDataUrl), photoCrewUrl(s.photo_plein_pied).then(enDataUrl)]);
  const lignes = LIGNES_CLIENT.filter(([k]) => valeur(s, k) !== "")
    .map(([k, l]) => `<div class="cl-ligne"><span class="e">${l}</span><span class="v">${esc(valeur(s, k))}</span></div>`).join("");
  const pied = agence && { raison_sociale: agence.raison_sociale, ville: agence.ville, telephone: agence.telephone, email: agence.email };
  return `<div class="doc-heavent" data-fiche="client">
  ${enteteDoc(logoSrc, "PROFIL", "")}
  <div class="corps"><div class="cl">
    <div class="cl-photo">${photo ? `<img src="${photo}">` : `<div class="vide">${esc(String(s.prenom ?? "").charAt(0).toUpperCase())}</div>`}</div>
    <div class="cl-droite">
      <div class="etiquette">${/^f/i.test(String(s.genre ?? "")) ? "Hôtesse" : /^(h|m)/i.test(String(s.genre ?? "")) ? "Hôte" : "Hôte / hôtesse"}</div>
      <div class="cl-nom">${esc(s.prenom)}</div>
      ${s.age ? `<div class="cl-age">${esc(s.age)} ans</div>` : ""}
      <div class="cl-filet"></div>
      ${s.taille ? `<div class="cl-taille"><span class="chiffre">${esc(s.taille)}</span><span class="u">CM</span></div>` : ""}
      <div class="cl-liste">${lignes}</div>
      <div class="cl-bas">${pleinPied ? `<img src="${pleinPied}">` : ""}<div class="cl-ref">RÉF. ${referenceProfil(s.id)}</div></div>
    </div>
  </div></div>
  ${piedAgence(pied as InfosAgence | null)}
</div>`;
}

/** Télécharge la fiche client (version visuelle, sans données internes) des personnes indiquées. */
export async function telechargerFichesClient(ids: string[]) {
  const [{ data: staff, error }, { data: agence }] = await Promise.all([
    supabase.from("staff").select("*").in("id", ids),
    supabase.from("parametres_agence").select("*").eq("id", 1).maybeSingle(),
  ]);
  if (error) throw error;
  const liste = ((staff ?? []) as StaffComplet[]).sort((a, b) => `${a.prenom}`.localeCompare(`${b.prenom}`));
  const pages = await Promise.all(liste.map((s) => pageClient(s, logo, agence)));
  const nom = liste.length === 1 ? nomFichier("Profil-client", liste[0].prenom, referenceProfil(liste[0].id)) : nomFichier("Profils-client", `${liste.length}-personnes`);
  await telechargerPdf(pages, cssFiche + cssClient, nom);
}

/** Télécharge les fiches profil des personnes indiquées dans un seul PDF. */
export async function telechargerFichesProfil(ids: string[]) {
  const [{ data: staff, error }, { data: agence }] = await Promise.all([
    supabase.from("staff").select("*").in("id", ids),
    supabase.from("parametres_agence").select("*").eq("id", 1).maybeSingle(),
  ]);
  if (error) throw error;
  const liste = ((staff ?? []) as StaffComplet[]).sort((a, b) => `${a.nom}${a.prenom}`.localeCompare(`${b.nom}${b.prenom}`));
  const pages = await Promise.all(liste.map((s) => pageProfil(s, logo, agence)));
  const nom = liste.length === 1 ? nomFichier("Fiche", liste[0].prenom, liste[0].nom) : nomFichier("Fiches-profil", `${liste.length}-personnes`);
  await telechargerPdf(pages, cssFiche, nom);
}

export default function FichesProfilStaff({ rechercheExterne, gestion }: { rechercheExterne?: string; gestion?: GestionCrews } = {}) {
  const { toast } = useToast();
  const [staff, setStaff] = useState<StaffComplet[]>([]);
  const [selection, setSelection] = useState<Set<string>>(new Set());
  const [recherche, setRecherche] = useState(rechercheExterne ?? "");
  useEffect(() => { if (rechercheExterne !== undefined) setRecherche(rechercheExterne); }, [rechercheExterne]);
  const [enCours, setEnCours] = useState(false);
  const [edition, setEdition] = useState<string | null>(null);
  const [consulte, setConsulte] = useState<StaffComplet | null>(null);

  const [ouverture, setOuverture] = useState<string | null>(null);
  const consulter = async (id: string) => {
    setOuverture(id);
    const { data, error } = await supabase.from("staff").select("*").eq("id", id).maybeSingle();
    setOuverture(null);
    if (data) setConsulte(data as StaffComplet);
    else if (error) toast({ title: "Connexion impossible", description: "Réessayez dans un instant.", variant: "destructive" });
    else toast({ title: "Fiche introuvable", description: "Le lien est peut-être ancien.", variant: "destructive" });
  };
  // Lien direct (mail du matin) : /admin?crew=<id> ouvre la fiche en consultation
  useEffect(() => {
    let id = new URLSearchParams(window.location.search).get("crew");
    try { id = id || sessionStorage.getItem("heavent-crew"); sessionStorage.removeItem("heavent-crew"); } catch { /* sans stockage */ }
    if (!id) return;
    consulter(id);
    window.history.replaceState(null, "", window.location.pathname);
  }, []);

  const chargerStaff = () =>
    supabase.from("staff").select("id, nom, prenom, email, telephone, ville, langues, genre, banni, photo, statut_candidature, permis").order("nom").then(({ data }) => setStaff((data ?? []) as StaffComplet[]));
  useEffect(() => { chargerStaff(); }, []);
  // le parent a changé un statut, supprimé un dossier… : on recharge
  useEffect(() => { if (gestion) { chargerStaff(); } }, [gestion?.personnes]); // eslint-disable-line react-hooks/exhaustive-deps
  const [remarqueSaisie, setRemarqueSaisie] = useState("");
  useEffect(() => { setRemarqueSaisie(consulte?.remarques ?? ""); }, [consulte?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const statutDe = (x: StaffComplet) => String(x.statut_candidature || "en_attente");
  const rafraichirFiche = async (id: string) => { const { data } = await supabase.from("staff").select("*").eq("id", id).maybeSingle(); if (data) setConsulte(data as StaffComplet); };

  const norm = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const filtres = useMemo(() => {
    const mots = norm(recherche).split(/\s+/).filter(Boolean);
    const chiffres = (t: unknown) => String(t ?? "").replace(/\D/g, "").replace(/^(00)?212/, "").replace(/^0/, "");
    const botte = (x: StaffComplet) => norm([x.prenom, x.nom, x.email, x.telephone, x.ville, x.langues].map((v) => String(v ?? "")).join(" ") + (x.permis ? " permis" : "")).replace(/\s+/g, "") + "|" + chiffres(x.telephone);
    const liste = mots.length ? staff.filter((x) => { const b = botte(x); return mots.every((m) => b.includes(m.replace(/\s+/g, "")) || (/^[\d+]+$/.test(m) && chiffres(m).length > 1 && b.includes(chiffres(m)))); }) : [...staff];
    return liste.sort((a, b) => `${a.prenom} ${a.nom}`.localeCompare(`${b.prenom} ${b.nom}`, "fr", { sensitivity: "base" }));
  }, [staff, recherche]);
  const dansBandeau = (x: StaffComplet) => !!gestion && !recherche.trim() && statutDe(x) === "en_attente" && !x.banni;
  const aTraiter = useMemo(() => staff.filter((x) => statutDe(x) === "en_attente" && !x.banni), [staff]); // eslint-disable-line react-hooks/exhaustive-deps

  const basculer = (id: string) => setSelection((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const toutCocher = (oui: boolean) => setSelection((cur) => { const n = new Set(cur); filtres.forEach((s) => oui ? n.add(s.id) : n.delete(s.id)); return n; });
  const tousCoches = filtres.length > 0 && filtres.every((s) => selection.has(s.id));

  const telecharger = async (ids: string[], client = false) => {
    if (!ids.length) return;
    setEnCours(true);
    try {
      await (client ? telechargerFichesClient(ids) : telechargerFichesProfil(ids));
      toast({ title: "PDF téléchargé", description: ids.length === 1 ? (client ? "Fiche pour client prête (vérifiez vos téléchargements)" : "Fiche interne prête") : `${ids.length} fiches ${client ? "pour client" : "internes"} prêtes` });
    } catch (e) {
      console.error(e);
      toast({ title: "Erreur", description: "Impossible de créer le PDF", variant: "destructive" });
    } finally {
      setEnCours(false);
    }
  };

  return (
    <Card data-testid="crews-liste-unique" className="rounded-none border-[#DCCDAA] shadow-none">
      <CardHeader className="space-y-3 px-3 sm:px-6">
        <CardTitle className="font-serif text-2xl font-normal text-[#141414]">Mon équipe</CardTitle>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[200px] flex-1">
            <Search className="absolute left-2.5 top-3.5 h-4 w-4 text-muted-foreground" aria-hidden="true" />
            <Input className="h-11 rounded-none border-[#DCCDAA] bg-white pl-8 focus-visible:ring-[#8C6D22]" type="search" inputMode="search" placeholder="Nom, ville, langue, téléphone…" value={recherche} onChange={(e) => setRecherche(e.target.value)} data-testid="crews-recherche" />
          </div>
          <p className="text-[11px] font-medium uppercase tracking-[.16em] text-[#7A5F1F]" data-testid="crews-compte">{filtres.length} hôte{filtres.length > 1 ? "s" : ""}{filtres.length !== staff.length ? ` sur ${staff.length}` : ""}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" className="h-11" onClick={() => toutCocher(!tousCoches)}>
            {tousCoches ? "Tout décocher" : "Tout cocher"}
          </Button>
          {selection.size > 0 && (<>
            <Button size="sm" className="h-11" disabled={enCours} onClick={() => telecharger([...selection])}>
              <Download className="mr-1 h-4 w-4" /> {enCours ? "Création…" : `Fiches internes (${selection.size})`}
            </Button>
            <Button size="sm" variant="outline" className="h-11" disabled={enCours} onClick={() => telecharger([...selection], true)}>
              <FileUser className="mr-1 h-4 w-4" /> Fiches pour client ({selection.size})
            </Button>
          </>)}
        </div>
      </CardHeader>
      <CardContent className="space-y-4 px-3 sm:px-6">
        {gestion && !recherche.trim() && aTraiter.length > 0 && (
          <section className="border border-[#A8933F]/60 border-l-[3px] border-l-[#8C6D22] bg-[#FBF6E9] p-3" aria-label="Candidatures à traiter" data-testid="crews-a-traiter">
            <h3 className="mb-3 text-[11px] font-medium uppercase tracking-[.18em] text-[#7A5F1F]">Candidatures à traiter · <span className="font-serif text-lg normal-case tracking-normal">{aTraiter.length}</span></h3>
            <ul className="space-y-4">
              {aTraiter.map((s) => (
                <li key={s.id} className={`space-y-2 transition-opacity duration-200 motion-reduce:transition-none ${gestion.statutEnCours === s.id ? "opacity-50" : ""}`}>
                  <button type="button" aria-label={`Ouvrir la fiche de ${s.prenom} ${s.nom}`} className="flex w-full min-w-0 items-center gap-3 text-left" onClick={() => consulter(s.id)}>
                    <Vignette grande fichier={s.photo} initiale={String(s.prenom ?? "").charAt(0).toUpperCase()} />
                    <span className="min-w-0"><span className="block truncate font-serif text-[17px] text-[#141414]">{s.prenom} {s.nom}</span><span className="block truncate text-xs text-muted-foreground">{s.ville || "Ville non renseignée"}</span></span>
                  </button>
                  <div className="grid grid-cols-2 gap-2">
                    <Button size="sm" variant="outline" className="h-11 rounded-none border-[#9C4A2C] text-[#9C4A2C]" disabled={gestion.statutEnCours === s.id} onClick={async () => { await gestion.onStatut(s.id, "refuse"); }}><X className="mr-1 h-4 w-4" /> Refuser</Button>
                    <Button size="sm" className="h-11 rounded-none bg-[#141414] text-[#F4EFE3] hover:bg-[#8C6D22]" disabled={gestion.statutEnCours === s.id} onClick={async () => { await gestion.onStatut(s.id, "approuve"); }}><Check className="mr-1 h-4 w-4" /> Approuver</Button>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        )}
        {gestion && !recherche.trim() && aTraiter.length === 0 && <p className="text-xs text-muted-foreground" data-testid="crews-aucune-candidature">Aucune candidature à traiter.</p>}
        {filtres.length === 0 ? (
          <p className="py-4 text-center text-sm text-muted-foreground">{staff.length === 0 ? "Aucun membre du personnel pour l'instant." : <>Aucun hôte ne correspond. <button type="button" className="text-[#7A5F1F] underline underline-offset-4" onClick={() => setRecherche("")}>Tout afficher</button></>}</p>
        ) : (
          <ul data-testid="crews-lignes" className="grid grid-cols-1 gap-0 sm:grid-cols-2 sm:gap-1.5 lg:grid-cols-3">
            {filtres.filter((x) => !dansBandeau(x)).map((s) => {
              const st = statutDe(s);
              return (
              <li key={s.id} className="flex min-w-0 items-center gap-1 border-b border-[#EADFC8] py-1.5 transition-colors duration-150 hover:bg-[#FBF6E9] motion-reduce:transition-none sm:border sm:border-[#DCCDAA]/70 sm:p-1 [content-visibility:auto] [contain-intrinsic-size:auto_68px]">
                <label className="grid h-11 w-11 flex-none cursor-pointer place-items-center" aria-label={`Sélectionner ${s.prenom} ${s.nom}`}>
                  <Checkbox checked={selection.has(s.id)} onCheckedChange={() => basculer(s.id)} />
                </label>
                <button type="button" aria-busy={ouverture === s.id} className="flex min-w-0 flex-1 items-center gap-2.5 py-0.5 text-left transition-[opacity,transform] duration-150 active:scale-[.985] aria-busy:opacity-60 motion-reduce:transition-none motion-reduce:active:scale-100" onClick={() => consulter(s.id)} aria-label={`Ouvrir la fiche de ${s.prenom} ${s.nom}`}>
                  <Vignette grise={s.banni || st === "refuse"} fichier={s.photo} initiale={String(s.prenom ?? "").charAt(0).toUpperCase()} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-serif text-[17px] leading-tight text-[#141414]">{s.prenom} {s.nom}</span>
                    <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                      <span className="min-w-0 truncate">{[s.ville, s.langues].filter(Boolean).join(" · ") || s.email}</span>
                      {s.permis && <span className="flex-none rounded-none border border-[#8C6D22]/50 px-1 py-px text-[10px] font-medium uppercase tracking-[.1em] text-[#7A5F1F]" data-testid="puce-permis" title="A le permis de conduire">Permis</span>}
                    </span>
                  </span>
                  {(s.banni || st !== "approuve") && (
                    <span className={`flex-none rounded-none border px-1.5 py-0.5 text-[11px] font-medium uppercase tracking-[.12em] ${s.banni || st === "refuse" ? "border-[#9C4A2C]/50 text-[#9C4A2C]" : "border-[#8C6D22]/50 text-[#7A5F1F]"}`}>{s.banni ? "Banni" : STATUT_LIBELLE[st] ?? st}</span>
                  )}
                </button>
              </li>
              );
            })}
          </ul>
        )}
        {gestion && <p className="text-xs text-muted-foreground">Les hôtes approuvés ne sont jamais supprimés automatiquement. Les candidatures laissées « en attente » ou « refusées » sans activité pendant 12 mois sont supprimées chaque nuit. Un hôte refusé n'apparaît plus dans le choix des équipes.</p>}
      </CardContent>
      <Dialog open={!!consulte} onOpenChange={(o) => !o && setConsulte(null)}>
        <DialogContent className="max-w-2xl max-h-[90dvh] overflow-y-auto rounded-none border-[#DCCDAA]">
          {consulte && (
            <>
              <DialogHeader><DialogTitle className="font-serif text-2xl font-normal">{consulte.prenom} {consulte.nom}</DialogTitle></DialogHeader>
              <div className="flex flex-col sm:flex-row gap-4">
                <div className="flex sm:flex-col gap-2 sm:w-44 flex-none">
                  {consulte.photo ? <PhotoCrew fichier={consulte.photo} alt={`Portrait de ${consulte.prenom}`} className="w-1/2 sm:w-44 aspect-[3/4] object-cover object-top border border-[#DCCDAA]" /> : <div className="w-1/2 sm:w-44 aspect-[3/4] grid place-items-center rounded-md border border-dashed text-xs text-muted-foreground">Pas de photo</div>}
                  {consulte.photo_plein_pied && <PhotoCrew fichier={consulte.photo_plein_pied} alt="Photo en pied" className="h-auto w-1/2 border border-[#DCCDAA] bg-[#FBF6E9] object-contain sm:w-44" />}
                </div>
                <div className="flex-1 min-w-0 space-y-3 text-sm">
                  {(consulte.telephone || consulte.email) && (
                    <div className="flex flex-wrap gap-2" data-testid="fiche-contact">
                      {consulte.telephone && <Button asChild size="sm" variant="outline" className="h-11 rounded-none border-[#141414]"><a href={`tel:${String(consulte.telephone).replace(/\s+/g, "")}`}><Phone className="mr-1 h-4 w-4" /> Appeler</a></Button>}
                      {consulte.telephone && lienWhatsApp(consulte.telephone) && <Button asChild size="sm" variant="outline" className="h-11 rounded-none border-[#141414]"><a href={lienWhatsApp(consulte.telephone)!} target="_blank" rel="noopener noreferrer"><MessageCircle className="mr-1 h-4 w-4" /> WhatsApp</a></Button>}
                      {consulte.email && <Button asChild size="sm" variant="outline" className="h-11 rounded-none border-[#141414]"><a href={`mailto:${consulte.email}`}><Mail className="mr-1 h-4 w-4" /> E-mail</a></Button>}
                    </div>
                  )}
                  {[["Profil", CHAMPS_PROFIL], ["Mensurations", CHAMPS_TAILLES]].filter(([, champs]) => (champs as [string, string][]).some(([k]) => valeur(consulte, k) !== "")).map(([titre, champs]) => (
                    <div key={titre as string}>
                      <div className="text-[11px] uppercase tracking-widest text-[#7A5F1F] mb-1">{titre as string}</div>
                      <dl className="grid grid-cols-2 gap-x-3 gap-y-1">
                        {(champs as [string, string][]).filter(([k]) => valeur(consulte, k) !== "").map(([k, l]) => (
                          <div key={k} className="min-w-0"><dt className="text-xs text-muted-foreground">{l}</dt><dd className="break-words">{String(valeur(consulte, k))}</dd></div>
                        ))}
                      </dl>
                    </div>
                  ))}
                  {consulte.competences && <div><div className="text-[11px] uppercase tracking-widest text-[#7A5F1F] mb-1">Compétences</div><p className="whitespace-pre-line">{consulte.competences}</p></div>}
                  {consulte.experience && <div><div className="text-[11px] uppercase tracking-widest text-[#7A5F1F] mb-1">Expérience</div><p className="whitespace-pre-line">{consulte.experience}</p></div>}
                  {consulte.disponibilites && <div><div className="text-[11px] uppercase tracking-widest text-[#7A5F1F] mb-1">Disponibilités déclarées</div><p>{consulte.disponibilites}</p></div>}
                </div>
              </div>
              {gestion && (
                <div className="space-y-3 border-t pt-3" data-testid="fiche-gestion">
                  <div className="text-[11px] uppercase tracking-widest text-[#7A5F1F]">Candidature et suivi</div>
                  <Select disabled={gestion.statutEnCours === consulte.id} value={statutDe(consulte)} onValueChange={async (v) => { await gestion.onStatut(consulte.id, v); await rafraichirFiche(consulte.id); }}>
                    <SelectTrigger className="h-11 w-full rounded-none border-[#DCCDAA] bg-white sm:w-64" aria-label="Statut de la candidature"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="en_attente" className="text-[#8C6D22]">En attente</SelectItem>
                      <SelectItem value="approuve" className="text-[#2f6b3d]">Approuvé</SelectItem>
                      <SelectItem value="refuse" className="text-[#9b3b2f]">Refusé</SelectItem>
                    </SelectContent>
                  </Select>
                  <Textarea value={remarqueSaisie} onChange={(e) => setRemarqueSaisie(e.target.value)} placeholder="Remarques sur cette personne…" className="min-h-[72px] rounded-none border-[#DCCDAA]" aria-label="Remarques" />
                  {remarqueSaisie !== (consulte.remarques ?? "") && (
                    <Button size="sm" className="h-11 w-full rounded-none sm:w-auto" onClick={async () => { await gestion.onRemarques(consulte.id, remarqueSaisie); await rafraichirFiche(consulte.id); }}><MessageSquare className="mr-2 h-4 w-4" /> Enregistrer la remarque</Button>
                  )}
                </div>
              )}
              <div className="flex flex-wrap gap-2 pt-2 border-t">
                <Button size="sm" variant="outline" className="h-11 rounded-none" onClick={() => { const id = consulte.id; setConsulte(null); setEdition(id); }}><Pencil className="h-4 w-4 mr-1" /> Modifier</Button>
                <Button size="sm" className="h-11 rounded-none" disabled={enCours} onClick={() => telecharger([consulte.id], true)}><FileUser className="h-4 w-4 mr-1" /> Fiche pour client (PDF)</Button>
                <Button size="sm" variant="outline" className="h-11 rounded-none" disabled={enCours} onClick={() => telecharger([consulte.id])}><Download className="h-4 w-4 mr-1" /> Fiche interne (PDF)</Button>
                {gestion && <Button size="sm" variant="ghost" className="ml-auto h-11 px-3 text-[#9C4A2C] underline-offset-4 hover:bg-transparent hover:text-[#832f25] hover:underline" onClick={() => { const cible = { id: consulte.id, nom: `${consulte.prenom} ${consulte.nom}` }; setConsulte(null); gestion.onSupprimer(cible.id, cible.nom); }}><Trash2 className="mr-1 h-4 w-4" /> Supprimer le dossier</Button>}
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
      <EditionStaff staffId={edition} onClose={() => setEdition(null)} onSaved={chargerStaff} />
    </Card>
  );
}
