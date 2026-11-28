/** Écrans obligatoires par page (chaque entrée doit produire une capture vpTag-screen-step). */

export const PAGE_ORDER = ["reception", "agenda", "chantiers", "facturation", "clients", "reglages"]

const BY_PAGE = {
  reception: [
    "reception:accueil-basse",
    "reception:accueil-haute",
    "reception:accueil-basse-2",
    "reception:capsule-Note",
    "reception:capsule-Clients",
    "reception:modale-appels",
    "reception:fiche-appel",
  ],
  agenda: [
    "agenda:onglet",
    "agenda:jour",
    "agenda:semaine",
    "agenda:mois",
    "agenda:equipe",
    "agenda:nouveau-rdv",
    "agenda:fiche-rdv",
  ],
  chantiers: [
    "chantiers:onglet",
    "chantiers:nouveau",
    "chantiers:historique",
    "chantiers:fiche",
    "chantiers:fiche-scroll",
    "chantiers:modifier",
  ],
  facturation: [
    "facturation:onglet",
    "facturation:devis",
    "facturation:factures",
    "facturation:relances",
    "facturation:nouveau-devis",
    "facturation:tout-devis",
    "facturation:ouvrir-devis",
    "facturation:nouveau-facture",
    "facturation:tout-factures",
    "facturation:ouvrir-facture",
    "facturation:relance-facture",
  ],
  clients: [
    "clients:liste",
    "clients:nouveau",
    "clients:fiche",
    "clients:recherche",
    "equipe:liste",
    "equipe:nouveau-membre",
    "equipe:fiche",
    "relance:liste",
    "relance:fiche",
  ],
  reglages: [
    "reglages:accueil",
    "reglages:prestations",
    "reglages:conformite",
    "reglages:mot-de-passe",
    "reglages:entreprise",
    "reglages:sms",
    "reglages:reception",
    "reglages:demandes-site",
    "reglages:feuille-terminé-test",
  ],
}

export const REQUIRED_BY_PAGE = BY_PAGE

/** Liste plate historique (toutes pages). */
export const REQUIRED = PAGE_ORDER.flatMap(p => BY_PAGE[p] || [])

export function requiredForPages(pages) {
  return pages.flatMap(p => BY_PAGE[p] || [])
}