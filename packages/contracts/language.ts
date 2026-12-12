export type Language = 'en'|'fr';
const storageKey = 'ordo-language';
let selected:Language = typeof localStorage!=='undefined'&&localStorage.getItem(storageKey)==='fr'?'fr':'en';
const listeners=new Set<()=>void>();

export const language=()=>selected;
export function subscribeLanguage(listener:()=>void) {
  listeners.add(listener);
  return ()=>{listeners.delete(listener);};
}
export function setLanguage(next:Language) {
  selected=next;
  localStorage.setItem(storageKey,next);
  document.documentElement.lang=next;
  listeners.forEach(listener=>listener());
}

const french:Record<string,string>=Object.fromEntries(`
Language|Langue
Today|Aujourd’hui
Yesterday|Hier
Key metrics|Indicateurs clés
Cash collected|Espèces encaissées
Gross profit|Marge brute
Selling price (TTC)|Prix de vente TTC
TVA rate|Taux de TVA
TVA unconfigured|TVA non renseignée
Choose a TVA rate.|Choisissez un taux de TVA.
No TVA|Sans TVA
Custom|Personnalisé
Custom TVA rate (%)|Taux de TVA personnalisé (%)
Enter a TVA rate between 0 and 100%.|Saisissez un taux de TVA entre 0 et 100 %.
Enter the price the customer pays, with any TVA already included.|Saisissez le prix payé par le client, TVA comprise si applicable.
Exclude only the supplier TVA your business can recover.|Déduisez uniquement la TVA fournisseur récupérable.
Subtotal (HT)|Sous-total HT
Total (TTC)|Total TTC
Sales accounting|Comptabilité des ventes
Period|Période
Date|Date
Sales TVA|TVA sur les ventes
Waiting for sales data…|En attente des données de vente…
All sales (TTC)|Total des ventes TTC
Tax-coded sales (HT)|Ventes avec taux renseigné, HT
Recorded sales TVA|TVA sur les ventes enregistrée
Sales lines without a TVA rate|Lignes de vente sans taux de TVA
Export sales CSV|Exporter les ventes en CSV
Sales report only. Supplier TVA, expenses and filings are outside this report.|Ce rapport couvre les ventes. La TVA fournisseur, les charges et les déclarations fiscales sont exclues.
Missing item costs|Coûts d’articles manquants
receipt missing costs|reçu sans coûts renseignés
receipts missing costs|reçus sans coûts renseignés
Purchases by hour|Achats par heure
Purchases by day|Achats par jour
Busiest day|Jour de pointe
Daily|Jour
Monthly|Mois
Period|Période
Sales month|Mois de vente
Choose date|Choisir la date
Select|Sélectionner
No purchases for this month.|Aucun achat ce mois-ci.
Busiest hour|Heure de pointe
No purchases for this date.|Aucun achat à cette date.
Overview|Vue d’ensemble
Sales|Ventes
Stock|Stock
Stores|Magasins
Settings|Paramètres
More|Paramètres
Business|Entreprise
Business ID|Identifiant de l’entreprise
Gift shop workspace|Espace de gestion du magasin
Owner workspace|Espace propriétaire
Email|Adresse e-mail
Password|Mot de passe
Sign in|Se connecter
Sign out|Se déconnecter
Reset password|Réinitialiser le mot de passe
Loading workspace…|Chargement de l’espace de travail…
Live|En ligne
Syncing|Synchronisation
Offline|Hors ligne
Selling at|Point de vente
Today’s sales|Ventes du jour
Sales total|Total des ventes
Sales by store|Ventes par magasin
Sales date|Date de vente
Sales totals are unavailable.|Les totaux des ventes sont indisponibles.
Totals are unavailable.|Les totaux sont indisponibles.
Sales totals include purchases on account.|Les totaux incluent les ventes à crédit.
Main store low stock|Stock faible au magasin principal
Recent sales|Ventes récentes
No sales to show.|Aucune vente à afficher.
Back|Retour
Stock at|Stock du magasin
Add item|Ajouter un article
Edit item|Modifier l’article
Availability|Disponibilité
Active items|Articles actifs
Archived items|Articles archivés
Low or out of stock|Stock faible ou épuisé
All items|Tous les articles
Loading store stock…|Chargement du stock…
No products to show.|Aucun article à afficher.
Search by name or barcode|Rechercher par nom ou code-barres
Active|Actif
Archived|Archivé
No stock record|Aucun stock enregistré
In stock|En stock
Out|Épuisé
Low stock|Stock faible
On hand|En stock
On-hand quantity|Quantité en stock
Opening quantity|Quantité initiale
Low-stock threshold|Seuil de stock faible
Purchase price per unit|Prix d’achat unitaire
New purchase price per unit|Nouveau prix d’achat unitaire
Not recorded|Non renseigné
Profit unavailable for sales without recorded unit costs.|Marge indisponible pour les ventes sans coût unitaire enregistré.
gross profit after stock costs|de marge brute après coût des articles
Adjust stock|Ajuster le stock
Set opening stock|Saisir le stock initial
Archive item|Archiver l’article
Restore item|Restaurer l’article
Item archived.|Article archivé.
Item restored.|Article restauré.
Stock saved.|Stock enregistré.
Save stock|Enregistrer le stock
Reason|Motif
Cancel|Annuler
Recent adjustments|Ajustements récents
No stock adjustments yet.|Aucun ajustement de stock.
Stock changed. Cancel and reopen the adjustment.|Le stock a changé. Annulez puis rouvrez l’ajustement.
Stock changed. Reopen the item and try again.|Le stock a changé. Rouvrez l’article et réessayez.
Enter a valid whole quantity and threshold.|Saisissez des nombres entiers valides pour la quantité et le seuil.
Enter a reason for the adjustment.|Saisissez le motif de l’ajustement.
Enter a unit cost within range.|Saisissez un coût unitaire dans la plage autorisée.
The item changed. Try again.|L’article a changé. Réessayez.
Print receipt|Imprimer le reçu
Receipt|Reçu
Receipts|Reçus
All receipts|Tous les reçus
No receipts yet.|Aucun reçu pour le moment.
Inbox|Boîte de réception
All|Tout
Unread|Non lu
Updates while ORDO is open.|Mises à jour pendant l’utilisation d’ORDO.
No activity in this view.|Aucune activité dans cette vue.
Store|Magasin
Currency|Devise
Timezone|Fuseau horaire
Role|Rôle
Owner|Propriétaire
Account|Compte
Notifications|Notifications
Show sales in inbox|Afficher les ventes dans la boîte de réception
Mute sales in inbox|Masquer les ventes dans la boîte de réception
Stock alerts remain visible.|Les alertes de stock restent visibles.
Phone stock alerts|Alertes de stock sur le téléphone
Show a system notification when a new low-stock event arrives while ORDO is open.|Afficher une notification lorsqu’une nouvelle alerte de stock arrive pendant l’utilisation d’ORDO.
Send test notification|Envoyer une notification de test
Allow notifications in your device settings.|Autorisez les notifications dans les paramètres de votre appareil.
Enable stock notifications|Activer les alertes de stock
Enter the barcode manually on this browser.|Saisissez le code-barres manuellement dans ce navigateur.
Scan barcode|Scanner un code-barres
Close scanner|Fermer le scanner
Stores and staff|Magasins et équipe
Add store|Ajouter un magasin
Store name|Nom du magasin
Store added.|Magasin ajouté.
Enter the store name.|Saisissez le nom du magasin.
Add cashier|Ajouter un caissier
Cashier access|Accès des caissiers
Worker access|Accès des employés
Worker details|Détails de l’employé
Worker name|Nom de l’employé
Save worker|Enregistrer l’employé
Worker sign-in|Identifiants de l’employé
Add worker|Ajouter un employé
No workers yet.|Aucun employé pour le moment.
Assigned tasks|Tâches attribuées
Complete sales and take payments|Finaliser les ventes et encaisser
Create and access devis|Créer et consulter les devis
Print receipt after sale|Imprimer le reçu après la vente
Enable Advanced mode to view customers.|Activez le mode avancé pour voir les clients.
Loading history…|Chargement de l’historique…
History could not be loaded.|Impossible de charger l’historique.
Business and receipts|Entreprise et reçus
Business name|Nom de l’entreprise
Receipt logo|Logo du reçu
Receipt picture|Image du reçu
Remove picture|Retirer l’image
Receipt paper|Papier du reçu
Standard paper|Papier standard
Advanced mode|Mode avancé
Save settings|Enregistrer les paramètres
Business settings saved.|Paramètres enregistrés.
Supplier name|Nom du fournisseur
Customer name (required)|Nom du client (obligatoire)
Customer name (optional)|Nom du client (facultatif)
Phone (optional)|Téléphone (facultatif)
Matching customers|Clients correspondants
Amount paid or proposed deposit|Montant payé ou acompte proposé
Create quote|Créer un devis
Quotes|Devis
Quote|Devis
All quotes|Tous les devis
Proposed deposit|Acompte proposé
Quote only. No payment recorded.|Devis uniquement. Aucun paiement enregistré.
Save PDF|Enregistrer le PDF
Share quote|Partager le devis
Send by email|Envoyer par e-mail
Quote copied.|Devis copié.
No quotes yet.|Aucun devis pour le moment.
Partially paid|Payé en partie
Amount paid|Montant payé
Balance due|Solde restant
Record remaining balance|Encaisser le solde restant
Customers|Clients
Add customer|Ajouter un client
All customers|Tous les clients
Customer profile|Profil client
Customer name|Nom du client
Phone|Téléphone
Address|Adresse
Notes|Notes
Customer saved.|Client enregistré.
Save customer|Enregistrer le client
Loading customer…|Chargement du client…
Customer receipts|Reçus du client
Customer sales|Ventes aux clients
Customer payment split|Répartition des paiements clients
Outstanding balances|Soldes impayés
No outstanding balances.|Aucun solde impayé.
Search customers|Rechercher un client
That customer name is already in use. Add a distinguishing name or number.|Ce nom de client est déjà utilisé. Ajoutez un autre nom ou un numéro distinctif.
Cashier details|Détails du caissier
Cashier name|Nom du caissier
Save cashier|Enregistrer le caissier
Cashier unavailable.|Caissier indisponible.
Loading cashier…|Chargement du caissier…
Enter the cashier name.|Saisissez le nom du caissier.
Cashier details updated.|Détails du caissier mis à jour.
Cashier sign-in|Identifiants du caissier
New email|Nouvelle adresse e-mail
New password|Nouveau mot de passe
Update sign-in|Mettre à jour les identifiants
Enter a new email or password.|Saisissez une nouvelle adresse e-mail ou un nouveau mot de passe.
Cashier sign-in details updated.|Identifiants du caissier mis à jour.
Store sales|Ventes du magasin
Top sales day|Meilleur jour de vente
Top sales hour|Meilleure heure de vente
No cashiers yet.|Aucun caissier pour le moment.
Register ID|Identifiant de la caisse
Initial password|Mot de passe initial
Disable access|Désactiver l’accès
Restore access|Rétablir l’accès
Disabled|Désactivé
Item name|Nom de l’article
Enter the purchase price per unit.|Saisissez le prix d’achat unitaire.
Barcode|Code-barres
Category|Catégorie
Selling price|Prix de vente
Active item (uncheck to archive)|Article actif (décochez pour archiver)
Save item|Enregistrer l’article
Item updated.|Article mis à jour.
Item added.|Article ajouté.
Cart|Panier
Checkout|Encaissement
Items|Articles
Search catalog|Rechercher dans le catalogue
All categories|Toutes les catégories
Out of stock|Rupture de stock
All in cart|Tout est dans le panier
Add to cart|Ajouter au panier
Unavailable|Indisponible
Loading items…|Chargement des articles…
No matching items.|Aucun article correspondant.
Cart limit reached. Remove a line to add a different item.|Limite du panier atteinte. Retirez une ligne pour ajouter un autre article.
Choose an item from the list or scan its barcode.|Choisissez un article dans la liste ou scannez son code-barres.
Remove|Retirer
Payment|Paiement
Total|Total
Payment method|Mode de paiement
Cash|Espèces
On account|À crédit
Cash received|Espèces reçues
Change|Monnaie à rendre
Retry checkout|Réessayer l’encaissement
Finalize sale|Valider la vente
Open receipt|Ouvrir le reçu
Record cash payment|Enregistrer le paiement en espèces
Item details|Détails de l’article
Pricing and TVA|Prix et TVA
Opening stock|Stock initial
Advanced and notifications|Mode avancé et notifications
Manufacturing|Fabrication
Stock sections|Sections du stock
Manufacture|Fabriquer
Add|Ajouter
Low-stock alerts|Alertes de stock bas
Important activity|Activité importante
Overdue customer balances|Soldes clients en retard
Overdue customer balance|Solde client en retard
Morning summary|Résumé du matin
Sales in inbox|Ventes dans la boîte de réception
Device notifications|Notifications de l’appareil
Receive raw material|Réception de matières premières
Material|Matière
Raw material|Matière première
New material|Nouvelle matière
Choose a material|Choisir une matière
Quantity (pieces)|Qté (pièces)
Quantity (rolls)|Qté (rouleaux)
rolls|rouleaux
Quantity received|Quantité reçue
Materials used|Matières utilisées
Quantity withdrawn|Quantité prélevée
Scrap|Rebuts
Add material|Ajouter une matière
Finished stock|Stock des produits finis
Finished item|Produit fini
No finished item|Aucun produit fini
Sellable output (Qté)|Production vendable (qté)
Create a finished item|Créer un produit fini
New finished item|Nouveau produit fini
Finished items added to stock.|Produits finis ajoutés au stock.
Raw material added.|Matière première ajoutée.
Scrapped production recorded.|Lot mis au rebut enregistré.
Enable Advanced mode and Manufacturing in Settings.|Activez le mode avancé et la fabrication dans les paramètres.
Scrap or production notes|Notes sur les rebuts ou la production
Add to stock|Ajouter au stock
Operations|Opérations
Operation|Opération
Sellable units|Unités vendables
Waste|Déchets
Waste cost|Coût des déchets
Waste by material|Déchets par matière
No waste in this period.|Aucun déchet sur cette période.
No materials in this store.|Aucune matière dans ce magasin.
All dates|Toutes les dates
units|unités
Production log|Journal de production
No production in this period.|Aucune production sur cette période.
Scrapped run|Lot mis au rebut
Withdrawn|Prélevé
Raw materials|Matières premières
Material received|Matière réceptionnée
Production completed|Production terminée
Finances|Finances
Add supplier bill|Ajouter une facture fournisseur
Sales billed|Ventes facturées
Payments collected|Règlements encaissés
Customer receivables|Créances clients
Overdue receivables|Créances en retard
Supplier payables|Dettes fournisseurs
Due date|Échéance
Save bill|Enregistrer la facture
Record supplier payment|Enregistrer un règlement fournisseur
Largest customer balances|Plus gros soldes clients
Oldest open customer balances|Soldes clients impayés les plus anciens
Buying frequency and sales|Fréquence d’achat et ventes
Customer directory|Annuaire des clients
Edit profile|Modifier le profil
No records in this period.|Aucune écriture sur cette période.
Clear day filter|Réinitialiser le filtre par jour
Invoice issuer details|Coordonnées de facturation
Save invoice details|Enregistrer les coordonnées
Monthly documents|Documents mensuels
Monthly invoice|Facture mensuelle
Monthly receipt|Relevé mensuel
Issue invoice|Émettre la facture
Share PDF|Partager le PDF
Edit payment|Modifier le paiement
Amount received|Montant reçu
Applied to balance|Imputé au solde
Save payment|Enregistrer le paiement
Receipt version|Version du reçu
Latest receipt|Dernier reçu
Original receipt|Reçu d’origine
Latest payment|Dernier règlement
Paid · Cash|Payé en espèces
Paid|Payé
Unpaid|Impayé
Amount|Montant
Item|Article
Qty|Qté
Unit price|Prix unitaire
Sales navigation|Navigation de la caisse
Register navigation|Navigation de la caisse
Workspace|Espace de travail
F2 Search · F4 Checkout|F2 Rechercher · F4 Encaisser
Showing last available data. Changes require a connection.|Affichage des dernières données disponibles. Une connexion est nécessaire pour les modifier.
Stock may be stale. Checkout requires a connection.|Le stock peut avoir changé. Une connexion est nécessaire pour encaisser.
The operation was denied. Check your access and whether the record changed.|Opération refusée. Vérifiez vos droits et si les données ont changé.
Connection lost. Reconnect and retry.|Connexion interrompue. Reconnectez-vous et réessayez.
Sign-in could not be completed. Check your email and password.|Connexion impossible. Vérifiez votre adresse e-mail et votre mot de passe.
The service could not complete the operation. Retry when connected.|Le service n’a pas pu terminer l’opération. Réessayez après reconnexion.
The operation could not be completed.|L’opération n’a pas pu aboutir.
`.trim().split('\n').map(line=>line.split('|')));
export const tr=(text:string)=>selected==='fr'?(french[text]??text):text;
